import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { Prisma } from "@/generated/prisma/client"
import type { OrganizationRole, OrganizationRecord } from "@/generated/prisma/client"
import { lockCompanyForEdits, requireCompanyEdits } from "@/lib/company-plan"
import { canManageCompany } from "@/lib/company-permissions"

const id = z.string().min(1).max(100)
const name = z.string().trim().min(1).max(120)
const date = z.iso.datetime()
const visibility = z.enum(["INTERNAL", "RESTRICTED"])
const recordType = z.enum(["CLIENT", "PROJECT", "TASK", "SUBTASK", "CHECKLIST"])
const changes = z.object({
  name: name.optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  email: z.email().max(254).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  dueDate: date.nullable().optional(),
  assigneeId: id.nullable().optional(),
  collaboratorIds: z.array(id).max(200).optional(),
  phaseId: id.nullable().optional(),
  visibility: visibility.optional(),
  completed: z.boolean().optional(),
  archived: z.boolean().optional(),
}).strict()

export const projectCommands = [
  z.object({ action: z.literal("projectCompletion"), id, version: z.number().int().nonnegative(), completed: z.boolean(),
    pending: z.object({ tasks: z.number().int().nonnegative(), milestones: z.number().int().nonnegative() }).strict().optional() }).strict(),
  z.object({ action: z.literal("add"), type: recordType, parentId: id.nullable(), name, visibility: visibility.optional() }).strict(),
  z.object({ action: z.literal("edit"), id, version: z.number().int().min(0).max(2147483646), changes }).strict(),
  z.object({ action: z.literal("comment"), id, message: z.string().trim().min(1).max(2000) }).strict(),
  z.object({ action: z.literal("projectMember"), projectId: id, userId: id, role: z.enum(["LEAD", "PARTICIPANT"]).nullable() }).strict(),
  z.object({ action: z.literal("phase"), projectId: id, id: id.optional(), name: name.optional(), position: z.number().int().min(0).max(10000).optional(), dueDate: date.nullable().optional(), remove: z.boolean().optional() }).strict(),
  z.object({ action: z.literal("milestone"), projectId: id, id: id.optional(), name: name.optional(), dueDate: date.optional(), phaseId: id.nullable().optional(), completed: z.boolean().optional(), remove: z.boolean().optional() }).strict(),
] as const

type ProjectCommand = z.infer<(typeof projectCommands)[number]>
type Actor = { id: string; name: string }
type Transaction = Prisma.TransactionClient
type ProjectScope = { organizationId: string; projectId: string }
type ProjectAccess = { project: OrganizationRecord; manager: boolean; editor: boolean }

export class CompanyError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message) }
}

export function isProjectCommand(input: { action: string }): input is ProjectCommand {
  return ["projectCompletion", "add", "edit", "comment", "projectMember", "phase", "milestone"].includes(input.action)
}

function fail(message: string, status = 400): never {
  throw new CompanyError(message, status)
}

function conflict(): never {
  throw new CompanyError("Este registro mudou. Recarregue os dados antes de tentar novamente.", 409, "VERSION_CONFLICT")
}

function audit(tx: Transaction, organizationId: string, recordId: string, actor: Actor, kind: string, message?: string) {
  return tx.organizationEvent.create({ data: { organizationId, recordId, authorId: actor.id, authorName: actor.name, kind, message } })
}

async function getRecord(tx: Transaction, organizationId: string, recordId: string) {
  const record = await tx.organizationRecord.findUnique({ where: { organizationId_id: { organizationId, id: recordId } } })
  if (!record || record.deletedAt) fail("Registro não encontrado.", 404)
  return record
}

// Membership locks and optional client locks always precede the project lock.
// Shared locks let independent projects work in parallel while coordinating with revocation.
function lockCompanyMembers(tx: Transaction, organizationId: string, users: string[]) {
  return tx.$queryRaw<Array<{ userId: string; role: OrganizationRole }>>`
    SELECT "userId", role FROM "OrganizationMember"
    WHERE "organizationId" = ${organizationId} AND "userId" IN (${Prisma.join([...new Set(users)].sort())})
    ORDER BY "userId" FOR SHARE
  `
}

async function lockClient(tx: Transaction, organizationId: string, clientId: string) {
  const [client] = await tx.$queryRaw<Array<{ archivedAt: Date | null }>>`
    SELECT "archivedAt" FROM "OrganizationRecord"
    WHERE "organizationId" = ${organizationId} AND id = ${clientId} AND type = 'CLIENT' AND "deletedAt" IS NULL FOR SHARE
  `
  if (!client) fail("Cliente não encontrado.", 404)
  return client
}

