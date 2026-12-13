import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { apiError, unauthorized, validationError } from "@/lib/api"
import { materializeRecurrence, parseFinanceDate } from "@/lib/finance-core"
import { getSaoPauloMonthRange, proFeatureRequired, requireFinanceAccess } from "@/lib/finance"
import { prisma } from "@/lib/prisma"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"

const inputSchema = z.object({ description: z.string().trim().min(2).max(160), category: z.enum(["SOFTWARE", "MARKETING", "TAX", "CONTRACTOR", "EQUIPMENT", "OPERATIONS", "OTHER"]), amountCents: z.number().int().min(1).max(999999999), dayOfMonth: z.number().int().min(1).max(31), startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), projectId: z.string().cuid().nullable().optional(), notes: z.string().trim().max(2000).nullable().optional() })

export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request); if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId); if (limited) return limited
  if (!await requireFinanceAccess(userId)) return proFeatureRequired()
  try {
    const input = inputSchema.parse(await request.json())
    if (input.projectId && !await prisma.project.count({ where: { id: input.projectId, userId, deletedAt: null } })) return validationError("Projeto inválido")
    const rule = await prisma.$transaction(async (tx) => {
      const created = await tx.expenseRecurrence.create({ data: { userId, projectId: input.projectId || null, description: input.description, category: input.category, amountCents: input.amountCents, dayOfMonth: input.dayOfMonth, startsOn: parseFinanceDate(input.startsOn), endsOn: input.endsOn ? parseFinanceDate(input.endsOn) : null, notes: input.notes || null } })
      await materializeRecurrence(tx, created.id, getSaoPauloMonthRange().key, 4)
      return created
    })
    return NextResponse.json(rule, { status: 201 })
  } catch (cause) { return apiError(cause, "Não foi possível criar a despesa recorrente") }
}
