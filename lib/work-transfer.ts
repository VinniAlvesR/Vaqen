import { createHash } from "node:crypto"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { hasProAccess } from "@/lib/plans"
import { visibleProjects } from "@/lib/company-project-reads"
import { toCsv } from "@/lib/csv"
import type { Prisma } from "@/generated/prisma/client"
import { lockCompanyForEdits, requireCompanyEdits } from "@/lib/company-plan"
import { canManageCompany } from "@/lib/company-permissions"
import { companiesEnabled } from "@/lib/companies-mode"

const entity = z.enum(["client", "project", "task"])
type Entity = z.infer<typeof entity>
const entry = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(4000).optional(),
  email: z.union([z.email().max(254), z.literal("")]).optional(),
  phone: z.string().trim().max(40).optional(),
  company: z.string().trim().max(120).optional(),
  parent: z.string().trim().max(100).optional(),
  due: z.union([z.iso.date(), z.literal("")]).optional(),
})
export const transferQuery = z.object({ entity, company: z.string().max(100).optional(), q: z.string().max(120).optional(), parent: z.string().max(100).optional() })
export const transferInput = z.object({
  entity, company: z.string().max(100).optional(), action: z.enum(["preview", "import"]),
  key: z.uuid(), rows: z.array(z.record(z.string().max(40), z.string().max(4000))).min(1).max(100),
})
type User = { id: string; name: string }
type Tx = Prisma.TransactionClient
type Scope = Awaited<ReturnType<typeof scopeFor>>

export class TransferError extends Error {}

async function scopeFor(tx: Tx, user: User, slug?: string) {
  if (!slug) return null
  if (!companiesEnabled()) throw new TransferError("A área Empresas está temporariamente indisponível.")
  const member = await tx.organizationMember.findFirst({
    where: { userId: user.id, organization: { slug, deletedAt: null } },
    select: { organizationId: true, role: true },
  })
  if (!member) throw new TransferError("Empresa não encontrada.")
  return { ...member, userId: user.id }
}

export async function listWorkTargets(user: User, input: z.infer<typeof transferQuery>) {
  return prisma.$transaction(async (tx) => {
    const scope = await scopeFor(tx, user, input.company)
    if (input.entity === "client") return []
    const name = { contains: input.q ?? "", mode: "insensitive" as const }
    const active = { archivedAt: null, name }
    const select = { id: true, name: true }
    if (scope) {
      const organizationId = scope.organizationId
      return tx.organizationRecord.findMany({
        where: input.entity === "project" ? { organizationId, type: "CLIENT", deletedAt: null, ...active } : {
          AND: [visibleProjects(scope), { ...active, completedAt: null,
            OR: [{ parentId: null }, { parent: { is: { archivedAt: null } } }],
            ...(!canManageCompany(scope.role) ? { projectMembers: { some: { userId: user.id } } } : {}),
          }],
        }, select, orderBy: [{ name: "asc" }, { id: "asc" }], take: 30,
      })
    }
    const where = { userId: user.id, deletedAt: null, ...active }
    return input.entity === "project"
      ? tx.client.findMany({ where, select, orderBy: [{ name: "asc" }, { id: "asc" }], take: 30 })
      : tx.project.findMany({ where: { ...where, OR: [{ clientId: null }, { client: { is: { archivedAt: null, deletedAt: null } } }] }, select, orderBy: [{ name: "asc" }, { id: "asc" }], take: 30 })
  }, { isolationLevel: "RepeatableRead" })
}

const types = { client: "CLIENT", project: "PROJECT", task: "TASK" } as const

async function nextPosition(tx: Tx, userId: string, kind: Entity, parent?: string | null) {
  const options = { _max: { position: true } } as const
  const last = kind === "client"
    ? await tx.client.aggregate({ where: { userId }, ...options })
    : kind === "project"
      ? await tx.project.aggregate({ where: { userId, clientId: parent || null }, ...options })
      : await tx.task.aggregate({ where: { userId, projectId: parent || null }, ...options })
  return (last._max.position ?? 0) + 1000
}

