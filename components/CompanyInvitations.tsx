"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import CompanyAccessNotice from "@/components/CompanyAccessNotice"
import type { CompanyAccess } from "@/types/company-plan"

type Company = { name: string; slug: string; role: "OWNER" | "ADMIN" | "MEMBER" }
type Received = { id: string; slug: string; name: string; expiresAt: string; canAccept: boolean }
type Management = {
  available: number
  access: CompanyAccess
  direct: { id: string; email: string; targetName?: string; expiresAt: string }[]
  links: { id: string; remainingUses: number; expiresAt: string }[]
}
const inputStyle = "min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
const date = (value: string) => new Date(value).toLocaleDateString("pt-BR")

export async function inviteRequest<T>(path: string, input?: object): Promise<T> {
  const response = await fetch(`/api/companies/${path}`, input
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }
    : { cache: "no-store" })
  const data = await response.json()
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : data.error?.message || "Não foi possível concluir a operação.")
  return data
}

export default function CompanyInvitations({ companies }: { companies: Company[] }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const managers = companies.filter((item) => item.role === "OWNER" || item.role === "ADMIN")
  const selected = searchParams.get("inviteCompany") ?? ""
  const company = managers.find(({ slug }) => slug === selected)
  const [received, setReceived] = useState<Received[]>([])
  const [management, setManagement] = useState<(Management & { slug: string }) | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1)
    window.addEventListener("vaqen:companies-changed", refresh)
    return () => window.removeEventListener("vaqen:companies-changed", refresh)
  }, [])

  useEffect(() => {
    let active = true
    void inviteRequest<{ invites: Received[] }>("received").then((data) => {
      if (active) setReceived(data.invites)
    }).catch((cause: Error) => { if (active) setError(cause.message) })
    return () => { active = false }
  }, [revision])

  const slug = company?.slug
  useEffect(() => {
    if (!slug) return
    let active = true
    void inviteRequest<Management>(`${slug}/invites`).then((data) => {
      if (active) setManagement({ ...data, slug })
    }).catch((cause: Error) => { if (active) setError(cause.message) })
    return () => { active = false }
  }, [revision, slug])

  async function run<T>(operation: () => Promise<T>, success?: string) {
    if (busy) return null
    setBusy(true)
    setError("")
    setNotice("")
    try {
      const result = await operation()
      if (success) {
        setNotice(success)
        setRevision((value) => value + 1)
      }
      return result
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível concluir a operação.")
      return null
    } finally { setBusy(false) }
  }

  return <>
    {error && <p role="alert" className="vq-surface p-4">{error}</p>}
    {notice && <p role="status" className="vq-surface p-4">{notice}</p>}
    <section className="vq-company-compact vq-mobile-compact-card vq-surface space-y-3 p-5">
      <h2 className="text-xl font-semibold">Convites recebidos</h2>
      {received.length === 0 && <p>Você não tem convites pendentes.</p>}
      {received.map((invite) => <div key={invite.id} className="vq-company-row flex flex-wrap items-center justify-between gap-2">
        <div><p>{invite.name} · vence em {date(invite.expiresAt)}</p>{invite.canAccept === false && <p className="text-sm text-[var(--muted)]">Convite pausado até a empresa voltar a ficar ativa.</p>}</div>
        <div className="flex gap-2">
          <button className="vq-btn-primary" disabled={busy || invite.canAccept === false} onClick={async () => {
            if (await run(() => inviteRequest(invite.slug, { action: "acceptDirect", id: invite.id }), "Convite aceito.")) {
              window.dispatchEvent(new Event("vaqen:companies-changed"))
              router.push(`/companies/${invite.slug}/overview`)
            }
          }}>Aceitar</button>
          <button className="vq-btn-secondary" disabled={busy} onClick={() => run(() => inviteRequest(invite.slug, { action: "declineDirect", id: invite.id }), "Convite recusado.")}>Recusar</button>
        </div>
      </div>)}
    </section>
    {managers.length > 0 && <section className="vq-company-compact vq-mobile-compact-card vq-surface space-y-4 p-5">
      <h2 className="text-xl font-semibold">Gerenciar convites</h2>
      <label className="grid max-w-md gap-1">Empresa<select disabled={busy} className={inputStyle} value={company?.slug ?? ""} onChange={(event) => {
        setError("")
        setNotice("")
        const value = event.target.value
        router.replace(value ? `/companies?inviteCompany=${encodeURIComponent(value)}` : "/companies", { scroll: false })
      }}>
        <option value="">Selecione uma empresa</option>
        {managers.map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}
      </select></label>
      {company && management?.slug === company.slug && <Manager key={company.slug} data={management} slug={company.slug} owner={company.role === "OWNER"} busy={busy} run={run} />}
    </section>}
  </>
}

