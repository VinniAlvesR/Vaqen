import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { apiError, notFound, unauthorized, validationError } from "@/lib/api"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { enforceAccountRateLimit } from "@/lib/rate-limit"
import { logSecurityEvent } from "@/lib/security-events"
import type { SessionDevice } from "@/types/account-security"

const headers = { "Cache-Control": "private, no-store" }
const idSchema = z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/)

export async function GET(request: NextRequest) {
  try {
    const current = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } })
    if (!current) return unauthorized()
    const limited = await enforceAccountRateLimit("session", current.user.id, "list")
    if (limited) return limited
    const sessions = await prisma.session.findMany({
      where: { userId: current.user.id, expiresAt: { gt: new Date() } },
      select: { id: true, createdAt: true, userAgent: true },
      orderBy: { createdAt: "desc" },
    })
    return NextResponse.json({ sessions: sessions.map((session): SessionDevice => ({
      id: session.id, createdAt: session.createdAt.toISOString(), userAgent: session.userAgent,
      current: current.session.id === session.id,
    })) }, { headers })
  } catch (error) {
    return apiError(error, "Não foi possível carregar as sessões.")
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const current = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } })
    if (!current) return unauthorized()
    const limited = await enforceAccountRateLimit("session", current.user.id, "revoke")
    if (limited) return limited
    const id = idSchema.safeParse(request.nextUrl.searchParams.get("id"))
    if (!id.success) return validationError("Selecione uma sessão válida.")
    if (id.data === current.session.id) return validationError("Use Sair para encerrar sua sessão atual.")
    const result = await prisma.session.deleteMany({
      where: { id: id.data, userId: current.user.id, expiresAt: { gt: new Date() } },
    })
    if (!result.count) return notFound("Sessão não encontrada.")
    logSecurityEvent({ event: "session_revoked" })
    return NextResponse.json({ success: true }, { headers })
  } catch (error) {
    return apiError(error, "Não foi possível encerrar a sessão.")
  }
}
