import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { unauthorized } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"
import { canonicalPushEndpoint, pushSubscriptionInput } from "@/lib/push-subscription"

const headers = { "Cache-Control": "private, no-store" }

function subscriptionError(code: string, message: string, status: number) {
  return NextResponse.json({ error: { code, message } }, { status, headers })
}

export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()

  const limited = await enforceRateLimit(request, "notification", userId)
  if (limited) return limited

  const body = await request.json().catch(() => null)
  // The endpoint is a private browser capability; keep it out of URLs and logs.
  if (body?.action === "status") {
    const endpoint = typeof body.endpoint === "string" ? canonicalPushEndpoint(body.endpoint) : null
    if (!endpoint) return NextResponse.json({ active: false }, { headers })
    try {
      const subscription = await prisma.pushSubscription.findFirst({ where: { userId, endpoint }, select: { id: true } })
      return NextResponse.json({ active: Boolean(subscription) }, { headers })
    } catch { return subscriptionError("PUSH_SUBSCRIPTION_UNAVAILABLE", "Não foi possível checar a inscrição de notificações.", 503) }
  }
  const parsed = pushSubscriptionInput.safeParse(body)
  if (!parsed.success) return subscriptionError("INVALID_PUSH_SUBSCRIPTION", "Inscrição de notificações inválida ou não compatível.", 400)

  const input = parsed.data
  const data = { p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: request.headers.get("user-agent")?.slice(0, 512) }
  try {
    const saved = await prisma.$transaction(async (tx) => {
      const created = await tx.pushSubscription.createMany({ data: [{ ...data, userId, endpoint: input.endpoint }], skipDuplicates: true })
      if (created.count) return true
      const updated = await tx.pushSubscription.updateMany({ where: { userId, endpoint: input.endpoint }, data })
      return updated.count > 0
    })
    if (!saved) return subscriptionError("PUSH_SUBSCRIPTION_CONFLICT", "Renove a inscrição de notificações neste dispositivo.", 409)
  } catch {
    return subscriptionError("PUSH_SUBSCRIPTION_UNAVAILABLE", "Não foi possível salvar a inscrição de notificações.", 503)
  }

  return NextResponse.json({ success: true }, { headers })
}

export async function DELETE(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()

  const limited = await enforceRateLimit(request, "notification", userId)
  if (limited) return limited

  const body = await request.json().catch(() => ({}))
  // Keep it possible to remove old subscriptions, even if their provider is no longer supported.
  if (typeof body?.endpoint === "string" && body.endpoint.length <= 2048) {
    const endpoint = canonicalPushEndpoint(body.endpoint) ?? body.endpoint
    try { await prisma.pushSubscription.deleteMany({ where: { userId, endpoint } }) }
    catch { return subscriptionError("PUSH_SUBSCRIPTION_UNAVAILABLE", "Não foi possível remover a inscrição de notificações.", 503) }
  }
  return NextResponse.json({ success: true }, { headers })
}

