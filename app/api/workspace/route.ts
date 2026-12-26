import { NextRequest, NextResponse } from "next/server"
import { projectVisibility, taskVisibility } from "@/lib/workspace-visibility"
import { Prisma } from "@/generated/prisma/client"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { unauthorized, validationError } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { requireUser } from "@/services/auth"
import { exportWork, importWork, listWorkTargets, listWorkTemplates, reuseInput, reuseWork, TransferError, transferInput, transferQuery } from "@/lib/work-transfer"
import { hasProAccess } from "@/lib/plans"
import { CompanyPlanError } from "@/lib/company-plan"
import { companiesDisabledResponse, companiesEnabled } from "@/lib/companies-mode"
import { getUserIdFromRequest } from "@/services/auth"

const querySchema = z.object({
  q: z.string().trim().max(120).optional(),
  clientId: z.string().min(1).optional(),
  projectId: z.string().min(1).optional(),
  status: z.string().max(40).optional(),
  priority: z.string().max(40).optional(),
  due: z.enum(["overdue", "today", "no-date", "recent"]).optional(),
  lifecycle: z.enum(["active", "completed", "archived", "all"]).default("active"),
  groupBy: z.enum(["project", "client", "none"]).default("project"),
  sort: z.enum(["custom", "dueDate", "priority", "createdAt", "updatedAt"]).default("custom"),
  viewId: z.string().min(1).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
})

function dayBounds() {
  const now = new Date()
  const dateKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
  return { start: new Date(`${dateKey}T00:00:00-03:00`), end: new Date(`${dateKey}T23:59:59.999-03:00`) }
}

