import { z } from "zod"
import type { Prisma } from "@/generated/prisma/client"
import { canManageCompany } from "@/lib/company-permissions"

type CompanyRole = "OWNER" | "ADMIN" | "MEMBER"
export type ReadScope = { organizationId: string; userId: string; role: CompanyRole }
type Transaction = Prisma.TransactionClient
const pageSize = 30

export const companyReadQuery = z.object({
  tab: z.enum(["overview", "tasks", "team", "history"]).default("overview"),
  q: z.string().trim().max(120).default(""),
  cursor: z.string().min(1).max(100).optional(),
  parentId: z.string().min(1).max(100).optional(),
  phaseId: z.string().min(1).max(100).optional(),
  person: z.string().min(1).max(100).optional(),
  status: z.enum(["open", "completed", "overdue"]).optional(),
  dueFrom: z.iso.date().optional(),
  dueTo: z.iso.date().optional(),
  lifecycle: z.enum(["active", "completed", "archived", "all"]).optional(),
  shortcut: z.enum(["mine", "unassigned", "overdue", "today", "undated"]).optional(),
  archived: z.enum(["true", "false"]).optional(),
  bucket: z.enum(["overdue", "today", "future", "undated"]).default("today"),
}).refine((query) => !query.dueFrom || !query.dueTo || query.dueFrom <= query.dueTo)

type Query = z.infer<typeof companyReadQuery>

function page<T>(rows: T[], key: (row: T) => string) {
  const items = rows.slice(0, pageSize)
  return { items, nextCursor: rows.length > pageSize ? key(items[items.length - 1]) : null }
}

export function visibleProjects(scope: ReadScope): Prisma.OrganizationRecordWhereInput {
  return {
    organizationId: scope.organizationId,
    type: "PROJECT", deletedAt: null,
    NOT: { parent: { is: { deletedAt: { not: null } } } },
    ...(!canManageCompany(scope.role) ? {
      OR: [
        { visibility: "INTERNAL" },
        { projectMembers: { some: { userId: scope.userId } } },
      ],
    } : {}),
  }
}

function visibleRecords(scope: ReadScope): Prisma.OrganizationRecordWhereInput {
  const projects = visibleProjects(scope)
  return {
    organizationId: scope.organizationId,
    deletedAt: null,
    NOT: { parent: { is: { deletedAt: { not: null } } } },
    OR: [
      { type: "CLIENT" },
      projects,
      { project: { is: projects } },
    ],
  }
}

const withCollaborators = { collaborators: { select: { userId: true } } } as const

function serializeRecord<T extends { collaborators: Array<{ userId: string }> }>(record: T) {
  const { collaborators, ...fields } = record
  return { ...fields, collaboratorIds: collaborators.map(({ userId }) => userId) }
}

async function projectPermissions(tx: Transaction, scope: ReadScope, projectId: string) {
  if (canManageCompany(scope.role)) return { canManage: true, canEdit: true }
  const member = await tx.organizationProjectMember.findUnique({
    where: { organizationId_projectId_userId: { organizationId: scope.organizationId, projectId, userId: scope.userId } },
    select: { role: true },
  })
  return { canManage: member?.role === "LEAD", canEdit: Boolean(member) }
}

