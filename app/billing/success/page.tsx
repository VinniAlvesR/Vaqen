import { redirect } from "next/navigation"
import { hasProAccess } from "@/lib/plan-rules"
import { headers } from "next/headers"
import Stripe from "stripe"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { getStripe } from "@/lib/stripe"
import type { SubscriptionStatus } from "@/generated/prisma/enums"

export const dynamic = "force-dynamic"

const statusMap: Record<string, SubscriptionStatus> = {
  trialing: "TRIALING",
  active: "ACTIVE",
  past_due: "PAST_DUE",
  canceled: "CANCELED",
  unpaid: "UNPAID",
  incomplete: "INCOMPLETE",
  incomplete_expired: "INCOMPLETE_EXPIRED",
  paused: "PAUSED",
}

type BillingResult = "confirmed" | "pending" | "error"

export default async function BillingSuccessPage({ searchParams }: {
  searchParams: Promise<{ session_id?: string | string[] }>
}) {
  const { session_id } = await searchParams
  const sessionId = typeof session_id === "string" && /^cs_(test|live)_[a-zA-Z0-9]{1,240}$/.test(session_id)
    ? session_id : undefined
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user.id) {
    const callbackURL = sessionId ? `/billing/success?${new URLSearchParams({ session_id: sessionId })}` : "/billing/success"
    redirect(`/auth/login?${new URLSearchParams({ callbackURL })}`)
  }

  let result: BillingResult
  try {
    if (sessionId) {
      result = await syncCheckoutSession(sessionId, session.user.id, session.user.email)
    } else if (session_id !== undefined) {
      result = "error"
    } else {
      // Older payment links may return without an ID. Trust only the local webhook-backed state.
      const subscription = await prisma.subscription.findUnique({ where: { userId: session.user.id } })
      result = subscription && hasProAccess(subscription) ? "confirmed" : "pending"
    }
  } catch {
    console.error("billing.checkout.confirmation_failed")
    result = "error"
  }
  redirect(`/settings?tab=billing&billing=${result}`)
}

async function syncCheckoutSession(sessionId: string, userId: string, email: string): Promise<BillingResult> {
  const checkout = await getStripe().checkout.sessions.retrieve(sessionId, {
    expand: ["subscription", "subscription.items.data.price"],
  })
  const reference = checkout.client_reference_id || checkout.metadata?.userId
  if ((reference && reference !== userId) || (checkout.metadata?.userId && checkout.metadata.userId !== userId)) return "error"
  if (checkout.mode !== "subscription") return "error"
  if (checkout.status !== "complete" || !checkout.subscription ||
      (checkout.payment_status !== "paid" && checkout.payment_status !== "no_payment_required")) return "pending"

  const stripeSubscription = typeof checkout.subscription === "string"
    ? await getStripe().subscriptions.retrieve(checkout.subscription, { expand: ["items.data.price"] })
    : checkout.subscription
  if (stripeSubscription.metadata.userId && stripeSubscription.metadata.userId !== userId) return "error"

  const customer = typeof stripeSubscription.customer === "string"
    ? stripeSubscription.customer : stripeSubscription.customer.id
  const local = await prisma.subscription.findUnique({ where: { userId } })
  const checkoutEmail = checkout.customer_details?.email ?? checkout.customer_email
  const matchesPaymentLink = reference === userId && checkoutEmail?.trim().toLowerCase() === email.trim().toLowerCase()
  if (!matchesPaymentLink && checkout.metadata?.userId !== userId && stripeSubscription.metadata.userId !== userId &&
      local?.stripeCustomerId !== customer && local?.stripeSubscriptionId !== stripeSubscription.id) return "error"
  if (local && hasProAccess(local) && local.stripeSubscriptionId !== stripeSubscription.id) return "error"

  return persistStripeSubscription({ userId, stripeSubscription })
}

async function persistStripeSubscription({ userId, stripeSubscription }: { userId: string; stripeSubscription: Stripe.Subscription }): Promise<BillingResult> {
  const item = stripeSubscription.items.data[0]
  const subscriptionAny = stripeSubscription as Stripe.Subscription & {
    current_period_start?: number | null
    current_period_end?: number | null
  }
  const itemAny = item as typeof item & {
    current_period_start?: number | null
    current_period_end?: number | null
  }
  const trialEndsAt = fromUnix(stripeSubscription.trial_end) ?? new Date()
  const currentPeriodStart = fromUnix(subscriptionAny.current_period_start ?? itemAny?.current_period_start)
  const currentPeriodEnd = fromUnix(subscriptionAny.current_period_end ?? itemAny?.current_period_end)
  const status = statusMap[stripeSubscription.status] ?? "INCOMPLETE"
  const plan = stripeSubscription.status === "canceled" ? "FREE" : "PRO"

  const subscription = await prisma.subscription.upsert({
    where: { userId },
    update: {
      plan,
      status,
      stripeCustomerId: typeof stripeSubscription.customer === "string" ? stripeSubscription.customer : stripeSubscription.customer.id,
      stripeSubscriptionId: stripeSubscription.id,
      stripePriceId: item?.price.id,
      trialEndsAt,
      currentPeriodStart,
      currentPeriodEnd,
      cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end,
    },
    create: {
      userId,
      plan,
      status,
      stripeCustomerId: typeof stripeSubscription.customer === "string" ? stripeSubscription.customer : stripeSubscription.customer.id,
      stripeSubscriptionId: stripeSubscription.id,
      stripePriceId: item?.price.id,
      trialEndsAt,
      currentPeriodStart,
      currentPeriodEnd,
      cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end,
    },
  })

  return hasProAccess(subscription) ? "confirmed" : "pending"
}

function fromUnix(value: number | null | undefined) {
  return value ? new Date(value * 1000) : null
}

function normalizeEmail(email: string | null | undefined) {
  return email?.trim().toLowerCase() ?? ""
}
