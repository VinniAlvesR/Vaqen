import type { Prisma } from "@/generated/prisma/client"
import { prisma } from "@/lib/prisma"
export { dateKey, localDay, scoreTask } from "@/lib/daily-plan-logic"

type PlanTx = typeof prisma | Prisma.TransactionClient

export async function syncPlanItemForTask(tx: PlanTx, userId: string, taskId: string, completedAt: Date | null) {
  const items = await tx.dailyPlanItem.findMany({ where: { taskId, dailyPlan: { userId } }, select: { id: true, dailyPlanId: true } })
  if (!items.length) return
  await tx.dailyPlanItem.updateMany({ where: { id: { in: items.map((item) => item.id) } }, data: { completedAt } })
  for (const planId of new Set(items.map((item) => item.dailyPlanId))) await refreshPlanCompletion(tx, planId)
}

export async function refreshPlanCompletion(tx: PlanTx, planId: string) {
  const core = await tx.dailyPlanItem.findMany({ where: { dailyPlanId: planId, isBonus: false }, select: { completedAt: true } })
  const completedAt = core.length > 0 && core.every((item) => item.completedAt) ? new Date() : null
  await tx.dailyPlan.update({ where: { id: planId }, data: { completedAt } })
}

export async function calculateStreak(userId: string, todayKey: string) {
  const plans = await prisma.dailyPlan.findMany({ where: { userId, completedAt: { not: null }, dateKey: { lte: todayKey } }, select: { dateKey: true }, orderBy: { dateKey: "desc" }, take: 370 })
  const completed = new Set(plans.map((plan) => plan.dateKey))
  const cursor = new Date(`${todayKey}T12:00:00.000Z`)
  if (!completed.has(todayKey)) cursor.setUTCDate(cursor.getUTCDate() - 1)
  let streak = 0
  while (true) {
    const key = cursor.toISOString().slice(0, 10)
    if (!completed.has(key)) break
    streak += 1
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  }
  return streak
}
