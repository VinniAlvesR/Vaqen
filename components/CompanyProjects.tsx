"use client"

import { companyRecordsChanged, Completion, RecordActions } from "@/components/CompanyActions"
import { ChevronRight } from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useCallback, useDeferredValue, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { MobileDisclosure, MobileListTabs, MobileSheet, ResponsiveFilters, useMobileViewport } from "@/components/MobileSheet"
import MobileSummary from "@/components/MobileSummary"
import PageHeader from "@/components/PageHeader"
import WorkTransfer from "@/components/WorkTransfer"
import WorkReuse from "@/components/WorkReuse"
import CompanyAccessNotice from "@/components/CompanyAccessNotice"
import type { CompanyAccess } from "@/types/company-plan"
import { companySections } from "@/lib/company-navigation"
import { afterMobilePanelClose } from "@/lib/mobile-panel-history"

type CompanyRole = "OWNER" | "ADMIN" | "MEMBER"
type ProjectRole = "LEAD" | "PARTICIPANT"
type EntryType = "CLIENT" | "PROJECT" | "TASK" | "CHECKLIST" | "SUBTASK"
type Visibility = "INTERNAL" | "RESTRICTED"
type Person = { userId: string; role: CompanyRole | ProjectRole; user: { name: string } }
type Phase = { id: string; name: string; position: number; dueDate: string | null }
type Milestone = { id: string; name: string; dueDate: string; phaseId: string | null; completedAt: string | null }
type Entry = {
  canManage?: boolean
  progress?: { total: number; completed: number }
  id: string
  type: EntryType
  name: string
  description: string | null
  email: string | null
  phone: string | null
  parentId: string | null
  projectId: string | null
  dueDate: string | null
  assigneeId: string | null
  collaboratorIds: string[]
  phaseId: string | null
  version: number
  visibility: Visibility
  completedAt: string | null
  archivedAt: string | null
}
type HistoryItem = { id: string; authorName: string; kind: string; message: string | null; createdAt: string }
type Cursor = { nextCursor?: string | null }
type CompanySpace = { organization: { name: string }; role: CompanyRole; access: CompanyAccess }
type Directory = Cursor & CompanySpace & { records: Entry[] }
type EntryDetails = Cursor & { record: Entry; children: Entry[]; canEdit: boolean; canManage: boolean }
type History = Cursor & { events: HistoryItem[] }
type People = Cursor & { members: Person[] }
type Summary = {
  total: number
  completed: number
  overdue: number
  unassigned: number
  byPhase: { phaseId: string | null; total: number; completed: number }[]
}
type ProjectData = Cursor & CompanySpace & {
  project: Entry
  userId: string
  canManage: boolean
  canEdit: boolean
  canRevokeProjectAccess?: boolean
  members: Person[]
  phases: Phase[]
  milestones: Milestone[]
  events: HistoryItem[]
  records: Entry[]
  summary?: Summary
  lead?: { userId: string; name: string } | null
  totalMembers?: number
}
type Command = Record<string, unknown>
type CommandResult = { id?: string }
type Submit = (command: Command) => Promise<CommandResult | null>

const field = "w-full min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
const surface = "vq-company-compact vq-mobile-compact-card vq-surface min-w-0 space-y-4 p-4 sm:p-5"
const visibilityLabel: Record<Visibility, string> = { INTERNAL: "Interno", RESTRICTED: "Restrito" }
const tabs = [
  ["overview", "Visão geral"],
  ["tasks", "Tarefas"],
  ["team", "Equipe"],
  ["history", "Histórico"],
] as const

class RequestError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

async function request<T>(url: string, options: { input?: Command; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetch(url, {
    cache: "no-store",
    signal: options.signal,
    ...(options.input && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.input) }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    throw new RequestError(typeof data?.error === "string" ? data.error : data?.error?.message ?? "Não foi possível concluir a operação.", response.status)
  }
  return data as T
}

function endpoint(path: string, params: Record<string, string | null> = {}) {
  const values = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) if (value) values.set(name, value)
  const query = values.toString()
  return query ? `${path}?${query}` : path
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "Não foi possível concluir a operação."
}

function lostAccess(error: unknown) {
  return error instanceof RequestError && [401, 403, 404].includes(error.status)
}

function uniqueBy<T>(current: T[], incoming: T[], id: (value: T) => string) {
  return [...new Map([...current, ...incoming].map((value) => [id(value), value])).values()]
}

const appendRecords = (current: Directory, incoming: Directory): Directory => ({
  ...incoming, records: uniqueBy(current.records, incoming.records, (entry) => entry.id),
})
const appendProject = (current: ProjectData, incoming: ProjectData): ProjectData => ({
  ...incoming,
  records: uniqueBy(current.records, incoming.records, (entry) => entry.id),
  members: uniqueBy(current.members, incoming.members, (person) => person.userId),
  events: uniqueBy(current.events, incoming.events, (item) => item.id),
})
const appendPeople = (current: People, incoming: People): People => ({
  ...incoming, members: uniqueBy(current.members, incoming.members, (person) => person.userId),
})
const appendHistory = (current: History, incoming: History): History => ({
  ...incoming, events: uniqueBy(current.events, incoming.events, (item) => item.id),
})
const appendChildren = (current: EntryDetails, incoming: EntryDetails): EntryDetails => ({
  ...incoming, children: uniqueBy(current.children, incoming.children, (entry) => entry.id),
})

function usePages<T extends Cursor>(
  url: string | null, merge: (current: T, incoming: T) => T, revision = 0, recheckOnFocus = false,
) {
  const key = `${url}:${revision}`
  const [change, setChange] = useState(0)
  const pagesLoaded = useRef({ key: "", count: 1 })
  const mergeRef = useRef(merge)
  useEffect(() => { mergeRef.current = merge }, [merge])
  useEffect(() => {
    if (!url) return
    const listener = (event: Event) => {
      if (url.startsWith((event as CustomEvent<string>).detail + "/")) setChange(value => value + 1)
    }
    window.addEventListener(companyRecordsChanged, listener)
    return () => window.removeEventListener(companyRecordsChanged, listener)
  }, [url])
  const [state, setState] = useState<{ key: string; data: T | null; error: string; loadingMore: boolean }>()
  const active = useRef<{ controller: AbortController; key: string; pending: boolean } | null>(null)

  useEffect(() => {
    if (!url) return
    const current = { controller: new AbortController(), key, pending: false }
    active.current = current
    let checking = true
    if (pagesLoaded.current.key !== key) pagesLoaded.current = { key, count: 1 }
    void request<T>(url, { signal: current.controller.signal }).then(async (first) => {
      let data = first
      for (let i = 1; i < pagesLoaded.current.count && data.nextCursor && !current.controller.signal.aborted; i++) {
        const next = await request<T>(url + (url.includes("?") ? "&" : "?") + "cursor=" + encodeURIComponent(data.nextCursor), { signal: current.controller.signal })
        data = mergeRef.current(data, next)
      }
      if (!current.controller.signal.aborted) setState({ key, data, error: "", loadingMore: false })
    }).catch((cause) => {
      if (!current.controller.signal.aborted) setState({ key, data: null, error: message(cause), loadingMore: false })
    }).finally(() => { checking = false })
    const checkAccess = async () => {
      if (checking || current.pending) return
      checking = true
      try {
        const fresh = await request<T>(url, { signal: current.controller.signal })
        if (current.controller.signal.aborted) return
        setState((previous) => {
          if (previous?.key !== key || !previous.data) return previous
          const oldAccess = previous.data as T & { canEdit?: boolean; canManage?: boolean; role?: CompanyRole; access?: CompanyAccess }
          const newAccess = fresh as typeof oldAccess
          return oldAccess.canEdit !== newAccess.canEdit || oldAccess.canManage !== newAccess.canManage || oldAccess.role !== newAccess.role ||
            oldAccess.access?.mode !== newAccess.access?.mode || oldAccess.access?.reason !== newAccess.access?.reason
            ? { key, data: fresh, error: "", loadingMore: false }
            : previous
        })
      } catch (cause) {
        if (!current.controller.signal.aborted && lostAccess(cause)) {
          setState({ key, data: null, error: message(cause), loadingMore: false })
        }
      } finally { checking = false }
    }
    if (recheckOnFocus) window.addEventListener("focus", checkAccess)
    return () => {
      current.controller.abort()
      if (active.current === current) active.current = null
      if (recheckOnFocus) window.removeEventListener("focus", checkAccess)
    }
  }, [url, key, recheckOnFocus, change])

  const current = state?.key === key ? state : null
  const nextCursor = current?.data?.nextCursor
  async function loadMore() {
    const job = active.current
    if (!url || !job || job.key !== key || job.pending || !nextCursor) return
    job.pending = true
    setState((previous) => previous?.key === key ? { ...previous, error: "", loadingMore: true } : previous)
    try {
      const next = await request<T>(`${url}${url.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(nextCursor)}`, { signal: job.controller.signal })
      if (!job.controller.signal.aborted) {
        pagesLoaded.current.count++
        setState((previous) => previous?.key === key && previous.data ? { ...previous, data: merge(previous.data, next), loadingMore: false } : previous)
      }
    } catch (error) {
      if (!job.controller.signal.aborted) {
        setState((previous) => previous?.key === key
          ? { ...previous, data: lostAccess(error) ? null : previous.data, error: message(error), loadingMore: false }
          : previous)
      }
    } finally { job.pending = false }
  }
  return { data: current?.data, error: current?.error, loading: Boolean(url && !current), loadingMore: current?.loadingMore ?? false, loadMore }
}