export async function readCompanyDirectory(tx: Transaction, scope: ReadScope, query: Query, view: "work" | "clients" | "projects" = "work") {
  if (query.parentId) {
    const client = await tx.organizationRecord.findFirst({
      where: { organizationId: scope.organizationId, id: query.parentId, type: "CLIENT", deletedAt: null },
      select: { id: true },
    })
    if (!client) return null
  }
  const projects = visibleProjects(scope)
  const candidates: Prisma.OrganizationRecordWhereInput[] = query.parentId
    ? [{ ...projects, parentId: query.parentId }]
    : view === "clients" ? [{ type: "CLIENT" }]
    : view === "projects" ? [projects]
    : [
        { type: "CLIENT" },
        { ...projects, ...(!query.q ? { parentId: null } : {}) },
      ]
  const lifecycle = query.lifecycle ?? (query.archived === "true" ? "all" : "active")
  for (const item of candidates) {
    if (lifecycle === "all") continue
    if (item.type === "CLIENT") {
      if (lifecycle === "completed" || lifecycle === "archived") {
        const matching = { ...projects, ...(lifecycle === "completed" ? { completedAt: { not: null }, archivedAt: null } : { archivedAt: { not: null } }) }
        if (lifecycle === "archived") item.OR = [{ archivedAt: { not: null } }, { children: { some: matching } }]
        else { item.archivedAt = null; item.children = { some: matching } }
      } else item.archivedAt = null
    } else if (lifecycle === "archived") {
      item.AND = [{ OR: [{ archivedAt: { not: null } }, { parent: { is: { archivedAt: { not: null } } } }] }]
    } else {
      item.archivedAt = null
      item.completedAt = lifecycle === "completed" ? { not: null } : null
      item.AND = [{ OR: [{ parentId: null }, { parent: { is: { archivedAt: null } } }] }]
    }
  }
  const result = page(await tx.organizationRecord.findMany({
    where: {
      organizationId: scope.organizationId,
      deletedAt: null, OR: candidates,
      ...(query.q ? { name: { contains: query.q, mode: "insensitive" } } : {}),
      ...(query.cursor ? { id: { gt: query.cursor } } : {}),
    },
    orderBy: { id: "asc" },
    take: pageSize + 1,
  }), (item) => item.id)
  const ids = result.items.filter(item => item.type === "PROJECT").map(item => item.id)
  const manager = canManageCompany(scope.role)
  const [progress, memberships] = await Promise.all([
    ids.length ? tx.organizationRecord.groupBy({
      by: ["projectId"], where: { organizationId: scope.organizationId, projectId: { in: ids }, type: "TASK", deletedAt: null, archivedAt: null },
      _count: { _all: true, completedAt: true },
    }) : [],
    !manager && ids.length ? tx.organizationProjectMember.findMany({
      where: { organizationId: scope.organizationId, projectId: { in: ids }, userId: scope.userId, role: "LEAD" },
      select: { projectId: true },
    }) : [],
  ])
  const counts = new Map(progress.map(row => [row.projectId, { total: row._count._all, completed: row._count.completedAt }]))
  const led = new Set(memberships.map(row => row.projectId))
  return { records: result.items.map(item => ({ ...item, canManage: manager || led.has(item.id),
    progress: item.type === "PROJECT" ? counts.get(item.id) ?? { total: 0, completed: 0 } : undefined })), nextCursor: result.nextCursor }
}

export async function readCompanyPeople(tx: Transaction, scope: ReadScope, query: Query) {
  const result = page(await tx.organizationMember.findMany({
    where: {
      organizationId: scope.organizationId,
      ...(query.cursor ? { userId: { gt: query.cursor } } : {}),
      ...(query.q ? { user: { name: { contains: query.q, mode: "insensitive" } } } : {}),
    },
    select: { userId: true, role: true, user: { select: { name: true } } },
    orderBy: { userId: "asc" },
    take: pageSize + 1,
  }), (item) => item.userId)
  return { members: result.items, nextCursor: result.nextCursor }
}

