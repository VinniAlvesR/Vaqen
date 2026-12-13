"use client"

import Link from "next/link"
import { useState } from "react"
import { authClient } from "@/lib/auth-client"
import { emailChangeCallback } from "@/lib/email-change"

const accountPath = "/settings?tab=account"
const fieldClass = "mt-1 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-[var(--foreground)]"

export default function AccountEmailSettings({ email, verified, stage, verificationError }: {
  email: string; verified: boolean; stage: string | null; verificationError: boolean
}) {
  const [open, setOpen] = useState(false)
  const [newEmail, setNewEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [reauth, setReauth] = useState(false)
  const stageMessage = verificationError || stage === "invalid"
    ? "Não foi possível confirmar a troca. Confira se está na conta certa, se o link ainda é válido e tente novamente."
    : stage === "confirm-new" ? "Confira a caixa de entrada do novo endereço para concluir a troca."
      : stage === "done" ? "Confira acima o email de acesso atual da sua conta."
        : stage === "reopen" ? "Abra novamente o link de confirmação neste navegador, agora que você está conectado."
          : ""

  async function requestChange(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(""); setMessage(""); setReauth(false)
    try {
      const response = await fetch("/api/auth/change-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newEmail: newEmail.trim().toLowerCase(), callbackURL: emailChangeCallback }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        const code = payload?.code ?? payload?.error?.code
        if (code === "EMAIL_CHANGE_REAUTH" || code === "SESSION_NOT_FRESH") {
          setReauth(true)
          throw new Error("Por segurança, entre novamente na sua conta antes de solicitar a troca.")
        }
        if (response.status === 429) throw new Error("Muitas tentativas. Aguarde antes de solicitar novamente.")
        throw new Error("Não foi possível solicitar a troca. Confira o endereço e tente novamente mais tarde.")
      }
      setMessage("Se o endereço puder ser usado, você receberá um link no seu email atual. Depois de aprovar, confirme pelo novo email. Até lá, seu email de acesso não muda.")
      setNewEmail(""); setOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível solicitar a troca.")
    } finally { setBusy(false) }
  }

  async function signInAgain() {
    setBusy(true)
    try {
      const result = await authClient.signOut()
      if (result.error) throw new Error()
      window.location.assign(`/auth/login?${new URLSearchParams({ callbackURL: accountPath })}`)
    } catch {
      setError("Não foi possível encerrar a sessão. Saia da conta pelo menu e entre novamente.")
      setBusy(false)
    }
  }

  return <div className="space-y-3">
    <p className="break-all text-sm font-medium">{email}</p>
    {!verified && <p className="text-sm text-[var(--muted)]">Confirme seu email atual antes de solicitar a troca.</p>}
    {verified && !open && <button type="button" className="vq-btn-secondary" onClick={() => { setOpen(true); setMessage("") }}>Alterar email</button>}
    {open && <form className="space-y-3" onSubmit={requestChange}>
      <p className="text-sm text-[var(--muted)]">Você precisará acessar o endereço atual e o novo. Abra os links neste mesmo navegador conectado ao Vaqen.</p>
      <label className="block text-sm font-medium">Novo email
        <input className={fieldClass} type="email" autoComplete="email" maxLength={254} required disabled={busy} value={newEmail} onChange={(event) => setNewEmail(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="vq-btn-primary" disabled={busy || !newEmail.trim() || newEmail.trim().toLowerCase() === email.toLowerCase()}>{busy ? "Enviando…" : "Solicitar troca"}</button>
        <button type="button" className="vq-btn-ghost" disabled={busy} onClick={() => { setOpen(false); setError(""); setReauth(false) }}>Cancelar</button>
      </div>
    </form>}
    {stageMessage && <p role={verificationError || stage === "invalid" ? "alert" : "status"} className="text-sm">{stageMessage}</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
    {reauth && <button type="button" className="vq-btn-secondary" disabled={busy} onClick={signInAgain}>Entrar novamente</button>}
    <p className="text-sm text-[var(--muted)]">Sem acesso ao endereço atual? Consulte a <Link href="/help" className="underline">Central de Ajuda</Link>.</p>
  </div>
}
