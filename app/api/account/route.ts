import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { getStripe } from "@/lib/stripe"
import { enforceAccountRateLimit } from "@/lib/rate-limit"
import { clearCompanyProjectAccess } from "@/lib/company-project-writes"
import { hasRecentAuthentication } from "@/lib/recent-auth"
import { companiesEnabled } from "@/lib/companies-mode"

const headers = { "Cache-Control": "private, no-store" }
function failure(code: string, message: string, status: number) {
  return NextResponse.json({ error: { code, message } }, { status, headers })
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } })
    if (!session) return failure("UNAUTHORIZED", "Entre na sua conta.", 401)
    if (!hasRecentAuthentication(session.session.createdAt)) {
      return failure("RECENT_AUTH_REQUIRED", "Entre novamente na sua conta para confirmar a exclusão.", 403)
    }
    if (request.headers.get("x-account-delete-confirmation") !== "EXCLUIR MINHA CONTA") {
      return failure("CONFIRMATION_REQUIRED", "Confirmação de exclusão inválida.", 400)
    }

    const userId = session.user.id
    const limited = await enforceAccountRateLimit("account-delete", userId, "delete")
    if (limited) return limited
    if (await prisma.organization.findFirst({ where: { ownerId: userId }, select: { id: true } })) {
      return failure("COMPANY_OWNER", companiesEnabled()
        ? "Transfira a propriedade de suas empresas antes de excluir a conta."
        : "Sua conta é proprietária de uma empresa. Para excluir a conta durante a pausa, fale com vaqen.suporte@gmail.com.", 409)
    }
    const subscription = await prisma.subscription.findUnique({ where: { userId } })
    if (subscription?.stripeSubscriptionId && subscription.status !== "CANCELED") {
      try { await getStripe().subscriptions.cancel(subscription.stripeSubscriptionId) }
      catch { return failure("PAYMENT_CANCELLATION_FAILED", "Não foi possível confirmar o cancelamento da assinatura. Sua conta não foi excluída.", 503) }
    }
    await prisma.$transaction(async (tx) => {
      const companies = await tx.organizationMember.findMany({
        where: { userId }, select: { organizationId: true }, orderBy: { organizationId: "asc" },
      })
      for (const { organizationId } of companies) await clearCompanyProjectAccess(tx, organizationId, userId)
      await tx.user.delete({ where: { id: userId } })
    })

    const response = NextResponse.json({ success: true }, { headers })
    for (const name of ["better-auth.session_token", "__Secure-better-auth.session_token"]) {
      if (request.cookies.has(name)) response.cookies.set({ name, value: "", path: "/", expires: new Date(0), secure: name.startsWith("__Secure-"), httpOnly: true, sameSite: "lax" })
    }
    return response
  } catch {
    return failure("ACCOUNT_DELETE_UNAVAILABLE", "Não foi possível concluir a exclusão agora.", 503)
  }
}
