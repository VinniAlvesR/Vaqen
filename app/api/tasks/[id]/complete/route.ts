import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getUserIdFromRequest } from "@/services/auth"
import { logActivity } from "@/services/activity"
import { unauthorized } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { syncPlanItemForTask } from "@/lib/daily-plan"
import { z } from "zod"

const completionInput = z.object({ completed: z.boolean() })

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId)
  if (limited) return limited
  const id = (await params).id
  const parsed = completionInput.safeParse(await request.json())
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Estado inválido" } }, { status: 400 })
  const { completed } = parsed.data
  const task = await prisma.task.findFirst({ where: { id, userId, deletedAt: null } })
  if (!task) return NextResponse.json({ error: "Tarefa não encontrada" }, { status: 404 })
  const completedAt = completed ? new Date() : null
  await prisma.$transaction(async (tx) => {
    await tx.task.update({ where: { id }, data: { completedAt, status: completed ? "Concluída" : "Pendente" } })
    await syncPlanItemForTask(tx, userId, id, completedAt)
  })
  await logActivity(userId, "task", id, completed ? "completed" : "reopened", `Tarefa ${task.title} ${completed ? "concluída" : "reaberta"}`)
  return NextResponse.json({ success: true, completedAt })
}
