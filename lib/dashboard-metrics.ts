import { prisma } from "@/lib/prisma"
import { normalizePaymentStatus } from "@/lib/finance"
import type { DashboardCalendarEvent, DashboardResponse } from "@/types/dashboard"

const TIMEZONE = "America/Sao_Paulo"

type PaymentRow = {
  id: string
  projectId: string
  description: string
  amountCents: number
  dueDate: Date
  paidAt: Date | null
  status: string
}

export async function getDashboardMetrics(userId: string, monthKey = currentMonthKey(), options: { proAccess: boolean }): Promise<DashboardResponse> {
  const period = monthPeriod(monthKey)
  const previous = previousMonthPeriod(period.start)
  const today = startOfToday(new Date())
  const queryStart = options.proAccess ? previous.start : period.start

  const [tasks, projects, finance] = await Promise.all([
    prisma.task.findMany({
      where: {
        userId,
        deletedAt: null,
        OR: [
          { createdAt: { gte: queryStart, lt: period.end } },
          { completedAt: { gte: queryStart, lt: period.end } },
          { dueDate: { gte: period.start, lt: period.end } },
          { completedAt: null, status: { contains: "Conclu" }, updatedAt: { gte: queryStart, lt: period.end } },
        ],
      },
      select: { id: true, title: true, status: true, dueDate: true, completedAt: true, createdAt: true, updatedAt: true },
    }),
    prisma.project.findMany({
      where: { userId, deletedAt: null, dueDate: { gte: period.start, lt: period.end } },
      select: { id: true, name: true, dueDate: true, completedAt: true, archivedAt: true },
    }),
    options.proAccess ? loadFinance(userId, previous.start, period.end) : Promise.resolve({ available: false, rows: [] }),
  ])

  const currentCompleted = tasks.filter((task) => inPeriod(completedDate(task), period))
  const previousCompleted = tasks.filter((task) => inPeriod(completedDate(task), previous))
  const currentCreated = tasks.filter((task) => inPeriod(task.createdAt, period))

  const currentOnTime = onTimeRate(currentCompleted)
  const previousOnTime = onTimeRate(previousCompleted)
  const currentReceived = sum(finance.rows.filter((item) => inPeriod(item.paidAt, period)), "amountCents")
  const previousReceived = sum(finance.rows.filter((item) => inPeriod(item.paidAt, previous)), "amountCents")
  const currentReceivableRows = finance.rows.filter((item) => inPeriod(item.dueDate, period) && ["PENDING", "OVERDUE"].includes(displayPaymentStatus(item)))
  const previousReceivableRows = finance.rows.filter((item) => inPeriod(item.dueDate, previous) && ["PENDING", "OVERDUE"].includes(displayPaymentStatus(item)))
  const overdueCents = sum(currentReceivableRows.filter((item) => displayPaymentStatus(item) === "OVERDUE" || item.dueDate < today), "amountCents")

  const taskEvents: DashboardCalendarEvent[] = tasks
    .filter((task) => inPeriod(task.dueDate, period))
    .map((task) => ({ id: `task-${task.id}`, date: dateKey(task.dueDate!), type: "task", title: task.title, status: taskStatus(task, today), href: `/work?entity=task&id=${task.id}` }))
  const projectEvents: DashboardCalendarEvent[] = projects.map((project) => ({
    id: `project-${project.id}`,
    date: dateKey(project.dueDate!),
    type: "project",
    title: project.name,
    status: project.completedAt ? "completed" : project.dueDate! < today ? "overdue" : "pending",
    href: `/work?entity=project&id=${project.id}`,
  }))
  const paymentEvents: DashboardCalendarEvent[] = options.proAccess ? finance.rows
    .filter((item) => inPeriod(item.dueDate, period) && displayPaymentStatus(item) !== "CANCELED")
    .map((item) => ({ id: `payment-${item.id}`, date: dateKey(item.dueDate), type: "payment" as const, title: item.description, status: displayPaymentStatus(item).toLowerCase(), href: "/finance" })) : []

  const dueTasks = tasks.filter((task) => inPeriod(task.dueDate, period))
  const deadlineHealth = [
    { label: "No prazo", value: dueTasks.filter((task) => isCompleted(task) && completedDate(task)! <= task.dueDate!).length },
    { label: "Próximas", value: dueTasks.filter((task) => !isCompleted(task) && task.dueDate! >= today).length },
    { label: "Atrasadas", value: dueTasks.filter((task) => !isCompleted(task) && task.dueDate! < today).length },
  ]

  const weeks = weekBuckets(period)
  const deliveryFlow = weeks.map((week) => ({
    label: week.label,
    created: currentCreated.filter((task) => inRange(task.createdAt, week.start, week.end)).length,
    completed: currentCompleted.filter((task) => inRange(completedDate(task)!, week.start, week.end)).length,
  }))
  const financeFlow = options.proAccess ? weeks.map((week) => {
    const receivedCents = sum(finance.rows.filter((item) => item.paidAt && inRange(item.paidAt, week.start, week.end)), "amountCents")
    const due = finance.rows.filter((item) => inRange(item.dueDate, week.start, week.end))
    return {
      label: week.label,
      receivedCents,
      pendingCents: sum(due.filter((item) => displayPaymentStatus(item) === "PENDING"), "amountCents"),
      overdueCents: sum(due.filter((item) => displayPaymentStatus(item) === "OVERDUE" || (!item.paidAt && item.dueDate < today)), "amountCents"),
    }
  }) : null

  return {
    access: { pro: options.proAccess, currentMonthOnly: !options.proAccess, comparisons: options.proAccess, finance: options.proAccess },
    period: { key: monthKey, start: period.start.toISOString(), end: period.end.toISOString(), previousKey: options.proAccess ? monthKeyFromDate(previous.start) : null },
    kpis: {
      completedDeliveries: comparative(currentCompleted.length, previousCompleted.length, options.proAccess),
      onTimeRate: comparative(currentOnTime, previousOnTime, options.proAccess),
      receivedCents: options.proAccess ? comparative(currentReceived, previousReceived, true) : null,
      receivableCents: options.proAccess ? { ...comparative(sum(currentReceivableRows, "amountCents"), sum(previousReceivableRows, "amountCents"), true), overdueCents } : null,
    },
    calendar: [...taskEvents, ...projectEvents, ...paymentEvents].sort((a, b) => a.date.localeCompare(b.date)),
    charts: { deliveryFlow, deadlineHealth, financeFlow },
    insights: { taskBalance: currentCreated.length - currentCompleted.length, tasksWithoutDueDate: tasks.filter((task) => inPeriod(task.createdAt, period) && !task.dueDate).length, financeAvailable: options.proAccess && finance.available },
  }
}

