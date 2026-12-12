"use client"

import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { Suspense, useCallback, useEffect, useState, type FormEvent } from "react"
import { useAuth } from "@/hooks/useAuth"
import { useReadLane } from "@/hooks/useReadLane"
import { readCompanyList } from "@/lib/company-list-client"
import PageHeader from "@/components/PageHeader"
import CompanyInvitations, { CompanyInviteEntry } from "@/components/CompanyInvitations"
import { authClient } from "@/lib/auth-client"
import { useConfirm } from "@/components/ConfirmDialog"
import TrashPage from "@/app/trash/page"
import CompanyAccessNotice from "@/components/CompanyAccessNotice"
import { CompanyNav, CompanyOverview, CompanyProject, CompanyQueue, CompanyWork } from "@/components/CompanyProjects"
import type { CompanyAccess, CompanyCreateBlocked } from "@/types/company-plan"

type Company = { slug: string; name: string; role: Role; access: CompanyAccess }
type Role = "OWNER" | "ADMIN" | "MEMBER"
type Member = { userId: string; role: Role; user: { name: string } }
type CompanyData = {
  organization: { name: string; memberLimit: number }
  role: Role
  access: CompanyAccess
  userId: string
  members: Member[]
  nextCursor?: string | null
  totalMembers?: number
  reserved?: number | null
}
type Send = (input: Record<string, unknown>) => Promise<boolean>
type TransferPreview = { activates: boolean; reason: CompanyAccess["reason"] }
const field = "min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
const roles = { OWNER: "Proprietário", ADMIN: "Administrador", MEMBER: "Membro" }

async function request<T>(url: string, input?: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, input ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) } : { cache: "no-store", signal })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(typeof data.error === "string" ? data.error : data.error?.message ?? "Não foi possível concluir a operação."), { code: data.code })
  return data
}

export default function CompanyPage() {
  const params = useParams<{ path?: string[] }>()
  const path = params.path ?? []
  if (path.length === 2 && path[1] === "trash") return <TrashPage key={path[0]} />

  const [slug, section = "work", projectId, extra] = path
  if (slug && (section === "work" || section === "clients" || section === "projects") && !projectId) {
    return <Suspense fallback={<main className="vq-page">Carregando trabalho…</main>}><CompanyWork key={`${slug}/${section}`} slug={slug} view={section} /></Suspense>
  }
  if (slug && section === "projects" && projectId && !extra) {
    return <Suspense fallback={<main className="vq-page">Carregando projeto…</main>}><CompanyProject key={`${slug}/${projectId}`} slug={slug} projectId={projectId} /></Suspense>
  }
  if (slug && section === "overview" && !projectId) return <CompanyOverview key={slug} slug={slug} />
  if (slug && section === "queue" && !projectId) return <Suspense fallback={<main className="vq-page">Carregando fila…</main>}><CompanyQueue key={slug} slug={slug} /></Suspense>
  return <CompanyScreen key={path.join("/")} path={path} />
}

function CompanyScreen({ path }: { path: string[] }) {
  const auth = useAuth()
  return <CompanyScreenContent key={auth.user?.id ?? "anonymous"} path={path} auth={auth} />
}

