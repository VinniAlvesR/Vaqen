import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { apiError, unauthorized, notFound, validationError } from "@/lib/api"
import { parseFinanceDate } from "@/lib/finance-core"
import { requireFinanceAccess, proFeatureRequired } from "@/lib/finance"
import { prisma } from "@/lib/prisma"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"

const patchInput = z.object({ description: z.string().trim().min(2).max(160).optional(), category: z.enum(["SOFTWARE", "MARKETING", "TAX", "CONTRACTOR", "EQUIPMENT", "OPERATIONS", "OTHER"]).optional(), amountCents: z.number().int().min(1).max(999999999).optional(), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), projectId: z.string().cuid().nullable().optional(), notes: z.string().trim().max(2000).nullable().optional(), status: z.enum(["PENDING", "PAID", "CANCELED"]).optional() })

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserIdFromRequest(request); if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId); if (limited) return limited
  if (!await requireFinanceAccess(userId)) return proFeatureRequired()
  try {
    const id = (await params).id; const input = patchInput.parse(await request.json())
    const current = await prisma.expense.findFirst({ where: { id, userId } }); if (!current) return notFound("Despesa não encontrada")
    if (input.projectId && !await prisma.project.count({ where: { id: input.projectId, userId, deletedAt: null } })) return validationError("Projeto inválido")
    const status = input.status ?? current.status
    const expense = await prisma.expense.update({ where: { id }, data: { ...input, dueDate: input.dueDate ? parseFinanceDate(input.dueDate) : undefined, paidAt: status === "PAID" ? current.paidAt ?? new Date() : null, status } })
    return NextResponse.json(expense)
  } catch (cause) { return apiError(cause, "Não foi possível atualizar a despesa") }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserIdFromRequest(request); if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId); if (limited) return limited
  if (!await requireFinanceAccess(userId)) return proFeatureRequired()
  const id = (await params).id
  const result = await prisma.expense.deleteMany({ where: { id, userId } })
  if (!result.count) return notFound("Despesa não encontrada")
  return NextResponse.json({ success: true })
}