function useActions(base: string) {
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [conflict, setConflict] = useState(false)
  const active = useRef(false)
  const refresh = useCallback(() => {
    setError("")
    setConflict(false)
    setRevision((value) => value + 1)
  }, [])
  useEffect(() => {
    window.addEventListener("vaqen:data-changed", refresh)
    return () => window.removeEventListener("vaqen:data-changed", refresh)
  }, [refresh])
  const submit: Submit = async (input) => {
    if (active.current) return null
    active.current = true
    setBusy(true)
    setError("")
    setConflict(false)
    try {
      const result = await request<CommandResult>(base, { input })
      refresh()
      return result
    } catch (cause) {
      setError(message(cause))
      setConflict(cause instanceof RequestError && cause.status === 409)
      if (lostAccess(cause)) setRevision((value) => value + 1)
      return null
    } finally {
      active.current = false
      setBusy(false)
    }
  }
  return { revision, busy, error, conflict, submit, refresh }
}

function LoadMore({ enabled, loading, onClick, children = "Carregar mais" }: { enabled?: boolean; loading?: boolean; onClick: () => void; children?: ReactNode }) {
  if (!enabled) return null
  return <button className="vq-btn-secondary" type="button" disabled={loading} onClick={onClick}>{loading ? "Carregando…" : children}</button>
}

function ErrorMessage({ error, retry, conflict }: { error?: string; retry?: () => void; conflict?: boolean }) {
  if (!error) return null
  return <div role="alert" className="vq-surface flex flex-wrap items-center gap-3 border-red-600/50 p-3 text-sm">
    <span>{error}</span>
    {retry && <button className="vq-btn-secondary" type="button" onClick={retry}>{conflict ? "Recarregar versão atual" : "Tentar novamente"}</button>}
  </div>
}

function ReadState({ loading, error, retry }: { loading: boolean; error?: string; retry: () => void }) {
  if (loading) return <p role="status">Carregando…</p>
  return <ErrorMessage error={error} retry={retry} />
}

function value(form: FormData, name: string) { return String(form.get(name) ?? "").trim() }
function isoDate(date: string) { return date ? `${date}T12:00:00.000Z` : null }
function displayDate(date: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(date))
}

function SimpleCreate({ label, button, maxLength = 120, onSubmit }: { label: string; button: string; maxLength?: number; onSubmit: (name: string) => Promise<CommandResult | null> }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const name = value(new FormData(form), "name")
    if (name && await onSubmit(name)) form.reset()
  }
  return <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
    <label className="grid min-w-0 flex-1 gap-1 text-sm">{label}<input name="name" required maxLength={maxLength} className={field} /></label>
    <button className="vq-btn-secondary">{button}</button>
  </form>
}

export function CompanyNav({ slug }: { slug: string }) {
  const pathname = usePathname()
  return <nav aria-label="Navegação empresarial" className="hidden flex-wrap gap-2 md:flex">
    {companySections.map(({ segment, label }) => {
      const href = `/companies/${slug}/${segment}`
      const active = pathname === href || pathname.startsWith(`${href}/`)
      return <Link key={segment} aria-current={active ? "page" : undefined} className={active ? "vq-btn-primary" : "vq-btn-secondary"} href={href}>{label}</Link>
    })}
    <Link className="vq-btn-secondary" href="/companies">Trocar espaço</Link>
  </nav>
}

function ProjectListItem({ item, slug }: { item: Entry; slug: string }) {
  return <li className="vq-company-row vq-company-project-row flex min-w-0 items-center gap-2 rounded-lg border border-[var(--border)] p-3">
    <Link className="min-w-0 flex-1 break-words font-medium" href={`/companies/${slug}/projects/${item.id}`}>
      <span className="vq-company-project-name">{item.name}</span>
      <span className="mt-1 block text-sm font-normal text-[var(--muted)]">
        {visibilityLabel[item.visibility]} · {item.archivedAt ? "Arquivado" : item.completedAt ? "Concluído" : "Ativo"}
        {item.dueDate && " · " + displayDate(item.dueDate)}
      </span>
      {item.progress && <span className="mt-1 flex items-center gap-2 text-xs text-[var(--muted)]">
        <progress className="h-1.5 w-20 max-w-[35%] accent-[var(--brand)]" aria-label="Progresso" value={item.progress.completed} max={item.progress.total || 1}/>
        {item.progress.completed} de {item.progress.total} tarefas
      </span>}
    </Link>
    {item.canManage && <RecordActions item={item}/>}
  </li>
}

function CompanySearch({ initial }: { initial: string }) {
  const mobile = useMobileViewport()
  const timeout = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timeout.current), [])
  return <input type="search" className={field} name="q" defaultValue={initial} maxLength={120}
    onChange={event => {
      const query = event.currentTarget.value.trim()
      window.clearTimeout(timeout.current)
      if (mobile) return
      timeout.current = window.setTimeout(() => {
        const url = new URL(window.location.href)
        if (query) url.searchParams.set("q", query)
        else url.searchParams.delete("q")
        window.history.replaceState(null, "", url.pathname + url.search)
      }, 320)
    }}/>
}

function ClientProjects({ client, slug, base, archived, revision }: { client: Entry; slug: string; base: string; archived: boolean; revision: number }) {
  const mobile = useMobileViewport()
  const [open, setOpen] = useState(false)
  const [retry, setRetry] = useState(0)
  const params = useSearchParams()
  const detailParams = new URLSearchParams(params.toString())
  detailParams.set("client", client.id)
  const url = endpoint(`${base}/work`, { parentId: client.id, lifecycle: params.get("lifecycle") ?? (archived ? "all" : "active") })
  const page = usePages(open ? url : null, appendRecords, revision + retry)
  const href = `?${detailParams}`
  const label = client.name + (client.archivedAt ? " · Arquivado" : "")
  const projects = open && <div className="space-y-3 px-3 pb-3">
    <div className="flex items-center justify-between gap-3">
      <Link className="min-w-0 break-words text-sm underline" href={href} scroll={false}>Ver cliente e criar projeto</Link>
      {!mobile && client.canManage && <RecordActions item={client}/>}
    </div>
    <ReadState loading={page.loading} error={page.error} retry={() => setRetry((state) => state + 1)} />
    {page.data && <>
      {page.data.records.length === 0 && <p className="text-sm text-[var(--muted)]">Nenhum projeto disponível.</p>}
      <ul className="space-y-2">{page.data.records.map((item) => <ProjectListItem key={item.id} item={item} slug={slug} />)}</ul>
      <LoadMore enabled={Boolean(page.data.nextCursor)} loading={page.loadingMore} onClick={page.loadMore} />
    </>}
  </div>
  if (mobile) return <li className="vq-company-row vq-company-client-row">
    <div className="flex items-center gap-2 py-1">
      <button type="button" className="flex min-h-11 min-w-0 flex-1 items-center gap-1 text-left font-medium"
        aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <ChevronRight size={16} aria-hidden="true" className={open ? "shrink-0 rotate-90" : "shrink-0"}/>
        <span className="min-w-0 wrap-anywhere">{label}</span>
      </button>
      <RecordActions item={client} clientLink={{ href, canManage: client.canManage === true }}/>
    </div>
    {projects}
  </li>
  return <li className="vq-company-row vq-company-client-row rounded-lg border border-[var(--border)]">
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer break-words px-3 py-2 font-medium">{label}</summary>
      {projects}
    </details>
  </li>
}

function ProjectCreate({ slug, parentId, submit }: { slug: string; parentId: string | null; submit: Submit }) {
  const router = useRouter()
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = value(form, "name")
    if (!name) return
    const result = await submit({ action: "add", type: "PROJECT", parentId, name, visibility: value(form, "visibility") })
    if (result?.id) router.push(`/companies/${slug}/projects/${result.id}`)
  }
  return <form className="space-y-3" onSubmit={create}>
    <h3 className="font-semibold">{parentId ? "Criar projeto para este cliente" : "Criar projeto sem cliente"}</h3>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Nome do projeto<input name="name" required maxLength={120} className={field} /></label>
      <label className="grid gap-1 text-sm">Visibilidade<select name="visibility" defaultValue="RESTRICTED" className={field}>
        <option value="RESTRICTED">Restrito à equipe do projeto</option>
        <option value="INTERNAL">Interno, leitura para toda a empresa</option>
      </select></label>
    </div>
    <button className="vq-btn-primary">Criar projeto</button>
  </form>
}