function Manager({ data, slug, owner, busy, run }: { data: Management; slug: string; owner: boolean; busy: boolean; run: <T>(operation: () => Promise<T>, success?: string) => Promise<T | null> }) {
  const [email, setEmail] = useState("")
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null)
  const [searched, setSearched] = useState(false)
  const [uses, setUses] = useState("1")
  const [link, setLink] = useState("")
  const [copied, setCopied] = useState(false)
  const canInvite = data.access?.mode !== "read-only"
  const post = <T,>(body: object) => inviteRequest<T>(slug, body)
  async function issue(body: object) {
    const result = await run(() => post<{ url: string }>(body), "Link disponível para copiar.")
    if (result) { setLink(result.url); setCopied(false) }
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-4">
    <CompanyAccessNotice access={data.access} owner={owner} />
    {canInvite && <><p>{data.available} vagas disponíveis. Convites e links valem sete dias.</p>
    <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
      event.preventDefault()
      const result = await run(() => post<{ user: typeof person }>({ action: "lookup", email }))
      if (result) { setPerson(result.user); setSearched(true) }
    }}>
      <label className="grid min-w-0 flex-1 gap-1">E-mail exato da conta<input type="email" required maxLength={254} className={inputStyle} value={email} onChange={(event) => { setEmail(event.target.value); setPerson(null); setSearched(false) }} /></label>
      <button className="vq-btn-secondary">Buscar pessoa</button>
    </form>
    {searched && !person && <p>Nenhuma conta verificada encontrada.</p>}
    {person && <div className="flex flex-wrap items-center gap-2"><span>{person.name}</span><button className="vq-btn-primary" disabled={!data.available} onClick={async () => {
      if (await run(() => post({ action: "inviteUser", userId: person.id }), "Convite enviado para a conta.")) {
        setPerson(null)
        setSearched(false)
        setEmail("")
      }
    }}>Enviar convite</button></div>}
    <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void issue({ action: "createLink", uses: Number(uses) }) }}>
      <label className="grid gap-1">Número de usos<input className={inputStyle} type="number" min={1} max={data.available} required value={uses} onChange={(event) => setUses(event.target.value)} disabled={!data.available} /></label>
      <button className="vq-btn-primary" disabled={!data.available}>Criar link</button>
    </form>
    {link && <div className="flex flex-wrap gap-2">
      <input readOnly value={link} aria-label="Link de convite" className={`${inputStyle} w-full`} onFocus={(event) => event.currentTarget.select()} />
      <button type="button" className="vq-btn-secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(link); setCopied(true) } catch { setCopied(false) }
      }}>{copied ? "Link copiado" : "Copiar link"}</button>
    </div>}</>}
    <h3 className="font-semibold">Convites pendentes</h3>
    {data.direct.length === 0 && <p>Nenhum convite pendente.</p>}
    {data.direct.map((invite) => <div className="vq-company-row flex flex-wrap items-center gap-2" key={invite.id}>
      <span className="break-all">{invite.targetName || invite.email} · vence em {date(invite.expiresAt)}</span>
      <button className="vq-btn-danger" onClick={() => run(() => post({ action: "revoke", id: invite.id }), "Convite revogado.")}>Revogar</button>
    </div>)}
    <h3 className="font-semibold">Links ativos</h3>
    {data.links.length === 0 && <p>Nenhum link ativo.</p>}
    {data.links.map((item) => <div className="vq-company-row flex flex-wrap items-center gap-2" key={item.id}>
      <span>{item.remainingUses} usos restantes · vence em {date(item.expiresAt)}</span>
      {canInvite && <button className="vq-btn-secondary" onClick={() => issue({ action: "regenerateLink", id: item.id })}>Regenerar link</button>}
      <button className="vq-btn-danger" onClick={async () => {
        if (await run(() => post({ action: "revokeLink", id: item.id }), "Link revogado.")) setLink("")
      }}>Revogar</button>
    </div>)}
  </fieldset>
}

export function CompanyInviteEntry({ slug, email, verified, busy, accept }: { slug: string; email: string; verified: boolean; busy: boolean; accept: (token: string) => void }) {
  const [result, setResult] = useState<{ name: string; alreadyMember: boolean; canAccept: boolean } | null>(null)
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    void inviteRequest<{ name: string; alreadyMember: boolean; canAccept: boolean }>(slug, { action: "previewLink", token: window.location.hash.slice(1) })
      .then((data) => { if (active) setResult(data) })
      .catch((cause: Error) => { if (active) setError(cause.message) })
    return () => { active = false }
  }, [slug])
  if (error) return <p role="alert">{error}</p>
  if (!result) return <p role="status">Verificando convite…</p>
  return <section className="vq-company-compact vq-mobile-compact-card vq-surface space-y-3 p-5">
    <h2 className="text-xl font-semibold">{result.name}</h2>
    <p>Conta atual: {email}</p>
    {result.alreadyMember ? <Link className="vq-btn-primary" href={`/companies/${slug}/overview`}>Abrir empresa</Link> : <>
      {!verified && <p>Confirme seu e-mail antes de entrar na empresa.</p>}
      {result.canAccept === false && <p>Convite pausado até a empresa voltar a ficar ativa.</p>}
      <button className="vq-btn-primary" disabled={busy || !verified || result.canAccept === false} onClick={() => accept(window.location.hash.slice(1))}>Aceitar convite</button>
    </>}
  </section>
}
