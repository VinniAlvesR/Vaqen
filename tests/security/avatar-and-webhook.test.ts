import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DELETE } from "@/app/api/account/avatar/route"
import { POST } from "@/app/api/billing/webhook/route"

const mocks = vi.hoisted(() => ({ del: vi.fn(), findUser: vi.fn(), updateUser: vi.fn(), readEvent: vi.fn(), verify: vi.fn() }))
vi.mock("@vercel/blob", () => ({ del: mocks.del, put: vi.fn() }))
vi.mock("@/services/auth", () => ({ getUserIdFromRequest: async () => "account-a" }))
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: async () => null }))
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ BLOB_READ_WRITE_TOKEN: "dummy", STRIPE_WEBHOOK_SECRET: "dummy" }) }))
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ webhooks: { constructEvent: mocks.verify } }) }))
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.findUser, update: mocks.updateUser }, stripeEvent: { findUnique: mocks.readEvent } } }))

describe("verificações de avatar e webhook", () => {
  beforeEach(() => { vi.resetAllMocks(); mocks.del.mockResolvedValue(undefined) })

  it("só exclui no Blob arquivos da própria conta", async () => {
    const request = new NextRequest("https://example.test/api/account/avatar", { method: "DELETE" })
    const own = "https://storage.public.blob.vercel-storage.com/avatars/account-a/profile.webp"
    mocks.findUser.mockResolvedValueOnce({ image: "https://storage.public.blob.vercel-storage.com/avatars/account-b/profile.webp" }).mockResolvedValueOnce({ image: own })
    expect((await DELETE(request)).status).toBe(200)
    expect(mocks.del).not.toHaveBeenCalled()
    expect((await DELETE(request)).status).toBe(200)
    expect(mocks.del).toHaveBeenCalledWith(own, { token: "dummy" })
  })

  it("rejeita assinatura inválida antes de consultar dados de pagamento", async () => {
    mocks.verify.mockImplementation(() => { throw new Error("falha de verificação simulada") })
    const response = await POST(new NextRequest("https://example.test/api/billing/webhook", {
      method: "POST", headers: { "stripe-signature": "test-only" }, body: "{}",
    }))
    expect(response.status).toBe(400)
    expect(mocks.readEvent).not.toHaveBeenCalled()
  })
})