async function projectAccess(tx: Transaction, scope: ProjectScope, actor: Actor, companyRole: OrganizationRole): Promise<ProjectAccess> {
  const { organizationId, projectId } = scope
  const initial = await getRecord(tx, organizationId, projectId)
  if (initial.type !== "PROJECT") fail("Projeto não encontrado.", 404)
  const { parentId } = initial
  const client = parentId ? await lockClient(tx, organizationId, parentId) : null
  const [project] = await tx.$queryRaw<OrganizationRecord[]>`
    SELECT * FROM "OrganizationRecord"
    WHERE "organizationId" = ${organizationId} AND id = ${projectId} AND type = 'PROJECT' AND "deletedAt" IS NULL FOR NO KEY UPDATE
  `
  if (!project) fail("Projeto não encontrado.", 404)
  const companyManager = canManageCompany(companyRole)
  const membership = !companyManager
    ? await tx.organizationProjectMember.findUnique({ where: { organizationId_projectId_userId: { ...scope, userId: actor.id } } })
    : null
  if (!companyManager && project.visibility === "RESTRICTED" && !membership) fail("Projeto não encontrado.", 404)
  if (client?.archivedAt) fail("Restaure o cliente antes de alterar este projeto.", 409)
  const manager = companyManager || membership?.role === "LEAD"
  return { project, manager, editor: manager || Boolean(membership) }
}

function requireEditor(access: ProjectAccess) {
  if (!access.editor) fail("Você tem acesso somente para consulta.", 403)
}

function requireManager(access: ProjectAccess) {
  if (!access.manager) fail("Somente o líder ou a administração pode realizar esta ação.", 403)
}

function requireActiveProject(access: ProjectAccess) {
  if (access.project.completedAt) fail("Reabra o projeto antes de realizar esta ação.", 409)
  if (access.project.archivedAt) fail("Restaure o projeto antes de realizar esta ação.", 409)
}

async function requireActiveParent(tx: Transaction, organizationId: string, record: OrganizationRecord) {
  if (!record.parentId || record.type === "PROJECT") return
  if (record.type === "TASK") return
  const parent = await getRecord(tx, organizationId, record.parentId)
  if (parent.archivedAt) fail("Restaure a tarefa antes de alterar este registro.", 409)
}

async function ensurePhase(tx: Transaction, scope: ProjectScope, phaseId: string | null | undefined) {
  if (!phaseId) return
  const phase = await tx.organizationProjectPhase.findUnique({ where: { organizationId_projectId_id: { ...scope, id: phaseId } }, select: { id: true } })
  if (!phase) fail("Etapa não encontrada neste projeto.", 404)
}

async function removeOpenAssignments(tx: Transaction, organizationId: string, userId: string, projectId?: string) {
  const tasks: Prisma.OrganizationRecordWhereInput = { organizationId, projectId, type: "TASK", completedAt: null }
  await tx.organizationRecord.updateMany({
    where: { ...tasks, OR: [{ assigneeId: userId }, { collaborators: { some: { userId } } }] },
    data: { version: { increment: 1 } },
  })
  await tx.organizationRecord.updateMany({
    where: { ...tasks, assigneeId: userId },
    data: { assigneeId: null },
  })
  await tx.organizationTaskCollaborator.deleteMany({ where: { organizationId, userId, task: tasks } })
}

export async function clearCompanyProjectAccess(tx: Transaction, organizationId: string, userId: string) {
  await tx.$queryRaw`
    SELECT "userId" FROM "OrganizationMember"
    WHERE "organizationId" = ${organizationId} AND "userId" = ${userId} FOR UPDATE
  `
  await tx.$queryRaw`
    SELECT project.id FROM "OrganizationRecord" AS project
    WHERE project."organizationId" = ${organizationId} AND project.type = 'PROJECT'
      AND EXISTS (
        SELECT 1 FROM "OrganizationProjectMember" AS participant
        WHERE participant."organizationId" = project."organizationId"
          AND participant."projectId" = project.id AND participant."userId" = ${userId}
      )
    ORDER BY project.id FOR NO KEY UPDATE
  `
  await removeOpenAssignments(tx, organizationId, userId)
  await tx.organizationProjectMember.deleteMany({ where: { organizationId, userId } })
}

