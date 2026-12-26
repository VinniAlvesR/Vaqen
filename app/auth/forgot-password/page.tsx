"use client"

import Link from "next/link"
import { useState } from "react"
import PublicAuthLayout from "@/components/public/PublicAuthLayout"
import { authClient } from "@/lib/auth-client"

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("")
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setMessage(null)
    setError(null)
    setLoading(true)

    try {
      const result = await authClient.requestPasswordReset({
        email: email.trim().toLowerCase(),
        redirectTo: "/auth/reset-password",
      })
      if (result.error) throw new Error(result.error.message || "Não foi possível enviar as instruções.")
      setMessage("Se o email estiver cadastrado, enviaremos as instruções para redefinir sua senha.")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Erro desconhecido ao solicitar recuperação.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <PublicAuthLayout
      eyebrow="Acesso seguro"
      title="Recupere o acesso à sua conta."
      description="Enviaremos um link temporário para você criar uma nova senha e voltar ao Vaqen."
    >
      <div className="mb-7">
        <p className="public-eyebrow">Recuperar senha</p>
        <h1 className="mt-3 text-3xl font-semibold text-[var(--public-text)]">Informe seu email</h1>
        <p className="mt-2 text-[var(--public-text-muted)]">Se a conta existir, as instruções chegarão em alguns minutos.</p>
      </div>

      {error ? <p className="mb-5 rounded-xl border border-red-400/30 bg-red-400/10 p-3 text-sm font-medium text-red-200">{error}</p> : null}
      {message ? <p className="mb-5 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm font-medium text-emerald-200">{message}</p> : null}

      <form onSubmit={submit} className="space-y-4">
        <label className="public-field">
          Email
          <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} disabled={loading} placeholder="seu@email.com" className="public-input" />
        </label>
        <button disabled={loading} className="public-btn-primary w-full">
          {loading ? "Enviando..." : "Enviar instruções"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-[var(--public-text-muted)]">
        Lembrou a senha?{" "}
        <Link href="/auth/login" className="font-semibold text-[var(--public-brand-detail)] hover:text-[var(--public-text)]">Fazer login</Link>
      </p>
    </PublicAuthLayout>
  )
}
