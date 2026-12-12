import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getUserIdFromRequest } from "@/services/auth"
import { unauthorized, apiError } from "@/lib/api"
import { hasProAccess } from "@/lib/plans"
import { enforceRateLimit } from "@/lib/rate-limit"
import { calculateStreak, dateKey, localDay, scoreTask } from "@/lib/daily-plan"

export async function GET(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "read", userId)
  if (limited) return limited

  try {
    const requestedProject = request.nextUrl.searchParams.get("starterProject")
    const starterProject = requestedProject && /^st_[a-f0-9]{32}$/.test(requestedProject) ? requestedProject : null
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, preferences: { select: { timezone: true } }, subscription: true },
    })
    const timezone = user?.preferences?.timezone ?? "America/Sao_Paulo"
    const todayKey = dateKey(new Date(), timezone)
    const { start: todayStart, end: tomorrowStart } = localDay(todayKey, timezone)
    const nextWeek = new Date(tomorrowStart); nextWeek.setUTCDate(nextWeek.getUTCDate() + 7)
    const staleLimit = new Date(); staleLimit.setUTCDate(staleLimit.getUTCDate() - 7)

    const [tasks, projects, plan, previousPlan, streak] = await Promise.all([
      prisma.task.findMany({
        where: { userId, deletedAt: null, completedAt: null, NOT: { status: { contains: "Conclu" } } },
        include: { project: { select: { name: true, archivedAt: true, deletedAt: true, client: { select: { name: true, archivedAt: true, deletedAt: true } } } } },
        orderBy: [{ dueDate: "asc" }, { updatedAt: "desc" }],
      }),
      prisma.project.findMany({
        where: { userId, deletedAt: null, archivedAt: null, completedAt: null, dueDate: { gte: todayStart, lt: nextWeek } },
        select: { id: true, name: true, dueDate: true, client: { select: { name: true } } },
        orderBy: { dueDate: "asc" },
      }),
      prisma.dailyPlan.findUnique({
        where: { userId_dateKey: { userId, dateKey: todayKey } },
        include: { items: { include: { task: { include: { project: { select: { name: true, client: { select: { name: true } } } } } } }, orderBy: { position: "asc" } } },
      }),
      prisma.dailyPlan.findFirst({
        where: { userId, dateKey: { lt: todayKey } },
        include: { items: { where: { isBonus: false, completedAt: null }, select: { taskId: true } } },
        orderBy: { dateKey: "desc" },
      }),
      calculateStreak(userId, todayKey),
    ])

    const previousIds = previousPlan?.items.map((item) => item.taskId).filter((id): id is string => Boolean(id)) ?? []
    const rolloverIds = new Set(previousIds)
    const normalized = tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate,
      updatedAt: task.updatedAt,
      projectName: task.project?.name ?? null,
      clientName: task.project?.client?.name ?? null,
      fromStarter: Boolean(starterProject && task.projectId === starterProject && task.project
        && !task.project.deletedAt && !task.project.archivedAt && !task.project.client?.archivedAt && !task.project.client?.deletedAt),
    }))
    const suggestions = normalized
      .map((task) => ({ ...task, score: scoreTask(task, todayStart, rolloverIds.has(task.id)), rollover: rolloverIds.has(task.id) }))
      .sort((a, b) => Number(b.fromStarter) - Number(a.fromStarter) || b.score - a.score)
      .slice(0, 6)

    const attention = normalized
      .map((task) => {
        const reasons: string[] = []
        if (task.dueDate && task.dueDate < todayStart) reasons.push("Atrasada")
        if (task.priority === "Urgente") reasons.push("Urgente")
        if (task.updatedAt < staleLimit) reasons.push("Sem atualização")
        return { ...task, reasons, score: scoreTask(task, todayStart) }
      })
      .filter((task) => task.reasons.length)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)

    const agenda = [
      ...normalized.filter((task) => task.dueDate && task.dueDate >= todayStart && task.dueDate < tomorrowStart).map((task) => ({ id: task.id, type: "task" as const, title: task.title, date: task.dueDate, href: `/work?entity=task&id=${task.id}`, context: task.projectName })),
      ...projects.map((project) => ({ id: project.id, type: "project" as const, title: project.name, date: project.dueDate, href: `/work?entity=project&id=${project.id}`, context: project.client?.name ?? null })),
    ].sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0))

    const planView = plan ? {
      id: plan.id,
      completedAt: plan.completedAt,
      coreCompleted: plan.items.filter((item) => !item.isBonus && item.completedAt).length,
      coreTotal: plan.items.filter((item) => !item.isBonus).length,
      items: plan.items.map((item) => ({
        id: item.id,
        taskId: item.taskId,
        taskTitle: item.task?.title ?? item.taskTitle,
        position: item.position,
        isBonus: item.isBonus,
        completedAt: item.completedAt,
        status: item.task?.status ?? null,
        priority: item.task?.priority ?? null,
        dueDate: item.task?.dueDate ?? null,
        projectName: item.task?.project?.name ?? null,
        clientName: item.task?.project?.client?.name ?? null,
        unavailable: !item.task || Boolean(item.task.deletedAt),
      })),
    } : null
    const proAccess = user?.subscription ? hasProAccess(user.subscription) : false

    return NextResponse.json({
      user: { name: user?.name ?? "", dateKey: todayKey, timezone },
      plan: planView,
      suggestions,
      attention,
      agenda,
      streak,
      pro: { access: proAccess, recommendedTaskId: proAccess ? suggestions[0]?.id ?? null : null, recommendationReason: proAccess && suggestions[0] ? recommendationReason(suggestions[0], todayStart) : null },
    })
  } catch (cause) {
    return apiError(cause, "Não foi possível carregar a página Hoje")
  }
}

function recommendationReason(task: { rollover: boolean; dueDate: Date | null; priority: string }, todayStart: Date) {
  if (task.rollover) return "Pendente do plano anterior"
  if (task.dueDate && task.dueDate < todayStart) return "Prazo vencido"
  if (task.priority === "Urgente") return "Prioridade urgente"
  return "Próxima entrega relevante"
}