export async function readCompanyRecord(tx: Transaction, scope: ReadScope, id: string, query: Query) {
  const record = await tx.organizationRecord.findFirst({
    where: { AND: [visibleRecords(scope), { id }] },
    include: withCollaborators,
  })
  if (!record) return null
  const permissions = record.type === "CLIENT"
    ? { canManage: canManageCompany(scope.role), canEdit: true }
    : await projectPermissions(tx, scope, record.projectId ?? record.id)
  if (record.type === "CLIENT") {
    const directory = await readCompanyDirectory(tx, scope, { ...query, parentId: id }, "projects")
    return { ...permissions, record: serializeRecord(record), children: directory?.records ?? [], nextCursor: directory?.nextCursor ?? null }
  }
  const result = page(await tx.organizationRecord.findMany({
    where: {
      AND: [
        visibleRecords(scope),
        {
          parentId: id,
          ...(query.archived !== "true" ? { archivedAt: null } : {}),
          ...(query.cursor ? { id: { gt: query.cursor } } : {}),
        },
      ],
    },
    include: withCollaborators,
    orderBy: { id: "asc" },
    take: pageSize + 1,
  }), (item) => item.id)
  const project = record.projectId && await tx.organizationRecord.findFirst({
    where: { id: record.projectId, organizationId: scope.organizationId }, select: { completedAt: true, archivedAt: true },
  })
  const locked = Boolean(project && (project.completedAt || project.archivedAt))
  return { ...permissions, canEdit: permissions.canEdit && !locked, record: serializeRecord(record),
    children: result.items.map(serializeRecord), nextCursor: result.nextCursor }
}