function ClientDetails({ slug, base, id, revision, submit }: { slug: string; base: string; id: string; revision: number; submit: Submit }) {
  const [retry, setRetry] = useState(0)
  const pathname = usePathname()
  const params = useSearchParams()
  const close = new URLSearchParams(params.toString())
  close.delete("client")
  const page = usePages(endpoint(`${base}/records/${encodeURIComponent(id)}`, { lifecycle: params.get("lifecycle"), archived: params.get("archived") }), appendChildren, revision + retry)
  const details = page.data
  if (!details) return <ReadState loading={page.loading} error={page.error} retry={() => setRetry((state) => state + 1)} />
  if (details.record.type !== "CLIENT") return <p>Cliente não encontrado neste espaço.</p>
  const client = details.record
  return <div className={surface}>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="break-words text-xl font-semibold">{client.name}</h2>
      <Link className="vq-btn-secondary" href={close.size ? `${pathname}?${close}` : pathname} scroll={false}>Fechar cliente</Link>
    </header>
    <RecordForm key={`${client.id}/${client.version}`} entry={client} canEdit={details.canEdit} canManage={details.canManage} submit={submit} />
    {details.canManage && <RecordActions item={client}/>}
    {details.canEdit && !client.archivedAt && <MobileDisclosure title="Novo projeto neste cliente"><ProjectCreate slug={slug} parentId={client.id} submit={submit} /></MobileDisclosure>}
    <ul className="space-y-2">{details.children.map((item) => <ProjectListItem key={item.id} item={item} slug={slug} />)}</ul>
    <ErrorMessage error={page.error} />
    <LoadMore enabled={Boolean(details.nextCursor)} loading={page.loadingMore} onClick={page.loadMore} />
  </div>
}

function CompanyTabs({ slug, current }: { slug: string; current: "work" | "clients" | "projects" }) {
  return <MobileListTabs entries={[
    { label: "Tarefas", current: current === "work", href: `/companies/${slug}/work` },
    { label: "Projetos", current: current === "projects", href: `/companies/${slug}/projects` },
    { label: "Clientes", current: current === "clients", href: `/companies/${slug}/clients` },
  ]}/>
}

export function CompanyWork({ slug, view = "work" }: { slug: string; view?: "work" | "clients" | "projects" }) {
  const mobile = useMobileViewport()
  return mobile && view === "work" ? <CompanyQueue slug={slug} workList /> : <CompanyDirectory slug={slug} view={view} />
}

function CompanyDirectory({ slug, view }: { slug: string; view: "work" | "clients" | "projects" }) {
  const mobile = useMobileViewport()
  const [createOpen, setCreateOpen] = useState(false)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const base = `/api/companies/${encodeURIComponent(slug)}`
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const search = params.get("q") ?? ""
  const lifecycle = params.get("lifecycle") ?? (params.get("archived") === "true" ? "all" : "active")
  const archived = lifecycle === "all" || lifecycle === "archived"
  const clientId = params.get("client")
  const legacyId = clientId ? null : params.get("item")
  const actions = useActions(base)
  const page = usePages(endpoint(`${base}/${view}`, { q: search, lifecycle }), appendRecords, actions.revision, true)
  const canWrite = Boolean(page.data && page.data.access?.mode !== "read-only")
  const tools = page.data ? <div className="flex flex-wrap gap-2"><WorkTransfer company={slug} space={page.data.organization.name} q={search} parent={{ project: clientId ?? undefined }} allowImport={canWrite} />{canWrite && <WorkReuse company={slug} parent={{ project: clientId ?? undefined }} />}</div> : null
  const createForms = <>
    {view !== "projects" && <SimpleCreate label="Nome do cliente" button="Criar cliente" onSubmit={async (name) => {
      const result = await actions.submit({ action: "add", type: "CLIENT", parentId: null, name })
      if (result?.id) {
        setCreateOpen(false)
        router.push(endpoint(pathname, { client: result.id, q: search, lifecycle }))
      }
      return result
    }} />}
    {view !== "clients" && <ProjectCreate slug={slug} parentId={null} submit={actions.submit} />}
  </>
  return <main className="vq-company-page vq-page space-y-5" data-company-client-detail={mobile && Boolean(clientId) || undefined}>
    {mobile ? <>
      <header className="vq-compact-heading">
        <h1 className="text-xl font-semibold">Trabalho</h1>
        {page.data && !clientId && <div className="flex gap-1">
          <button type="button" className="vq-mobile-icon-button" aria-label="Mais opções de trabalho" onClick={() => setOptionsOpen(true)}>⋯</button>
          {canWrite && <button type="button" className="vq-btn-primary" onClick={() => setCreateOpen(true)}>Novo</button>}
        </div>}
      </header>
      <CompanyTabs slug={slug} current={view}/>
      <MobileSheet title="Opções de trabalho" open={optionsOpen} close={() => setOptionsOpen(false)} lazy>{tools}</MobileSheet>
      <MobileSheet title={view === "clients" ? "Novo cliente" : "Novo projeto"} open={canWrite && createOpen && !clientId} close={() => setCreateOpen(false)}>
        <fieldset disabled={actions.busy} className="min-w-0"><ErrorMessage error={actions.error}/>{createForms}</fieldset>
      </MobileSheet>
    </> : <>
    <PageHeader title={page.data?.organization.name ?? "Trabalho empresarial"} description="Clientes e projetos que ficam com a empresa." />
    <CompanyNav slug={slug} />
    {tools}</>}
    <CompanyAccessNotice access={page.data?.access} owner={page.data?.role === "OWNER"} />
    <ErrorMessage error={actions.error} conflict={actions.conflict} retry={actions.conflict ? actions.refresh : undefined} />
    {legacyId && <LegacyWorkLink slug={slug} base={base} item={legacyId} />}
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className={mobile && clientId ? "hidden" : mobile ? "min-w-0 space-y-3" : surface}>
        <h2 className={mobile ? "sr-only" : "text-xl font-semibold"}>{view === "clients" ? "Clientes" : view === "projects" ? "Projetos" : "Clientes e projetos"}</h2>
        {!mobile && view === "projects" && <Link href={`/companies/${slug}/clients`} className="text-sm underline">Para criar um projeto vinculado, abra o cliente.</Link>}
        <ResponsiveFilters title="Busca e filtros" closeOnSubmit><form key={lifecycle} className="space-y-3" onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          const href = endpoint(pathname, { q: value(form, "q").trim(), lifecycle: value(form, "lifecycle"), client: clientId })
          afterMobilePanelClose(() => router.push(href, { scroll: false }))
        }}>
          <label className="grid gap-1 text-sm">Buscar pelo nome<CompanySearch initial={search}/></label>
          <label className="grid gap-1 text-sm">Situação<select name="lifecycle" className={field} defaultValue={lifecycle}>
            <option value="active">Ativos</option>{view !== "clients" && <option value="completed">Concluídos</option>}
            <option value="archived">Arquivados</option><option value="all">Todos</option>
          </select></label>
          <button className="vq-btn-secondary">Aplicar filtros</button>
        </form></ResponsiveFilters>
        {!page.data && <ReadState loading={page.loading} error={page.error} retry={actions.refresh} />}
        {page.data && <>
          <ul className="space-y-2">{page.data.records.map((item) => item.type === "CLIENT"
            ? <ClientProjects key={item.id} client={item} slug={slug} base={base} archived={archived} revision={actions.revision} />
            : <ProjectListItem key={item.id} item={item} slug={slug} />)}</ul>
          {page.data.records.length === 0 && <p className="text-sm text-[var(--muted)]">Nenhum cliente ou projeto encontrado.</p>}
          <ErrorMessage error={page.error} />
          <LoadMore enabled={Boolean(page.data.nextCursor)} loading={page.loadingMore} onClick={page.loadMore} />
        </>}
      </div>
      {clientId ? <fieldset disabled={actions.busy} className={mobile ? "vq-company-mobile-detail" : "min-w-0"}>
        <ClientDetails key={clientId} slug={slug} base={base} id={clientId} revision={actions.revision} submit={actions.submit} />
      </fieldset> : !mobile && canWrite && <fieldset disabled={actions.busy} className={surface}>
        <h2 className="text-xl font-semibold">Adicionar ao trabalho</h2>
        {view !== "projects" && <SimpleCreate label="Nome do cliente" button="Criar cliente" onSubmit={async (name) => {
          const result = await actions.submit({ action: "add", type: "CLIENT", parentId: null, name })
          if (result?.id) router.push(endpoint(pathname, { client: result.id }))
          return result
        }} />}
        {view !== "clients" && <ProjectCreate slug={slug} parentId={null} submit={actions.submit} />}
      </fieldset>}
    </div>
  </main>
}

type Overview = CompanySpace & {
  activeProjects: number
  overdue: number
  unassigned: number
  milestones: { id: string; name: string; dueDate: string; project: { id: string; name: string } }[]
}