function CompanyScreenContent({ path, auth }: { path: string[]; auth: ReturnType<typeof useAuth> }) {
  const [slug, section = "work", extra] = path
  const router = useRouter()
  const { user, loading, checkAuth } = auth
  const userId = user?.id
  const [data, setData] = useState<CompanyData | null>(null)
  const [companies, setCompanies] = useState<Company[]>([])
  const [canCreate, setCanCreate] = useState(false)
  const [createBlocked, setCreateBlocked] = useState<CompanyCreateBlocked>(null)
  const [activateCompany, setActivateCompany] = useState<Company | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState("")
  const confirm = useConfirm()
  const [notice, setNotice] = useState("")
  const [reauth, setReauth] = useState(false)
  const [removed, setRemoved] = useState<Array<{ name: string; slug: string; deletedAt: string; expiresAt: string }>>([])
  const base = slug ? `/api/companies/${encodeURIComponent(slug)}` : "/api/companies"
  const pageKey = `${base}/${section}`
  const read = useReadLane(pageKey)
  const load = useCallback(async () => {
    if (!userId || section === "invite" || extra) return
    const signal = read.start()
    try {
      if (slug) {
        const result = await request<CompanyData>(`${base}/${section}`, undefined, signal)
        if (!signal.aborted) setData(result)
      } else {
        const result = await readCompanyList(userId, signal)
        void request<{ companies: typeof removed }>("/api/companies/deleted", undefined, signal)
          .then(res => { if (!signal.aborted) setRemoved(res.companies) })
          .catch(() => { if (!signal.aborted) setError("Não foi possível consultar empresas excluídas.") })
        if (signal.aborted) return
        setCompanies(result.companies)
        setCanCreate(result.canCreate)
        setCreateBlocked(result.createBlocked)
      }
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível carregar o espaço.")
    } finally {
      if (!signal.aborted) setReady(pageKey)
    }
  }, [base, extra, pageKey, read, section, slug, userId])

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(timer)
  }, [load])

  useEffect(() => {
    if (section !== "invite") return
    const refresh = () => { void checkAuth().catch(() => undefined) }
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [checkAuth, section])

  const send = async (input: Record<string, unknown>, targetSlug?: string) => {
    if (busy) return false
    setBusy(true)
    setError("")
    try {
      const result = await request<{ slug?: string }>(targetSlug ? `/api/companies/${encodeURIComponent(targetSlug)}` : base, input)
      if (input.action === "deleteCompany") {
        router.replace("/companies?removed=1")
      } else if (input.action === "accept" || input.action === "create") {
        router.push(`/companies/${result.slug ?? slug}/overview`)
      } else if (input.action === "remove" && input.userId === data?.userId) {
        router.push("/companies")
      } else {
        await load()
        if (input.action === "restoreCompany") setNotice("Empresa restaurada. Confira o acesso em Meus espaços.")
      }
      window.dispatchEvent(new Event("vaqen:companies-changed"))
      return true
    } catch (cause) {
      if (cause instanceof Error && "code" in cause && cause.code === "RECENT_AUTH_REQUIRED") setReauth(true)
      setError(cause instanceof Error ? cause.message : "Não foi possível concluir a operação.")
      return false
    } finally { setBusy(false) }
  }

  if (loading) return <main className="vq-page">Carregando…</main>
  if (extra) return <main className="vq-page">Página não encontrada.</main>
  if (!user) return <main className="vq-page"><PageHeader title="Convite empresarial" description="Entre ou crie uma conta em outra aba. Depois volte a esta página para usar o convite." /><div className="mt-4 flex flex-wrap gap-2"><Link className="vq-btn-primary" href="/auth/login" target="_blank" rel="noopener noreferrer">Entrar no Vaqen</Link><Link className="vq-btn-secondary" href="/auth/signup" target="_blank" rel="noopener noreferrer">Criar conta</Link></div></main>
  if (section === "invite") return <main className="vq-company-page vq-page space-y-4"><PageHeader title="Convite empresarial" description="Confirme que está usando a conta certa." /><CompanyInviteEntry slug={slug} email={user.email} verified={user.emailVerified} busy={busy} accept={(token) => { void send({ action: "accept", token }) }} />{error && <p role="alert">{error}</p>}</main>

  return (
    <main className="vq-company-page vq-page">
      <PageHeader title={slug && ready === pageKey ? data?.organization.name ?? "Empresa" : "Espaços de trabalho"} description={slug ? "Espaço compartilhado da equipe." : "Escolha seu espaço pessoal ou uma empresa."} />
      {error && <p role="alert" className="vq-surface my-4 p-4">{error}</p>}
      {ready !== pageKey ? <p role="status">Carregando espaço…</p> : slug ? data && (
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <CompanyNav slug={slug} />
          <CompanyAccessNotice access={data.access} owner={data.role === "OWNER"} />
          {(section === "team" || section === "settings") && <Team key={slug} settings={section === "settings"} slug={slug} data={data} send={send} previewTransfer={async (userId) => {
            setError("")
            try { return await request<TransferPreview>(base, { action: "previewTransfer", userId }) }
            catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível consultar a transferência."); return null }
          }} loadMore={async () => {
            if (!data.nextCursor) return
            try {
              const page = await request<CompanyData>(`${base}/${section}?cursor=${encodeURIComponent(data.nextCursor)}`)
              setData((current) => current ? { ...current, members: [...current.members, ...page.members], nextCursor: page.nextCursor } : current)
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "Não foi possível carregar mais membros.")
            }
          }} />}
          {section === "settings" && data.role === "OWNER" && data.access.mode === "active" &&
            <section className="vq-company-compact vq-mobile-compact-card vq-surface space-y-3 p-4">
              <h2 className="font-semibold">Excluir empresa</h2>
              <p className="vq-muted text-sm">As {data.totalMembers} pessoas da equipe perderão o acesso aos clientes, projetos e tarefas. Os convites serão cancelados. Sua assinatura e as contas pessoais não serão excluídas.</p>
              {reauth && <button type="button" className="vq-btn-secondary" onClick={async () => {
                const result = await authClient.signOut()
                if (result.error) { setError("Não foi possível sair da conta."); return }
                router.replace("/auth/login?" + new URLSearchParams({ callbackURL: "/companies/" + slug + "/settings" }))
              }}>Entrar novamente</button>}
              <button type="button" className="vq-btn-danger" onClick={async () => {
                if (await confirm({ title: "Excluir esta empresa?", variant: "danger", confirmationText: data.organization.name,
                  description: "O espaço será ocultado para toda a equipe. Você terá 30 dias para restaurá-lo em Gerenciar espaços. Convites não serão recuperados. É necessário ter entrado na conta nos últimos 10 minutos.",
                  confirmLabel: "Excluir empresa" })) await send({ action: "deleteCompany", confirmation: data.organization.name })
              }}>Excluir empresa</button>
            </section>}
        </fieldset>
      ) : (
        <div className="space-y-4">
        <section className="vq-company-compact vq-mobile-compact-card vq-surface space-y-4 p-5">
          <h2 className="text-xl font-semibold">Meus espaços</h2>
          <Link className="block underline" href="/work">Pessoal</Link>
          {companies.map((company) => <div key={company.slug} className="space-y-2 rounded-lg border border-[var(--border)] p-3">
            <div className="vq-company-row vq-company-space-row flex flex-wrap items-center gap-3">
              <span className="break-words font-semibold">{company.name}</span>
              {company.access?.mode === "read-only" && <span className="text-sm text-[var(--muted)]">Somente consulta</span>}
              <Link className="underline" href={`/companies/${company.slug}/overview`}>Visão geral</Link>
              <Link className="underline" href={`/companies/${company.slug}/work`}>Trabalho</Link>
              {company.role !== "MEMBER" && <Link className="underline" href={`/companies?inviteCompany=${company.slug}`} scroll={false}>Gerenciar convites</Link>}
              {company.access?.canActivate && <button type="button" className="vq-btn-secondary" disabled={busy} onClick={() => setActivateCompany(company)}>Ativar empresa</button>}
            </div>
            {activateCompany?.slug === company.slug && <div className="space-y-2">
              <p className="text-sm">Ativar {company.name}? Se outra empresa estiver ativa, ela passará a ficar somente para consulta.</p>
              <div className="flex flex-wrap gap-2"><button className="vq-btn-secondary" onClick={() => setActivateCompany(null)} disabled={busy}>Cancelar</button><button className="vq-btn-primary" disabled={busy} onClick={async () => {
                if (await send({ action: "activate" }, company.slug)) setActivateCompany(null)
              }}>Confirmar ativação</button></div>
            </div>}
          </div>)}
          {canCreate ? <>
            <p className="text-sm text-[var(--muted)]">Seu Pro inclui uma empresa com até 10 pessoas. Convidados não precisam assinar.</p>
            <TextAction label="Nome da empresa" button="Criar empresa" onSubmit={(name) => send({ action: "create", name })} disabled={busy} />
          </> : createBlocked === "pro_required" ? <div className="space-y-2">
            <p className="text-sm">O Pro libera uma empresa própria. Você pode participar das empresas que convidarem você usando uma conta gratuita.</p>
            <Link className="vq-btn-secondary" href="/pricing">Conhecer o Pro</Link>
          </div> : createBlocked === "company_limit" ? <p className="text-sm text-[var(--muted)]">Seu Pro inclui uma empresa ativa por vez. Participar de outras empresas não usa essa vaga.</p>
            : createBlocked === "email_unverified" ? <p>Verifique seu e-mail antes de criar uma empresa.</p> : null}
        </section>
        {notice && <p role="status" className="text-sm">{notice}</p>}
        {removed.length > 0 && <section className="vq-company-compact vq-mobile-compact-card vq-surface space-y-3 p-4">
          <h2 className="font-semibold">Empresas excluídas</h2>
          <p className="vq-muted text-sm">Somente você pode recuperar estes espaços. Se já houver uma empresa ativa ou se o Pro vencer, o espaço volta em modo de consulta.</p>
          {removed.map(item => <div key={item.slug} className="vq-company-row flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1"><p className="break-words font-medium">{item.name}</p><p className="vq-muted text-sm">Recupere até {new Date(item.expiresAt).toLocaleString("pt-BR")}</p></div>
            <button type="button" disabled={busy} className="vq-btn-secondary" onClick={async () => {
              if (await confirm({ title: "Restaurar empresa?", description: item.name + " voltará a aparecer para os membros da equipe. Os convites anteriores continuarão inválidos.", variant: "primary", confirmLabel: "Restaurar" })) {
                await send({ action: "restoreCompany", deletedAt: item.deletedAt }, item.slug)
              }
            }}>Restaurar</button>
          </div>)}
        </section>}
        <Suspense fallback={<p>Carregando convites…</p>}><CompanyInvitations companies={companies} /></Suspense>
        </div>
      )}
    </main>
  )
}

