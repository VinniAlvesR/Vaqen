import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { unauthorized, apiError } from "@/lib/api"
import { expenseStatus, parseFinanceDate, saoPauloToday } from "@/lib/finance-core"
import { getSaoPauloMonthRange, normalizePaymentStatus, userHasProAccess } from "@/lib/finance"
import { prisma } from "@/lib/prisma"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"

const querySchema = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() })

export async function GET(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "read-heavy", userId)
  if (limited) return limited
  try {
    const query = querySchema.parse({ month: request.nextUrl.searchParams.get("month") || undefined })
    const { key, start, end } = getSaoPauloMonthRange(query.month)
    const proAccess = await userHasProAccess(userId)
    const today = parseFinanceDate(saoPauloToday())
    const horizonEnd = new Date(start); horizonEnd.setUTCDate(horizonEnd.getUTCDate() + 90)
    const [payments, expenses, settings, projects] = await Promise.all([
      prisma.projectPayment.findMany({ where: { userId, project: { deletedAt: null } }, include: { project: { select: { id: true, name: true, projectValueCents: true, client: { select: { id: true, name: true, email: true, phone: true } } } }, collectionContacts: { orderBy: { contactedAt: "desc" }, take: 1 } }, orderBy: { dueDate: "asc" } }),
      prisma.expense.findMany({ where: { userId, OR: [{ projectId: null }, { project: { deletedAt: null } }] }, include: { project: { select: { id: true, name: true, client: { select: { id: true, name: true } } } } }, orderBy: { dueDate: "asc" } }),
      prisma.financialSettings.findUnique({ where: { userId } }),
      prisma.project.findMany({ where: { userId, deletedAt: null }, include: { client: { select: { id: true, name: true } }, payments: true, expenses: true, paymentPlans: { select: { id: true } } }, orderBy: { updatedAt: "desc" } }),
    ])

    const paidInMonth = payments.filter((item) => item.paidAt && inRange(item.paidAt, start, end))
    const expensesPaidInMonth = expenses.filter((item) => item.paidAt && inRange(item.paidAt, start, end))
    const duePayments = payments.filter((item) => inRange(item.dueDate, start, end) && !["PAID", "CANCELED"].includes(normalizePaymentStatus(item)))
    const dueExpenses = expenses.filter((item) => inRange(item.dueDate, start, end) && !["PAID", "CANCELED"].includes(expenseStatus(item)))
    const receivedCents = sum(paidInMonth)
    const paidExpensesCents = sum(expensesPaidInMonth)
    const forecastIncomeCents = receivedCents + sum(duePayments)
    const forecastExpenseCents = paidExpensesCents + sum(dueExpenses)
    const overduePayments = payments.filter((item) => normalizePaymentStatus(item) === "OVERDUE")
    const overdueExpenses = expenses.filter((item) => expenseStatus(item) === "OVERDUE")
    const taxPercent = Number(settings?.taxReservePercent ?? 0)
    const goal = settings?.monthlyRevenueGoalCents ?? 0

    const collectionQueue = payments.filter((payment) => {
      const status = normalizePaymentStatus(payment)
      const nextAction = payment.collectionContacts[0]?.nextActionAt
      return status === "OVERDUE" || (nextAction && nextAction <= new Date())
    }).slice(0, 20).map((payment) => ({
      id: payment.id, projectId: payment.projectId, description: payment.description, amountCents: payment.amountCents, dueDate: payment.dueDate,
      status: normalizePaymentStatus(payment), projectName: payment.project.name, client: payment.project.client,
      lastContact: payment.collectionContacts[0] ?? null,
    }))

    const projectProfit = projects.map((project) => {
      const activePayments = project.payments.filter((item) => normalizePaymentStatus(item) !== "CANCELED")
      const activeExpenses = project.expenses.filter((item) => expenseStatus(item) !== "CANCELED")
      const contractedRevenueCents = project.projectValueCents ?? sum(activePayments)
      const expectedCostCents = sum(activeExpenses)
      const realizedRevenueCents = sum(activePayments.filter((item) => normalizePaymentStatus(item) === "PAID"))
      const realizedCostCents = sum(activeExpenses.filter((item) => expenseStatus(item) === "PAID"))
      return { id: project.id, name: project.name, clientName: project.client?.name ?? null, contractedRevenueCents, expectedCostCents, expectedProfitCents: contractedRevenueCents - expectedCostCents, realizedRevenueCents, realizedCostCents, realizedProfitCents: realizedRevenueCents - realizedCostCents }
    }).filter((item) => item.contractedRevenueCents || item.expectedCostCents).sort((a, b) => b.contractedRevenueCents - a.contractedRevenueCents)

    const ledger = [
      ...payments.filter((item) => inRange(item.paidAt ?? item.dueDate, start, end)).map((item) => ({ id: `income-${item.id}`, sourceId: item.id, type: "INCOME", description: item.description, amountCents: item.amountCents, date: item.paidAt ?? item.dueDate, status: normalizePaymentStatus(item), projectId: item.projectId, projectName: item.project.name, clientName: item.project.client?.name ?? null, category: null })),
      ...expenses.filter((item) => inRange(item.paidAt ?? item.dueDate, start, end)).map((item) => ({ id: `expense-${item.id}`, sourceId: item.id, type: "EXPENSE", description: item.description, amountCents: item.amountCents, date: item.paidAt ?? item.dueDate, status: expenseStatus(item), projectId: item.projectId, projectName: item.project?.name ?? null, clientName: item.project?.client?.name ?? null, category: item.category })),
    ].sort((a, b) => b.date.getTime() - a.date.getTime())

    const response = {
      access: { pro: proAccess, preview: !proAccess }, period: { key, start, end },
      settings: proAccess ? { monthlyRevenueGoalCents: goal, taxReservePercent: taxPercent } : null,
      kpis: { realizedBalanceCents: receivedCents - paidExpensesCents, forecastBalanceCents: forecastIncomeCents - forecastExpenseCents, overdueCents: sum(overduePayments), overdueExpenseCents: sum(overdueExpenses), taxReserveCents: Math.round(receivedCents * taxPercent / 100), goalProgress: goal > 0 ? Math.min(100, Math.round(receivedCents / goal * 100)) : null, receivedCents, paidExpensesCents },
      today: { collections: collectionQueue.length, upcomingReceipts: payments.filter((item) => normalizePaymentStatus(item) === "PENDING" && item.dueDate >= today && item.dueDate < addDays(today, 7)).length, dueExpenses: expenses.filter((item) => ["PENDING", "OVERDUE"].includes(expenseStatus(item)) && item.dueDate < addDays(today, 7)).length, deferredActions: collectionQueue.filter((item) => item.lastContact?.nextActionAt && item.lastContact.nextActionAt <= new Date()).length },
      cashFlow: proAccess ? buildCashFlow(payments, expenses, start, horizonEnd) : [],
      collectionQueue: proAccess ? collectionQueue : collectionQueue.slice(0, 3).map((item) => ({ id: item.id, projectId: item.projectId, description: item.description, amountCents: item.amountCents, dueDate: item.dueDate, status: item.status, projectName: item.projectName })),
      projectProfit: proAccess ? projectProfit : [], ledger: proAccess ? ledger.slice(0, 100) : ledger.slice(0, 3),
      diagnostics: { projectsWithoutPlan: projects.filter((project) => (project.projectValueCents ?? 0) > 0 && project.paymentPlans.length === 0).slice(0, 8).map((project) => ({ id: project.id, name: project.name, clientName: project.client?.name ?? null, valueCents: project.projectValueCents })) },
    }
    return NextResponse.json(response)
  } catch (cause) { return apiError(cause, "Não foi possível carregar a Central Financeira") }
}