async function readEvents(tx: Transaction, organizationId: string, record: Prisma.OrganizationEventWhereInput, cursor?: string) {
  const cursorEvent = cursor ? await tx.organizationEvent.findFirst({
    where: { ...record, organizationId, id: cursor },
    select: { id: true, createdAt: true },
  }) : null
  if (cursor && !cursorEvent) return { events: [], nextCursor: null }
  const result = page(await tx.organizationEvent.findMany({
    where: {
      ...record,
      organizationId,
      ...(cursorEvent ? { OR: [
        { createdAt: { lt: cursorEvent.createdAt } },
        { createdAt: cursorEvent.createdAt, id: { lt: cursorEvent.id } },
      ] } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: pageSize + 1,
  }), (item) => item.id)
  return { events: result.items, nextCursor: result.nextCursor }
}

export async function readCompanyHistory(tx: Transaction, scope: ReadScope, id: string, query: Query) {
  const record = await tx.organizationRecord.findFirst({
    where: { AND: [visibleRecords(scope), { id }] },
    select: { id: true },
  })
  return record ? readEvents(tx, scope.organizationId, { recordId: id }, query.cursor) : null
}

function taskFilters(scope: ReadScope, projectId: string, query: Query): Prisma.OrganizationRecordWhereInput {
  const person = query.shortcut === "mine" || query.person === "me" ? scope.userId : query.shortcut === "unassigned" ? "unassigned" : query.person
  const end = query.dueTo ? new Date(query.dueTo) : null
  if (end) end.setUTCDate(end.getUTCDate() + 1)
  return {
    organizationId: scope.organizationId,
    projectId,
    type: "TASK", deletedAt: null,
    ...(query.lifecycle === "archived" ? { archivedAt: { not: null } } : query.lifecycle === "all" || query.archived === "true" ? {} : { archivedAt: null }),
    ...(query.q ? { name: { contains: query.q, mode: "insensitive" } } : {}),
    ...(query.cursor ? { id: { gt: query.cursor } } : {}),
    ...(query.phaseId ? { phaseId: query.phaseId === "unassigned" ? null : query.phaseId } : {}),
    ...(person === "unassigned" ? { assigneeId: null } : person ? {
      OR: [{ assigneeId: person }, { collaborators: { some: { userId: person } } }],
    } : {}),
    ...(query.status ? { completedAt: query.status === "completed" ? { not: null } : null } : {}),
    ...(query.shortcut ? { completedAt: null } : {}),
    dueDate: query.shortcut === "undated" ? null : {
      ...(query.shortcut === "today" ? { gte: startOfBusinessDate(), lt: new Date(startOfBusinessDate().getTime() + 86400000) } : {}),
      ...(query.status === "overdue" || query.shortcut === "overdue" ? { lt: startOfBusinessDate() } : {}),
      ...(query.dueFrom ? { gte: new Date(query.dueFrom) } : {}),
      ...(end ? { lte: new Date(end.getTime() - 1) } : {}),
    },
  }
}

// Enterprise deadlines represent calendar dates, serialized as UTC dates by the UI.
function startOfBusinessDate() {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date())
  const date = Object.fromEntries(day.map(({ type, value }) => [type, value]))
  return new Date(`${date.year}-${date.month}-${date.day}T00:00:00Z`)
}

function activeCompanyProjects(scope: ReadScope): Prisma.OrganizationRecordWhereInput {
  return {
    ...visibleProjects(scope),
    archivedAt: null, completedAt: null,
    AND: [{ OR: [{ parentId: null }, { parent: { is: { archivedAt: null } } }] }],
  }
}

export async function readCompanyOverview(tx: Transaction, scope: ReadScope) {
  // Resolve access once, instead of repeating a correlated membership and
  // ancestor query for every task in every aggregate.
  const projects = await tx.organizationRecord.findMany({ where: activeCompanyProjects(scope), select: { id: true } })
  if (!projects.length) return { activeProjects: 0, overdue: 0, unassigned: 0, milestones: [] }
  const projectId = { in: projects.map(item => item.id) }
  const tasks: Prisma.OrganizationRecordWhereInput = {
    organizationId: scope.organizationId, type: "TASK", deletedAt: null, archivedAt: null, completedAt: null,
    projectId,
  }
  const [overdue, unassigned, milestones] = await Promise.all([
    tx.organizationRecord.count({ where: { ...tasks, dueDate: { lt: startOfBusinessDate() } } }),
    tx.organizationRecord.count({ where: { ...tasks, assigneeId: null } }),
    tx.organizationProjectMilestone.findMany({
      where: { organizationId: scope.organizationId, completedAt: null, projectId },
      select: { id: true, name: true, dueDate: true, project: { select: { id: true, name: true } } },
      orderBy: [{ dueDate: "asc" }, { id: "asc" }], take: 8,
    }),
  ])
  return { activeProjects: projects.length, overdue, unassigned, milestones }
}

export async function readCompanyQueue(tx: Transaction, scope: ReadScope, query: Query) {
  const today = startOfBusinessDate()
  const tomorrow = new Date(today.getTime() + 86400000)
  const deadlines = { overdue: { lt: today }, today: { gte: today, lt: tomorrow }, future: { gte: tomorrow }, undated: null }
  const result = page(await tx.organizationRecord.findMany({
    where: {
      organizationId: scope.organizationId, type: "TASK", deletedAt: null, archivedAt: null,
      completedAt: query.status === "completed" ? { not: null } : null,
      project: { is: activeCompanyProjects(scope) },
      OR: [{ assigneeId: scope.userId }, { collaborators: { some: { userId: scope.userId } } }],
      dueDate: deadlines[query.bucket],
      ...(query.q ? { name: { contains: query.q, mode: "insensitive" } } : {}),
      ...(query.cursor ? { id: { gt: query.cursor } } : {}),
    },
    select: { id: true, name: true, dueDate: true, version: true, completedAt: true, assigneeId: true,
      project: { select: { id: true, name: true, projectMembers: { where: { userId: scope.userId }, select: { role: true } } } } },
    orderBy: { id: "asc" }, take: pageSize + 1,
  }), (item) => item.id)
  return {
    items: result.items.map(({ assigneeId, project, ...item }) => ({
      ...item, project: project ? { id: project.id, name: project.name } : null,
      canEdit: canManageCompany(scope.role) || Boolean(project?.projectMembers.length),
      canManage: canManageCompany(scope.role) || project?.projectMembers[0]?.role === "LEAD",
      responsibility: assigneeId === scope.userId ? "ASSIGNEE" : "COLLABORATOR",
    })),
    nextCursor: result.nextCursor,
  }
}

async function projectSummary(tx: Transaction, organizationId: string, projectId: string) {
  const where = { organizationId, projectId, type: "TASK", deletedAt: null, archivedAt: null } as const
  const [totals, completed, overdue, unassigned] = await Promise.all([
    tx.organizationRecord.groupBy({ by: ["phaseId"], where, _count: { _all: true } }),
    tx.organizationRecord.groupBy({ by: ["phaseId"], where: { ...where, completedAt: { not: null } }, _count: { _all: true } }),
    tx.organizationRecord.count({ where: { ...where, completedAt: null, dueDate: { lt: startOfBusinessDate() } } }),
    tx.organizationRecord.count({ where: { ...where, completedAt: null, assigneeId: null } }),
  ])
  const counts = new Map(completed.map((row) => [row.phaseId, row._count._all]))
  const byPhase = totals.map((row) => ({ phaseId: row.phaseId, total: row._count._all, completed: counts.get(row.phaseId) ?? 0 }))
  return {
    total: byPhase.reduce((total, row) => total + row.total, 0),
    completed: byPhase.reduce((total, row) => total + row.completed, 0),
    overdue, unassigned, byPhase,
  }
}

export async function readCompanyProject(tx: Transaction, scope: ReadScope, projectId: string, query: Query) {
  const project = await tx.organizationRecord.findFirst({
    where: { ...visibleProjects(scope), id: projectId },
  })
  if (!project) return null
  const organizationId = scope.organizationId
  const teamScope = { organizationId, projectId }
  const showTeamSummary = query.tab === "overview" || query.tab === "team"
  const [permissions, phases, milestones, totalMembers, leader] = await Promise.all([
    projectPermissions(tx, scope, projectId),
    query.tab === "overview" || query.tab === "tasks"
      ? tx.organizationProjectPhase.findMany({ where: { organizationId, projectId }, orderBy: [{ position: "asc" }, { id: "asc" }] }) : [],
    query.tab === "overview"
      ? tx.organizationProjectMilestone.findMany({ where: { organizationId, projectId }, orderBy: [{ dueDate: "asc" }, { id: "asc" }] }) : [],
    showTeamSummary ? tx.organizationProjectMember.count({ where: teamScope }) : undefined,
    showTeamSummary ? tx.organizationProjectMember.findFirst({
      where: { ...teamScope, role: "LEAD" },
      select: { userId: true, member: { select: { user: { select: { name: true } } } } },
    }) : null,
  ])
  const lead = leader ? { userId: leader.userId, name: leader.member.user.name } : null
  const common = { project, ...permissions, canEdit: permissions.canEdit && !project.completedAt && !project.archivedAt, phases, milestones, totalMembers, lead, members: [], records: [], events: [], nextCursor: null }
  if (query.tab === "overview") return { ...common, summary: await projectSummary(tx, organizationId, projectId) }
  if (query.tab === "history") {
    return { ...common, ...await readEvents(tx, organizationId, { record: { AND: [visibleRecords(scope), { OR: [{ id: projectId }, { projectId }] }] } }, query.cursor) }
  }
  if (query.tab === "team") {
    const result = page(await tx.organizationProjectMember.findMany({
      where: {
        organizationId, projectId,
        ...(query.cursor ? { userId: { gt: query.cursor } } : {}),
        ...(query.q ? { member: { user: { name: { contains: query.q, mode: "insensitive" } } } } : {}),
      },
      select: { userId: true, role: true, member: { select: { user: { select: { name: true } } } } },
      orderBy: { userId: "asc" },
      take: pageSize + 1,
    }), (item) => item.userId)
    return { ...common, members: result.items.map(({ member, ...item }) => ({ ...item, user: member.user })), nextCursor: result.nextCursor }
  }
  const result = page(await tx.organizationRecord.findMany({
    where: taskFilters(scope, projectId, query),
    include: withCollaborators,
    orderBy: { id: "asc" },
    take: pageSize + 1,
  }), (item) => item.id)
  return { ...common, records: result.items.map(serializeRecord), nextCursor: result.nextCursor }
}