function TextAction({ label, button, onSubmit, type = "text", disabled = false, initial = "" }: { label: string; button: string; onSubmit: (value: string) => Promise<boolean>; type?: string; disabled?: boolean; initial?: string }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const value = String(new FormData(form).get("value") ?? "").trim()
    if (value && await onSubmit(value)) form.reset()
  }
  return <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
    <label className="grid min-w-0 flex-1 gap-1 text-sm">{label}<input name="value" type={type} defaultValue={initial} required maxLength={type === "email" ? 254 : button === "Comentar" ? 2000 : 120} className={field} /></label>
    <button className="vq-btn-secondary" disabled={disabled}>{button}</button>
  </form>
}

function Team({ slug, settings, data, send, previewTransfer, loadMore }: { slug: string; settings: boolean; data: CompanyData; send: Send; previewTransfer: (userId: string) => Promise<TransferPreview | null>; loadMore: () => Promise<void> }) {
  const owner = data.role === "OWNER"
  const manager = data.role !== "MEMBER"
  const canWrite = data.access?.mode !== "read-only"
  const [confirmation, setConfirmation] = useState<({ action: "transfer"; preview: TransferPreview } | { action: "remove" }) & { member: Member } | null>(null)
  const [checkingTransfer, setCheckingTransfer] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  return <section className="vq-company-compact vq-mobile-compact-card vq-surface space-y-5 p-5">
    <h2 className="text-xl font-semibold">{settings ? "Configurações da empresa" : "Equipe"}</h2>
    {settings && <p>Empresa: {data.organization.name}</p>}
    {(!settings || manager) && <p>{data.totalMembers ?? data.members.length} de {data.organization.memberLimit} vagas ocupadas{typeof data.reserved === "number" && ` · ${data.reserved} reservadas`}</p>}
    {settings && owner && canWrite && <TextAction key={data.organization.name} label="Nome da empresa" initial={data.organization.name} button="Renomear" onSubmit={(name) => send({ action: "rename", name })} />}
    {settings && owner && <h3 className="font-semibold">Transferir propriedade</h3>}
    {manager && <Link className="vq-btn-secondary" href={`/companies?inviteCompany=${slug}`}>Gerenciar convites</Link>}
    <ul className="space-y-3">{data.members.map((member) => {
      const self = member.userId === data.userId
      return <li key={member.userId} className="vq-company-row flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] p-3">
        <span className="min-w-0 break-words">{member.user.name} · {roles[member.role]}{self ? " · Você" : ""}</span>
        <div className="flex flex-wrap gap-2">
          {owner && !self && <>
            {!settings && canWrite && <button className="vq-btn-secondary" onClick={() => send({ action: "role", userId: member.userId, role: member.role === "ADMIN" ? "MEMBER" : "ADMIN" })}>{member.role === "ADMIN" ? "Tornar membro" : "Tornar administrador"}</button>}
            <button className="vq-btn-secondary" disabled={checkingTransfer} onClick={async () => {
              setConfirmation(null)
              setCheckingTransfer(true)
              try {
                const preview = await previewTransfer(member.userId)
                if (preview) setConfirmation({ action: "transfer", member, preview })
              } finally { setCheckingTransfer(false) }
            }}>Transferir propriedade</button>
          </>}
          {!settings && member.role !== "OWNER" && (self || owner || (manager && member.role === "MEMBER")) && <button className="vq-btn-danger" onClick={() => setConfirmation({ action: "remove", member })}>{self ? "Sair da empresa" : "Remover"}</button>}
        </div>
      </li>
    })}</ul>
    {data.nextCursor && <button className="vq-btn-secondary" disabled={loadingMore} onClick={async () => {
      setLoadingMore(true)
      try { await loadMore() } finally { setLoadingMore(false) }
    }}>Carregar mais membros</button>}
    {confirmation && <div className="rounded-lg border border-[var(--border)] p-3">
      <p>{confirmation.action === "transfer" ? "Transferir propriedade para" : "Remover acesso de"} {confirmation.member.user.name}?</p>
      {confirmation.action === "transfer" && <p className="mt-2 text-sm text-[var(--muted)]">{confirmation.preview.activates
        ? "A empresa ficará ativa com o Pro do novo proprietário. Sua assinatura pessoal não será transferida."
        : confirmation.preview.reason === "slot_inactive"
          ? "A empresa ficará somente para consulta: o novo proprietário já usa a vaga em outra empresa."
          : "A empresa ficará somente para consulta: o novo proprietário não tem Pro ativo."}</p>}
      <button className="vq-btn-secondary mt-2" onClick={() => setConfirmation(null)}>Cancelar</button>{" "}
      <button className="vq-btn-danger mt-2" onClick={async () => {
        const input = { action: confirmation.action, userId: confirmation.member.userId,
          ...(confirmation.action === "transfer" ? { expectedActive: confirmation.preview.activates } : {}) }
        if (await send(input)) setConfirmation(null)
      }}>Confirmar</button>
    </div>}

  </section>
}