type Queue = Cursor & CompanySpace & {
  items: {
    id: string
    name: string
    dueDate: string | null
    responsibility: "ASSIGNEE" | "COLLABORATOR"
    version: number
    canEdit: boolean
    canManage: boolean
    completedAt: string | null
    project: { id: string; name: string } | null
  }[]
}
const appendQueue = (current: Queue, incoming: Queue): Queue => ({
  ...incoming, items: uniqueBy(current.items, incoming.items, (item) => item.id),
})
const queueBuckets = [
  ["overdue", "Atrasadas"], ["today", "Hoje"], ["future", "Futuras"], ["undated", "Sem prazo"],
] as const

export function CompanyOverview({ slug }: { slug: string }) {
  const [revision, refresh] = useState(0)
  const page = usePages<Overview & Cursor>(`/api/companies/${encodeURIComponent(slug)}/overview`, (_, incoming) => incoming, revision, true)
  const data = page.data
  const metrics = data ? [
    { label: "Projetos ativos", value: String(data.activeProjects) },
    { label: "Tarefas atrasadas", value: String(data.overdue), tone: data.overdue > 0 ? "danger" as const : undefined },
    { label: "Tarefas abertas sem responsável", value: String(data.unassigned) },
  ] : []
  return <main className="vq-company-page vq-page space-y-5">
    <PageHeader title={data?.organization.name ?? "Empresa"} description="Visão geral do trabalho compartilhado." />
    <CompanyNav slug={slug} />
    <CompanyAccessNotice access={data?.access} owner={data?.role === "OWNER"} />
    <ReadState loading={page.loading} error={page.error} retry={() => refresh((value) => value + 1)} />
    {data && <>
      <MobileSummary title="Resumo da empresa" items={metrics} />
      <dl aria-label="Resumo da empresa" className="hidden gap-3 md:grid md:grid-cols-3">
        {metrics.map(({ label, value }) => <div key={label} className={surface}>
          <dt>{label}</dt><dd className="text-2xl font-semibold">{value}</dd>
        </div>)}
      </dl>
      <section className={`vq-company-milestone-summary ${surface}`}>
        <h2 className="text-xl font-semibold">Marcos pendentes</h2>
        {data.milestones.length ? <ul className="space-y-2">
          {data.milestones.map((milestone) => <li key={milestone.id} className="vq-company-milestone-row flex flex-wrap justify-between gap-2">
            <Link className="break-words underline" href={`/companies/${slug}/projects/${milestone.project.id}`}>{milestone.name} · {milestone.project.name}</Link>
            <time dateTime={milestone.dueDate.slice(0, 10)}>{displayDate(milestone.dueDate)}</time>
          </li>)}
        </ul> : <p>Nenhum marco pendente nos projetos que você pode consultar.</p>}
      </section>
    </>}
  </main>
}

export function CompanyQueue({ slug, workList = false }: { slug: string; workList?: boolean }) {
  const mobile = useMobileViewport()
  const [creating, setCreating] = useState(false)
  const router = useRouter()
  const params = useSearchParams()
  const pathname = usePathname()
  const bucket = queueBuckets.find(([key]) => key === params.get("bucket"))?.[0] ?? "today"
  const status = params.get("status") === "completed" ? "completed" : "open"
  const q = params.get("q") ?? ""
  const [revision, refresh] = useState(0)
  const base = `/api/companies/${encodeURIComponent(slug)}`
  const page = usePages(endpoint(`${base}/queue`, { bucket, status, q }), appendQueue, revision, true)
  const canWrite = Boolean(page.data && page.data.access?.mode !== "read-only")
  const projects = usePages(canWrite && creating ? `${base}/projects` : null, appendRecords, revision)
  return <main className="vq-company-page vq-page space-y-5">
    {mobile ? <>
      <header className="vq-compact-heading"><h1 className="text-xl font-semibold">{workList ? "Trabalho" : "Hoje"} na empresa</h1>
        {canWrite && <button type="button" className="vq-btn-primary" onClick={() => setCreating(true)}>Novo</button>}
      </header>
      {workList && <CompanyTabs slug={slug} current="work"/>}
      <MobileSheet title="Escolha o projeto da tarefa" open={canWrite && creating} close={() => setCreating(false)}>
        <ReadState loading={projects.loading} error={projects.error} retry={() => refresh((value) => value + 1)} />
        {projects.data?.records.map((project) => <Link key={project.id} className="vq-mobile-menu-row" href={endpoint(`/companies/${slug}/projects/${project.id}`, { tab: "tasks", new: "task" })} onClick={() => setCreating(false)}>{project.name}</Link>)}
        {projects.data && !projects.data.records.length && <p className="vq-muted py-3 text-sm">Nenhum projeto disponível. Crie um projeto na aba Projetos antes de adicionar tarefas.</p>}
        <LoadMore enabled={Boolean(projects.data?.nextCursor)} loading={projects.loadingMore} onClick={projects.loadMore} />
      </MobileSheet>
    </> : <><PageHeader title={page.data?.organization.name ?? "Empresa"} description="Tarefas em que você é responsável ou colaborador." />
    <CompanyNav slug={slug} /></>}
    <CompanyAccessNotice access={page.data?.access} owner={page.data?.role === "OWNER"} />
    <section className={surface}>
      <h2 className="text-xl font-semibold">Minha fila</h2>
      <ResponsiveFilters title="Busca e filtros" closeOnSubmit><nav className="flex flex-wrap gap-2" aria-label="Prazo da tarefa">
        {queueBuckets.map(([key, label]) => <Link key={key} href={endpoint(pathname, { bucket: key, status, q })} scroll={false} data-vq-preserve-scroll aria-current={bucket === key ? "page" : undefined} className={bucket === key ? "vq-btn-primary" : "vq-btn-secondary"}>{label}</Link>)}
      </nav>
      <form key={`${bucket}/${status}`} className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const href = endpoint(pathname, { bucket, q: value(form, "q").trim(), status: value(form, "status") })
        afterMobilePanelClose(() => router.push(href, { scroll: false }))
      }}>
        <label className="grid min-w-0 flex-1 gap-1">Buscar tarefa<CompanySearch initial={q}/></label>
        <label className="grid gap-1">Situação<select className={field} name="status" defaultValue={status}><option value="open">Abertas</option><option value="completed">Concluídas</option></select></label>
        <button className="vq-btn-secondary">Aplicar filtros</button>
      </form></ResponsiveFilters>
      <ReadState loading={page.loading} error={page.error} retry={() => refresh((value) => value + 1)} />
      {page.data && <>
        {!page.data.items.length && <p>Nenhuma tarefa nesta categoria.</p>}
        <ul className="space-y-2">
          {page.data.items.map((task) => task.project && <li key={task.id} className="vq-company-row flex min-w-0 items-center gap-2 rounded-lg border border-[var(--border)] p-2">
            {task.canEdit && <Completion item={{ ...task, type: "TASK" }}/>}
            <div className="min-w-0 flex-1">
            <Link className="break-words font-medium underline" href={endpoint(`/companies/${slug}/projects/${task.project.id}`, { tab: "tasks", item: task.id })}>{task.name}</Link>
            <p className="break-words text-sm text-[var(--muted)]">{task.project.name} · {task.responsibility === "ASSIGNEE" ? "Responsável principal" : "Colaborador"}{task.dueDate && ` · ${displayDate(task.dueDate)}`}</p>
            </div>
            {task.canManage && <RecordActions item={{ ...task, type: "TASK" }}/>}
          </li>)}
        </ul>
        <LoadMore enabled={Boolean(page.data.nextCursor)} loading={page.loadingMore} onClick={page.loadMore} />
      </>}
    </section>
  </main>
}

function LegacyWorkLink({ slug, base, item }: { slug: string; base: string; item: string }) {
  const router = useRouter()
  const [retry, setRetry] = useState(0)
  const page = usePages(`${base}/records/${encodeURIComponent(item)}`, appendChildren, retry)
  const record = page.data?.record
  useEffect(() => {
    if (!record) return
    if (record.type === "CLIENT") {
      router.replace(endpoint(`/companies/${slug}/work`, { client: record.id }))
    } else if (record.type === "PROJECT") {
      router.replace(`/companies/${slug}/projects/${record.id}`)
    } else if (record.type === "TASK" && record.projectId) {
      router.replace(endpoint(`/companies/${slug}/projects/${record.projectId}`, { tab: "tasks", item: record.id }))
    }
  }, [record, router, slug])
  if (record && !["CLIENT", "PROJECT", "TASK"].includes(record.type)) return <p role="status">Abra este item a partir da tarefa principal.</p>
  return <ReadState loading={page.loading} error={page.error} retry={() => setRetry((value) => value + 1)} />
}

