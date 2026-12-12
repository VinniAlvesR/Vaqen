export function hasEndedScheduledCancellation(subscription: {
  status: string
  trialEndsAt: Date
  currentPeriodEnd?: Date | null
  cancelAtPeriodEnd?: boolean
}, now = new Date()) {
  if (!subscription.cancelAtPeriodEnd) return false
  const end = subscription.currentPeriodEnd
    ?? (subscription.status === "TRIALING" ? subscription.trialEndsAt : null)
  return !end || end <= now
}

export function hasProAccess(subscription: {
  plan: string
  status: string
  trialEndsAt: Date
  stripeSubscriptionId?: string | null
  currentPeriodEnd?: Date | null
  cancelAtPeriodEnd?: boolean
}, now = new Date()) {
  if (hasEndedScheduledCancellation(subscription, now)) return false
  const hasStripeSubscription = Boolean(subscription.stripeSubscriptionId)
  const activeStatus = subscription.status === "ACTIVE" && hasStripeSubscription
  const activeTrial = subscription.status === "TRIALING" && subscription.trialEndsAt > now && hasStripeSubscription
  return subscription.plan === "PRO" && (activeStatus || activeTrial)
}
