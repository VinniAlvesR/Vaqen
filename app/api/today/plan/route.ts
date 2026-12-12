import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { apiError, unauthorized, validationError } from "@/lib/api"
import { dateKey, refreshPlanCompletion } from "@/lib/daily-plan"
import { prisma } from "@/lib/prisma"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"
import { workId } from "@/lib/work-id"

const inputSchema = z.object({ taskIds: z.array(workId).min(1).max(3) }).refine((value) => new Set(value.taskIds).size === value.taskIds.length, "Tarefas duplicadas")

export async function PUT(request: NextRequest) { return savePlan(request) }
export async function PATCH(request: NextRequest) { return savePlan(request) }

async function savePlan(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId)
  if (limited) return limited

  try {
    const { taskIds } = inputSchema.parse(await request.json())
    const preference = await prisma.userPreference.findUnique({ where: { userId }, select: { timezone: true } })
    const todayKey = dateKey(new Date(), preference?.timezone ?? "America/Sao_Paulo")
    await prisma.$transaction(async (tx) => {
      const plan = await tx.dailyPlan.upsert({ where: { userId_dateKey: { userId, dateKey: todayKey } }, create: { userId, dateKey: todayKey }, update: {} })
      const current = await tx.dailyPlanItem.findMany({ where: { dailyPlanId: plan.id, isBonus: false }, orderBy: { position: "asc" } })
      const completed = current.filter((item) => item.completedAt)
      if (completed.some((item) => !item.taskId || !taskIds.includes(item.taskId))) throw new CompletedCommitmentError()
      const retained = new Set(completed.map((item) => item.taskId))
      const pending = taskIds.filter((id) => !retained.has(id))
      const tasks = await tx.task.findMany({ where: { id: { in: pending }, userId, deletedAt: null, completedAt: null, NOT: { status: { contains: "Conclu" } } }, select: { id: true, title: true } })
      if (tasks.length !== pending.length) throw new UnavailableTaskError()
      const taskById = new Map(tasks.map((task) => [task.id, task]))

      for (let index = 0; index < current.length; index += 1) await tx.dailyPlanItem.update({ where: { id: current[index].id }, data: { position: 100 + index } })
      await tx.dailyPlanItem.deleteMany({ where: { dailyPlanId: plan.id, isBonus: false, completedAt: null } })
      for (let position = 0; position < taskIds.length; position += 1) {
        const taskId = taskIds[position]
        const existing = completed.find((item) => item.taskId === taskId)
        if (existing) await tx.dailyPlanItem.update({ where: { id: existing.id }, data: { position } })
        else await tx.dailyPlanItem.create({ data: { dailyPlanId: plan.id, taskId, taskTitle: taskById.get(taskId)!.title, position } })
      }
      await refreshPlanCompletion(tx, plan.id)
    }, { isolationLevel: "Serializable" })
    return NextResponse.json({ success: true })
  } catch (cause) {
    if (cause instanceof CompletedCommitmentError) return validationError("Compromissos concluídos não podem ser removidos")
    if (cause instanceof UnavailableTaskError) return validationError("Uma ou mais tarefas não estão disponíveis")
    if (typeof cause === "object" && cause && "code" in cause && cause.code === "P2034") {
      return NextResponse.json({ error: { code: "PLAN_CHANGED", message: "O plano mudou em outro dispositivo. Atualize e tente novamente." } }, { status: 409 })
    }
    return apiError(cause, "Não foi possível salvar o plano diário")
  }
}

class CompletedCommitmentError extends Error {}
class UnavailableTaskError extends Error {}