function PeoplePicker({ url, revision, selected, onChange, label, excluded = [] }: {
  url: string; revision: number; selected: string[]; onChange: (ids: string[]) => void; label: string; excluded?: string[]
}) {
  const [query, setQuery] = useState("")
  const [known, setKnown] = useState<Record<string, string>>({})
  const [retry, setRetry] = useState(0)
  const [opened, setOpened] = useState(false)
  const search = useDeferredValue(query.trim())
  const page = usePages<People>(opened ? `${url}${url.includes("?") ? "&" : "?"}q=${encodeURIComponent(search)}` : null, appendPeople, revision + retry)
  const people = page.data?.members ?? []
  function toggle(person: Person) {
    setKnown((current) => ({ ...current, [person.userId]: person.user.name }))
    onChange(selected.includes(person.userId) ? selected.filter((id) => id !== person.userId) : [...selected, person.userId])
  }
  return <details className="space-y-3 rounded-lg border border-[var(--border)] p-3" onToggle={(event) => setOpened(event.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">{label}{selected.length > 0 && ` (${selected.length})`}</summary>
    {selected.length > 0 && <ul className="flex flex-wrap gap-1">
      {selected.map((id) => {
        const name = known[id] ?? people.find((person) => person.userId === id)?.user.name ?? "Pessoa selecionada"
        return <li key={id}><button className="vq-btn-secondary" type="button" onClick={() => onChange(selected.filter((current) => current !== id))} aria-label={`Remover ${name}`}>{name} ×</button></li>
      })}
    </ul>}
    <label className="grid gap-1 text-sm">Buscar pessoas<input className={field} value={query} onChange={(event) => setQuery(event.target.value)} maxLength={120} /></label>
    <ReadState loading={page.loading} error={page.error} retry={() => setRetry((state) => state + 1)} />
    {page.data && <>
      <ul className="max-h-52 space-y-2 overflow-y-auto">{people.filter((person) => !excluded.includes(person.userId)).map((person) => <li key={person.userId}>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selected.includes(person.userId)} onChange={() => toggle(person)} />{person.user.name}</label>
      </li>)}</ul>
      {people.length === 0 && <p className="text-sm text-[var(--muted)]">Nenhuma pessoa encontrada.</p>}
      <LoadMore enabled={Boolean(page.data.nextCursor)} loading={page.loadingMore} onClick={page.loadMore} />
    </>}
  </details>
}

function RecordForm({ entry, canEdit, canManage, submit, peopleUrl, phases = [], revision = 0 }: {
  entry: Entry; canEdit: boolean; canManage: boolean; submit: Submit; peopleUrl?: string; phases?: Phase[]; revision?: number
}) {
  const [assignee, setAssignee] = useState(entry.assigneeId ? [entry.assigneeId] : [])
  const [collaborators, setCollaborators] = useState(entry.collaboratorIds ?? [])
  const [originalVisibility, setVisibility] = useState(entry.visibility)
  const [sharingConfirmed, setSharingConfirmed] = useState(false)
  const project = entry.type === "PROJECT"
  const task = entry.type === "TASK"
  const companyWide = project && entry.visibility === "RESTRICTED" && originalVisibility === "INTERNAL"
  if (!canEdit || entry.archivedAt) return <dl className="space-y-2 text-sm">
    {entry.description && <div><dt className="font-medium">Descrição</dt><dd className="whitespace-pre-wrap break-words">{entry.description}</dd></div>}
    {entry.email && <div><dt className="font-medium">E-mail</dt><dd className="break-all">{entry.email}</dd></div>}
    {entry.phone && <div><dt className="font-medium">Telefone</dt><dd>{entry.phone}</dd></div>}
    {entry.dueDate && <div><dt className="font-medium">Prazo</dt><dd>{displayDate(entry.dueDate)}</dd></div>}
    {entry.archivedAt && <div><dt className="font-medium">Situação</dt><dd>Arquivado</dd></div>}
  </dl>
  return <form className="space-y-3" onSubmit={(event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = value(form, "name")
    if (!name || (companyWide && !sharingConfirmed)) return
    const changes: Command = { name, description: value(form, "description") || null }
    if (entry.type === "CLIENT") Object.assign(changes, { email: value(form, "email") || null, phone: value(form, "phone") || null })
    if (project || task) changes.dueDate = isoDate(value(form, "dueDate"))
    if (project && canManage && entry.visibility !== originalVisibility) changes.visibility = originalVisibility
    if (task) Object.assign(changes, { phaseId: value(form, "phaseId") || null, assigneeId: assignee[0] ?? null, collaboratorIds: collaborators })
    void submit({ action: "edit", id: entry.id, version: entry.version, changes })
  }}>
    <label className="grid gap-1 text-sm">Nome<input name="name" required maxLength={120} defaultValue={entry.name} className={field} /></label>
    <label className="grid gap-1 text-sm">Descrição<textarea name="description" maxLength={4000} defaultValue={entry.description ?? ""} className={field} /></label>
    {entry.type === "CLIENT" && <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">E-mail<input name="email" type="email" defaultValue={entry.email ?? ""} className={field} /></label>
      <label className="grid gap-1 text-sm">Telefone<input name="phone" maxLength={40} defaultValue={entry.phone ?? ""} className={field} /></label>
    </div>}
    {(project || task) && <label className="grid gap-1 text-sm">Prazo<input name="dueDate" type="date" defaultValue={entry.dueDate?.slice(0, 10)} className={field} /></label>}
    {project && canManage && <label className="grid gap-1 text-sm">Visibilidade<select value={originalVisibility} onChange={(event) => {
      setVisibility(event.target.value === "INTERNAL" ? "INTERNAL" : "RESTRICTED")
      setSharingConfirmed(false)
    }} className={field}>
      <option value="RESTRICTED">Restrito à equipe do projeto</option>
      <option value="INTERNAL">Interno, leitura para toda a empresa</option>
    </select></label>}
    {companyWide && <label className="flex gap-2 rounded-lg border border-[var(--border)] p-3 text-sm">
      <input type="checkbox" checked={sharingConfirmed} onChange={(event) => setSharingConfirmed(event.target.checked)} />
      Entendo que todas as pessoas da empresa poderão consultar este projeto.
    </label>}
    {task && <>
      <label className="grid gap-1 text-sm">Etapa<select name="phaseId" defaultValue={entry.phaseId ?? ""} className={field}>
        <option value="">Sem etapa</option>
        {phases.map((phase) => <option value={phase.id} key={phase.id}>{phase.name}</option>)}
      </select></label>
      {peopleUrl && <>
        <PeoplePicker url={peopleUrl} revision={revision} selected={assignee} label="Responsável principal" onChange={(ids) => {
          const next = ids.slice(-1)
          setAssignee(next)
          setCollaborators((current) => current.filter((id) => id !== next[0]))
        }} />
        <PeoplePicker url={peopleUrl} revision={revision} selected={collaborators} onChange={setCollaborators} excluded={assignee} label="Colaboradores" />
      </>}
    </>}
    <button className="vq-btn-primary" disabled={companyWide && !sharingConfirmed}>Salvar alterações</button>
  </form>
}

function HistoryList({ events }: { events: HistoryItem[] }) {
  if (events.length === 0) return <p className="text-sm text-[var(--muted)]">Nenhuma atividade registrada.</p>
  return <ul className="space-y-2">{events.map((entry) => <li key={entry.id} className="vq-company-row space-y-1 break-words rounded-lg border border-[var(--border)] p-3 text-sm">
    <p><strong>{entry.authorName}</strong> · {entry.kind}</p>
    <time className="text-[var(--muted)]" dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString("pt-BR")}</time>
    {entry.message && <p className="whitespace-pre-wrap">{entry.message}</p>}
  </li>)}</ul>
}

function PhaseEditor({ projectId, phase, submit }: { projectId: string; phase?: Phase; submit: Submit }) {
  const [deleting, setDeleting] = useState(false)
  return <div className="space-y-3">
    <form className="space-y-3" onSubmit={async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const data = new FormData(form)
      const name = value(data, "name")
      const position = value(data, "position")
      if (name && await submit({
        action: "phase", projectId, id: phase?.id, name, dueDate: isoDate(value(data, "dueDate")),
        ...(position && { position: Number(position) }),
      }) && !phase) form.reset()
    }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1 text-sm">Nome da etapa<input className={field} name="name" required maxLength={120} defaultValue={phase?.name} /></label>
        <label className="grid gap-1 text-sm">Prazo da etapa<input className={field} name="dueDate" type="date" defaultValue={phase?.dueDate?.slice(0, 10)} /></label>
        <label className="grid gap-1 text-sm">Posição<input className={field} name="position" type="number" min={0} step={1} defaultValue={phase?.position} /></label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="vq-btn-secondary">{phase ? "Salvar etapa" : "Adicionar etapa"}</button>
        {phase && <button type="button" className="vq-btn-danger" onClick={() => setDeleting(true)}>Remover etapa</button>}
      </div>
    </form>
    {phase && deleting && <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
      <p className="text-sm">As tarefas desta etapa passam para Sem etapa.</p>
      <div className="flex flex-wrap gap-2">
        <button className="vq-btn-secondary" type="button" onClick={() => setDeleting(false)}>Cancelar</button>
        <button className="vq-btn-danger" type="button" onClick={async () => {
          if (await submit({ action: "phase", projectId, id: phase.id, remove: true })) setDeleting(false)
        }}>Confirmar remoção</button>
      </div>
    </div>}
  </div>
}

