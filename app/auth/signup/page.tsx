"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { ChevronDown } from "lucide-react"
import { track } from "@vercel/analytics"
import PublicAuthLayout from "@/components/public/PublicAuthLayout"
import { useAuth } from "@/hooks/useAuth"
import { usePublicConfig } from "@/hooks/usePublicConfig"
import { postLoginPath } from "@/lib/account-settings"

export default function SignupPage() {
  const router = useRouter()
  const { signup, loginWithGoogle, user, loading: authLoading } = useAuth()
  const { googleAuthEnabled } = usePublicConfig()
  const [name, setName] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [companyExpanded, setCompanyExpanded] = useState(false)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [legalAccepted, setLegalAccepted] = useState(false)
  const [marketingConsent, setMarketingConsent] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [signupCompleted, setSignupCompleted] = useState(false)

  useEffect(() => {
    if (user && !signupCompleted) router.replace(postLoginPath())
  }, [router, user, signupCompleted])

  async function handleSignup(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    setLoading(true)

    try {
      const normalizedEmail = email.trim().toLowerCase()
      setSignupCompleted(true)
      await signup(name, normalizedEmail, password, confirmPassword, legalAccepted, marketingConsent, companyName)
      track("public_signup_complete", { method: "email" })
      router.replace(`/auth/verify-email?email=${encodeURIComponent(normalizedEmail)}`)
    } catch (cause) {
      setSignupCompleted(false)
      setError(cause instanceof Error ? cause.message : "Erro ao criar conta")
    } finally {
      setLoading(false)
    }
  }

  if (authLoading || user) {
    return (
      <main className="flex min-h-[60svh] items-center justify-center bg-[var(--public-background)] text-[var(--public-text-muted)]">
        Verificando sessão...
      </main>
    )
  }

  return (
    <PublicAuthLayout
      className="vq-mobile-signup"
      eyebrow="Comece gratuitamente"
      title="Crie um lugar claro para o seu trabalho."
      description="Organize clientes, projetos e tarefas em poucos minutos. Não é necessário cadastrar cartão."
    >
      <div className="vq-mobile-signup-intro mb-6">
        <p className="public-eyebrow">Cadastro</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--public-text)]">Criar conta grátis</h1>
        <p className="mt-2 text-[var(--public-text-muted)]">Comece agora e organize sua próxima entrega.</p>
      </div>

      {error ? <p role="alert" className="vq-mobile-signup-error mb-5 rounded-xl border border-red-400/30 bg-red-400/10 p-3 text-sm font-medium text-red-200">{error}</p> : null}

      <div className="vq-mobile-signup-legal mb-4 rounded-xl border border-[var(--public-border)] bg-[var(--public-surface-muted)] p-4">
        <label className="vq-mobile-signup-consent grid grid-cols-[1rem_1fr] gap-3 text-sm leading-6 text-[var(--public-text-muted)]">
          <input type="checkbox" checked={legalAccepted} onChange={(event) => setLegalAccepted(event.target.checked)} required className="mt-1 accent-[var(--public-brand)]" />
          <span>
            Aceito os{" "}
            <Link href="/terms" className="font-semibold text-[var(--public-brand-detail)] hover:text-[var(--public-text)]">Termos de Uso</Link>
            {" "}e a{" "}
            <Link href="/privacy" className="font-semibold text-[var(--public-brand-detail)] hover:text-[var(--public-text)]">Política de Privacidade</Link>.
          </span>
        </label>
      </div>

      {googleAuthEnabled ? (
        <button
          type="button"
          onClick={() => {
            track("public_google_signup_click", { location: "signup" })
            loginWithGoogle()
          }}
          disabled={loading || !legalAccepted}
          className="public-btn-primary w-full"
        >
          Continuar com Google
        </button>
      ) : null}

      {googleAuthEnabled ? (
        <div className="vq-mobile-signup-divider my-5 flex items-center gap-3 text-xs font-medium text-[var(--public-text-subtle)]">
          <span className="h-px flex-1 bg-[var(--public-border)]" />
          <span>ou cadastre com email</span>
          <span className="h-px flex-1 bg-[var(--public-border)]" />
        </div>
      ) : null}

      <form onSubmit={handleSignup} className="vq-mobile-signup-form space-y-4">
        <Field label="Nome">
          <input value={name} onChange={(event) => setName(event.target.value)} required disabled={loading} className="public-input" placeholder="Seu nome" />
        </Field>
        <div className="vq-mobile-signup-company">
          <button
            type="button"
            className="vq-mobile-signup-company-toggle"
            aria-expanded={companyExpanded}
            aria-controls="signup-company-field"
            disabled={loading}
            onClick={() => setCompanyExpanded((previous) => !previous)}
          >
            {companyExpanded ? "Ocultar campo de empresa" : "Adicionar nome da empresa"}
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          <div id="signup-company-field" data-expanded={companyExpanded}>
            <Field label="Nome da empresa (opcional)">
              <input value={companyName} onChange={(event) => setCompanyName(event.target.value)} maxLength={120} autoComplete="organization" disabled={loading} className="public-input" />
            </Field>
          </div>
        </div>
        <Field label="Email">
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required disabled={loading} className="public-input" placeholder="seu@email.com" />
        </Field>
        <div className="vq-mobile-signup-passwords grid gap-4 sm:grid-cols-2">
          <Field label="Senha">
            <input type="password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required disabled={loading} className="public-input" placeholder="Mínimo 8 caracteres" />
          </Field>
          <Field label="Confirmar senha">
            <input type="password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required disabled={loading} className="public-input" placeholder="Repita a senha" />
          </Field>
        </div>
        <label className="vq-mobile-signup-consent grid grid-cols-[1rem_1fr] gap-3 text-sm leading-6 text-[var(--public-text-muted)]">
          <input type="checkbox" checked={marketingConsent} onChange={(event) => setMarketingConsent(event.target.checked)} className="mt-1 accent-[var(--public-brand)]" />
          <span>Quero receber novidades do Vaqen. Opcional.</span>
        </label>
        <button type="submit" disabled={loading || !legalAccepted} className="public-btn-secondary w-full">
          {loading ? "Criando conta..." : "Criar com email"}
        </button>
      </form>

      <p className="vq-mobile-signup-login mt-6 text-center text-sm text-[var(--public-text-muted)]">
        Já tem conta?{" "}
        <Link href="/auth/login" className="font-semibold text-[var(--public-brand-detail)] hover:text-[var(--public-text)]">Fazer login</Link>
      </p>
    </PublicAuthLayout>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="public-field">{label}{children}</label>
}