async function addRecord(tx: Transaction, organizationId: string, actor: Actor, companyRole: OrganizationRole, input: Extract<ProjectCommand, { action: "add" }>) {
  const parent = input.parentId ? await getRecord(tx, organizationId, input.parentId) : null
  const expected = { CLIENT: null, PROJECT: "CLIENT", TASK: "PROJECT", SUBTASK: "TASK", CHECKLIST: "TASK" }[input.type]
  if (parent ? parent.type !== expected : input.type !== "CLIENT" && input.type !== "PROJECT") fail("Vínculo inválido para esse registro.")
  if (input.visibility && input.type !== "PROJECT") fail("Visibilidade só pode ser definida em projetos.")
  const projectId = parent?.type === "PROJECT" ? parent.id : parent?.projectId ?? null
  if (parent?.type === "CLIENT") {
    if ((await lockClient(tx, organizationId, parent.id)).archivedAt) fail("Restaure o cliente antes de criar projetos.", 409)
  } else if (projectId) {
    const access = await projectAccess(tx, { organizationId, projectId }, actor, companyRole)
    requireEditor(access)
    requireActiveProject(access)
    if (parent?.type === "TASK" && (await getRecord(tx, organizationId, parent.id)).archivedAt) fail("Restaure a tarefa antes de criar itens.", 409)
  }
  const record = await tx.organizationRecord.create({
    data: { organizationId, type: input.type, parentId: input.parentId, name: input.name, projectId, visibility: input.visibility },
  })
  if (input.type === "PROJECT") {
    await tx.organizationProjectMember.create({ data: { organizationId, projectId: record.id, userId: actor.id, role: "LEAD" } })
  }
  await audit(tx, organizationId, record.id, actor, "Criou o registro")
  return { id: record.id }
}

async function updateTaskAssignments(
  tx: Transaction,
  scope: ProjectScope,
  record: OrganizationRecord,
  input: z.infer<typeof changes>,
  lockedMemberIds: Set<string>,
) {
  const existing = await tx.organizationTaskCollaborator.findMany({ where: { organizationId: scope.organizationId, taskId: record.id }, select: { userId: true } })
  const previous = new Set(existing.map(({ userId }) => userId))
  const assignee = input.assigneeId === undefined ? record.assigneeId : input.assigneeId
  const collaborators = [...new Set(input.collaboratorIds ?? previous)].filter((userId) => userId !== assignee)
  const requested = [...new Set(assignee ? [assignee, ...collaborators] : collaborators)]
  const active = requested.length ? await tx.organizationProjectMember.findMany({
    where: { ...scope, userId: { in: requested } },
    select: { userId: true },
  }) : []
  const activeIds = new Set(active.map(({ userId }) => userId))

  const introduced = collaborators.filter((userId) => !previous.has(userId))
  if (assignee && assignee !== record.assigneeId) introduced.push(assignee)
  if (introduced.some((userId) => !activeIds.has(userId) || !lockedMemberIds.has(userId))) {
    fail("O responsável e os colaboradores devem fazer parte da equipe ativa do projeto.")
  }

  // Completed tasks retain historical assignments. Reopening prunes inactive people.
  const remainsComplete = input.completed ?? Boolean(record.completedAt)
  const nextAssignee = assignee && (remainsComplete || activeIds.has(assignee)) ? assignee : null
  const nextCollaborators = remainsComplete ? collaborators : collaborators.filter((userId) => activeIds.has(userId))
  const retained = new Set(nextCollaborators)
  const removed = [...previous].filter((userId) => !retained.has(userId))
  const added = nextCollaborators.filter((userId) => !previous.has(userId))
  const where = { organizationId: scope.organizationId, taskId: record.id }

  if (removed.length) await tx.organizationTaskCollaborator.deleteMany({ where: { ...where, userId: { in: removed } } })
  if (added.length) await tx.organizationTaskCollaborator.createMany({ data: added.map((userId) => ({ ...where, userId })) })
  return { assigneeId: nextAssignee, collaboratorIds: nextCollaborators, collaboratorChanged: Boolean(removed.length || added.length) }
}

