import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { apiError, unauthorized } from "@/lib/api"
import { proFeatureRequired, requireFinanceAccess } from "@/lib/finance"
import { prisma } from "@/lib/prisma"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"

const inputSchema = z.object({ monthlyRevenueGoalCents: z.number().int().min(0).max(999999999), taxReservePercent: z.number().min(0).max(100) })
export async function PATCH(request: NextRequest) {
  const userId = await getUserIdFromRequest(request); if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId); if (limited) return limited
  if (!await requireFinanceAccess(userId)) return proFeatureRequired()
  try { const input = inputSchema.parse(await request.json()); const settings = await prisma.financialSettings.upsert({ where: { userId }, create: { userId, ...input }, update: input }); return NextResponse.json({ monthlyRevenueGoalCents: settings.monthlyRevenueGoalCents, taxReservePercent: Number(settings.taxReservePercent) }) } catch (cause) { return apiError(cause, "Não foi possível salvar o planejamento") }
}
