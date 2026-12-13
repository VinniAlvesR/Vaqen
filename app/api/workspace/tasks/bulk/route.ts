import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { forbidden, notFound, unauthorized, validationError } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { hasProAccess } from "@/lib/plans"
import { getUserIdFromRequest } from "@/services/auth"
import { syncPlanItemForTask } from "@/lib/daily-plan"

const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("status"), value: z.string().min(1).max(40) }),
  z.object({ type: z.literal("priority"), value: z.string().min(1).max(40) }),
  z.object({ type: z.literal("project"), value: z.string().min(1).nullable() }),
  z.object({ type: z.literal("completion"), value: z.boolean() }),
])
const bodySchema = z.object({ taskIds: z.array(z.string().min(1)).min(1).max(100), action: actionSchema })

export async function PATCH(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId)
  if (limited) return limited
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return validationError("Ação em lote inválida")
  const subscription = await prisma.subscription.findUnique({ where: { userId } })
  if (!subscription || !hasProAccess(subscription)) return forbidden("Ações em lote estão disponíveis no plano Pro")

  const ids = [...new Set(parsed.data.taskIds)]
  const owned = await prisma.task.count({ where: { id: { in: ids }, userId, deletedAt: null } })
  if (owned !== ids.length) return notFound("Uma ou mais tarefas não foram encontradas")
  const action = parsed.data.action
  if (action.type === "project" && action.value) {
    const project = await prisma.project.count({ where: { id: action.value, userId, deletedAt: null } })
    if (!project) return notFound("Projeto não encontrado")
  }

  const data = action.type === "status"
    ? { status: action.value, completedAt: action.value.includes("Conclu") ? new Date() : null }
    : action.type === "priority"
      ? { priority: action.value }
      : action.type === "project"
        ? { projectId: action.value }
        : { completedAt: action.value ? new Date() : null, status: action.value ? "Concluída" : "Pendente" }
  const result = await prisma.$transaction(async (tx) => {
    const updated = await tx.task.updateMany({ where: { id: { in: ids }, userId, deletedAt: null }, data })
    if (action.type === "completion" || action.type === "status") {
      const completedAt = "completedAt" in data ? data.completedAt ?? null : null
      for (const taskId of ids) await syncPlanItemForTask(tx, userId, taskId, completedAt)
    }
    return updated
  })
  return NextResponse.json({ success: true, updated: result.count })
}