async function lockCompanyActor(tx: Tx, scope: NonNullable<Scope>) {
  const company = await lockCompanyForEdits(tx, { id: scope.organizationId })
  if (!company) throw new TransferError("Empresa não encontrada.")
  const [member] = await tx.$queryRaw<Array<{ role: NonNullable<Scope>["role"] }>>`SELECT role FROM "OrganizationMember" WHERE "organizationId" = ${scope.organizationId} AND "userId" = ${scope.userId} FOR SHARE`
  if (!member) throw new TransferError("Você perdeu o acesso à empresa.")
  await requireCompanyEdits(tx, company, member.role)
  scope.role = member.role
}

async function parentAllowed(tx: Tx, user: User, scope: Scope, kind: Entity, id?: string, writing = false) {
  if (!id) return !scope || kind !== "task"
  if (kind === "client") return false
  if (scope && writing) {
    const organizationId = scope.organizationId
    if (kind === "task") {
      const related = await tx.organizationRecord.findFirst({ where: { id, organizationId, type: "PROJECT" }, select: { parentId: true } })
      if (related?.parentId) await tx.$queryRaw`SELECT id FROM "OrganizationRecord" WHERE "organizationId" = ${organizationId} AND id = ${related.parentId} FOR SHARE`
    }
    await tx.$queryRaw`SELECT id FROM "OrganizationRecord" WHERE "organizationId" = ${organizationId} AND id = ${id} FOR SHARE`
    if (kind === "task" && !canManageCompany(scope.role)) {
      const members = await tx.$queryRaw<Array<{ userId: string }>>`SELECT "userId" FROM "OrganizationProjectMember" WHERE "organizationId" = ${organizationId} AND "projectId" = ${id} AND "userId" = ${user.id} FOR SHARE`
      if (!members.length) return false
    }
  }
  if (scope && kind === "project") return Boolean(await tx.organizationRecord.findFirst({
    where: { id, organizationId: scope.organizationId, type: "CLIENT", archivedAt: null, deletedAt: null }, select: { id: true },
  }))
  if (scope) return Boolean(await tx.organizationRecord.findFirst({
    where: {
      AND: [visibleProjects(scope), {
        id, archivedAt: null, completedAt: null,
        AND: [
          { OR: [{ parentId: null }, { parent: { is: { archivedAt: null } } }] },
          ...(!canManageCompany(scope.role) ? [{ projectMembers: { some: { userId: user.id } } }] : []),
        ],
      }],
    }, select: { id: true },
  }))
  const owner = { id, userId: user.id, archivedAt: null, deletedAt: null }
  return kind === "project"
    ? Boolean(await tx.client.findFirst({ where: owner, select: { id: true } }))
    : Boolean(await tx.project.findFirst({ where: { ...owner, OR: [{ clientId: null }, { client: { is: { archivedAt: null, deletedAt: null } } }] }, select: { id: true } }))
}