async function changeRecord(
  tx: Transaction,
  organizationId: string,
  actor: Actor,
  companyRole: OrganizationRole,
  input: Extract<ProjectCommand, { action: "edit" | "comment" }>,
  lockedMemberIds: Set<string>,
) {
  const initial = await getRecord(tx, organizationId, input.id)
  const projectId = initial.type === "PROJECT" ? initial.id : initial.projectId
  const scope = projectId ? { organizationId, projectId } : null
  const access = scope ? await projectAccess(tx, scope, actor, companyRole) : null
  if (access) {
    requireEditor(access)
    if (initial.type === "PROJECT") requireManager(access)
    const archiveOnly = initial.type === "PROJECT" && input.action === "edit"
      && input.changes.archived !== undefined && Object.keys(input.changes).length === 1
    if (!archiveOnly) requireActiveProject(access)
  }

  const record = await getRecord(tx, organizationId, input.id)
  await requireActiveParent(tx, organizationId, record)
  if (input.action === "comment") {
    if (record.type !== "TASK") fail("Comentários estão disponíveis nas tarefas.")
    if (record.archivedAt) fail("Restaure a tarefa antes de comentar.", 409)
    await audit(tx, organizationId, record.id, actor, "Comentou", input.message)
    return { id: record.id }
  }

  if (record.version !== input.version) conflict()
  const { completed, archived, collaboratorIds, assigneeId, phaseId, visibility, ...fields } = input.changes
  if (record.archivedAt && archived !== false) fail("Restaure o registro antes de alterar seus dados.", 409)
  if (archived !== undefined && !["CLIENT", "PROJECT", "TASK"].includes(record.type)) fail("Este tipo de registro não pode ser arquivado.")
  if (archived !== undefined && !(access?.manager ?? canManageCompany(companyRole))) fail("Você não pode arquivar ou restaurar registros.", 403)
  if (visibility !== undefined && record.type !== "PROJECT") fail("Visibilidade só pode ser definida em projetos.")
  if (completed !== undefined && !["TASK", "SUBTASK", "CHECKLIST"].includes(record.type)) fail("Esse registro não pode ser concluído.")
  if ((assigneeId !== undefined || collaboratorIds !== undefined || phaseId !== undefined) && record.type !== "TASK") fail("Etapas e atribuições se aplicam somente a tarefas.")
  if ((fields.email !== undefined || fields.phone !== undefined) && record.type !== "CLIENT") fail("Dados de contato se aplicam somente a clientes.")
  if (fields.dueDate !== undefined && record.type !== "PROJECT" && record.type !== "TASK") fail("Prazo se aplica somente a projetos e tarefas.")
  if (scope) await ensurePhase(tx, scope, phaseId)

  let assignments: Awaited<ReturnType<typeof updateTaskAssignments>> | undefined
  if (scope && record.type === "TASK" && (assigneeId !== undefined || collaboratorIds !== undefined || completed === false)) {
    assignments = await updateTaskAssignments(tx, scope, record, input.changes, lockedMemberIds)
  }
  const now = new Date()
  const result = await tx.organizationRecord.updateMany({
    where: { organizationId, id: record.id, version: input.version },
    data: {
      ...fields, phaseId, visibility, assigneeId: assignments?.assigneeId,
      archivedAt: archived === undefined ? undefined : archived ? now : null,
      completedAt: completed === undefined ? undefined : completed ? record.completedAt ?? now : null,
      version: { increment: 1 },
    },
  })
  if (!result.count) conflict()
  if (assignments && (assignments.assigneeId !== record.assigneeId || assignments.collaboratorChanged)) {
    const { assigneeId, collaboratorIds } = assignments
    const users = await tx.user.findMany({
      where: { id: { in: assigneeId ? [assigneeId, ...collaboratorIds] : collaboratorIds } },
      select: { id: true, name: true },
    })
    const names = new Map(users.map(({ id, name }) => [id, name]))
    const assignee = assigneeId && names.get(assigneeId)
    const collaborators = collaboratorIds.map((userId) => names.get(userId)).filter(Boolean)
    const message = [
      assignee ? `Responsável: ${assignee}.` : "Sem responsável principal.",
      collaborators.length ? `Colaboradores: ${collaborators.join(", ")}.` : "Sem colaboradores.",
    ].join(" ")
    await audit(tx, organizationId, record.id, actor, "Alterou as atribuições", message)
  }
  if (completed !== undefined) await audit(tx, organizationId, record.id, actor, completed ? "Concluiu" : "Reabriu")
  if (archived !== undefined) await audit(tx, organizationId, record.id, actor, archived ? "Arquivou" : "Restaurou")
  if (visibility !== undefined && visibility !== record.visibility) await audit(tx, organizationId, record.id, actor, "Alterou a visibilidade", visibility === "INTERNAL" ? "Projeto interno." : "Projeto restrito.")
  if (Object.keys(fields).length || phaseId !== undefined) await audit(tx, organizationId, record.id, actor, "Editou")
  return { id: record.id }
}

