import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { apiError, unauthorized, validationError } from "@/lib/api"
import { parseFinanceDate } from "@/lib/finance-core"
import { requireFinanceAccess, proFeatureRequired } from "@/lib/finance"
import { prisma } from "@/lib/prisma"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"

export const expenseInput = z.object({ description: z.string().trim().min(2).max(160), category: z.enum(["SOFTWARE", "MARKETING", "TAX", "CONTRACTOR", "EQUIPMENT", "OPERATIONS", "OTHER"]), amountCents: z.number().int().min(1).max(999999999), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), projectId: z.string().cuid().nullable().optional(), notes: z.string().trim().max(2000).nullable().optional(), paid: z.boolean().optional() })

export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request); if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId); if (limited) return limited
  if (!await requireFinanceAccess(userId)) return proFeatureRequired()
  try {
    const input = expenseInput.parse(await request.json())
    if (input.projectId && !await prisma.project.count({ where: { id: input.projectId, userId, deletedAt: null } })) return validationError("Projeto inválido")
    const paidAt = input.paid ? new Date() : null
    const expense = await prisma.expense.create({ data: { userId, projectId: input.projectId || null, description: input.description, category: input.category, amountCents: input.amountCents, dueDate: parseFinanceDate(input.dueDate), notes: input.notes || null, paidAt, status: input.paid ? "PAID" : "PENDING" } })
    return NextResponse.json(expense, { status: 201 })
  } catch (cause) { return apiError(cause, "Não foi possível registrar a despesa") }
}
