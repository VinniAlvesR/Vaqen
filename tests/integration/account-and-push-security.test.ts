import { randomUUID } from "node:crypto"
import { NextRequest } from "next/server"
import { expect, it, vi } from "vitest"

const mock = vi.hoisted(() => ({ session: vi.fn(), userId: vi.fn(), cancel: vi.fn() }))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: mock.session } } }))
vi.mock("@/services/auth", () => ({ getUserIdFromRequest: mock.userId }))
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: vi.fn(), enforceAccountRateLimit: vi.fn() }))
vi.mock("@/lib/stripe", () => ({ getStripe: () => ({ subscriptions: { cancel: mock.cancel } }) }))

it.skipIf(process.env.RUN_INTEGRATION_TESTS !== "true")("preserva a propriedade de inscrições e só permite exclusão com autenticação recente", async () => {
  const { prisma } = await import("@/lib/prisma")
  const { POST: register } = await import("@/app/api/notifications/subscription/route")
  const { DELETE: deleteAccount } = await import("@/app/api/account/route")
  const stamp = randomUUID()
  const emails = [`push-${stamp}-a@example.test`, `push-${stamp}-b@example.test`]
  try {
    const people = await prisma.user.createManyAndReturn({ data: emails.map((email) => ({ email, name: "Conta fictícia" })) })
    const owner = people.find(({ email }) => email === emails[0])!
    const other = people.find(({ email }) => email === emails[1])!
    const endpoint = `https://fcm.googleapis.com/fixture-${stamp}`
    const keys = { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url"), auth: Buffer.alloc(16, 2).toString("base64url") }
    const request = () => new NextRequest("https://vaqen.example.test/api/notifications/subscription", { method: "POST", body: JSON.stringify({ endpoint, keys }) })
    mock.userId.mockResolvedValueOnce(owner.id).mockResolvedValueOnce(other.id)
    expect((await register(request())).status).toBe(200)
    expect((await register(request())).status).toBe(409)
    expect(await prisma.pushSubscription.findUnique({ where: { endpoint }, select: { userId: true } })).toEqual({ userId: owner.id })

    const deletion = new NextRequest("https://vaqen.example.test/api/account", {
      method: "DELETE", headers: { "x-account-delete-confirmation": "EXCLUIR MINHA CONTA" },
    })
    mock.session.mockResolvedValueOnce({ user: { id: owner.id }, session: { createdAt: new Date(Date.now() - 11 * 60_000) } })
    expect((await deleteAccount(deletion)).status).toBe(403)
    expect(await prisma.user.count({ where: { email: { in: emails } } })).toBe(2)
    mock.session.mockResolvedValueOnce({ user: { id: owner.id }, session: { createdAt: new Date() } })
    expect((await deleteAccount(deletion)).status).toBe(200)
    expect(await prisma.user.count({ where: { email: { in: emails } } })).toBe(1)
    expect(await prisma.pushSubscription.findUnique({ where: { endpoint } })).toBeNull()
    expect(mock.cancel).not.toHaveBeenCalled()
  } finally {
    await prisma.user.deleteMany({ where: { email: { in: emails } } })
  }
})
