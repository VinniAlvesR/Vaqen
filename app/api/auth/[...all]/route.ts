import { NextRequest, NextResponse } from "next/server"
import { toNextJsHandler } from "better-auth/next-js"
import { auth } from "@/lib/auth"
import { enforceAccountRateLimit, enforceRateLimit } from "@/lib/rate-limit"
import { getServerEnv } from "@/lib/env"
import { emailChangeCallback, isFreshEmailChangeSession, readEmailChangeClaims } from "@/lib/email-change"
import { logSecurityEvent } from "@/lib/security-events"

const handler = toNextJsHandler(auth)
const rateLimitedPostPaths = new Set([
  "/sign-in/email",
  "/sign-in/social",
  "/sign-up/email",
  "/change-password",
  "/link-social",
  "/request-password-reset",
  "/send-verification-email",
  "/reset-password",
])

function getAuthPath(request: NextRequest) {
  return request.nextUrl.pathname.replace(/^\/api\/auth/, "") || "/"
}

async function getEmailScope(request: NextRequest) {
  try {
    const body = await request.clone().json()
    return typeof body?.email === "string" ? body.email : null
  } catch {
    return null
  }
}

export async function GET(request: NextRequest) {
  if (getAuthPath(request) === "/expo-authorization-proxy") {
    const limited = await enforceRateLimit(request, "auth-ip", "mobile-oauth")
    if (limited) return limited
    try {
      const target = new URL(request.nextUrl.searchParams.get("authorizationURL") ?? "")
      const env = getServerEnv()
      const callback = new URL("/api/auth/callback/google", env.BETTER_AUTH_URL).toString()
      if (target.origin !== "https://accounts.google.com" || target.username || target.password
        || !["/o/oauth2/v2/auth", "/o/oauth2/auth"].includes(target.pathname)
        || !env.GOOGLE_CLIENT_ID || target.searchParams.getAll("client_id").length !== 1
        || target.searchParams.get("client_id") !== env.GOOGLE_CLIENT_ID || target.searchParams.getAll("redirect_uri").length !== 1
        || target.searchParams.get("redirect_uri") !== callback) throw new Error()
    } catch {
      return NextResponse.json({ error: "Provedor de login inválido." }, { status: 400 })
    }
  }
  if (getAuthPath(request) !== "/verify-email") return handler.GET(request)
  const change = readEmailChangeClaims(request.nextUrl.searchParams.get("token"))
  if (!change) return handler.GET(request)

  const limited = await enforceRateLimit(request, "auth-ip", "email-change-confirm")
  if (limited) return limited
  const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } })
  if (!session) {
    const url = new URL("/auth/login", request.url)
    url.searchParams.set("callbackURL", "/settings?tab=account&emailChange=reopen")
    return NextResponse.redirect(url)
  }
  if (!session.user.emailVerified || session.user.email.toLowerCase() !== change.email?.toLowerCase()
    || (change.type !== "change-email-confirmation" && change.type !== "change-email-verification")) {
    return NextResponse.redirect(new URL("/settings?tab=account&emailChange=invalid", request.url))
  }
  const confirmingCurrent = change.type === "change-email-confirmation"
  const accountLimit = await enforceAccountRateLimit("email-change", session.user.id, confirmingCurrent ? "authorize" : "verify")
  if (accountLimit) return accountLimit
  const url = request.nextUrl.clone()
  url.searchParams.set("callbackURL", `/settings?tab=account&emailChange=${confirmingCurrent ? "confirm-new" : "done"}`)
  try {
    const response = await handler.GET(new NextRequest(url, { headers: request.headers }))
    if (response.status < 400) return response
  } catch {
    // Never surface provider errors or token data in the browser.
  }
  return NextResponse.redirect(new URL("/settings?tab=account&emailChange=invalid", request.url))
}

export async function POST(request: NextRequest) {
  const path = getAuthPath(request)
  if (path === "/change-email") {
    const limited = await enforceRateLimit(request, "auth-ip", "email-change-request")
    if (limited) return limited
    const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } })
    if (!session || !session.user.emailVerified) return NextResponse.json({ code: "EMAIL_CHANGE_VERIFIED_SESSION", message: "Entre em uma conta com email verificado para solicitar a troca." }, { status: 403 })
    if (!isFreshEmailChangeSession(session.session.createdAt)) return NextResponse.json({ code: "EMAIL_CHANGE_REAUTH", message: "Por segurança, entre novamente na sua conta antes de solicitar a troca." }, { status: 403 })
    const body = await request.clone().json().catch(() => null)
    if (body?.callbackURL !== emailChangeCallback) return NextResponse.json({ code: "EMAIL_CHANGE_CALLBACK", message: "Solicite a troca em Configurações > Conta." }, { status: 400 })
    const accountLimit = await enforceAccountRateLimit("email-change", session.user.id, "request")
    if (accountLimit) return accountLimit
  }
  if (rateLimitedPostPaths.has(path)) {
    const ipLimited = await enforceRateLimit(request, "auth-ip")
    if (ipLimited) return observeEmailLogin(path, ipLimited)

    const email = await getEmailScope(request)
    if (email) {
      const emailLimited = await enforceAccountRateLimit("auth-email", email, path)
      if (emailLimited) return observeEmailLogin(path, emailLimited)
    }
  }
  return observeEmailLogin(path, await handler.POST(request))
}

function observeEmailLogin(path: string, response: Response) {
  if (path === "/sign-in/email") {
    const status = response.status
    if (status === 401 || status === 403) logSecurityEvent({ event: "login_failed", kind: "credentials" })
    else if (status === 429) logSecurityEvent({ event: "login_failed", kind: "throttled" })
    else if (status >= 500) logSecurityEvent({ event: "login_failed", kind: "service" })
  }
  return response
}
