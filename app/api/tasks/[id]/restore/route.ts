import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getUserIdFromRequest } from "@/services/auth"
import { logActivity } from "@/services/activity"
import { apiError, unauthorized } from "@/lib/api"
import { purgeExpiredTrash } from "@/lib/trash-retention"
import { enforceRateLimit } from "@/lib/rate-limit"
import { permanentlyDeleteTrashItems, restoreTrashItems } from "@/lib/trash"

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId)
  if (limited) return limited
  const id = (await params).id
  await purgeExpiredTrash(userId)
  try {
    const task = await prisma.task.findFirst({ where: { id, userId, deletedAt: { not: null } } })
    if (!task) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Tarefa não encontrada na lixeira" } }, { status: 404 })
    const result = await restoreTrashItems(userId, [{ id, type: "task" }])
    await logActivity(userId, "task", id, "restored", `Tarefa "${task.title}" restaurada da lixeira`)
    return NextResponse.json({ success: true, restoredAt: new Date(), ...result })
  } catch (cause) {
    return apiError(cause, "Não foi possível restaurar a tarefa")
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId)
  if (limited) return limited
  const id = (await params).id
  await purgeExpiredTrash(userId)
  const task = await prisma.task.findFirst({ where: { id, userId, deletedAt: { not: null } } })
  if (!task) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Tarefa não encontrada na lixeira" } }, { status: 404 })
  await permanentlyDeleteTrashItems(userId, [{ id, type: "task" }])
  await logActivity(userId, "task", id, "permanent_delete", `Tarefa "${task.title}" excluída permanentemente`)
  return NextResponse.json({ success: true })
}