export function currentMonthKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit" }).format(date)
}

function comparative(value: number, previousValue: number, includeComparison: boolean) {
  if (!includeComparison) return { value, previousValue: null, difference: null, percentageChange: null }
  return { value, previousValue, difference: value - previousValue, percentageChange: previousValue ? Math.round(((value - previousValue) / previousValue) * 100) : null }
}

function onTimeRate(tasks: Array<{ dueDate: Date | null; completedAt: Date | null; updatedAt: Date; status: string }>) {
  const eligible = tasks.filter((task) => task.dueDate)
  if (!eligible.length) return 0
  return Math.round((eligible.filter((task) => completedDate(task)! <= task.dueDate!).length / eligible.length) * 100)
}

function isCompleted(task: { completedAt: Date | null; status: string }) { return Boolean(task.completedAt) || task.status.toLowerCase().includes("conclu") }
function completedDate(task: { completedAt: Date | null; updatedAt: Date; status: string }) { return isCompleted(task) ? task.completedAt ?? task.updatedAt : null }
function taskStatus(task: { completedAt: Date | null; updatedAt: Date; status: string; dueDate: Date | null }, today: Date) { return isCompleted(task) ? "completed" : task.dueDate && task.dueDate < today ? "overdue" : "pending" }
function displayPaymentStatus(payment: PaymentRow) { return normalizePaymentStatus(payment as never) }
function sum<T extends { amountCents: number }>(items: T[], key: "amountCents") { return items.reduce((total, item) => total + item[key], 0) }
function inPeriod(date: Date | null | undefined, period: { start: Date; end: Date }) { return Boolean(date && date >= period.start && date < period.end) }
function inRange(date: Date, start: Date, end: Date) { return date >= start && date < end }

function monthPeriod(key: string) {
  const [year, month] = key.split("-").map(Number)
  return { start: new Date(Date.UTC(year, month - 1, 1, 3)), end: new Date(Date.UTC(year, month, 1, 3)) }
}
function previousMonthPeriod(start: Date) { return { start: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1, 3)), end: start } }
function monthKeyFromDate(date: Date) { return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}` }
function dateKey(date: Date) { return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(date) }
function startOfToday(date: Date) { const [year, month, day] = dateKey(date).split("-").map(Number); return new Date(Date.UTC(year, month - 1, day, 3)) }
function weekBuckets(period: { start: Date; end: Date }) {
  const result: Array<{ label: string; start: Date; end: Date }> = []
  let start = period.start
  let index = 1
  while (start < period.end) {
    const candidate = new Date(start); candidate.setUTCDate(candidate.getUTCDate() + 7)
    const end = candidate < period.end ? candidate : period.end
    result.push({ label: `Sem. ${index}`, start, end })
    start = end; index += 1
  }
  return result
}

async function loadFinance(userId: string, start: Date, end: Date): Promise<{ available: boolean; rows: PaymentRow[] }> {
  const client = prisma as typeof prisma & { projectPayment?: { findMany: (args: unknown) => Promise<PaymentRow[]> } }
  if (!client.projectPayment) return { available: false, rows: [] }
  try {
    const rows = await client.projectPayment.findMany({
      where: { userId, project: { deletedAt: null }, OR: [{ dueDate: { gte: start, lt: end } }, { paidAt: { gte: start, lt: end } }] },
      select: { id: true, projectId: true, description: true, amountCents: true, dueDate: true, paidAt: true, status: true },
    })
    return { available: true, rows }
  } catch (cause) {
    if (typeof cause === "object" && cause && "code" in cause && ["P2021", "P2022"].includes(String((cause as { code?: unknown }).code))) return { available: false, rows: [] }
    throw cause
  }
}