function buildCashFlow(payments: Array<{ amountCents: number; dueDate: Date; paidAt: Date | null; status: string }>, expenses: Array<{ amountCents: number; dueDate: Date; paidAt: Date | null; status: string }>, start: Date, end: Date) {
  const rows = []; let balance = 0; let realizedBalance = 0
  for (let cursor = new Date(start); cursor < end; cursor = addDays(cursor, 7)) {
    const weekEnd = addDays(cursor, 7)
    const incomeCents = sum(payments.filter((item) => !["CANCELED"].includes(normalizePaymentStatus(item as never)) && inRange(item.paidAt ?? item.dueDate, cursor, weekEnd)))
    const expenseCents = sum(expenses.filter((item) => item.status !== "CANCELED" && inRange(item.paidAt ?? item.dueDate, cursor, weekEnd)))
    const realizedIncomeCents = sum(payments.filter((item) => item.paidAt && inRange(item.paidAt, cursor, weekEnd)))
    const realizedExpenseCents = sum(expenses.filter((item) => item.paidAt && inRange(item.paidAt, cursor, weekEnd)))
    balance += incomeCents - expenseCents
    realizedBalance += realizedIncomeCents - realizedExpenseCents
    rows.push({ label: cursor.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" }), incomeCents, expenseCents, balanceCents: balance, realizedIncomeCents, realizedExpenseCents, realizedBalanceCents: realizedBalance })
  }
  return rows
}
function sum(rows: Array<{ amountCents: number }>) { return rows.reduce((total, row) => total + row.amountCents, 0) }
function inRange(value: Date, start: Date, end: Date) { return value >= start && value < end }
function addDays(value: Date, days: number) { const next = new Date(value); next.setUTCDate(next.getUTCDate() + days); return next }
