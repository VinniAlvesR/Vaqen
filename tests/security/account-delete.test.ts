import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"
import { DELETE } from "@/app/api/account/route"
import { recentAuthenticationMs } from "@/lib/recent-auth"

const mocks = vi.hoisted(() => ({ session: vi.fn(), limit: vi.fn(), owner: vi.fn(), subscription: vi.fn(), cancel: vi.fn(), tx: vi.fn(), erase: vi.fn(), clearAccess: vi.fn() }))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: mocks.session } } }))
vi.mock("@/lib/rate-limit", () => ({ enforceAccountRateLimit: mocks.limit }))
vi.mock("@/lib/prisma", () => ({ prisma: { organization: { findFirst: mocks.owner }, subscription: { findUnique: mocks.subscription }, $transaction: mocks.tx } }))
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ subscriptions: { cancel: mocks.cancel } }) }))
vi.mock("@/lib/company-project-writes", () => ({ clearCompanyProjectAccess: mocks.clearAccess }))

function request(confirmation = "EXCLUIR MINHA CONTA") {
  return new NextRequest("https://vaqen.example.test/api/account", {
    method: "DELETE", headers: { "x-account-delete-confirmation": confirmation, cookie: "__Secure-better-auth.session_token=synthetic" },
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.session.mockResolvedValue({ session: { createdAt: new Date() }, user: { id: "account-a" } })
  mocks.subscription.mockResolvedValue(null)
  mocks.tx.mockImplementation(async (callback) => callback({ organizationMember: { findMany: async () => [{ organizationId: "fixture" }] }, user: { delete: mocks.erase } }))
})

it("exige sessão persistida e recente e não chama pagamento ou banco em caso de recusa", async () => {
  mocks.session.mockResolvedValueOnce(null).mockResolvedValueOnce({ session: { createdAt: new Date(Date.now() - recentAuthenticationMs) }, user: { id: "account-a" } })
  expect((await DELETE(request())).status).toBe(401)
  const stale = await DELETE(request())
  expect(stale.status).toBe(403)
  expect(stale.headers.get("cache-control")).toBe("private, no-store")
  expect(await stale.json()).toMatchObject({ error: { code: "RECENT_AUTH_REQUIRED" } })
  expect(mocks.session).toHaveBeenCalledWith(expect.objectContaining({ query: { disableCookieCache: true } }))
  expect(mocks.owner).not.toHaveBeenCalled()
  expect(mocks.cancel).not.toHaveBeenCalled()
  expect(mocks.tx).not.toHaveBeenCalled()
})

it("preserva a confirmação explícita e exige a transferência de uma empresa", async () => {
  expect((await DELETE(request(""))).status).toBe(400)
  mocks.owner.mockResolvedValue({ id: "fixture" })
  expect((await DELETE(request())).status).toBe(409)
  expect(mocks.tx).not.toHaveBeenCalled()
})

it("apaga apenas a conta da sessão e expira a credencial do navegador", async () => {
  const response = await DELETE(request())
  expect(response.status).toBe(200)
  expect(mocks.limit).toHaveBeenCalledWith("account-delete", "account-a", "delete")
  expect(mocks.erase).toHaveBeenCalledWith({ where: { id: "account-a" } })
  expect(mocks.clearAccess).toHaveBeenCalledWith(expect.anything(), "fixture", "account-a")
  expect(response.headers.get("set-cookie")).toContain("Secure")
})

it("preserva a conta quando o cancelamento remoto não foi confirmado", async () => {
  mocks.subscription.mockResolvedValue({ stripeSubscriptionId: "fixture-subscription", status: "ACTIVE" })
  mocks.cancel.mockRejectedValue(new Error("detalhes do provedor que não devem ser retornados"))
  const response = await DELETE(request())
  expect(response.status).toBe(503)
  expect(await response.json()).toMatchObject({ error: { code: "PAYMENT_CANCELLATION_FAILED" } })
  expect(mocks.tx).not.toHaveBeenCalled()
})
