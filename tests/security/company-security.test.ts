import { afterEach, expect, it, vi } from "vitest"
import { canManageCompany, canRemoveCompanyMember } from "@/lib/company-permissions"
import { logSecurityEvent } from "@/lib/security-events"

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs() })

it("distingue administradores de membros e protege a propriedade da empresa", () => {
  expect(["OWNER", "ADMIN", "MEMBER"].map((role) => canManageCompany(role as "OWNER" | "ADMIN" | "MEMBER"))).toEqual([true, true, false])
  expect(canRemoveCompanyMember("OWNER", "OWNER", true)).toBe(false)
  expect(canRemoveCompanyMember("ADMIN", "OWNER", false)).toBe(false)
  expect(canRemoveCompanyMember("OWNER", "ADMIN", false)).toBe(true)
  expect(canRemoveCompanyMember("ADMIN", "ADMIN", false)).toBe(false)
  expect(canRemoveCompanyMember("ADMIN", "MEMBER", false)).toBe(true)
  expect(canRemoveCompanyMember("MEMBER", "MEMBER", false)).toBe(false)
  expect(canRemoveCompanyMember("MEMBER", "MEMBER", true)).toBe(true)
})

it("registra apenas campos fixos e não propaga metadados de requisição", () => {
  vi.stubEnv("NODE_ENV", "production")
  const info = vi.spyOn(console, "info").mockImplementation(() => undefined)
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
  const entry = { event: "company_access_changed", operation: "role", requestData: "fictício" } as const
  logSecurityEvent(entry)
  logSecurityEvent({ event: "session_revoked" })
  logSecurityEvent({ event: "login_failed", kind: "credentials" })
  expect(info.mock.calls).toEqual([
    ["security_event", { event: "company_access_changed", operation: "role" }],
    ["security_event", { event: "session_revoked" }],
  ])
  expect(warn.mock.calls).toEqual([["security_event", { event: "login_failed", kind: "credentials" }]])
})
