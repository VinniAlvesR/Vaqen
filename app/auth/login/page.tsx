"use client"

import Link from "next/link"
import { track } from "@vercel/analytics"
import PublicAuthLayout from "@/components/public/PublicAuthLayout"
import { MobileWelcome, MobileWelcomeLoading } from "@/components/public/MobileWelcome"
import { useMobileViewport } from "@/components/MobileSheet"
import { loginCallback, usePublicLogin } from "@/hooks/usePublicLogin"

export default function LoginPage() {
  const auth = usePublicLogin("login")
  const mobile = useMobileViewport()
  if (mobile) return <MobileWelcome auth={auth} entry="login" />
  return <>
    <MobileWelcomeLoading expanded />
    <div className="vq-public-entry-desktop"><DesktopLogin auth={auth} /></div>
  </>
}

function DesktopLogin({ auth }: { auth: ReturnType<typeof usePublicLogin> }) {
  const { email, setEmail, password, setPassword, loading, error, setError, authLoading, user, googleAuthEnabled, loginWithGoogle, handleLogin } = auth
  if (authLoading || user) {
    return (
      <main className="flex min-h-[60svh] items-center justify-center bg-[var(--public-background)] text-[var(--public-text-muted)]">
        Verificando sessão...
      </main>
    )
  }

  return (
    <PublicAuthLayout
      eyebrow="Bem-vindo de volta"
      title="Retome o trabalho de onde parou."
      description="Entre para acessar suas prioridades, clientes, projetos e tarefas em um único lugar."
    >
      <div className="mb-7">
        <p className="public-eyebrow">Login</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-[var(--public-text)]">Acesse sua conta</h1>
        <p className="mt-2 text-[var(--public-text-muted)]">Entre para continuar organizando seu trabalho.</p>
      </div>

      {error ? <div className="mb-5 rounded-xl border border-red-400/30 bg-red-400/10 p-3 text-sm font-medium text-red-200">{error}</div> : null}

      {googleAuthEnabled ? (
        <button type="button" onClick={() => { void loginWithGoogle(loginCallback()).catch(() => setError("Não foi possível entrar com Google.")) }} disabled={loading} className="public-btn-secondary w-full">
          Continuar com Google
        </button>
      ) : null}

      {googleAuthEnabled ? (
        <div className="my-5 flex items-center gap-3 text-xs font-medium text-[var(--public-text-subtle)]">
          <span className="h-px flex-1 bg-[var(--public-border)]" />
          <span>ou continue com email</span>
          <span className="h-px flex-1 bg-[var(--public-border)]" />
        </div>
      ) : null}

      <form onSubmit={handleLogin} className="space-y-4">
        <Field label="Email">
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} disabled={loading} required className="public-input" placeholder="seu@email.com" />
        </Field>
        <Field label="Senha">
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} disabled={loading} required className="public-input" placeholder="Sua senha" />
        </Field>
        <button type="submit" disabled={loading} className="public-btn-primary w-full">
          {loading ? "Entrando..." : "Entrar"}
        </button>
      </form>

      <div className="mt-6 space-y-3 text-center text-sm text-[var(--public-text-muted)]">
        <p>
          Não tem conta?{" "}
          <Link href="/auth/signup" onClick={() => track("public_signup_click", { location: "login" })} className="font-semibold text-[var(--public-brand-detail)] hover:text-[var(--public-text)]">
            Criar conta grátis
          </Link>
        </p>
        <Link href="/auth/forgot-password" className="font-semibold text-[var(--public-text-muted)] hover:text-[var(--public-text)]">
          Esqueci minha senha
        </Link>
      </div>
    </PublicAuthLayout>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="public-field">{label}{children}</label>
}