function MilestoneEditor({ projectId, milestone, phases, submit }: { projectId: string; milestone?: Milestone; phases: Phase[]; submit: Submit }) {
  const [deleting, setDeleting] = useState(false)
  return <div className="space-y-3">
    <form className="space-y-3" onSubmit={async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const data = new FormData(form)
      const name = value(data, "name")
      const dueDate = isoDate(value(data, "dueDate"))
      if (name && dueDate && await submit({
        action: "milestone", projectId, id: milestone?.id, name, dueDate, phaseId: value(data, "phaseId") || null,
      }) && !milestone) form.reset()
    }}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1 text-sm">Título do marco<input className={field} name="name" maxLength={120} required defaultValue={milestone?.name} /></label>
        <label className="grid gap-1 text-sm">Data-alvo<input className={field} name="dueDate" type="date" required defaultValue={milestone?.dueDate.slice(0, 10)} /></label>
        <label className="grid gap-1 text-sm">Etapa<select className={field} name="phaseId" defaultValue={milestone?.phaseId ?? ""}>
          <option value="">Sem etapa</option>
          {phases.map((phase) => <option key={phase.id} value={phase.id}>{phase.name}</option>)}
        </select></label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="vq-btn-secondary">{milestone ? "Salvar marco" : "Adicionar marco"}</button>
        {milestone && <>
          <button type="button" className="vq-btn-secondary" onClick={() => submit({ action: "milestone", projectId, id: milestone.id, completed: !milestone.completedAt })}>{milestone.completedAt ? "Reabrir marco" : "Concluir marco"}</button>
          <button type="button" className="vq-btn-danger" onClick={() => setDeleting(true)}>Remover marco</button>
        </>}
      </div>
    </form>
    {milestone && deleting && <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
      <p className="text-sm">Remover este marco do projeto?</p>
      <div className="flex flex-wrap gap-2">
        <button className="vq-btn-secondary" type="button" onClick={() => setDeleting(false)}>Cancelar</button>
        <button className="vq-btn-danger" type="button" onClick={async () => {
          if (await submit({ action: "milestone", projectId, id: milestone.id, remove: true })) setDeleting(false)
        }}>Confirmar remoção</button>
      </div>
    </div>}
  </div>
}

function ProjectOverview({ data, submit, slug }: { data: ProjectData; submit: Submit; slug: string }) {
  const { project, summary, phases, milestones } = data
  const canManage = data.canManage && !project.archivedAt && !project.completedAt
  const byPhase = new Map(summary?.byPhase.map((progress) => [progress.phaseId, progress]))
  const orderedPhases = [...phases].sort((first, second) => first.position - second.position || first.id.localeCompare(second.id))
  const orderedMilestones = [...milestones].sort((first, second) =>
    Number(Boolean(first.completedAt)) - Number(Boolean(second.completedAt)) || first.dueDate.localeCompare(second.dueDate),
  )
  const progress = summary ? [
    { label: "Tarefas", value: String(summary.total) },
    { label: "Concluídas", value: String(summary.completed) },
    { label: "Atrasadas", value: String(summary.overdue), tone: summary.overdue > 0 ? "danger" as const : undefined },
    { label: "Abertas sem responsável", value: String(summary.unassigned) },
  ] : []

  return <div className="vq-company-project-overview space-y-3 md:space-y-4">
    {summary && <MobileSummary title="Progresso do projeto" items={progress} />}
    <div className="vq-company-project-status flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm font-medium">{project.archivedAt ? "Arquivado" : project.completedAt ? "Projeto concluído" : "Projeto ativo"}</span>
      {data.canManage && <RecordActions item={project} primary/>}
    </div>
    {summary && <section className={`hidden md:block ${surface}`}>
      <h2 className="text-xl font-semibold">Progresso do projeto</h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {progress.map(({ label, value }) => <div key={label} className="rounded-lg border border-[var(--border)] p-3">
          <dt className="text-sm text-[var(--muted)]">{label}</dt>
          <dd className="mt-1 text-xl font-semibold">{value}</dd>
        </div>)}
      </dl>
    </section>}
    <section className={surface}>
      <h2 className="text-xl font-semibold">Dados do projeto</h2>
      {data.access?.mode !== "read-only" && <WorkReuse className="vq-company-project-reuse" company={slug} source={{ id: project.id, entity: "project", name: project.name, description: project.description }} canPublish={data.canManage} />}
      <p className="text-sm">Visibilidade: {visibilityLabel[project.visibility]}</p>
      <p className="text-sm">Liderança: {data.lead?.name ?? "Sem líder definido"}</p>
      <RecordForm key={`${project.id}/${project.version}`} entry={project} canEdit={canManage} canManage={data.canManage} submit={submit} />
    </section>
    <section className={surface}>
      <h2 className="text-xl font-semibold">Etapas</h2>
      {orderedPhases.map((phase) => {
        const { total = 0, completed = 0 } = byPhase.get(phase.id) ?? {}
        return <div key={phase.id} className="vq-company-row space-y-3 rounded-lg border border-[var(--border)] p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="break-words font-medium">{phase.name}</h3>
              {phase.dueDate && <p className="text-sm text-[var(--muted)]">Prazo em {displayDate(phase.dueDate)}</p>}
            </div>
            <span className="text-sm">{completed} de {total} tarefas</span>
          </div>
          {total > 0 && <progress className="h-2 w-full accent-[var(--brand)]" aria-label={`Progresso de ${phase.name}`} max={total} value={completed} />}
          {canManage && <details className="space-y-3"><summary className="cursor-pointer text-sm underline">Editar etapa</summary><PhaseEditor key={JSON.stringify(phase)} projectId={project.id} phase={phase} submit={submit} /></details>}
        </div>
      })}
      <p className="text-sm text-[var(--muted)]">Sem etapa · {byPhase.get(null)?.completed ?? 0} de {byPhase.get(null)?.total ?? 0} tarefas concluídas</p>
      {canManage && <details className="space-y-3"><summary className="cursor-pointer font-medium">Nova etapa</summary><PhaseEditor projectId={project.id} submit={submit} /></details>}
    </section>
    <section className={surface}>
      <h2 className="text-xl font-semibold">Marcos</h2>
      {orderedMilestones.length === 0 && <p className="text-sm text-[var(--muted)]">Nenhum marco cadastrado.</p>}
      <ul className="space-y-3">{orderedMilestones.map((milestone) => <li key={milestone.id} className="vq-company-row space-y-2 rounded-lg border border-[var(--border)] p-3">
        <p className="break-words font-medium">{milestone.name}</p>
        <p className="text-sm text-[var(--muted)]">{displayDate(milestone.dueDate)} · {milestone.completedAt ? "Concluído" : "Pendente"}{milestone.phaseId && ` · ${phases.find((phase) => phase.id === milestone.phaseId)?.name ?? "Sem etapa"}`}</p>
        {canManage && <details className="space-y-3"><summary className="cursor-pointer text-sm underline">Editar marco</summary><MilestoneEditor key={JSON.stringify(milestone)} projectId={project.id} milestone={milestone} phases={phases} submit={submit} /></details>}
      </li>)}</ul>
      {canManage && <details className="space-y-3"><summary className="cursor-pointer font-medium">Novo marco</summary><MilestoneEditor projectId={project.id} phases={phases} submit={submit} /></details>}
    </section>
  </div>
}

