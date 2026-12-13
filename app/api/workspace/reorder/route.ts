import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"
import { notFound, unauthorized, validationError } from "@/lib/api"

const inputSchema = z.object({
  entity: z.enum(["client", "project", "task"]),
  id: z.string().min(1),
  targetId: z.string().min(1).nullable(),
  parentId: z.string().min(1).nullable().optional(),
  placement: z.enum(["before", "after", "first", "last"]),
})

export async function PATCH(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId)
  if (limited) return limited
  const parsed = inputSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return validationError("Ordem inválida")
  const input = parsed.data

  const result = await prisma.$transaction(async (tx) => {
    if (input.entity === "client") {
      const item = await tx.client.findFirst({ where: { id: input.id, userId, deletedAt: null } })
      if (!item) return null
      const siblings = await tx.client.findMany({ where: { userId, deletedAt: null }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true } })
      const ordered = move(siblings.map((row) => row.id), input.id, input.targetId, input.placement)
      await Promise.all(ordered.map((id, index) => tx.client.update({ where: { id }, data: { position: (index + 1) * 1000 } })))
      return { position: (ordered.indexOf(input.id) + 1) * 1000 }
    }

    if (input.entity === "project") {
      const item = await tx.project.findFirst({ where: { id: input.id, userId, deletedAt: null } })
      if (!item) return null
      const parentId = input.parentId === undefined ? item.clientId : input.parentId
      if (parentId) {
        const parent = await tx.client.count({ where: { id: parentId, userId, deletedAt: null } })
        if (!parent) return null
      }
      const siblings = await tx.project.findMany({ where: { userId, clientId: parentId ?? null, deletedAt: null, id: { not: input.id } }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true } })
      const ordered = move([...siblings.map((row) => row.id), input.id], input.id, input.targetId, input.placement)
      await tx.project.update({ where: { id: item.id }, data: { clientId: parentId ?? null } })
      await Promise.all(ordered.map((id, index) => tx.project.update({ where: { id }, data: { position: (index + 1) * 1000 } })))
      return { position: (ordered.indexOf(input.id) + 1) * 1000, parentId }
    }

    const item = await tx.task.findFirst({ where: { id: input.id, userId, deletedAt: null } })
    if (!item) return null
    const parentId = input.parentId === undefined ? item.projectId : input.parentId
    if (parentId) {
      const parent = await tx.project.count({ where: { id: parentId, userId, deletedAt: null } })
      if (!parent) return null
    }
    const siblings = await tx.task.findMany({ where: { userId, projectId: parentId ?? null, deletedAt: null, id: { not: input.id } }, orderBy: [{ position: "asc" }, { createdAt: "asc" }], select: { id: true } })
    const ordered = move([...siblings.map((row) => row.id), input.id], input.id, input.targetId, input.placement)
    await tx.task.update({ where: { id: item.id }, data: { projectId: parentId ?? null } })
    await Promise.all(ordered.map((id, index) => tx.task.update({ where: { id }, data: { position: (index + 1) * 1000 } })))
    return { position: (ordered.indexOf(input.id) + 1) * 1000, parentId }
  })

  if (!result) return notFound("Registro ou destino não encontrado")
  return NextResponse.json({ success: true, ...result })
}

function move(ids: string[], id: string, targetId: string | null, placement: "before" | "after" | "first" | "last") {
  const ordered = ids.filter((value) => value !== id)
  if (placement === "first") return [id, ...ordered]
  if (placement === "last" || !targetId) return [...ordered, id]
  const target = ordered.indexOf(targetId)
  if (target < 0) return [...ordered, id]
  ordered.splice(placement === "after" ? target + 1 : target, 0, id)
  return ordered
}
