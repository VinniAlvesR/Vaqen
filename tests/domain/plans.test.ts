import { describe, expect, it, vi } from "vitest"
import { hasProAccess } from "@/lib/plan-rules"

describe("regras de plano", () => {
  const canceledAtPeriodEnd = {
    plan: "PRO",
    status: "ACTIVE",
    stripeSubscriptionId: "sub_test",
    trialEndsAt: new Date("2026-06-01T00:00:00Z"),
    currentPeriodEnd: new Date("2026-08-01T00:00:00Z"),
    cancelAtPeriodEnd: true,
  }

  it("mantém Pro até o instante do cancelamento agendado", () => {
    expect(hasProAccess(canceledAtPeriodEnd, new Date("2026-07-31T23:59:59Z"))).toBe(true)
    expect(hasProAccess(canceledAtPeriodEnd, canceledAtPeriodEnd.currentPeriodEnd)).toBe(false)
    expect(hasProAccess(canceledAtPeriodEnd, new Date("2026-08-02T00:00:00Z"))).toBe(false)
  })

  it("não mantém Pro indefinidamente se o prazo do cancelamento estiver ausente", () => {
    expect(hasProAccess({ ...canceledAtPeriodEnd, currentPeriodEnd: null })).toBe(false)
  })

  it("não libera uma assinatura já cancelada mesmo antes do fim do período", () => {
    expect(hasProAccess({ ...canceledAtPeriodEnd, status: "CANCELED" }, new Date("2026-07-31T00:00:00Z"))).toBe(false)
  })

  it("libera Pro durante trial válido vinculado à Stripe", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-07-01T12:00:00Z"))
    expect(hasProAccess({
      plan: "PRO",
      status: "TRIALING",
      trialEndsAt: new Date("2026-07-31T12:00:00Z"),
      stripeSubscriptionId: "sub_test",
    })).toBe(true)
    vi.useRealTimers()
  })

  it("bloqueia Pro sem assinatura Stripe vinculada", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-07-01T12:00:00Z"))
    expect(hasProAccess({
      plan: "PRO",
      status: "TRIALING",
      trialEndsAt: new Date("2026-07-31T12:00:00Z"),
    })).toBe(false)
    vi.useRealTimers()
  })

  it("bloqueia Pro quando trial expirou", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-01T12:00:00Z"))
    expect(hasProAccess({
      plan: "PRO",
      status: "TRIALING",
      trialEndsAt: new Date("2026-07-31T12:00:00Z"),
      stripeSubscriptionId: "sub_test",
    })).toBe(false)
    vi.useRealTimers()
  })
})
