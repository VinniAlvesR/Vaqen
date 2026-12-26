import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { Prisma } from "@/generated/prisma/client"
import { prisma } from "@/lib/prisma"
import { forbidden, notFound, unauthorized, validationError } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { hasProAccess } from "@/lib/plans"
import { getUserIdFromRequest } from "@/services/auth"

const updateSchema = z.object({ name: z.string().trim().min(1).max(60).optional(), mode: z.enum(["list", "board"]).optional(), filters: z.record(z.string(), z.unknown()).optional(), position: z.number().int().min(0).optional(), isDefault: z.boolean().optional() })
async function pro(userId: string) { const subscription = await prisma.subscription.findUnique({ where: { userId } }); return Boolean(subscription && hasProAccess(subscription)) }

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserIdFromRequest(request); if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId); if (limited) return limited
  if (!(await pro(userId))) return forbidden("Visualizações salvas estão disponíveis no plano Pro")
  const parsed = updateSchema.safeParse(await request.json().catch(() => null)); if (!parsed.success) return validationError("Visualização inválida")
  const id = (await params).id
  const exists = await prisma.workspaceView.count({ where: { id, userId } }); if (!exists) return notFound("Visualização não encontrada")
  const view = await prisma.$transaction(async (tx) => {
    if (parsed.data.isDefault) await tx.workspaceView.updateMany({ where: { userId, isDefault: true, id: { not: id } }, data: { isDefault: false } })
    return tx.workspaceView.update({ where: { id }, data: { ...parsed.data, filters: parsed.data.filters as Prisma.InputJsonValue | undefined } })
  })
  return NextResponse.json(view)
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserIdFromRequest(request); if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId); if (limited) return limited
  if (!(await pro(userId))) return forbidden("Visualizações salvas estão disponíveis no plano Pro")
  const result = await prisma.workspaceView.deleteMany({ where: { id: (await params).id, userId } })
  if (!result.count) return notFound("Visualização não encontrada")
  return NextResponse.json({ success: true })
}
