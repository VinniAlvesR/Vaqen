import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { unauthorized, validationError } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getTrashDaysRemaining, getTrashExpirationDate, purgeExpiredTrash, TRASH_RETENTION_DAYS } from "@/lib/trash-retention"
import { getUserIdFromRequest } from "@/services/auth"

const querySchema = z.object({
  q: z.string().trim().max(120).default(""),
  entity: z.enum(["all", "client", "project", "task"]).default("all"),
  sort: z.enum(["expires-asc", "deleted-desc", "name-asc"]).default("expires-asc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
})

export async function GET(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "read-heavy", userId)
  if (limited) return limited

  const parsed = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return validationError("Filtros da lixeira inválidos.")
  await purgeExpiredTrash(userId)

  const [clients, projects, tasks] = await Promise.all([
    prisma.client.findMany({
      where: { userId, deletedAt: { not: null } },
      select: { id: true, name: true, deletedAt: true, _count: { select: { projects: true } }, projects: { select: { _count: { select: { tasks: true } } } } },
    }),
    prisma.project.findMany({
      where: { userId, deletedAt: { not: null } },
      select: { id: true, name: true, deletedAt: true, client: { select: { id: true, name: true, deletedAt: true } }, _count: { select: { tasks: true } } },
    }),
    prisma.task.findMany({
      where: { userId, deletedAt: { not: null } },
      select: { id: true, title: true, deletedAt: true, project: { select: { id: true, name: true, deletedAt: true, client: { select: { id: true, name: true, deletedAt: true } } } } },
    }),
  ])

  const allItems = [
    ...clients.map((item) => createItem({
      id: item.id, name: item.name, type: "client", deletedAt: item.deletedAt!, parentName: null, restoreImpact: [],
      deleteImpact: { projects: item._count.projects, tasks: item.projects.reduce((total, project) => total + project._count.tasks, 0) },
    })),
    ...projects.map((item) => createItem({
      id: item.id, name: item.name, type: "project", deletedAt: item.deletedAt!, parentName: item.client?.name ?? null,
      restoreImpact: item.client?.deletedAt ? [{ id: item.client.id, type: "client" as const, name: item.client.name }] : [],
      deleteImpact: { projects: 0, tasks: item._count.tasks },
    })),
    ...tasks.map((item) => {
      const restoreImpact = [] as Array<{ id: string; type: "client" | "project"; name: string }>
      if (item.project?.deletedAt) restoreImpact.push({ id: item.project.id, type: "project", name: item.project.name })
      if (item.project?.client?.deletedAt) restoreImpact.push({ id: item.project.client.id, type: "client", name: item.project.client.name })
      return createItem({ id: item.id, name: item.title, type: "task", deletedAt: item.deletedAt!, parentName: item.project?.name ?? null, restoreImpact, deleteImpact: { projects: 0, tasks: 0 } })
    }),
  ]

  const query = normalize(parsed.data.q)
  const matchingSearch = query ? allItems.filter((item) => normalize(`${item.name} ${item.parentName ?? ""}`).includes(query)) : allItems
  const counts = {
    total: matchingSearch.length,
    clients: matchingSearch.filter((item) => item.type === "client").length,
    projects: matchingSearch.filter((item) => item.type === "project").length,
    tasks: matchingSearch.filter((item) => item.type === "task").length,
    expiringSoon: matchingSearch.filter((item) => item.daysRemaining <= 7).length,
  }
  const filtered = matchingSearch.filter((item) => parsed.data.entity === "all" || item.type === parsed.data.entity)
  filtered.sort((a, b) => {
    if (parsed.data.sort === "name-asc") return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" })
    if (parsed.data.sort === "deleted-desc") return Date.parse(b.deletedAt) - Date.parse(a.deletedAt)
    return Date.parse(a.expiresAt) - Date.parse(b.expiresAt)
  })
  const offset = (parsed.data.page - 1) * parsed.data.limit

  return NextResponse.json({
    items: filtered.slice(offset, offset + parsed.data.limit), counts,
    hasMore: filtered.length > offset + parsed.data.limit, page: parsed.data.page,
    retentionDays: TRASH_RETENTION_DAYS,
  })
}

type CreateItemInput = {
  id: string
  name: string
  type: "client" | "project" | "task"
  deletedAt: Date
  parentName: string | null
  restoreImpact: Array<{ id: string; type: "client" | "project"; name: string }>
  deleteImpact: { projects: number; tasks: number }
}

function createItem(input: CreateItemInput) {
  return { ...input, deletedAt: input.deletedAt.toISOString(), expiresAt: getTrashExpirationDate(input.deletedAt).toISOString(), daysRemaining: getTrashDaysRemaining(input.deletedAt) }
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR")
}