export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.has("company") && !companiesEnabled()) {
    return await requireUser(request) ? companiesDisabledResponse() : unauthorized()
  }
  if (request.nextUrl.searchParams.get("transfer") === "targets") {
    const user = await requireUser(request)
    if (!user) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 })
    const input = transferQuery.safeParse(Object.fromEntries(request.nextUrl.searchParams))
    if (!input.success) return NextResponse.json({ error: "Busca inválida." }, { status: 400 })
    try {
      return NextResponse.json(await listWorkTargets(user, input.data), { headers: { "Cache-Control": "private, no-store" } })
    } catch {
      return NextResponse.json({ error: "Não foi possível buscar vínculos neste espaço." }, { status: 403 })
    }
  }
  if (request.nextUrl.searchParams.get("transfer") === "templates") {
    const user = await requireUser(request)
    if (!user) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 })
    const company = request.nextUrl.searchParams.get("company") ?? undefined
    try {
      return NextResponse.json(await listWorkTemplates(user, company), { headers: { "Cache-Control": "private, no-store" } })
    } catch {
      return NextResponse.json({ error: "Não foi possível carregar os modelos." }, { status: 403 })
    }
  }
  if (request.nextUrl.searchParams.get("transfer") === "export") {
    const headers = { "Cache-Control": "private, no-store" }
    const user = await requireUser(request)
    if (!user) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401, headers })
    const limited = await enforceRateLimit(request, "export", user.id)
    if (limited) return limited
    const input = transferQuery.safeParse(Object.fromEntries(request.nextUrl.searchParams))
    if (!input.success) return NextResponse.json({ error: "Confira os filtros." }, { status: 400, headers })
    try {
      const csv = await exportWork(user, input.data)
      return new NextResponse(csv, { headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="vaqen-${input.data.entity}.csv"`,
        ...headers,
      } })
    } catch {
      return NextResponse.json({ error: "Não foi possível exportar este espaço." }, { status: 403, headers })
    }
  }
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "read-heavy", userId)
  if (limited) return limited

  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return validationError("Filtros inválidos")
  const input = parsed.data
  const { start, end } = dayBounds()
  const projectScope = projectVisibility(userId, input.lifecycle)
  const where: Prisma.TaskWhereInput = {
    userId, deletedAt: null,
    AND: [taskVisibility(userId, input.lifecycle, input.clientId)],
    ...(input.projectId ? { projectId: input.projectId } : {}),
    ...(input.status ? { status: input.status } : input.due === "recent" ? { completedAt: { not: null, gte: new Date(Date.now() - 14 * 86400000) } } : { completedAt: null }),
    ...(input.priority ? { priority: input.priority } : {}),
    ...(input.due === "overdue" ? { dueDate: { lt: start }, completedAt: null } : {}),
    ...(input.due === "today" ? { dueDate: { gte: start, lte: end }, completedAt: null } : {}),
    ...(input.due === "no-date" ? { dueDate: null, completedAt: null } : {}),
    ...(input.q ? { OR: [
      { title: { contains: input.q, mode: "insensitive" } },
      { project: { is: { name: { contains: input.q, mode: "insensitive" } } } },
      { project: { is: { client: { is: { name: { contains: input.q, mode: "insensitive" } } } } } },
    ] } : {}),
  }

  const orderBy: Prisma.TaskOrderByWithRelationInput[] = input.sort === "custom"
    ? [{ position: "asc" }, { id: "asc" }]
    : input.sort === "priority"
    ? [{ priority: "desc" }, { id: "asc" }]
    : [{ [input.sort]: input.sort === "createdAt" || input.sort === "updatedAt" ? "desc" : "asc" }, { id: "asc" }]

  const [subscription, clients, projects, taskRows, activeClients, activeProjects, openTasks, overdueTasks] = await Promise.all([
    prisma.subscription.findUnique({ where: { userId } }),
    prisma.client.findMany({
      where: { userId, deletedAt: null, ...(input.lifecycle === "active" ? { archivedAt: null } : {}) },
      select: { id: true, name: true, archivedAt: true, position: true },
      orderBy: [{ position: "asc" }, { name: "asc" }, { id: "asc" }],
    }),
    prisma.project.findMany({
      where: projectScope,
      select: { id: true, clientId: true, name: true, archivedAt: true, completedAt: true, position: true,
        _count: { select: { tasks: { where: { userId, deletedAt: null, completedAt: null } } } } },
      orderBy: [{ position: "asc" }, { name: "asc" }, { id: "asc" }],
    }),
    prisma.task.findMany({
      where, take: input.limit + 1,
      ...(input.cursor ? { cursor: { id: input.cursor }, skip: 1 } : {}),
      orderBy,
      include: { project: { select: { id: true, name: true, client: { select: { id: true, name: true } } } } },
    }),
    prisma.client.count({ where: { userId, deletedAt: null, archivedAt: null } }),
    prisma.project.count({ where: projectVisibility(userId, "active") }),
    prisma.task.count({ where: { userId, deletedAt: null, completedAt: null, AND: [taskVisibility(userId, "active")] } }),
    prisma.task.count({ where: { userId, deletedAt: null, completedAt: null, AND: [taskVisibility(userId, "active")], dueDate: { lt: start } } }),
  ])

  const hasMore = taskRows.length > input.limit
  const visibleTasks = hasMore ? taskRows.slice(0, input.limit) : taskRows
  const byClient = new Map<string | null, typeof projects>()
  for (const project of projects) {
    const group = byClient.get(project.clientId) ?? []
    group.push(project)
    byClient.set(project.clientId, group)
  }
  const serialize = (project: typeof projects[number]) => ({
    id: project.id, name: project.name, position: project.position,
    archivedAt: project.archivedAt?.toISOString() ?? null, completedAt: project.completedAt?.toISOString() ?? null,
    openTasks: project._count.tasks,
  })
  const tree = clients.flatMap((client) => {
    const items = byClient.get(client.id) ?? []
    if (!items.length && (input.lifecycle === "completed" || (input.lifecycle === "archived" && !client.archivedAt))) return []
    return [{ ...client, archivedAt: client.archivedAt?.toISOString() ?? null,
      openTasks: items.reduce((sum, item) => sum + item._count.tasks, 0), projects: items.map(serialize) }]
  })

  return NextResponse.json({
    access: { pro: Boolean(subscription && hasProAccess(subscription)) },
    tree,
    unassignedProjects: (byClient.get(null) ?? []).map(serialize),
    tasks: visibleTasks.map((task) => ({
      id: task.id, title: task.title, description: task.description, status: task.status, priority: task.priority,
      dueDate: task.dueDate?.toISOString() ?? null, completedAt: task.completedAt?.toISOString() ?? null,
      createdAt: task.createdAt.toISOString(), updatedAt: task.updatedAt.toISOString(), position: task.position, projectId: task.projectId,
      projectName: task.project?.name ?? null, clientId: task.project?.client?.id ?? null, clientName: task.project?.client?.name ?? null,
    })),
    pageInfo: { hasMore, nextCursor: hasMore ? visibleTasks.at(-1)?.id ?? null : null },
    counts: { activeClients, activeProjects, openTasks, overdueTasks },
  })
}
export async function POST(request: NextRequest) {
  const user = await requireUser(request)
  if (!user) return NextResponse.json({ error: "Entre na sua conta." }, { status: 401 })
  const limited = await enforceRateLimit(request, "read-heavy", user.id)
  if (limited) return limited
  const raw = await request.text()
  if (Buffer.byteLength(raw) > 1048576) return NextResponse.json({ error: "O lote deve ter até 1 MB." }, { status: 413 })
  let body: unknown
  try { body = JSON.parse(raw) } catch { return NextResponse.json({ error: "Lote inválido." }, { status: 400 }) }
  // Only the top-level company selects a workspace. CSV rows can have a company field.
  if (!companiesEnabled() && (request.nextUrl.searchParams.has("company") ||
      (body && typeof body === "object" && "company" in body))) return companiesDisabledResponse()
  const input = transferInput.safeParse(body)
  const reuse = reuseInput.safeParse(body)
  if (!input.success && !reuse.success) return NextResponse.json({ error: "Confira os dados informados." }, { status: 400 })
  try {
    const result = reuse.success ? await reuseWork(user, reuse.data) : await importWork(user, input.data!)
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    if (error instanceof CompanyPlanError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    const message = error instanceof TransferError
      ? error.message
      : reuse.success ? "Não foi possível reaproveitar este registro. Tente novamente."
        : "Não foi possível importar. Revise as permissões ou tente o mesmo lote novamente."
    return NextResponse.json({ error: message }, { status: 409 })
  }
}
