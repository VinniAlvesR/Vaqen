import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { apiError, notFound, unauthorized } from "@/lib/api"
import { parseFinanceDate } from "@/lib/finance-core"
import { proFeatureRequired, requireFinanceAccess } from "@/lib/finance"
import { prisma } from "@/lib/prisma"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"

const patchSchema = z.object({ description: z.string().trim().min(2).max(160).optional(), amountCents: z.number().int().min(1).max(999999999).optional(), dayOfMonth: z.number().int().min(1).max(31).optional(), endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), notes: z.string().trim().max(2000).nullable().optional(), active: z.boolean().optional() })
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserIdFromRequest(request); if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId); if (limited) return limited
  if (!await requireFinanceAccess(userId)) return proFeatureRequired()
  try { const id = (await params).id; const input = patchSchema.parse(await request.json()); if (!await prisma.expenseRecurrence.count({ where: { id, userId } })) return notFound("Recorrência não encontrada"); const rule = await prisma.expenseRecurrence.update({ where: { id }, data: { ...input, endsOn: input.endsOn === undefined ? undefined : input.endsOn ? parseFinanceDate(input.endsOn) : null } }); return NextResponse.json(rule) } catch (cause) { return apiError(cause, "Não foi possível atualizar a recorrência") }
}
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserIdFromRequest(request); if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId); if (limited) return limited
  if (!await requireFinanceAccess(userId)) return proFeatureRequired()
  const id = (await params).id; const result = await prisma.expenseRecurrence.updateMany({ where: { id, userId }, data: { active: false } }); if (!result.count) return notFound("Recorrência não encontrada"); return NextResponse.json({ success: true })
}
