import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { enforceAccountRateLimit, enforceRateLimit, getClientIp } from "@/lib/rate-limit"

const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn() }))
vi.mock("@/lib/env", () => ({ getServerEnv: mocks.env }))
vi.mock("@upstash/redis", () => ({ Redis: class {} }))
vi.mock("@upstash/ratelimit", () => ({ Ratelimit: class {
  static slidingWindow() { return vi.fn() }
  limit = mocks.limit
} }))

const config = { NODE_ENV: "production", BETTER_AUTH_SECRET: "fixture-key" }
const redis = { UPSTASH_REDIS_REST_URL: "https://example.test", UPSTASH_REDIS_REST_TOKEN: "fixture" }
const request = new NextRequest("https://example.test/")

describe("limite distribuído em produção", () => {
  beforeEach(() => { vi.resetAllMocks(); mocks.env.mockReturnValue(config); vi.spyOn(console, "warn").mockImplementation(() => undefined) })
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

  it("bloqueia operações sensíveis sem configuração, sem afetar leituras comuns", async () => {
    const response = await enforceRateLimit(request, "write", "account-a")
    expect(response?.status).toBe(503)
    expect(response?.headers.get("retry-after")).toBe("60")
    expect(await enforceRateLimit(request, "read")).toBeNull()
    expect(mocks.limit).not.toHaveBeenCalled()
  })

  it("distingue excesso de falha do provedor e não envia e-mail ou ID em claro ao Redis", async () => {
    mocks.env.mockReturnValue({ ...config, ...redis })
    mocks.limit.mockResolvedValueOnce({ success: false, reset: Date.now() + 2_000 })
      .mockResolvedValueOnce({ success: true, reason: "timeout" })
      .mockRejectedValueOnce(new Error("falha simulada"))
    const result = await enforceAccountRateLimit("auth-email", "conta@example.test", "sign-in")
    expect(result?.status).toBe(429)
    expect(mocks.limit.mock.calls[0][0]).toMatch(/^[a-f0-9]{64}$/)
    expect((await enforceRateLimit(request, "upload", "account-a"))?.status).toBe(503)
    expect((await enforceRateLimit(request, "billing", "account-a"))?.status).toBe(503)
  })

  it("preserva desenvolvimento local e usa o cabeçalho de IP da plataforma na Vercel", async () => {
    mocks.env.mockReturnValue({ ...config, NODE_ENV: "development" })
    expect(await enforceRateLimit(request, "session")).toBeNull()
    vi.stubEnv("VERCEL", "1")
    expect(getClientIp(new NextRequest("https://example.test/", { headers: { "x-vercel-forwarded-for": "192.0.2.1" } }))).toBe("192.0.2.1")
  })
})
