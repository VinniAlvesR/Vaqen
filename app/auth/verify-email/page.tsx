"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Mail, ShieldCheck } from "lucide-react"
import { Suspense, useMemo, useState } from "react"
import PublicAuthLayout from "@/components/public/PublicAuthLayout"
import { postLoginPath } from "@/lib/account-settings"

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<Loading />}>
      <VerifyEmailContent />
    </Suspense>
  )
}

function VerifyEmailContent() {
  const params = useSearchParams()
  const email = useMemo(() => params.get("email")?.trim().toLowerCase() ?? "", [params])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function resend() {
    if (!email) {
      setError("Não foi possível identificar o email. Volte ao cadastro ou tente fazer login.")
      return
    }

    setBusy(true)
    setMessage(null)
    setError(null)

    try {
      const response = await fetch("/api/auth/send-verification-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, callbackURL: postLoginPath() }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.message ?? body?.error?.message ?? "Não foi possível reenviar o email.")
      setMessage("Email reenviado. Verifique a caixa de entrada e o spam.")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro desconhecido ao reenviar o email.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <PublicAuthLayout
      eyebrow="Confirmação de conta"
      title="Confirme seu email para continuar."
      description="Esse passo protege sua conta e ajuda você a recuperar o acesso quando precisar."
      benefits={["Abra o email enviado pelo Vaqen", "Clique no botão de confirmação", "Depois entre normalmente na sua conta"]}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--public-brand-soft)] text-[var(--public-brand-detail)]">
        <Mail size={23} />
      </div>
      <p className="mt-6 public-eyebrow">Verifique seu email</p>
      <h1 className="mt-3 text-3xl font-semibold text-[var(--public-text)]">Conta criada com sucesso</h1>
      <p className="mt-3 leading-7 text-[var(--public-text-muted)]">
        Enviamos um link para {email ? <strong className="text-[var(--public-text)]">{email}</strong> : "o email cadastrado"}. Confirme a conta antes de fazer login.
      </p>

      <div className="mt-6 flex gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm leading-6 text-amber-100">
        <ShieldCheck size={19} className="mt-0.5 shrink-0" />
        <span>Se não encontrar a mensagem, verifique a pasta de spam. A entrega pode levar alguns minutos.</span>
      </div>

      {message ? <p className="mt-5 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm font-medium text-emerald-200">{message}</p> : null}
      {error ? <p className="mt-5 rounded-xl border border-red-400/30 bg-red-400/10 p-3 text-sm font-medium text-red-200">{error}</p> : null}

      <div className="mt-7 grid gap-3 sm:grid-cols-2">
        <a href="https://mail.google.com/" target="_blank" rel="noreferrer" className="public-btn-primary">Abrir Gmail</a>
        <button type="button" onClick={resend} disabled={busy || !email} className="public-btn-secondary">
          {busy ? "Reenviando..." : "Reenviar email"}
        </button>
      </div>

      <div className="mt-6 flex flex-wrap justify-center gap-4 text-sm">
        <Link href="/auth/login" className="font-semibold text-[var(--public-brand-detail)] hover:text-[var(--public-text)]">Fazer login</Link>
        <Link href="/auth/signup" className="font-semibold text-[var(--public-text-muted)] hover:text-[var(--public-text)]">Usar outro email</Link>
      </div>
    </PublicAuthLayout>
  )
}

function Loading() {
  return <main className="flex min-h-[60svh] items-center justify-center bg-[var(--public-background)] text-[var(--public-text-muted)]">Carregando verificação...</main>
}
