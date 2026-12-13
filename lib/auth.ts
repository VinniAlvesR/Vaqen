import { createHash } from "node:crypto"
import { after } from "next/server"
import { betterAuth } from "better-auth"
import { APIError, createAuthMiddleware } from "better-auth/api"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { nextCookies } from "better-auth/next-js"
import { expo } from "@better-auth/expo"
import { prisma } from "@/lib/prisma"
import { validateProductionEnv } from "@/lib/env"
import { sendAuthEmail } from "@/lib/email"
import { companyNameInput } from "@/lib/account-settings"
import { readEmailChangeClaims } from "@/lib/email-change"

const env = validateProductionEnv()
const googleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)
const emailProviderEnabled = Boolean(env.RESEND_API_KEY || (env.GMAIL_SMTP_USER && env.GMAIL_SMTP_APP_PASSWORD))
const emailVerificationRequired = env.NODE_ENV === "production" || emailProviderEnabled
const mobileScheme = process.env.VAQEN_MOBILE_AUTH_SCHEME
const mobileOrigin = mobileScheme === "vaqen-staging" || mobileScheme === "vaqen" ? `${mobileScheme}://` : null

function getTrustedOrigins(baseUrl: string, extraOrigins?: string) {
  const origins = new Set<string>()
  addOrigin(origins, baseUrl)

  try {
    const url = new URL(baseUrl)
    if (url.hostname.startsWith("www.")) {
      addOrigin(origins, url.protocol + "//" + url.hostname.slice(4))
    } else {
      addOrigin(origins, url.protocol + "//www." + url.hostname)
    }
  } catch {
    // getServerEnv already validates baseUrl. Keep auth boot resilient.
  }

  if (process.env.VERCEL_URL) addOrigin(origins, "https://" + process.env.VERCEL_URL)

  for (const origin of extraOrigins?.split(",") ?? []) {
    addOrigin(origins, origin)
  }
  if (mobileOrigin) origins.add(mobileOrigin)

  return [...origins]
}

function addOrigin(origins: Set<string>, value: string | undefined) {
  const clean = value?.trim()
  if (!clean) return
  try {
    origins.add(new URL(clean).origin)
  } catch {
    // Ignore invalid optional trusted origin entries.
  }
}

