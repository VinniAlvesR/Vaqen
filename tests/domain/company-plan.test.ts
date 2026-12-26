import { describe, expect, it } from "vitest"
import { companyAccess, companyCreateBlocked, companySeatLimit, requireActiveCompany, transferCompanyAccess } from "@/lib/company-plan"

const now = new Date("2026-12-08T12:00:00Z")
const future = new Date("2026-12-09T12:00:00Z")
const paid = {
  activeCompanyId: "company-a",
  subscription: { plan: "PRO", status: "ACTIVE", trialEndsAt: future, stripeSubscriptionId: "sub-test", currentPeriodEnd: future, cancelAtPeriodEnd: false },
} as const

describe("vaga de empresa do Vaqen Pro", () => {
  it("libera convidados de qualquer plano somente na empresa ativa do proprietário", () => {
    expect(companyAccess("company-a", paid, "MEMBER", now)).toEqual({ mode: "active", reason: null, canActivate: false })
    expect(companyAccess("company-b", paid, "MEMBER", now)).toMatchObject({ mode: "read-only", reason: "slot_inactive", canActivate: false })
    expect(companyAccess("company-b", paid, "OWNER", now)).toMatchObject({ canActivate: true })
    expect(() => requireActiveCompany(companyAccess("company-b", paid, "ADMIN", now))).toThrow(expect.objectContaining({ code: "COMPANY_SLOT_INACTIVE" }))
  })

  it("exige e-mail verificado, Pro e que o titular ainda não tenha empresa para criar", () => {
    expect(companyCreateBlocked(false, paid, 0, now)).toBe("email_unverified")
    expect(companyCreateBlocked(true, null, 0, now)).toBe("pro_required")
    expect(companyCreateBlocked(true, paid, 1, now)).toBe("company_limit")
    expect(companyCreateBlocked(true, { ...paid, activeCompanyId: null }, 0, now)).toBeNull()
  })

  it("mantém a empresa editável até o cancelamento ou teste terminar e retoma com Pro válido", () => {
    const scheduled = { ...paid, subscription: { ...paid.subscription, cancelAtPeriodEnd: true } }
    const trial = { ...paid, subscription: { ...paid.subscription, status: "TRIALING" } } as const
    for (const owner of [scheduled, trial]) {
      expect(companyAccess("company-a", owner, "MEMBER", now).mode).toBe("active")
      expect(companyAccess("company-a", owner, "MEMBER", future)).toMatchObject({ mode: "read-only", reason: "owner_pro_required" })
    }
    expect(companyAccess("company-a", paid, "MEMBER", future).mode).toBe("active")
  })

  it("preserva limites menores e não oferece novas vagas acima de dez", () => {
    expect(companySeatLimit(4)).toBe(4)
    expect(companySeatLimit(10)).toBe(10)
    expect(companySeatLimit(55)).toBe(10)
  })

  it("a transferência usa a assinatura e a disponibilidade do novo proprietário", () => {
    expect(transferCompanyAccess(null, now)).toEqual({ activates: false, reason: "owner_pro_required" })
    expect(transferCompanyAccess(paid, now)).toEqual({ activates: false, reason: "slot_inactive" })
    expect(transferCompanyAccess({ ...paid, activeCompanyId: null }, now)).toEqual({ activates: true, reason: null })
  })
})
