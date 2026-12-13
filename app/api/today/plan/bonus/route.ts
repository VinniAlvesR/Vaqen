import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { apiError, unauthorized, validationError } from "@/lib/api"
import { dateKey } from "@/lib/daily-plan"
import { prisma } from "@/lib/prisma"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"

import { workId } from "@/lib/work-id"

const inputSchema = z.object({ taskId: workId })

export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId)
  if (limited) return limited
  try {
    const { taskId } = inputSchema.parse(await request.json())
    const preference = await prisma.userPreference.findUnique({ where: { userId }, select: { timezone: true } })
    const todayKey = dateKey(new Date(), preference?.timezone ?? "America/Sao_Paulo")
    const [plan, task] = await Promise.all([
      prisma.dailyPlan.findUnique({ where: { userId_dateKey: { userId, dateKey: todayKey } }, include: { items: { select: { taskId: true, position: true } } } }),
      prisma.task.findFirst({ where: { id: taskId, userId, deletedAt: null, completedAt: null, NOT: { status: { contains: "Conclu" } } }, select: { id: true, title: true } }),
    ])
    if (!plan?.completedAt) return validationError("Conclua primeiro os compromissos principais")
    if (!task) return validationError("Tarefa indisponível")
    if (plan.items.some((item) => item.taskId === taskId)) return validationError("Esta tarefa já está no plano")
    const position = Math.max(-1, ...plan.items.map((item) => item.position)) + 1
    await prisma.dailyPlanItem.create({ data: { dailyPlanId: plan.id, taskId, taskTitle: task.title, position, isBonus: true } })
    return NextResponse.json({ success: true }, { status: 201 })
  } catch (cause) {
    return apiError(cause, "Não foi possível adicionar a tarefa extra")
  }
}