function ProjectTeam({ data, peopleUrl, revision, submit }: { data: ProjectData; peopleUrl: string; revision: number; submit: Submit }) {
  const [selected, setSelected] = useState<string[]>([])
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  const { project, members } = data
  const canManage = data.canManage && !project.completedAt && !project.archivedAt

  return <section className={surface}>
    <h2 className="text-xl font-semibold">Equipe do projeto</h2>
    {data.totalMembers !== undefined && <p className="text-sm text-[var(--muted)]">Pessoas na equipe: {data.totalMembers}</p>}
    {data.lead === null && <p className="text-sm text-[var(--muted)]">{canManage ? "Defina um líder para este projeto." : "Este projeto ainda não tem líder."}</p>}
    {members.length === 0 && <p className="text-sm text-[var(--muted)]">Nenhum participante encontrado.</p>}
    {canManage && !project.archivedAt && <form className="space-y-3" onSubmit={async (event) => {
      event.preventDefault()
      const role = value(new FormData(event.currentTarget), "role")
      if (selected[0] && await submit({ action: "projectMember", projectId: project.id, userId: selected[0], role })) setSelected([])
    }}>
      <PeoplePicker url={peopleUrl} revision={revision} selected={selected} onChange={(ids) => setSelected(ids.slice(-1))} label="Escolher pessoa da empresa" />
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-0 flex-1 gap-1 text-sm">Papel no projeto<select name="role" className={field}><option value="PARTICIPANT">Participante</option><option value="LEAD">Líder</option></select></label>
        <button className="vq-btn-primary" disabled={selected.length === 0}>Adicionar à equipe</button>
      </div>
    </form>}
    <ul className="space-y-3">{members.map((person) => <li key={person.userId} className="vq-company-row space-y-2 rounded-lg border border-[var(--border)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="break-words">{person.user.name} · {person.role === "LEAD" ? "Líder" : "Participante"}</span>
        {(data.canRevokeProjectAccess || canManage) && !project.archivedAt && <div className="flex flex-wrap gap-2">
          {canManage && <button className="vq-btn-secondary" type="button" onClick={() => submit({
            action: "projectMember", projectId: project.id, userId: person.userId, role: person.role === "LEAD" ? "PARTICIPANT" : "LEAD",
          })}>{person.role === "LEAD" ? "Tornar participante" : "Tornar líder"}</button>}
          <button className="vq-btn-danger" type="button" onClick={() => setConfirmRemove(person.userId)}>Remover</button>
        </div>}
      </div>
      {confirmRemove === person.userId && <div className="space-y-2">
        <p className="text-sm">As atribuições desta pessoa em tarefas abertas serão removidas. O histórico será preservado.</p>
        <div className="flex flex-wrap gap-2">
          <button className="vq-btn-secondary" type="button" onClick={() => setConfirmRemove(null)}>Cancelar</button>
          <button className="vq-btn-danger" type="button" onClick={async () => {
            if (await submit({ action: "projectMember", projectId: project.id, userId: person.userId, role: null })) setConfirmRemove(null)
          }}>Confirmar remoção</button>
        </div>
      </div>}
    </li>)}</ul>
  </section>
}

function TaskFilters({ projectUrl, filters, phases, peopleUrl, revision }: {
  projectUrl: string; filters: Record<string, string | null>; phases: Phase[]; peopleUrl: string; revision: number
}) {
  const router = useRouter()
  const [selected, setSelected] = useState(filters.person && !["me", "unassigned"].includes(filters.person) ? [filters.person] : [])
  const [personMode, setPersonMode] = useState(selected.length ? "person" : filters.person ?? "")
  return <form className="space-y-3" onSubmit={(event) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const href = endpoint(projectUrl, {
      tab: "tasks", q: value(data, "q"), phaseId: value(data, "phaseId"),
      lifecycle: value(data, "lifecycle"), status: value(data, "status"), person: personMode === "person" ? selected[0] ?? "" : personMode,
      dueFrom: value(data, "dueFrom"), dueTo: value(data, "dueTo"),
    })
    afterMobilePanelClose(() => router.push(href, { scroll: false }))
  }}>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <label className="grid gap-1 text-sm">Buscar tarefa<CompanySearch initial={filters.q ?? ""}/></label>
      <label className="grid gap-1 text-sm">Ciclo do registro<select name="lifecycle" className={field} defaultValue={filters.lifecycle ?? "active"}>
        <option value="active">Ativas</option><option value="archived">Arquivadas</option><option value="all">Todas</option>
      </select></label>
      <label className="grid gap-1 text-sm">Etapa<select className={field} name="phaseId" defaultValue={filters.phaseId ?? ""}>
        <option value="">Todas as etapas</option><option value="unassigned">Sem etapa</option>
        {phases.map((phase) => <option key={phase.id} value={phase.id}>{phase.name}</option>)}
      </select></label>
      <label className="grid gap-1 text-sm">Situação<select className={field} name="status" defaultValue={filters.status ?? ""}>
        <option value="">Todas as situações</option><option value="open">Abertas</option><option value="completed">Concluídas</option><option value="overdue">Atrasadas</option>
      </select></label>
      <label className="grid gap-1 text-sm">Pessoa<select className={field} value={personMode} onChange={(event) => setPersonMode(event.target.value)}>
        <option value="">Todas as pessoas</option><option value="me">Minhas tarefas</option><option value="unassigned">Sem responsável</option><option value="person">Escolher pessoa</option>
      </select></label>
      <label className="grid gap-1 text-sm">Prazo a partir de<input className={field} type="date" name="dueFrom" defaultValue={filters.dueFrom ?? ""} /></label>
      <label className="grid gap-1 text-sm">Prazo até<input className={field} type="date" name="dueTo" defaultValue={filters.dueTo ?? ""} /></label>
    </div>
    {personMode === "person" && <PeoplePicker url={peopleUrl} revision={revision} selected={selected} onChange={(ids) => setSelected(ids.slice(-1))} label="Filtrar por membro do projeto" />}
    <div className="flex flex-wrap gap-2">
      <button className="vq-btn-secondary">Aplicar filtros</button>
      {Object.values(filters).some(Boolean) && <Link className="vq-btn-secondary" href={`${projectUrl}?tab=tasks`} scroll={false} data-vq-preserve-scroll>Limpar filtros</Link>}
    </div>
  </form>
}

function TaskDetails({ base, slug, projectId, item, peopleUrl, phases, revision, submit, returnUrl, projectCanEdit, projectCanManage }: {
  base: string; slug: string; projectId: string; item: string; peopleUrl: string; phases: Phase[]; revision: number; submit: Submit; returnUrl: string
  projectCanEdit: boolean; projectCanManage: boolean
}) {
  const [retry, setRetry] = useState(0)
  const page = usePages(`${base}/records/${encodeURIComponent(item)}`, appendChildren, revision + retry)
  const details = page.data
  const matchesProject = details?.record.type === "TASK" && details.record.projectId === projectId
  const history = usePages(matchesProject ? `${base}/history/${encodeURIComponent(item)}` : null, appendHistory, revision + retry)
  if (!details) return <ReadState loading={page.loading} error={page.error} retry={() => setRetry((state) => state + 1)} />
  if (!matchesProject) return <div><p>Tarefa não encontrada neste projeto.</p><Link className="vq-btn-secondary" href={returnUrl}>Fechar tarefa</Link></div>
  const task = details.record
  const completed = (entry: Entry) => submit({ action: "edit", id: entry.id, version: entry.version, changes: { completed: !entry.completedAt } })
  const canEdit = projectCanEdit && details.canEdit && !task.archivedAt
  const canManage = projectCanManage && details.canManage
  return <section className={surface}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="break-words text-xl font-semibold">{task.name}</h2>
      <Link className="vq-btn-secondary" href={returnUrl} scroll={false}>Fechar tarefa</Link>
    </div>
    <RecordForm key={`${task.id}/${task.version}`} entry={task} canEdit={canEdit} canManage={canManage} peopleUrl={peopleUrl} phases={phases} revision={revision} submit={submit} />
    {canEdit && <WorkReuse company={slug} source={{ id: task.id, entity: "task", name: task.name, description: task.description }} />}
    <div className="flex flex-wrap gap-2">
      {canEdit && <button className="vq-btn-secondary" type="button" onClick={() => completed(task)}>{task.completedAt ? "Reabrir tarefa" : "Concluir tarefa"}</button>}
      {canManage && <RecordActions item={task}/>}
    </div>
    <h3 className="font-semibold">Subtarefas e checklist</h3>
    <ul className="space-y-2">{details.children.map((child) => <li key={child.id} className="vq-company-row space-y-2 rounded-lg border border-[var(--border)] p-3">
      <div className="flex items-center gap-1">{canEdit && <Completion item={child}/>}<p className="min-w-0 flex-1 break-words text-sm">{child.type === "SUBTASK" ? "Subtarefa" : "Checklist"} · <strong>{child.name}</strong>{child.completedAt && " · Concluído"}</p>
        {canManage && !task.archivedAt && <RecordActions item={child}/>}</div>
      {canEdit && !child.archivedAt && <details className="space-y-2">
        <summary className="cursor-pointer underline">Editar item</summary>
        <RecordForm key={`${child.id}/${child.version}`} entry={child} canEdit canManage={canManage} submit={submit} />
      </details>}
    </li>)}</ul>
    <ErrorMessage error={page.error} />
    <LoadMore enabled={Boolean(details.nextCursor)} loading={page.loadingMore} onClick={page.loadMore} />
    {canEdit && <>
      <SimpleCreate label="Nova subtarefa" button="Adicionar subtarefa" onSubmit={(name) => submit({ action: "add", type: "SUBTASK", parentId: task.id, name })} />
      <SimpleCreate label="Novo item de checklist" button="Adicionar item" onSubmit={(name) => submit({ action: "add", type: "CHECKLIST", parentId: task.id, name })} />
      <SimpleCreate label="Comentário" button="Comentar" maxLength={2000} onSubmit={(message) => submit({ action: "comment", id: task.id, message })} />
    </>}
    <h3 className="font-semibold">Histórico da tarefa</h3>
    <ReadState loading={history.loading} error={history.error} retry={() => setRetry((state) => state + 1)} />
    {history.data && <>
      <HistoryList events={history.data.events} />
      <LoadMore enabled={Boolean(history.data.nextCursor)} loading={history.loadingMore} onClick={history.loadMore} />
    </>}
  </section>
}