export async function exportWork(user: User, input: z.infer<typeof transferQuery>) {
  return prisma.$transaction(async (tx) => {
    const scope = await scopeFor(tx, user, input.company)
    const kind = input.entity
    const query = input.q ? { contains: input.q, mode: "insensitive" as const } : undefined
    const rows = scope ? (await tx.organizationRecord.findMany({
      where: {
        organizationId: scope.organizationId, deletedAt: null, type: types[kind], name: query,
        ...(kind === "client" ? { id: input.parent } : { parentId: input.parent }),
        AND: kind === "client" ? undefined : kind === "project" ? [visibleProjects(scope)] : [{ project: { is: visibleProjects(scope) } }],
      },
      select: { id: true, name: true, description: true, email: true, phone: true, parentId: true, dueDate: true },
      orderBy: { id: "asc" },
    })).map((item) => ({ ID: item.id, Nome: item.name, Descrição: item.description, "E-mail": item.email, Telefone: item.phone, Vínculo: item.parentId, Prazo: item.dueDate?.toISOString().slice(0, 10) }))
      : kind === "client" ? (await tx.client.findMany({ where: { userId: user.id, deletedAt: null, name: query, id: input.parent }, select: { id: true, name: true, email: true, phone: true, company: true }, orderBy: { id: "asc" } }))
        .map((item) => ({ ID: item.id, Nome: item.name, "E-mail": item.email, Telefone: item.phone, Empresa: item.company }))
      : kind === "project" ? (await tx.project.findMany({ where: { userId: user.id, deletedAt: null, name: query, clientId: input.parent }, select: { id: true, name: true, description: true, clientId: true, dueDate: true }, orderBy: { id: "asc" } }))
        .map((item) => ({ ID: item.id, Nome: item.name, Descrição: item.description, Vínculo: item.clientId, Prazo: item.dueDate?.toISOString().slice(0, 10) }))
      : (await tx.task.findMany({ where: { userId: user.id, deletedAt: null, title: query, projectId: input.parent }, select: { id: true, title: true, description: true, projectId: true, dueDate: true }, orderBy: { id: "asc" } }))
        .map((item) => ({ ID: item.id, Nome: item.title, Descrição: item.description, Vínculo: item.projectId, Prazo: item.dueDate?.toISOString().slice(0, 10) }))
    return "\uFEFF" + (toCsv(rows) || '"ID","Nome"\r\n')
  }, { isolationLevel: "RepeatableRead" })
}

export async function importWork(user: User, input: z.infer<typeof transferInput>) {
  return prisma.$transaction(async (tx) => {
    const kind = input.entity
    const scope = await scopeFor(tx, user, input.company)
    if (scope) await lockCompanyActor(tx, scope)
    const fingerprint = createHash("sha256").update(JSON.stringify([scope?.organizationId, kind, input.rows])).digest("hex")
    if (input.action === "import") {
      const receipt = await tx.workImportReceipt.findUnique({ where: { userId_key: { userId: user.id, key: input.key } } })
      if (receipt) {
        if (receipt.fingerprint !== fingerprint) throw new TransferError("Revise o lote novamente antes de confirmar.")
        return { created: receipt.createdCount }
      }
    }
    const names = new Set<string>()
    const review = []
    const prepared: z.infer<typeof entry>[] = []
    for (const [index, row] of input.rows.entries()) {
      const parsed = entry.safeParse(row)
      if (!parsed.success || !await parentAllowed(tx, user, scope, kind, parsed.data.parent, input.action === "import")) {
        review.push({ index, error: parsed.success ? "Vínculo inválido ou sem permissão." : "Revise nome, e-mail, prazo (AAAA-MM-DD) e tamanho dos campos." })
        continue
      }
      const item = parsed.data
      const name = { equals: item.name, mode: "insensitive" as const }
      const existing = scope ? await tx.organizationRecord.findFirst({
        where: { organizationId: scope.organizationId, deletedAt: null, type: types[kind], name, parentId: item.parent || null,
          AND: kind === "client" ? undefined : kind === "project" ? [visibleProjects(scope)] : [{ project: { is: visibleProjects(scope) } }] },
        select: { id: true },
      }) : kind === "client" ? await tx.client.findFirst({ where: { userId: user.id, name, deletedAt: null }, select: { id: true } })
        : kind === "project" ? await tx.project.findFirst({ where: { userId: user.id, name, clientId: item.parent || null, deletedAt: null }, select: { id: true } })
        : await tx.task.findFirst({ where: { userId: user.id, title: name, projectId: item.parent || null, deletedAt: null }, select: { id: true } })
      const normalized = JSON.stringify([item.parent ?? "", item.name.toLowerCase()])
      review.push({ index, warning: existing || names.has(normalized) ? "Há outro registro com o mesmo nome." : undefined })
      names.add(normalized)
      prepared.push(item)
    }
    if (input.action === "preview") return { review, available: null }
    if (prepared.length !== input.rows.length) throw new TransferError("Revise as linhas inválidas antes de confirmar.")
    for (const item of prepared) {
      const dueDate = item.due ? new Date(`${item.due}T12:00:00.000Z`) : undefined
      if (scope) {
        const organizationId = scope.organizationId
        const { id } = await tx.organizationRecord.create({ data: {
          organizationId, type: types[kind], name: item.name, description: item.description,
          email: kind === "client" ? item.email || null : null, phone: kind === "client" ? item.phone || null : null,
          parentId: item.parent || null, projectId: kind === "task" ? item.parent : undefined, dueDate,
        } })
        if (kind === "project") await tx.organizationProjectMember.create({ data: { organizationId, projectId: id, userId: user.id, role: "LEAD" } })
        await tx.organizationEvent.create({ data: { organizationId, recordId: id, authorId: user.id, authorName: user.name, kind: "Importou o registro" } })
      } else {
        const position = await nextPosition(tx, user.id, kind, item.parent)
        if (kind === "client") await tx.client.create({ data: { userId: user.id, name: item.name, email: item.email || null, phone: item.phone, company: item.company, position } })
        if (kind === "project") await tx.project.create({ data: { userId: user.id, name: item.name, description: item.description, clientId: item.parent || null, dueDate, position } })
        if (kind === "task") await tx.task.create({ data: { userId: user.id, title: item.name, description: item.description, projectId: item.parent || null, dueDate, position } })
      }
    }
    await tx.workImportReceipt.create({ data: { userId: user.id, key: input.key, fingerprint, createdCount: prepared.length } })
    return { created: prepared.length }
  }, { isolationLevel: "Serializable", timeout: 45000 })
}