async function updateProjectMember(
  tx: Transaction,
  scope: ProjectScope,
  actor: Actor,
  input: Extract<ProjectCommand, { action: "projectMember" }>,
  lockedMemberIds: Set<string>,
) {
  const where = { organizationId_projectId_userId: { ...scope, userId: input.userId } }
  if (!lockedMemberIds.has(input.userId)) fail("Selecione um membro ativo da empresa.", 404)
  const user = await tx.user.findUnique({ where: { id: input.userId }, select: { name: true } })
  const current = await tx.organizationProjectMember.findUnique({ where })
  if (!input.role) {
    if (!current) fail("Participante não encontrado.", 404)
    await removeOpenAssignments(tx, scope.organizationId, input.userId, scope.projectId)
    await tx.organizationProjectMember.delete({ where })
    await audit(tx, scope.organizationId, scope.projectId, actor, "Removeu participante", user?.name)
    return {}
  }
  if (input.role === "LEAD") {
    await tx.organizationProjectMember.updateMany({
      where: { ...scope, role: "LEAD", userId: { not: input.userId } },
      data: { role: "PARTICIPANT" },
    })
  }
  await tx.organizationProjectMember.upsert({ where, create: { ...scope, userId: input.userId, role: input.role }, update: { role: input.role } })
  const activity = input.role === "LEAD" ? "Definiu o líder" : current ? "Alterou o papel do participante" : "Adicionou participante"
  await audit(tx, scope.organizationId, scope.projectId, actor, activity, user?.name)
  return {}
}

async function updatePhase(tx: Transaction, scope: ProjectScope, actor: Actor, input: Extract<ProjectCommand, { action: "phase" }>) {
  const phases = await tx.organizationProjectPhase.findMany({ where: scope, orderBy: [{ position: "asc" }, { id: "asc" }] })
  const current = input.id ? phases.find((phase) => phase.id === input.id) : undefined
  if (input.id && !current) fail("Etapa não encontrada neste projeto.", 404)
  const ordered = phases.filter((phase) => phase.id !== current?.id).map((phase) => phase.id)
  let phaseId = current?.id
  let activity: string
  let label: string

  if (input.remove) {
    if (!current) fail("Informe a etapa a remover.")
    await tx.organizationRecord.updateMany({
      where: { ...scope, phaseId: current.id },
      data: { phaseId: null, version: { increment: 1 } },
    })
    await tx.organizationProjectMilestone.updateMany({ where: { ...scope, phaseId: current.id }, data: { phaseId: null } })
    await tx.organizationProjectPhase.delete({ where: { organizationId_projectId_id: { ...scope, id: current.id } } })
    activity = "Removeu etapa"
    label = current.name
  } else {
    const data = { name: input.name ?? current?.name, dueDate: input.dueDate }
    if (!data.name) fail("Informe o nome da etapa.")
    const position = Math.min(input.position ?? (current ? phases.indexOf(current) : ordered.length), ordered.length)
    const phase = current
      ? await tx.organizationProjectPhase.update({ where: { organizationId_projectId_id: { ...scope, id: current.id } }, data })
      : await tx.organizationProjectPhase.create({ data: { ...scope, name: data.name, dueDate: data.dueDate, position } })
    phaseId = phase.id
    ordered.splice(position, 0, phase.id)
    activity = current ? "Editou etapa" : "Criou etapa"
    label = phase.name
  }
  const oldPositions = new Map(phases.map((phase) => [phase.id, phase.position]))
  for (const [position, phase] of ordered.entries()) {
    if (oldPositions.get(phase) !== position) await tx.organizationProjectPhase.update({
      where: { organizationId_projectId_id: { ...scope, id: phase } }, data: { position },
    })
  }
  await audit(tx, scope.organizationId, scope.projectId, actor, activity, label)
  return { id: phaseId }
}

