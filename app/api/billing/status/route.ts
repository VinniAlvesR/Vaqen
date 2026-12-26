import { NextRequest, NextResponse } from "next/server"
import { getUserIdFromRequest } from "@/services/auth"
import { prisma } from "@/lib/prisma"
import { hasProAccess } from "@/lib/plans"
import { hasEndedScheduledCancellation } from "@/lib/plan-rules"
import { unauthorized } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"

export async function GET(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()

  const limited = await enforceRateLimit(request, "billing", userId)
  if (limited) return limited

  const subscription = await prisma.subscription.findUnique({ where: { userId } })
  const now = new Date()
  const cancellationEnded = subscription && hasEndedScheduledCancellation(subscription, now)

  const publicSubscription = subscription
    ? {
        plan: cancellationEnded ? "FREE" : subscription.plan,
        status: cancellationEnded ? "CANCELED" : subscription.status,
        trialEndsAt: subscription.trialEndsAt,
        currentPeriodEnd: subscription.currentPeriodEnd,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
        hasStripeCustomer: Boolean(subscription.stripeCustomerId),
      }
    : null

  return NextResponse.json({
    subscription: publicSubscription,
    proAccess: subscription ? hasProAccess(subscription, now) : false,
    personalRecords: { unlimited: true },
  })
}


