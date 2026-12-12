import { NextResponse } from "next/server"
import Stripe from "stripe"
import { getStripe } from "@/lib/stripe"

export async function openBillingPortal(customerId: string, returnUrl: string) {
  try {
    const portal = await getStripe().billingPortal.sessions.create({
      customer: customerId,
      return_url: returnUrl,
    })
    return NextResponse.json({ url: portal.url })
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError &&
        error.code === "resource_missing" && error.param === "customer") {
      return NextResponse.json({
        error: {
          code: "BILLING_CUSTOMER_NOT_FOUND",
          message: "O Stripe não encontrou sua conta de cobrança neste ambiente. Fale com o suporte antes de tentar assinar novamente.",
        },
      }, { status: 409 })
    }

    console.error("billing.portal.unavailable")
    return NextResponse.json({
      error: { code: "BILLING_PORTAL_UNAVAILABLE", message: "Não foi possível abrir o portal de cobrança. Tente novamente mais tarde." },
    }, { status: 502 })
  }
}
