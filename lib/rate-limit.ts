import { createHmac } from "node:crypto"
import { isIP } from "node:net"
import { Ratelimit } from "@upstash/ratelimit"
import { Redis } from "@upstash/redis"
import { NextRequest, NextResponse } from "next/server"
import { getServerEnv } from "@/lib/env"

export type RateLimitKind = "auth-ip" | "auth-email" | "read" | "write" | "read-heavy" | "billing" | "notification" | "upload" | "export" | "account-delete" | "email-change" | "session" | "company-lookup"
const limiters = new Map<RateLimitKind, Ratelimit>()
const warnedAt = new Map<RateLimitKind, number>()

const limits: Record<RateLimitKind, { count: number; window: Parameters<typeof Ratelimit.slidingWindow>[1] }> = {
  "auth-ip": { count: 20, window: "10 m" },
  "auth-email": { count: 5, window: "10 m" },
  read: { count: 300, window: "1 m" },
  write: { count: 120, window: "1 m" },
  "read-heavy": { count: 60, window: "1 m" },
  billing: { count: 20, window: "10 m" },
  notification: { count: 30, window: "1 m" },
  upload: { count: 10, window: "10 m" },
  export: { count: 3, window: "1 h" },
  "account-delete": { count: 3, window: "1 h" },
  "email-change": { count: 3, window: "1 h" },
  session: { count: 20, window: "10 m" },
  "company-lookup": { count: 10, window: "10 m" },
}

function getLimiter(kind: RateLimitKind) {
  const cached = limiters.get(kind)
  if (cached) return cached
  const env = getServerEnv()
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) return null

  const redis = new Redis({
    url: env.UPSTASH_REDIS_REST_URL,
    token: env.UPSTASH_REDIS_REST_TOKEN,
    retry: false,
  })
  const config = limits[kind]
  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(config.count, config.window),
    prefix: `vaqen:${kind}`,
    analytics: false,
    timeout: 1500,
  })
  limiters.set(kind, limiter)
  return limiter
}

export function getClientIp(request: NextRequest) {
  const header = process.env.VERCEL === "1"
    ? request.headers.get("x-vercel-forwarded-for")
    : request.headers.get("x-forwarded-for") ?? request.headers.get("x-real-ip")
  const ip = header?.split(",")[0]?.trim()
  return ip && isIP(ip) ? ip : "unknown"
}

export function normalizeRateLimitPart(value: string | null | undefined) {
  return (value || "unknown").trim().toLowerCase().slice(0, 160).replace(/[^a-z0-9@._:-]/g, "_")
}

export function getRateLimitIdentifier(request: NextRequest, scope?: string | null) {
  return scope ? `${getClientIp(request)}:${normalizeRateLimitPart(scope)}` : getClientIp(request)
}

export async function enforceRateLimit(request: NextRequest, kind: RateLimitKind, scope?: string | null) {
  return checkLimit(kind, getRateLimitIdentifier(request, scope))
}

export async function enforceAccountRateLimit(kind: RateLimitKind, userId: string, action: string) {
  return checkLimit(kind, `account:${action}:${normalizeRateLimitPart(userId)}`)
}

async function checkLimit(kind: RateLimitKind, identifier: string) {
  const env = getServerEnv()
  const key = createHmac("sha256", env.BETTER_AUTH_SECRET).update(identifier).digest("hex")
  let result: Awaited<ReturnType<Ratelimit["limit"]>>
  try {
    const limiter = getLimiter(kind)
    if (!limiter) return unavailable(kind, env.NODE_ENV, "not_configured")
    result = await limiter.limit(key)
  } catch {
    return unavailable(kind, env.NODE_ENV, "request_failed")
  }
  if (result.reason === "timeout") return unavailable(kind, env.NODE_ENV, "timeout")
  if (result.success) return null

  return NextResponse.json(
    { error: { code: "RATE_LIMITED", message: "Muitas tentativas. Tente novamente mais tarde." } },
    {
      status: 429,
      headers: { "Retry-After": String(Math.max(1, Math.ceil((result.reset - Date.now()) / 1000))), "Cache-Control": "private, no-store" },
    }
  )
}

function unavailable(kind: RateLimitKind, environment: string, reason: string) {
  if (environment !== "production") return null
  const now = Date.now()
  if (now - (warnedAt.get(kind) ?? 0) >= 60_000) {
    warnedAt.set(kind, now)
    console.warn("rate_limit_unavailable", { kind, reason })
  }
  if (kind === "read") return null
  return NextResponse.json({ error: { code: "RATE_LIMIT_UNAVAILABLE", message: "Serviço temporariamente indisponível. Tente novamente em instantes." } }, {
    status: 503, headers: { "Retry-After": "60", "Cache-Control": "private, no-store" },
  })
}

