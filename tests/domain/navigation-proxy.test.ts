import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { proxy } from "@/proxy"

const { getSession, enforceRateLimit } = vi.hoisted(() => ({
  getSession: vi.fn(),
  enforceRateLimit: vi.fn(),
}))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }))
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit }))

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`https://vaqen.example${path}`, init)
}

describe("atalho de navegação pública no proxy", () => {
  beforeEach(() => { vi.resetAllMocks(); getSession.mockResolvedValue(null) })

  it("não consulta sessão para Home, Pricing ou ícone público", async () => {
    for (const path of ["/", "/pricing", "/vaqen-favicon.png"]) {
      expect((await proxy(request(path))).status).toBe(200)
    }
    expect(getSession).not.toHaveBeenCalled()
  })

  it("mantém proteção e destino original das páginas internas", async () => {
    const work = await proxy(request("/work?lifecycle=archived"))
    expect(work.status).toBe(307)
    const redirected = new URL(work.headers.get("location")!)
    expect(redirected.pathname).toBe("/auth/login")
    expect(redirected.searchParams.get("callbackURL")).toBe("/work?lifecycle=archived")
    expect(getSession).toHaveBeenCalledTimes(1)
  })

  it("mantém sessão e rate limit nas consultas da API", async () => {
    getSession.mockResolvedValue({ user: { id: "conta-teste" } })
    const api = request("/api/dashboard")
    expect((await proxy(api)).status).toBe(200)
    expect(getSession).toHaveBeenCalledTimes(1)
    expect(enforceRateLimit).toHaveBeenCalledWith(api, "read", "conta-teste")
  })
})
