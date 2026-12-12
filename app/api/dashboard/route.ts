import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getUserIdFromRequest } from "@/services/auth"
import { prisma } from "@/lib/prisma"
import { hasProAccess } from "@/lib/plans"
import { enforceRateLimit } from "@/lib/rate-limit"
import { apiError, unauthorized, validationError } from "@/lib/api"
import { currentMonthKey, getDashboardMetrics } from "@/lib/dashboard-metrics"

const querySchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) })

export async function GET(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "read-heavy", userId)
  if (limited) return limited

  const parsed = querySchema.safeParse({ month: request.nextUrl.searchParams.get("month") ?? currentMonthKey() })
  if (!parsed.success || !isAllowedMonth(parsed.data.month)) return validationError("Período inválido")

  const subscription = await prisma.subscription.findUnique({ where: { userId } })
  const proAccess = Boolean(subscription && hasProAccess(subscription))
  if (!proAccess && parsed.data.month !== currentMonthKey()) {
    return NextResponse.json(
      { error: { code: "PRO_FEATURE_REQUIRED", message: "O histórico mensal está disponível no plano Pro." } },
      { status: 403 }
    )
  }

  try {
    return NextResponse.json(await getDashboardMetrics(userId, parsed.data.month, { proAccess }))
  } catch (cause) {
    return apiError(cause, "Não foi possível carregar o Dashboard")
  }
}

function isAllowedMonth(key: string) {
  const [year, month] = key.split("-").map(Number)
  const [currentYear, currentMonth] = currentMonthKey().split("-").map(Number)
  const distance = (year - currentYear) * 12 + month - currentMonth
  return distance >= -24 && distance <= 12
}