async function updateMilestone(tx: Transaction, scope: ProjectScope, actor: Actor, input: Extract<ProjectCommand, { action: "milestone" }>) {
  const current = input.id ? await tx.organizationProjectMilestone.findUnique({ where: { organizationId_projectId_id: { ...scope, id: input.id } } }) : null
  if (input.id && !current) fail("Marco não encontrado neste projeto.", 404)
  if (input.remove) {
    if (!current) fail("Informe o marco a remover.")
    await tx.organizationProjectMilestone.delete({ where: { organizationId_projectId_id: { ...scope, id: current.id } } })
    await audit(tx, scope.organizationId, scope.projectId, actor, "Removeu marco", current.name)
    return { id: current.id }
  }
  await ensurePhase(tx, scope, input.phaseId)
  const completedAt = input.completed === undefined ? undefined : input.completed ? current?.completedAt ?? new Date() : null
  const data = { name: input.name, dueDate: input.dueDate, phaseId: input.phaseId, completedAt }
  if (current) {
    const milestone = await tx.organizationProjectMilestone.update({ where: { organizationId_projectId_id: { ...scope, id: current.id } }, data })
    const activity = input.completed === undefined ? "Editou marco" : input.completed ? "Concluiu marco" : "Reabriu marco"
    await audit(tx, scope.organizationId, scope.projectId, actor, activity, milestone.name)
    return { id: current.id }
  }
  if (!input.name || !input.dueDate) fail("Informe o título e a data-alvo do marco.")
  const milestone = await tx.organizationProjectMilestone.create({ data: { ...scope, ...data, name: input.name, dueDate: input.dueDate } })
  await audit(tx, scope.organizationId, scope.projectId, actor, "Criou marco", milestone.name)
  return { id: milestone.id }
}

export async function runProjectCommand(slug: string, actor: Actor, input: ProjectCommand): Promise<{ id?: string }> {
  return prisma.$transaction(async (tx) => {
    const company = await lockCompanyForEdits(tx, { slug })
    if (!company) fail("Empresa não encontrada.", 404)
    const requestedUsers = [actor.id]
    if (input.action === "edit") {
      if (input.changes.assigneeId) requestedUsers.push(input.changes.assigneeId)
      if (input.changes.collaboratorIds) requestedUsers.push(...input.changes.collaboratorIds)
    }
    if (input.action === "projectMember") requestedUsers.push(input.userId)
    const members = await lockCompanyMembers(tx, company.id, requestedUsers)
    const actingMember = members.find((member) => member.userId === actor.id)
    if (!actingMember) fail("Empresa não encontrada.", 404)
    if (input.action !== "projectMember" || input.role !== null) await requireCompanyEdits(tx, company, actingMember.role)
    const lockedMemberIds = new Set(members.map((member) => member.userId))

    switch (input.action) {
      case "projectCompletion": {
        const organizationId = company.id
        const projectId = input.id
        const access = await projectAccess(tx, { organizationId, projectId }, actor, actingMember.role)
        requireManager(access)
        if (access.project.archivedAt) fail("Restaure o projeto antes de alterar sua situação.", 409)
        if (access.project.version !== input.version || Boolean(access.project.completedAt) === input.completed) conflict()
        if (input.completed) {
          const [tasks, milestones] = await Promise.all([
            tx.organizationRecord.count({ where: { organizationId, projectId, type: "TASK", archivedAt: null, deletedAt: null, completedAt: null } }),
            tx.organizationProjectMilestone.count({ where: { organizationId, projectId, completedAt: null } }),
          ])
          if ((tasks || milestones) && (input.pending?.tasks !== tasks || input.pending.milestones !== milestones)) {
            throw new CompanyError("As pendências mudaram. Confira as tarefas e os marcos antes de concluir.", 409, "PENDING_CONFIRMATION")
          }
        }
        const changed = await tx.organizationRecord.updateMany({
          where: { id: projectId, organizationId, version: input.version, deletedAt: null },
          data: { completedAt: input.completed ? new Date() : null, version: { increment: 1 } },
        })
        if (!changed.count) conflict()
        await audit(tx, organizationId, projectId, actor, input.completed ? "Concluiu o projeto" : "Reabriu o projeto")
        return { id: projectId }
      }
      case "add":
        return addRecord(tx, company.id, actor, actingMember.role, input)
      case "edit":
      case "comment":
        return changeRecord(tx, company.id, actor, actingMember.role, input, lockedMemberIds)
      case "projectMember":
      case "phase":
      case "milestone": {
        const scope = { organizationId: company.id, projectId: input.projectId }
        const access = await projectAccess(tx, scope, actor, actingMember.role)
        requireManager(access)
        if (input.action !== "projectMember" || input.role !== null) requireActiveProject(access)
        if (input.action === "projectMember") return updateProjectMember(tx, scope, actor, input, lockedMemberIds)
        if (input.action === "phase") return updatePhase(tx, scope, actor, input)
        return updateMilestone(tx, scope, actor, input)
      }
    }
  }, { timeout: 15000 })
}
