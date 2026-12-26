import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { apiError, notFound, unauthorized, validationError } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"
import { workId } from "@/lib/work-id"

const common = { id: workId, expectedUpdatedAt: z.iso.datetime() }
const workFields = { description: z.string().max(5000), dueDate: z.iso.date().nullable().transform((value) => value ? new Date(`${value}T12:00:00.000Z`) : null) }
const schema = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("task"), title: z.string().trim().min(1).max(240), projectId: workId.nullable(), ...workFields }).strict(),
  z.object({ ...common, kind: z.literal("project"), name: z.string().trim().min(1).max(200), clientId: workId.nullable(), ...workFields }).strict(),
  z.object({ ...common, kind: z.literal("client"), name: z.string().trim().min(1).max(160), email: z.union([z.email().max(254), z.literal("")]), company: z.string().trim().max(160), phone: z.string().trim().max(40) }).strict(),
])

const conflict = () => NextResponse.json({ error: { code: "RECORD_CHANGED", message: "O registro foi atualizado em outro dispositivo. Revise a versão atual." } }, { status: 409 })

export async function PATCH(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId)
  if (limited) return limited
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return validationError("Confira os dados do registro.")
  const input = parsed.data
  const owner = { id: input.id, userId, deletedAt: null }
  const unchanged = { ...owner, updatedAt: new Date(input.expectedUpdatedAt) }
  try {
    const result = await prisma.$transaction(async (tx) => {
      let count = 0
      if (input.kind === "client") {
        if (!await tx.client.findFirst({ where: owner, select: { id: true } })) return "missing"
        count = (await tx.client.updateMany({ where: unchanged, data: {
          name: input.name, email: input.email || null, company: input.company || null, phone: input.phone || null,
        } })).count
      } else if (input.kind === "project") {
        const current = await tx.project.findFirst({ where: owner, select: { clientId: true } })
        if (!current) return "missing"
        const moved = current.clientId !== input.clientId
        if (moved && input.clientId && !await tx.client.findFirst({ where: { id: input.clientId, userId, deletedAt: null, archivedAt: null }, select: { id: true } })) return "relation"
        const last = moved ? await tx.project.aggregate({ where: { userId, clientId: input.clientId }, _max: { position: true } }) : null
        count = (await tx.project.updateMany({ where: unchanged, data: {
          name: input.name, description: input.description, dueDate: input.dueDate, clientId: input.clientId,
          ...(last ? { position: (last._max.position ?? 0) + 1000 } : {}),
        } })).count
      } else {
        const current = await tx.task.findFirst({ where: owner, select: { projectId: true } })
        if (!current) return "missing"
        const moved = current.projectId !== input.projectId
        if (moved && input.projectId && !await tx.project.findFirst({ where: { id: input.projectId, userId, deletedAt: null, archivedAt: null, OR: [
          { clientId: null }, { client: { is: { userId, deletedAt: null, archivedAt: null } } },
        ] }, select: { id: true } })) return "relation"
        const last = moved ? await tx.task.aggregate({ where: { userId, projectId: input.projectId }, _max: { position: true } }) : null
        count = (await tx.task.updateMany({ where: unchanged, data: {
          title: input.title, description: input.description, dueDate: input.dueDate, projectId: input.projectId,
          ...(last ? { position: (last._max.position ?? 0) + 1000 } : {}),
        } })).count
      }
      if (count !== 1) return "conflict"
      await tx.activityLog.create({ data: { userId, entity: input.kind, entityId: input.id, action: "updated" } })
      return "ok"
    }, { isolationLevel: "Serializable" })
    if (result === "missing") return notFound("Registro não encontrado.")
    if (result === "relation") return validationError("O vínculo selecionado não está disponível.")
    if (result === "conflict") return conflict()
    return NextResponse.json({ id: input.id })
  } catch (cause) {
    if (typeof cause === "object" && cause && "code" in cause && cause.code === "P2034") return conflict()
    return apiError(cause, "Não foi possível atualizar o registro.")
  }
}
