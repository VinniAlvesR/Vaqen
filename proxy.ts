import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { postLoginPath } from "@/lib/account-settings"
import { companiesEnabled } from "@/lib/companies-mode"

const protectedRoutes = [
  "/dashboard",
  "/today",
  "/work",
  "/trash",
  "/settings",
  "/finance",
  "/reports",
  "/support",
]

const publicWithoutSession = new Set([
  "/", "/about", "/help", "/terms", "/privacy", "/pricing",
  "/auth", "/auth/forgot-password", "/auth/reset-password", "/auth/verify-email",
  "/manifest.webmanifest", "/sw.js", "/robots.txt", "/sitemap.xml",
])

function requestOriginIsAllowed(request: NextRequest) {
  const origin = request.headers.get("origin")
  if (!origin) return request.headers.get("sec-fetch-site") !== "cross-site"
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host")
  if (!host) return false
  try {
    const url = new URL(origin)
    const protocol = process.env.VERCEL === "1" ? request.headers.get("x-forwarded-proto") ?? "https" : request.nextUrl.protocol.slice(0, -1)
    return url.origin === origin && url.host === host && url.protocol === `${protocol}:`
  } catch {
    return false
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (!companiesEnabled() && (pathname === "/companies" || pathname.startsWith("/companies/"))) {
    // Give old invite links a clean destination, without inheriting their token fragment.
    if (pathname !== "/companies" || request.nextUrl.searchParams.has("inviteCompany") || request.nextUrl.searchParams.has("token")) {
      return NextResponse.redirect(new URL("/companies#pausa", request.url))
    }
    return NextResponse.next()
  }
  const isApi = pathname.startsWith("/api/")
  const skipsApiRateLimit = pathname.startsWith("/api/auth/")
    || pathname === "/api/billing/webhook"
    || pathname === "/api/config"
    || pathname === "/api/health"
    || pathname === "/api/notifications/cron"
    || pathname === "/api/trash/cron"
    || pathname === "/api/finance/recurrences/cron"
  const isWriteApi = isApi
    && !["GET", "HEAD", "OPTIONS"].includes(request.method)
    && !skipsApiRateLimit
  const isReadApi = isApi
    && ["GET", "HEAD"].includes(request.method)
    && !skipsApiRateLimit

  if (isWriteApi && !requestOriginIsAllowed(request)) {
    return NextResponse.json(
      { error: { code: "INVALID_ORIGIN", message: "Origem da requisição inválida." } },
      { status: 403 }
    )
  }

  let session: Awaited<ReturnType<typeof auth.api.getSession>> | null = null

  if (isWriteApi || isReadApi) {
    session = await auth.api.getSession({ headers: request.headers })
  }

  if (isWriteApi) {
    const limited = await enforceRateLimit(request, "write", session?.user.id ?? pathname)
    if (limited) return limited
  }

  if (isReadApi) {
    const limited = await enforceRateLimit(request, "read", session?.user.id ?? pathname)
    if (limited) return limited
  }

  if (isApi) return NextResponse.next()

  const isProtected = protectedRoutes.some((route) => pathname.startsWith(route))
    || (pathname.startsWith("/companies") && !/^\/companies\/[^/]+\/invite$/.test(pathname))
  const isAuthPage = pathname === "/auth/login" || pathname === "/auth/signup"
  if (!isProtected && !isAuthPage && (publicWithoutSession.has(pathname) || /^\/vaqen-[\w-]+\.(?:png|webp)$/.test(pathname))) return NextResponse.next()

  session ??= await auth.api.getSession({ headers: request.headers })

  if (isProtected && !session) {
    const loginUrl = new URL("/auth/login", request.url)
    loginUrl.searchParams.set("callbackURL", pathname + request.nextUrl.search)
    return NextResponse.redirect(loginUrl)
  }

  if (isAuthPage && session) {
    return NextResponse.redirect(new URL(postLoginPath(request.nextUrl.searchParams.get("callbackURL")), request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
}
