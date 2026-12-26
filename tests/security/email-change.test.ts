import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { GET, POST } from "@/app/api/auth/[...all]/route"
import { emailChangeCallback, emailChangeFreshnessMs, isFreshEmailChangeSession } from "@/lib/email-change"

const handlers = vi.hoisted(() => ({ session: vi.fn(), get: vi.fn(), post: vi.fn(), ipLimit: vi.fn(), accountLimit: vi.fn() }))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: handlers.session } } }))
vi.mock("better-auth/next-js", () => ({ toNextJsHandler: () => ({ GET: handlers.get, POST: handlers.post }) }))
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: handlers.ipLimit, enforceAccountRateLimit: handlers.accountLimit }))

function link(type: string, email = "atual@example.test") {
  const body = Buffer.from(JSON.stringify({ email, updateTo: "novo@example.test", requestType: type })).toString("base64url")
  return new NextRequest(`https://vaqen.work/api/auth/verify-email?token=header.${body}.signature&callbackURL=%2Ftoday`)
}

const requestChange = (callbackURL = emailChangeCallback) => new NextRequest("https://vaqen.work/api/auth/change-email", {
  method: "POST", body: JSON.stringify({ newEmail: "novo@example.test", callbackURL }),
})
const currentUser = { id: "owner", email: "atual@example.test", emailVerified: true }

beforeEach(() => {
  vi.resetAllMocks()
  handlers.session.mockResolvedValue({ user: currentUser, session: { createdAt: new Date() } })
  handlers.post.mockResolvedValue(new Response(null, { status: 200 }))
  handlers.get.mockResolvedValue(new Response(null, { status: 302 }))
})

describe("troca de email", () => {
  it("não encaminha a solicitação sem sessão verificada e recente", async () => {
    handlers.session.mockResolvedValueOnce(null)
    expect((await POST(requestChange())).status).toBe(403)
    handlers.session.mockResolvedValueOnce({ user: { ...currentUser, emailVerified: false }, session: { createdAt: new Date() } })
    expect((await POST(requestChange())).status).toBe(403)
    handlers.session.mockResolvedValueOnce({ user: currentUser, session: { createdAt: new Date(Date.now() - emailChangeFreshnessMs) } })
    expect((await POST(requestChange())).status).toBe(403)
    expect(isFreshEmailChangeSession("data inválida")).toBe(false)
    expect(handlers.post).not.toHaveBeenCalled()
  })

  it("exige retorno fixo e aplica limite por conta ao enviar", async () => {
    expect((await POST(requestChange("https://example.com"))).status).toBe(400)
    handlers.accountLimit.mockResolvedValueOnce(new Response(null, { status: 429 }))
    expect((await POST(requestChange())).status).toBe(429)
    expect(handlers.post).not.toHaveBeenCalled()
    expect((await POST(requestChange())).status).toBe(200)
    expect(handlers.accountLimit).toHaveBeenCalledWith("email-change", "owner", "request")
  })

  it("não entrega tokens ao login ou ao provedor sem a sessão da própria conta", async () => {
    handlers.session.mockResolvedValueOnce(null)
    const anonymous = await GET(link("change-email-verification"))
    expect(anonymous.headers.get("location")).toContain("/auth/login?")
    expect(anonymous.headers.get("location")).not.toContain("token")
    const otherAccount = await GET(link("change-email-confirmation", "outra@example.test"))
    expect(otherAccount.headers.get("location")).toContain("emailChange=invalid")
    expect(handlers.get).not.toHaveBeenCalled()
  })

  it("encaminha as duas etapas ao verificador original e mantém o cadastro normal", async () => {
    await GET(link("change-email-confirmation"))
    expect(handlers.get.mock.lastCall?.[0].nextUrl.searchParams.get("callbackURL")).toContain("emailChange=confirm-new")
    await GET(link("change-email-verification"))
    expect(handlers.get.mock.lastCall?.[0].nextUrl.searchParams.get("callbackURL")).toContain("emailChange=done")
    const ordinaryVerification = new NextRequest("https://vaqen.work/api/auth/verify-email?token=ordinary")
    await GET(ordinaryVerification)
    expect(handlers.get).toHaveBeenLastCalledWith(ordinaryVerification)
  })
})
