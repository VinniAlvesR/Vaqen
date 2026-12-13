import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { apiError, unauthorized, validationError } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"
import { workId } from "@/lib/work-id"

const input = z.object({
  kind: z.enum(["client", "project"]),
  q: z.string().trim().max(120).optional(),
  clientId: workId.optional(),
  cursor: workId.optional(),
})
const pageSize = 20

export async function GET(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "read", userId)
  if (limited) return limited
  const parsed = input.safeParse(Object.fromEntries(request.nextUrl.searchParams))
  if (!parsed.success) return validationError("Filtros inválidos.")

  const { kind, q, clientId, cursor } = parsed.data
  const options = { take: pageSize + 1, orderBy: { id: "desc" as const } }
  const where = {
    userId, deletedAt: null, archivedAt: null,
    ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}),
    ...(cursor ? { id: { lt: cursor } } : {}),
  }
  try {
    const rows = kind === "client"
      ? await prisma.client.findMany({ ...options, where, select: { id: true, name: true, company: true } })
      : await prisma.project.findMany({
        ...options,
        where: { ...where, ...(clientId ? { clientId } : {}), OR: [
          { clientId: null }, { client: { is: { userId, deletedAt: null, archivedAt: null } } },
        ] },
        select: { id: true, name: true, status: true, dueDate: true, clientId: true, client: { select: { name: true } } },
      })
    const items = rows.slice(0, pageSize)
    return NextResponse.json({
      items, nextCursor: rows.length > pageSize ? items.at(-1)?.id ?? null : null,
    }, { headers: { "Cache-Control": "private, no-store" } })
  } catch (cause) {
    return apiError(cause, "Não foi possível carregar o catálogo.")
  }
}
