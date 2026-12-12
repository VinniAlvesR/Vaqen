import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { DELETE, GET } from "@/app/api/account/sessions/route"

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn(), limit: vi.fn() }))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: mocks.getSession } } }))
vi.mock("@/lib/prisma", () => ({ prisma: { session: { findMany: mocks.findMany, deleteMany: mocks.deleteMany } } }))
vi.mock("@/lib/rate-limit", () => ({ enforceAccountRateLimit: mocks.limit }))

function request(method = "GET", search = "") { return new NextRequest(`https://example.test/api/account/sessions${search}`, { method }) }

describe("sessões da própria conta", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.getSession.mockResolvedValue({ session: { id: "session-current" }, user: { id: "account-a" } })
  })

  it("só retorna metadados da própria conta e não permite cache", async () => {
    const createdAt = new Date("2026-12-08T12:00:00Z")
    mocks.findMany.mockResolvedValue([{ id: "session-current", createdAt, userAgent: "Navegador de teste", token: "internal-fixture" }])
    const response = await GET(request())
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(await response.json()).toEqual({ sessions: [{ id: "session-current", current: true, userAgent: "Navegador de teste", createdAt: createdAt.toISOString() }] })
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "account-a", expiresAt: { gt: expect.any(Date) } }, select: { id: true, createdAt: true, userAgent: true } }))
    expect(mocks.getSession).toHaveBeenCalledWith(expect.objectContaining({ query: { disableCookieCache: true } }))
  })

  it("revoga por ID somente quando a sessão pertence à conta", async () => {
    mocks.deleteMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 })
    expect((await DELETE(request("DELETE", "?id=own-session"))).status).toBe(200)
    expect((await DELETE(request("DELETE", "?id=another-session"))).status).toBe(404)
    expect(mocks.deleteMany).toHaveBeenLastCalledWith({ where: { id: "another-session", userId: "account-a", expiresAt: { gt: expect.any(Date) } } })
  })

  it("não encerra a sessão atual e rejeita requisições sem autenticação", async () => {
    expect((await DELETE(request("DELETE", "?id=session-current"))).status).toBe(400)
    mocks.getSession.mockResolvedValue(null)
    expect((await GET(request())).status).toBe(401)
    expect((await DELETE(request("DELETE", "?id=another-session"))).status).toBe(401)
    expect(mocks.deleteMany).not.toHaveBeenCalled()
    expect(mocks.findMany).not.toHaveBeenCalled()
  })

  it("não altera sessões durante indisponibilidade da proteção", async () => {
    mocks.limit.mockResolvedValue(new Response(null, { status: 503 }))
    expect((await DELETE(request("DELETE", "?id=own-session"))).status).toBe(503)
    expect(mocks.deleteMany).not.toHaveBeenCalled()
  })
})
