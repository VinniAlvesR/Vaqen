import type { Expense, ExpenseStatus, Prisma } from "@/generated/prisma/client"
import { prisma } from "@/lib/prisma"

type Tx = typeof prisma | Prisma.TransactionClient
export const FINANCE_TIMEZONE = "America/Sao_Paulo"

export function saoPauloToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FINANCE_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

export function parseFinanceDate(value: string) { return new Date(`${value}T12:00:00.000Z`) }
export function expenseStatus(expense: Pick<Expense, "status" | "dueDate" | "paidAt">, now = new Date()): ExpenseStatus | "OVERDUE" {
  if (expense.status === "CANCELED") return "CANCELED"
  if (expense.paidAt || expense.status === "PAID") return "PAID"
  return expense.dueDate < parseFinanceDate(saoPauloToday(now)) ? "OVERDUE" : "PENDING"
}

export async function materializeRecurrence(tx: Tx, recurrenceId: string, fromMonth: string, months = 4) {
  const rule = await tx.expenseRecurrence.findUnique({ where: { id: recurrenceId } })
  if (!rule?.active) return 0
  const [startYear, startMonth] = fromMonth.split("-").map(Number)
  let created = 0
  for (let offset = 0; offset < months; offset += 1) {
    const cursor = new Date(Date.UTC(startYear, startMonth - 1 + offset, 1, 12))
    const periodKey = cursor.toISOString().slice(0, 7)
    const lastDay = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate()
    const dueDate = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), Math.min(rule.dayOfMonth, lastDay), 12))
    if (dueDate < rule.startsOn || (rule.endsOn && dueDate > rule.endsOn)) continue
    await tx.expense.upsert({
      where: { recurrenceId_periodKey: { recurrenceId, periodKey } }, update: {},
      create: { userId: rule.userId, projectId: rule.projectId, recurrenceId, periodKey, description: rule.description, category: rule.category, amountCents: rule.amountCents, dueDate, notes: rule.notes },
    })
    created += 1
  }
  return created
}

export function monthShift(key: string, amount: number) {
  const [year, month] = key.split("-").map(Number)
  return new Date(Date.UTC(year, month - 1 + amount, 1)).toISOString().slice(0, 7)
}