function TaskGroups({ data, taskUrl }: { data: ProjectData; taskUrl: (id: string) => string }) {
  const grouped = new Map<string | null, Entry[]>()
  for (const record of data.records) {
    const entries = grouped.get(record.phaseId)
    if (entries) entries.push(record)
    else grouped.set(record.phaseId, [record])
  }
  const phases = [...data.phases, { id: null, name: "Sem etapa" }]
  const membersById = new Map(data.members.map((person) => [person.userId, person.user.name]))
  if (!data.records.length) return <p className="text-sm text-[var(--muted)]">Nenhuma tarefa encontrada.</p>
  return <div className="space-y-3">
    {phases.map(({ id, name }) => {
      const tasks = grouped.get(id)
      if (!tasks?.length) return null
      return <details key={id ?? "unassigned"} open className="vq-company-task-group space-y-2 rounded-lg border border-[var(--border)] p-3">
        <summary className="cursor-pointer break-words font-medium">{name}</summary>
        <ul className="space-y-2">{tasks.map((task) => {
          const role = task.assigneeId === data.userId ? "Você é responsável" : task.collaboratorIds?.includes(data.userId) ? "Você colabora" : null
          const assignee = task.assigneeId ? membersById.get(task.assigneeId) ?? "Atribuída" : "Sem responsável"
          return <li key={task.id} className="vq-company-row flex min-w-0 items-center gap-2 break-words rounded-lg bg-[var(--surface-subtle)] p-2">
            {data.canEdit && <Completion item={task}/>}
            <div className="min-w-0 flex-1">
            <Link href={taskUrl(task.id)} className="font-medium underline" scroll={false}>{task.name}</Link>
            <p className="mt-1 text-sm text-[var(--muted)]">{task.archivedAt ? "Arquivada" : task.completedAt ? "Concluída" : "Aberta"} · {role ?? assignee}{task.dueDate && ` · ${displayDate(task.dueDate)}`}</p>
            </div>
            {data.canManage && !data.project.completedAt && !data.project.archivedAt && <RecordActions item={task}/>}
          </li>
        })}</ul>
      </details>
    })}
  </div>
}

export function CompanyProject({ slug, projectId }: { slug: string; projectId: string }) {
  const mobile = useMobileViewport()
  const [newTask, setNewTask] = useState(false)
  const base = `/api/companies/${encodeURIComponent(slug)}`
  const projectBase = `${base}/projects/${encodeURIComponent(projectId)}`
  const pathname = usePathname()
  const router = useRouter()
  const params = useSearchParams()
  const [memberSearch, setMemberSearch] = useState("")
  const memberQuery = useDeferredValue(memberSearch.trim())
  const requestedTab = params.get("tab")
  const tab = tabs.find(([id]) => id === requestedTab)?.[0] ?? "overview"
  const item = tab === "tasks" ? params.get("item") : null
  const filters = {
    q: params.get("q"), phaseId: params.get("phaseId"), person: params.get("person"),
    lifecycle: params.get("lifecycle"), shortcut: params.get("shortcut"),
    status: params.get("status"), dueFrom: params.get("dueFrom"), dueTo: params.get("dueTo"),
  }
  const action = useActions(base)
  const page = usePages(endpoint(projectBase, { tab, ...(tab === "tasks" ? filters : tab === "team" ? { q: memberQuery } : {}) }), appendProject, action.revision, true)
  const data = page.data
  const roster = `${projectBase}?tab=team`
  const taskUrl = (id?: string) => endpoint(pathname, { tab: "tasks", ...filters, item: id ?? null })
  const showCreate = mobile && (newTask || params.get("new") === "task")
  const closeCreate = () => { setNewTask(false); if (params.has("new")) router.replace(taskUrl(), { scroll: false }) }

  return <main className={`vq-company-page vq-page ${tab === "overview" ? "space-y-3 md:space-y-5" : "space-y-5"}`}>
    <PageHeader title={data?.project.name ?? "Projeto empresarial"} description={data ? data.organization.name : "Trabalho compartilhado"} />
    <CompanyNav slug={slug} />
    <CompanyAccessNotice access={data?.access} owner={data?.role === "OWNER"} />
    {data && <nav aria-label="Áreas do projeto" className="vq-company-project-tabs flex flex-wrap gap-2">
      {tabs.map(([id, name]) => <Link key={id} href={endpoint(pathname, { tab: id })} scroll={false} className={id === tab ? "vq-btn-primary" : "vq-btn-secondary"} aria-current={id === tab ? "page" : undefined}>{name}</Link>)}
    </nav>}
    <ErrorMessage error={action.error} conflict={action.conflict} retry={action.conflict ? action.refresh : undefined} />
    {data && tab === "team" && <label className="grid max-w-lg gap-1 text-sm">Buscar na equipe do projeto<input className={field} value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} maxLength={120} /></label>}
    <ReadState loading={page.loading} error={page.error} retry={action.refresh} />
    {data && <fieldset disabled={action.busy} className="min-w-0 space-y-4">
      {tab === "overview" && <ProjectOverview data={data} submit={action.submit} slug={slug} />}
      {tab === "team" && <ProjectTeam data={data} peopleUrl={`${base}/people`} revision={action.revision} submit={action.submit} />}
      {tab === "history" && <section className={surface}><h2 className="text-xl font-semibold">Histórico do projeto</h2><HistoryList events={data.events} /></section>}
      {tab === "tasks" && <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className={mobile && item ? "hidden" : surface}>
          <div className={mobile ? "vq-compact-heading" : undefined}><h2 className="text-xl font-semibold">Tarefas por etapa</h2>{mobile && data.canEdit && !data.project.archivedAt && <button className="vq-btn-primary" onClick={() => setNewTask(true)}>Novo</button>}</div>
          <nav aria-label="Atalhos de tarefas" className="flex min-w-0 gap-1 overflow-x-auto pb-1">
            {[["", "Todas"], ["mine", "Minhas tarefas"], ["overdue", "Atrasadas"], ["today", "Vencem hoje"], ["unassigned", "Sem responsável"], ["undated", "Sem prazo"]].map(([key, label]) =>
              <Link key={key} href={endpoint(pathname, { tab: "tasks", q: filters.q, shortcut: key || null })}
                className={`shrink-0 rounded-lg px-3 py-2 text-sm ${(filters.shortcut ?? "") === key ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand)]" : "text-[var(--muted-strong)]"}`}
                scroll={false}>{label}</Link>)}
          </nav>
          <ResponsiveFilters title="Busca e filtros" closeOnSubmit><TaskFilters key={JSON.stringify({ ...filters, q: undefined })} projectUrl={pathname} filters={filters} phases={data.phases} peopleUrl={roster} revision={action.revision} /></ResponsiveFilters>
          {data.canEdit && !data.project.archivedAt && (mobile
            ? <MobileSheet title="Nova tarefa" open={showCreate} close={closeCreate}>
                <ErrorMessage error={action.error} />
                <SimpleCreate label="Nome da tarefa" button="Criar tarefa" onSubmit={async (name) => {
                  const result = await action.submit({ action: "add", type: "TASK", parentId: projectId, name })
                  if (result?.id) { setNewTask(false); router.replace(taskUrl(result.id), { scroll: false }) }
                  return result
                }} />
              </MobileSheet>
            : <SimpleCreate label="Nome da tarefa" button="Criar tarefa" onSubmit={async (name) => {
                const result = await action.submit({ action: "add", type: "TASK", parentId: projectId, name })
                if (result?.id) router.push(taskUrl(result.id), { scroll: false })
                return result
              }} />)}
          {showCreate && (!data.canEdit || data.project.archivedAt) && <p className="vq-muted text-sm">Você não pode adicionar tarefas a este projeto.</p>}
          <TaskGroups data={data} taskUrl={(id) => `${taskUrl(id)}#company-task-detail`} />
          <LoadMore enabled={Boolean(data.nextCursor)} loading={page.loadingMore} onClick={page.loadMore}>Carregar mais tarefas</LoadMore>
        </section>
        {item && <div id="company-task-detail" className={mobile ? "vq-company-mobile-detail" : "order-first min-w-0 scroll-mt-24 xl:order-none"}>
          <TaskDetails key={item} base={base} slug={slug} projectId={projectId} item={item} peopleUrl={roster} phases={data.phases} revision={action.revision} submit={action.submit} returnUrl={taskUrl()} projectCanEdit={data.canEdit && !data.project.archivedAt} projectCanManage={data.canManage && !data.project.archivedAt && !data.project.completedAt} />
        </div>}
      </div>}
      {tab !== "tasks" && <LoadMore enabled={Boolean(data.nextCursor)} loading={page.loadingMore} onClick={page.loadMore} />}
    </fieldset>}
  </main>
}