export const reuseInput = z.object({
  action: z.enum(["duplicate", "saveTemplate", "applyTemplate"]),
  entity: z.enum(["project", "task"]), company: z.string().max(100).optional(),
  source: z.string().min(1).max(100), name: z.string().trim().min(1).max(120),
  description: z.string().max(4000).optional(), structure: z.boolean().default(false),
  parent: z.string().max(100).optional(),
})
const blueprint = z.object({
  description: z.string().nullable(),
  phases: z.array(z.string()),
  tasks: z.array(z.object({
    name: z.string(), description: z.string().nullable(), phase: z.number().int().optional(),
    checklist: z.array(z.string()), subtasks: z.array(z.string()),
  })),
})
type Blueprint = z.infer<typeof blueprint>

export async function listWorkTemplates(user: User, company?: string) {
  return prisma.$transaction(async (tx) => {
    const scope = await scopeFor(tx, user, company)
    if (scope) return { projects: await tx.companyWorkTemplate.findMany({ where: { organizationId: scope.organizationId }, select: { id: true, name: true }, orderBy: { name: "asc" } }), checklists: [] }
    const plan = await tx.subscription.findUnique({ where: { userId: user.id } })
    if (!plan || !hasProAccess(plan)) return { projects: [], checklists: [], locked: true }
    const [projects, checklists] = await Promise.all([
      tx.projectTemplate.findMany({ where: { userId: user.id }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      tx.checklistTemplate.findMany({ where: { userId: user.id }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ])
    return { projects, checklists }
  })
}

export async function reuseWork(user: User, input: z.infer<typeof reuseInput>) {
  return prisma.$transaction(async (tx) => {
    const scope = await scopeFor(tx, user, input.company)
    if (scope) await lockCompanyActor(tx, scope)
    const kind = input.entity
    let parent = input.parent || undefined
    let content: Blueprint
    if (input.action === "applyTemplate") {
      if (scope) {
        if (kind !== "project") throw new TransferError("Selecione um modelo de projeto.")
        const template = await tx.companyWorkTemplate.findFirst({ where: { organizationId: scope.organizationId, id: input.source } })
        if (!template) throw new TransferError("Modelo não encontrado.")
        content = blueprint.parse(template.content)
      } else {
        const plan = await tx.subscription.findUnique({ where: { userId: user.id } })
        if (!plan || !hasProAccess(plan)) throw new TransferError("Os modelos pessoais são um recurso Pro.")
        if (kind === "project") {
          const template = await tx.projectTemplate.findFirst({ where: { id: input.source, userId: user.id } })
          if (!template) throw new TransferError("Modelo não encontrado.")
          content = { description: template.description, phases: [], tasks: template.taskTitles.map((name) => ({ name, description: null, checklist: template.checklistItems, subtasks: [] })) }
        } else {
          const template = await tx.checklistTemplate.findFirst({ where: { id: input.source, userId: user.id } })
          if (!template) throw new TransferError("Modelo não encontrado.")
          content = { description: null, phases: [], tasks: [{ name: input.name, description: null, checklist: template.items, subtasks: [] }] }
        }
      }
    } else if (scope) {
      const organizationId = scope.organizationId
      const projectFilter = visibleProjects(scope)
      const source = await tx.organizationRecord.findFirst({ where: {
        id: input.source, organizationId, deletedAt: null, type: types[kind],
        AND: kind === "project" ? [projectFilter] : [{ project: { is: projectFilter } }],
      } })
      if (!source) throw new TransferError("Registro não encontrado.")
      if (input.action === "saveTemplate") {
        if (kind !== "project") throw new TransferError("Selecione um projeto para salvar como modelo.")
        if (!canManageCompany(scope.role) && !(await tx.organizationProjectMember.findFirst({ where: { organizationId, projectId: source.id, userId: user.id, role: "LEAD" } }))) throw new TransferError("Só líderes e administradores podem publicar modelos.")
      } else parent ??= source.parentId ?? undefined
      const phases = kind === "project" ? await tx.organizationProjectPhase.findMany({ where: { organizationId, projectId: source.id }, orderBy: [{ position: "asc" }, { id: "asc" }], take: 101 }) : []
      const tasks = kind === "task" ? [source] : input.structure || input.action === "saveTemplate" ? await tx.organizationRecord.findMany({
        where: { organizationId, projectId: source.id, type: "TASK", archivedAt: null, deletedAt: null }, orderBy: { id: "asc" }, take: 101,
      }) : []
      if (phases.length > 100 || tasks.length > 100) throw new TransferError("O projeto supera o limite de 100 tarefas ou etapas para cópia.")
      const children = input.structure || input.action === "saveTemplate" ? await tx.organizationRecord.findMany({
        where: { organizationId, parentId: { in: tasks.map(({ id }) => id) }, type: { in: ["CHECKLIST", "SUBTASK"] }, archivedAt: null, deletedAt: null },
        orderBy: { id: "asc" }, take: 1001,
      }) : []
      if (children.length > 1000) throw new TransferError("O projeto supera o limite de 1.000 itens de execução para cópia.")
      content = { description: source.description, phases: phases.map(({ name }) => name), tasks: tasks.map((task) => ({
        name: task.name, description: task.description, phase: phases.findIndex(({ id }) => id === task.phaseId),
        checklist: children.filter((child) => child.parentId === task.id && child.type === "CHECKLIST").map(({ name }) => name),
        subtasks: children.filter((child) => child.parentId === task.id && child.type === "SUBTASK").map(({ name }) => name),
      })) }
      if (input.action === "saveTemplate") {
        const result = await tx.companyWorkTemplate.create({ data: { organizationId, name: input.name, content } })
        return { id: result.id }
      }
    } else {
      if (input.action === "saveTemplate") throw new TransferError("Gerencie seus modelos pessoais pelo Kit Pro.")
      const owned = { userId: user.id, deletedAt: null }
      const source = kind === "project" ? await tx.project.findFirst({ where: { ...owned, id: input.source } }) : await tx.task.findFirst({ where: { ...owned, id: input.source } })
      if (!source) throw new TransferError("Registro não encontrado.")
      parent ??= ("clientId" in source ? source.clientId : source.projectId) ?? undefined
      const tasks = await tx.task.findMany({
        where: { ...owned, ...(kind === "task" ? { id: source.id } : { projectId: input.structure ? source.id : "" }) },
        include: { checklist: { orderBy: { position: "asc" }, take: input.structure ? 1001 : 0 }, subtasks: { orderBy: { position: "asc" }, take: input.structure ? 1001 : 0 } },
        orderBy: [{ position: "asc" }, { id: "asc" }], take: 101,
      })
      content = { description: source.description, phases: [], tasks: tasks.map((task) => ({
        name: task.title, description: task.description, checklist: task.checklist?.map(({ text }) => text) ?? [], subtasks: task.subtasks?.map(({ title }) => title) ?? [],
      })) }
    }
    if (content.tasks.length > 100 || content.tasks.reduce((total, task) => total + task.checklist.length + task.subtasks.length, 0) > 1000) throw new TransferError("O conteúdo excede o limite de cópia.")
    if (!await parentAllowed(tx, user, scope, kind, parent, true)) throw new TransferError("O vínculo está indisponível ou você não pode criar nele.")
    const description = input.description ?? content.description
    let resultId = ""
    if (scope) {
      const organizationId = scope.organizationId
      const phases: string[] = []
      let projectId = kind === "task" ? parent! : ""
      if (kind === "project") {
        const result = await tx.organizationRecord.create({ data: { organizationId, type: "PROJECT", name: input.name, description, parentId: parent, visibility: "RESTRICTED" } })
        projectId = resultId = result.id
        await tx.organizationProjectMember.create({ data: { organizationId, projectId, userId: user.id, role: "LEAD" } })
        await tx.organizationEvent.create({ data: { organizationId, recordId: projectId, authorId: user.id, authorName: user.name, kind: "Criou projeto por reaproveitamento" } })
        for (const [position, name] of content.phases.entries()) phases.push((await tx.organizationProjectPhase.create({ data: { organizationId, projectId, position, name } })).id)
      }
      for (const task of content.tasks) {
        const item = await tx.organizationRecord.create({ data: {
          organizationId, type: "TASK", projectId, parentId: projectId,
          name: kind === "task" ? input.name : task.name, description: kind === "task" ? description : task.description,
          phaseId: task.phase === undefined ? undefined : phases[task.phase],
        } })
        if (kind === "task") resultId = item.id
        const children = [...task.checklist.map((name) => ({ name, type: "CHECKLIST" as const })), ...task.subtasks.map((name) => ({ name, type: "SUBTASK" as const }))]
        if (children.length) await tx.organizationRecord.createMany({ data: children.map((child) => ({ ...child, organizationId, projectId, parentId: item.id })) })
        await tx.organizationEvent.create({ data: { organizationId, recordId: item.id, authorId: user.id, authorName: user.name, kind: "Criou tarefa por reaproveitamento" } })
      }
    } else {
      let projectId = kind === "task" ? parent : undefined
      if (kind === "project") {
        const project = await tx.project.create({ data: { userId: user.id, name: input.name, description, clientId: parent, position: await nextPosition(tx, user.id, "project", parent) } })
        projectId = resultId = project.id
      }
      for (const task of content.tasks) {
        const item = await tx.task.create({ data: { userId: user.id, projectId, title: kind === "task" ? input.name : task.name, description: kind === "task" ? description : task.description, position: await nextPosition(tx, user.id, "task", projectId) } })
        if (kind === "task") resultId = item.id
        if (task.checklist.length) await tx.checklistItem.createMany({ data: task.checklist.map((text, position) => ({ taskId: item.id, text, position })) })
        if (task.subtasks.length) await tx.subtask.createMany({ data: task.subtasks.map((title, position) => ({ taskId: item.id, title, position })) })
      }
    }
    return { id: resultId }
  }, { isolationLevel: "Serializable", timeout: 45000 })
}
