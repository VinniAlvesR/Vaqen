"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useState } from "react"
import PublicAuthLayout from "@/components/public/PublicAuthLayout"
import { authClient } from "@/lib/auth-client"

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<Loading />}>
      <ResetPasswordContent />
    </Suspense>
  )
}

function ResetPasswordContent() {
  const router = useRouter()
  const params = useSearchParams()
  const token = params.get("token")
  const invalid = params.get("error") === "INVALID_TOKEN"
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(invalid ? "Link inválido ou expirado. Solicite um novo email de recuperação." : null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setMessage(null)
    if (!token) return setMessage("Link inválido ou expirado. Solicite um novo email de recuperação.")
    if (password.length < 8) return setMessage("A senha deve ter no mínimo 8 caracteres.")
    if (password !== confirmPassword) return setMessage("As senhas não correspondem.")
    setLoading(true)

    try {
      const result = await authClient.resetPassword({ token, newPassword: password })
      if (result.error) throw new Error(result.error.message || "Não foi possível redefinir a senha.")
      router.replace("/auth/login?password=updated")
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Erro desconhecido ao redefinir a senha.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <PublicAuthLayout
      eyebrow="Nova senha"
      title="Proteja novamente a sua conta."
      description="Crie uma senha com pelo menos oito caracteres. As sessões antigas serão encerradas por segurança."
    >
      <div className="mb-7">
        <p className="public-eyebrow">Redefinir senha</p>
        <h1 className="mt-3 text-3xl font-semibold text-[var(--public-text)]">Escolha uma nova senha</h1>
        <p className="mt-2 text-[var(--public-text-muted)]">Depois de salvar, faça login novamente.</p>
      </div>

      {message ? <p className="mb-5 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm font-medium text-amber-100">{message}</p> : null}

      <form onSubmit={submit} className="space-y-4">
        <Field label="Nova senha">
          <input type="password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} disabled={loading || !token} required className="public-input" placeholder="Mínimo 8 caracteres" />
        </Field>
        <Field label="Confirmar senha">
          <input type="password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} disabled={loading || !token} required className="public-input" placeholder="Repita a nova senha" />
        </Field>
        <button disabled={loading || !token} className="public-btn-primary w-full">
          {loading ? "Salvando..." : "Salvar nova senha"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-[var(--public-text-muted)]">
        Precisa de outro link?{" "}
        <Link href="/auth/forgot-password" className="font-semibold text-[var(--public-brand-detail)] hover:text-[var(--public-text)]">Enviar novamente</Link>
      </p>
    </PublicAuthLayout>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="public-field">{label}{children}</label>
}

function Loading() {
  return <main className="flex min-h-[60svh] items-center justify-center bg-[var(--public-background)] text-[var(--public-text-muted)]">Carregando...</main>
}
