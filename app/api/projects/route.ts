import { NextRequest, NextResponse } from "next/server"
import { projectVisibility } from "@/lib/workspace-visibility"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { apiError, unauthorized } from "@/lib/api"
import { getUserIdFromRequest } from "@/services/auth"
import { logActivity } from "@/services/activity"
import { enforceRateLimit } from "@/lib/rate-limit"

const optionalDate = z.string().optional().nullable().transform((value) => value ? new Date(`${value}T12:00:00.000Z`) : null)

const projectInput = z.object({
  name: z.string().trim().min(1).max(200),
  clientId: z.string().cuid().optional().nullable(),
  status: z.string().min(1).max(40).default("Planejamento"),
  priority: z.string().min(1).max(40).default("Média"),
  startDate: optionalDate,
  dueDate: optionalDate,
  description: z.string().trim().max(5000).optional().default(""),
  projectValueCents: z.number().int().min(0).max(999999999).optional().nullable(),
  commercialStatus: z.string().trim().max(80).optional().nullable(),
  internalNotes: z.string().trim().max(5000).optional().nullable(),
})

export async function GET(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const search = request.nextUrl.searchParams.get("q")?.trim()
  const lifecycle = request.nextUrl.searchParams.get("lifecycle") ?? "active"
  const showDeleted = request.nextUrl.searchParams.get("showDeleted") === "true"

  const projects = await prisma.project.findMany({
    where: {
      userId,
      AND: [showDeleted ? {} : projectVisibility(userId, lifecycle)],
      ...(showDeleted && lifecycle === "active" ? { archivedAt: null, completedAt: null } : {}),
      ...(showDeleted && lifecycle === "completed" ? { archivedAt: null, completedAt: { not: null } } : {}),
      ...(showDeleted && lifecycle === "archived" ? { archivedAt: { not: null } } : {}),
      ...(search ? { OR: [
        { name: { contains: search, mode: "insensitive" } },
        { description: { contains: search, mode: "insensitive" } },
        { client: { name: { contains: search, mode: "insensitive" } } },
      ] } : {}),
    },
    include: { client: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
  })
  return NextResponse.json(projects.map(({ client, ...project }) => ({ ...project, clientName: client?.name ?? null })))
}

export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId)
  if (limited) return limited
  try {
    const input = projectInput.parse(await request.json())
    const project = await prisma.$transaction(async (tx) => {
      if (input.clientId) {
        const owner = await tx.client.count({ where: { id: input.clientId, userId, deletedAt: null } })
        if (!owner) throw new InvalidRelationError("INVALID_CLIENT", "Cliente inválido")
      }
      const last = await tx.project.aggregate({ where: { userId, clientId: input.clientId ?? null }, _max: { position: true } })
      const created = await tx.project.create({ data: { ...input, userId, position: (last._max.position ?? 0) + 1000 } })
      return created
    })
    await logActivity(userId, "project", project.id, "created", `Projeto ${project.name} criado`)
    return NextResponse.json(project, { status: 201 })
  } catch (cause) {
    if (cause instanceof z.ZodError) return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Dados do projeto inválidos" } }, { status: 400 })
    if (cause instanceof InvalidRelationError) return NextResponse.json({ error: { code: cause.code, message: cause.message } }, { status: 404 })
    return handleProjectError(cause, "Não foi possível criar o projeto")
  }
}

export async function PUT(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const body = await request.json()
  const input = projectInput.safeParse(body)
  if (!input.success || typeof body.id !== "string") return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Dados do projeto inválidos" } }, { status: 400 })
  if (input.data.clientId) {
    const owner = await prisma.client.count({ where: { id: input.data.clientId, userId, deletedAt: null } })
    if (!owner) return NextResponse.json({ error: { code: "INVALID_CLIENT", message: "Cliente inválido" } }, { status: 404 })
  }
  const current = await prisma.project.findFirst({ where: { id: body.id, userId, deletedAt: null } })
  if (!current) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Projeto não encontrado" } }, { status: 404 })
  try {
    const moved = current.clientId !== input.data.clientId
    const last = moved ? await prisma.project.aggregate({ where: { userId, clientId: input.data.clientId ?? null }, _max: { position: true } }) : null
    const project = await prisma.project.update({ where: { id: current.id }, data: { ...input.data, ...(last ? { position: (last._max.position ?? 0) + 1000 } : {}) } })
    await logActivity(userId, "project", project.id, "updated", `Projeto ${project.name} atualizado`)
    if (current.status !== project.status) await logActivity(userId, "project", project.id, "status_updated", `Status alterado para ${project.status}`)
    if (current.dueDate?.getTime() !== project.dueDate?.getTime()) await logActivity(userId, "project", project.id, "deadline_updated", "Prazo do projeto alterado")
    return NextResponse.json(project)
  } catch (cause) {
    return handleProjectError(cause, "Não foi possível atualizar o projeto")
  }
}

export async function DELETE(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const { id } = await request.json()
  if (typeof id !== "string") return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "ID inválido" } }, { status: 400 })
  const updated = await prisma.project.updateMany({ where: { id, userId, deletedAt: null }, data: { deletedAt: new Date() } })
  if (!updated.count) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Projeto não encontrado" } }, { status: 404 })
  await logActivity(userId, "project", id, "deleted", "Projeto movido para a lixeira")
  return NextResponse.json({ success: true })
}

function handleProjectError(cause: unknown, fallback: string) {
  if (isMissingMigrationError(cause)) {
    return NextResponse.json({ error: { code: "MIGRATION_REQUIRED", message: "O banco ainda não recebeu as migrations da versão oficial. Aplique as migrations pendentes e reinicie o servidor local." } }, { status: 503 })
  }
  return apiError(cause, fallback)
}

function isMissingMigrationError(cause: unknown) {
  return typeof cause === "object" && cause !== null && "code" in cause && ["P2021", "P2022"].includes(String((cause as { code?: unknown }).code))
}

class InvalidRelationError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
  }
}