export const auth = betterAuth({
  appName: "Vaqen",
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: getTrustedOrigins(env.BETTER_AUTH_URL, env.BETTER_AUTH_TRUSTED_ORIGINS),
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  // Session management uses the account API and never hands device tokens to the client.
  disabledPaths: ["/list-sessions", "/revoke-session"],
  ...(env.NODE_ENV === "production" ? { logger: { level: "warn" as const, log: (level: string) => console.warn("auth_provider_event", { level }) } } : {}),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    requireEmailVerification: emailVerificationRequired,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendAuthEmail({
        to: user.email,
        subject: "Redefina sua senha do Vaqen",
        heading: "Redefinição de senha",
        message: "Use o botão abaixo para escolher uma nova senha.",
        actionLabel: "Redefinir senha",
        actionUrl: url,
      })
    },
  },
  emailVerification: {
    sendOnSignUp: emailVerificationRequired,
    sendOnSignIn: emailVerificationRequired,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url, token }) => {
      if (readEmailChangeClaims(token)) {
        await sendEmailChangeStep(user.email, url, false)
        return
      }
      await sendAuthEmail({
        to: user.email,
        subject: "Confirme seu email no Vaqen",
        heading: "Confirme seu email",
        message: "Confirme o endereço para ativar sua conta.",
        actionLabel: "Confirmar email",
        actionUrl: url,
      })
    },
  },
  socialProviders: googleEnabled
    ? {
        google: {
          clientId: env.GOOGLE_CLIENT_ID!,
          clientSecret: env.GOOGLE_CLIENT_SECRET!,
          prompt: "select_account",
          disableSignUp: env.BETA_INVITE_ONLY === "true",
        },
      }
    : {},
  account: {
    accountLinking: {
      enabled: true,
      allowDifferentEmails: false,
    },
  },
  user: {
    additionalFields: {
      companyName: { type: "string", required: false, returned: false, input: true, validator: { input: companyNameInput } },
    },
    changeEmail: {
      enabled: true,
      updateEmailWithoutVerification: false,
      sendChangeEmailConfirmation: async ({ user, url }) => {
        // Keep the response indistinguishable from a request for an occupied address.
        after(async () => {
          try { await sendEmailChangeStep(user.email, url, true) }
          catch { console.warn("email_change_approval_delivery_failed") }
        })
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (env.BETA_INVITE_ONLY !== "true") return
      if (ctx.path !== "/sign-up/email") return

      if (ctx.path === "/sign-up/email" && ctx.headers?.get("x-legal-accepted") !== "true") {
        throw new APIError("BAD_REQUEST", { message: "É necessário aceitar os Termos e a Política de Privacidade." })
      }

      const code = ctx.headers?.get("x-beta-invite")?.trim()
      if (!code) {
        throw new APIError("FORBIDDEN", { message: "Este Beta requer um convite válido." })
      }
      const codeHash = createHash("sha256").update(code).digest("hex")
      const invite = await prisma.betaInvite.findUnique({ where: { codeHash } })
      if (!invite || invite.revokedAt || invite.expiresAt <= new Date() || invite.useCount >= invite.maxUses) {
        throw new APIError("FORBIDDEN", { message: "Convite inválido ou expirado." })
      }
      const result = await prisma.betaInvite.updateMany({
        where: {
          id: invite.id,
          useCount: invite.useCount,
        },
        data: { useCount: { increment: 1 } },
      })
      if (!result.count) {
        throw new APIError("FORBIDDEN", { message: "Convite inválido ou expirado." })
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email" || ctx.headers?.get("x-legal-accepted") !== "true") return
      const email = typeof ctx.body?.email === "string" ? ctx.body.email : null
      if (!email) return
      const user = await prisma.user.findUnique({ where: { email } })
      if (!user) return
      const marketing = ctx.headers?.get("x-marketing-consent") === "true"
      const ipAddress = ctx.headers?.get("x-forwarded-for")?.split(",")[0]?.trim()
      const userAgent = ctx.headers?.get("user-agent")
      await prisma.legalConsent.createMany({
        data: [
          { userId: user.id, type: "TERMS", version: env.LEGAL_TERMS_VERSION, accepted: true, ipAddress, userAgent },
          { userId: user.id, type: "PRIVACY", version: env.LEGAL_PRIVACY_VERSION, accepted: true, ipAddress, userAgent },
          { userId: user.id, type: "MARKETING", version: env.LEGAL_PRIVACY_VERSION, accepted: marketing, ipAddress, userAgent },
        ],
      })
    }),
  },
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          await prisma.$transaction([
            prisma.subscription.upsert({
              where: { userId: user.id },
              update: {},
              create: { userId: user.id, plan: "FREE", status: "INCOMPLETE", trialEndsAt: new Date() },
            }),
            prisma.userPreference.upsert({
              where: { userId: user.id },
              update: {},
              create: { userId: user.id },
            }),
          ])
        },
      },
    },
  },
  plugins: [...(mobileOrigin ? [expo()] : []), nextCookies()],
})

export type Session = typeof auth.$Infer.Session

async function sendEmailChangeStep(to: string, url: string, current: boolean) {
  if (!emailProviderEnabled) throw new APIError("SERVICE_UNAVAILABLE", { message: "O envio de email está indisponível." })
  try {
    const title = current ? "Autorize a troca de email no Vaqen" : "Confirme seu novo email no Vaqen"
    await sendAuthEmail({
      to, subject: title, heading: title, actionUrl: url,
      message: current
        ? "Aprove a solicitação no mesmo navegador em que você está conectado ao Vaqen. Depois, confirme pelo novo endereço. Seu email atual só muda após as duas confirmações."
        : "Confirme o novo endereço no mesmo navegador em que você está conectado ao Vaqen.",
      actionLabel: current ? "Autorizar troca" : "Confirmar novo email",
    })
  } catch {
    throw new APIError("SERVICE_UNAVAILABLE", { message: "Não foi possível enviar o email. Tente novamente mais tarde." })
  }
}
