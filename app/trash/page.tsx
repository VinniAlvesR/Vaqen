"use client"

import { MobileSheet, useMobileViewport } from "@/components/MobileSheet"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { companySlugFromPath } from "@/lib/company-navigation"
import { useCallback, useEffect, useMemo, useState } from "react"
import { AlertTriangle, Check, Clock3, Ellipsis, RotateCcw, Search, SlidersHorizontal, SquareCheck, Trash2, X } from "lucide-react"
import { useConfirm } from "@/components/ConfirmDialog"
import EmptyState from "@/components/EmptyState"
import PageHeader from "@/components/PageHeader"
import { useReadLane } from "@/hooks/useReadLane"
import { afterMobilePanelClose, dismissMobilePanel, rememberMobilePanelTrigger } from "@/lib/mobile-panel-history"

type TrashType = "client" | "project" | "task" | "subtask" | "checklist"
type TrashItem = {
  id: string
  name: string
  type: TrashType
  version?: number
  deletedAt: string
  expiresAt: string
  daysRemaining: number
  parentName: string | null
  restoreImpact: Array<{ id: string; type: TrashType; name: string }>
  deleteImpact: { projects: number; tasks: number }
}
type Counts = { total: number; clients: number; projects: number; tasks: number; subtasks?: number; checklists?: number; expiringSoon: number }
type Notice = { type: "success" | "error"; message: string; href?: string }

const typeLabels: Record<TrashType, string> = { client: "Cliente", project: "Projeto", task: "Tarefa", subtask: "Subtarefa", checklist: "Checklist" }
const filterLabels = { all: "Todos", client: "Clientes", project: "Projetos", task: "Tarefas", subtask: "Subtarefas", checklist: "Checklist" } as const
type TrashFilter = keyof typeof filterLabels

function countForFilter(counts: Counts, filter: TrashFilter) {
  return filter === "all" ? counts.total : counts[`${filter}s` as "clients" | "projects" | "tasks"]
}

export default function TrashPage() {
  const slug = companySlugFromPath(usePathname())
  const companyApi = slug ? "/api/companies/" + encodeURIComponent(slug) : ""
  const [companyName, setCompanyName] = useState("")
  const confirmAction = useConfirm()
  const mobile = useMobileViewport()
  const [items, setItems] = useState<TrashItem[]>([])
  const [counts, setCounts] = useState<Counts>({ total: 0, clients: 0, projects: 0, tasks: 0, expiringSoon: 0 })
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [retentionDays, setRetentionDays] = useState(30)
  const [filter, setFilter] = useState<TrashFilter>("all")
  const [sort, setSort] = useState("expires-asc")
  const [searchInput, setSearchInput] = useState("")
  const [query, setQuery] = useState("")
  const [selectionMode, setSelectionMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const queryKey = JSON.stringify([companyApi, filter, query, sort])
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null)
  const read = useReadLane(queryKey)

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchInput.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  const fetchTrash = useCallback(async (pageNumber = 1, append = false) => {
    const signal = read.start()
    if (signal.aborted) return
    if (append) setLoadingMore(true)
    else setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ page: String(pageNumber), limit: "12", entity: filter, sort })
      if (query) params.set("q", query)
      const response = await fetch(`${companyApi ? companyApi + "/trash" : "/api/trash"}?${params.toString()}`, { cache: "no-store", signal })
      const body = await response.json().catch(() => null)
      if (signal.aborted) return
      if (!response.ok) throw new Error(body?.error?.message || body?.error || "Não foi possível carregar a lixeira.")
      if (companyApi) setCompanyName(body.organization.name)
      setItems((current) => append ? [...current, ...body.items] : body.items)
      setCounts(body.counts)
      setHasMore(body.hasMore)
      setRetentionDays(body.retentionDays ?? 30)
      setPage(pageNumber)
      setLoadedQuery(queryKey)
    } catch (cause) {
      if (signal.aborted) return
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar a lixeira.")
    } finally {
      if (!signal.aborted) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [companyApi, filter, query, queryKey, read, sort])

  useEffect(() => {
    const timer = window.setTimeout(() => { setSelected(new Set()); void fetchTrash(1) }, 0)
    const onChange = (event: Event) => {
      if ((event as CustomEvent).detail?.entity === "trash") void fetchTrash(1)
    }
    window.addEventListener("vaqen:data-changed", onChange)
    return () => { window.clearTimeout(timer); window.removeEventListener("vaqen:data-changed", onChange) }
  }, [fetchTrash])

  const selectedItems = useMemo(() => items.filter((item) => selected.has(itemKey(item))), [items, selected])
  const filtersActive = filter !== "all" || sort !== "expires-asc" || Boolean(query)

  function toggleSelection(item: TrashItem) {
    setSelected((current) => {
      const next = new Set(current)
      const key = itemKey(item)
      if (next.has(key)) next.delete(key)
      else if (next.size < 100) next.add(key)
      return next
    })
  }

  function leaveSelection() {
    setSelectionMode(false)
    setSelected(new Set())
  }

  function toggleSelectionMode() {
    if (selectionMode) leaveSelection()
    else setSelectionMode(true)
  }

  function clearFilters() {
    setSearchInput("")
    setQuery("")
    setFilter("all")
    setSort("expires-asc")
  }

  async function restore(item: TrashItem) {
    if (item.restoreImpact.length) {
      const parents = item.restoreImpact.map((parent) => `${typeLabels[parent.type]} “${parent.name}”`).join(" e ")
      const confirmed = await confirmAction({ title: "Restaurar a hierarquia?", description: `${parents} também será restaurado para que o item volte a aparecer no Trabalho.`, confirmLabel: "Restaurar", variant: "primary" })
      if (!confirmed) return
    }
    await runAction("restore", [item])
  }

  async function permanentlyRemove(targets: TrashItem[]) {
    if (busy) return
    setBusy(true)
    try {
      const payload = { action: "trash", operation: "delete", items: targets.map(({ id, version }) => ({ id, version })) }
      const response = await fetch(companyApi, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, preview: true }) })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      const ok = await confirmAction({ title: "Excluir definitivamente da empresa?", variant: "danger", confirmationText: "EXCLUIR",
        description: targets.length + " item(ns) selecionado(s) e " + result.impact + " registro(s) relacionado(s), incluindo " + result.projects + " projeto(s) e " + result.tasks + " tarefa(s). Essa ação é irreversível para toda a equipe.",
        confirmLabel: "Excluir definitivamente" })
      if (ok) await runAction("delete", targets, result.impact)
    } catch (cause) {
      setNotice({ type: "error", message: cause instanceof Error ? cause.message : "Não foi possível verificar o impacto." })
    } finally { setBusy(false) }
  }

  async function remove(item: TrashItem) {
    if (companyApi) return permanentlyRemove([item])
    const isParent = item.type !== "task"
    const impact = deleteImpactText([item])
    const confirmed = await confirmAction({
      title: "Excluir definitivamente?",
      description: `Esta ação não pode ser desfeita.${impact ? ` ${impact}` : ""}`,
      confirmLabel: "Excluir definitivamente", variant: "danger", confirmationText: isParent ? "EXCLUIR" : undefined,
    })
    if (confirmed) await runAction("delete", [item])
  }

  async function bulkAction(action: "restore" | "delete") {
    if (!selectedItems.length) return
    if (companyApi && action === "delete") return permanentlyRemove(selectedItems)
    const parents = selectedItems.flatMap((item) => item.restoreImpact)
    const description = action === "restore"
      ? `${selectedItems.length} itens serão restaurados.${parents.length ? ` A hierarquia necessária (${parents.length} itens) também será recuperada.` : ""}`
      : `Esta ação não pode ser desfeita. ${deleteImpactText(selectedItems)}`
    const confirmed = await confirmAction({
      title: action === "restore" ? "Restaurar selecionados?" : "Excluir selecionados definitivamente?",
      description, confirmLabel: action === "restore" ? "Restaurar" : "Excluir definitivamente",
      variant: action === "restore" ? "primary" : "danger", confirmationText: action === "delete" ? "EXCLUIR" : undefined,
    })
    if (confirmed) await runAction(action, selectedItems)
  }

  async function runAction(action: "restore" | "delete", targets: TrashItem[], impact?: number) {
    setBusy(true)
    setNotice(null)
    try {
      const response = await fetch(companyApi || "/api/trash/actions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(companyApi ? { action: "trash", operation: action, items: targets.map(({ id, version }) => ({ id, version })),
          ...(action === "delete" ? { impact, confirmation: "EXCLUIR" } : {}) } : { action, items: targets.map(({ id, type }) => ({ id, type })) }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error?.message || body?.error || "Não foi possível concluir a ação.")
      const removedKeys = new Set(targets.map(itemKey))
      setItems((current) => current.filter((item) => !removedKeys.has(itemKey(item))))
      leaveSelection()
      const restoredToArchive = action === "restore" && body.restoredToArchive
      setNotice({
        type: "success",
        message: action === "restore"
          ? `${targets.length === 1 ? "Item restaurado" : `${targets.length} itens restaurados`}${restoredToArchive ? " em Arquivados" : ""}.`
          : targets.length === 1 ? "Item excluído definitivamente." : `${targets.length} itens excluídos definitivamente.`,
        href: action === "restore" ? slug ? `/companies/${slug}/projects?lifecycle=all` : `/work?${restoredToArchive ? "lifecycle=archived" : ""}` : undefined,
      })
      window.dispatchEvent(new CustomEvent("vaqen:data-changed", { detail: { entity: "trash" } }))
    } catch (cause) {
      setNotice({ type: "error", message: cause instanceof Error ? cause.message : "Não foi possível concluir a ação." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="vq-trash-page vq-page min-h-screen bg-[var(--background)]" data-vq-route-ready={!error && loadedQuery === queryKey ? "" : undefined} aria-busy={loading || loadingMore}>
      <div className="mx-auto max-w-6xl">
        {slug && <p className="vq-label break-words">{companyName || "Espaço da empresa"}</p>}
        <div className="hidden md:contents">
          <PageHeader title="Lixeira" description={`Itens excluídos permanecem disponíveis por ${retentionDays} dias antes da remoção definitiva.`} />
        </div>
        <header className="vq-trash-mobile-heading md:hidden">
          <h1>Lixeira</h1>
          <p className="vq-muted">Itens excluídos ficam aqui por {retentionDays} dias.</p>
          <p className="vq-trash-counts" role="status">
            <span>{counts.total} {counts.total === 1 ? "item" : "itens"}</span>
            {counts.expiringSoon > 0 && <span>{counts.expiringSoon} {counts.expiringSoon === 1 ? "expira" : "expiram"} em até 7 dias</span>}
          </p>
        </header>
        <section className="vq-surface mt-6 hidden gap-4 p-5 md:grid md:grid-cols-3">
          <Summary label="Itens na lixeira" value={counts.total} />
          <Summary label="Expiram em até 7 dias" value={counts.expiringSoon} attention={counts.expiringSoon > 0} />
          <div className="flex items-center gap-3 text-sm text-[var(--muted-strong)]"><Clock3 className="h-5 w-5 text-[var(--brand)]"/><span>A exclusão definitiva acontece automaticamente após {retentionDays} dias.</span></div>
        </section>

        {notice ? <NoticeView notice={notice} close={() => setNotice(null)} /> : null}

        {mobile && <MobileTrashToolbar company={Boolean(slug)} counts={counts} filter={filter} sort={sort} search={searchInput} selectionMode={selectionMode}
          onFilter={setFilter} onSort={setSort} onSearch={setSearchInput} onClear={clearFilters} onToggleSelection={toggleSelectionMode} />}
        <section className="vq-surface my-6 hidden p-4 sm:p-5 md:block" aria-label="Buscar e filtrar itens da lixeira">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <TrashSearch value={searchInput} onChange={setSearchInput} />
            <TrashSort value={sort} onChange={setSort} />
            <button onClick={toggleSelectionMode} className="vq-btn-secondary">{selectionMode ? "Sair da seleção" : "Selecionar"}</button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {(Object.keys(filterLabels) as TrashFilter[]).filter(key => slug || !["subtask", "checklist"].includes(key)).map((value) => <button key={value} onClick={() => setFilter(value)} className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${filter === value ? "bg-[var(--brand)] text-white" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--muted-strong)] hover:bg-[var(--surface-subtle)]"}`}>{filterLabels[value]} <span className="ml-1 opacity-75">{countForFilter(counts, value)}</span></button>)}
            {filtersActive ? <button onClick={clearFilters} className="ml-auto text-sm font-semibold text-[var(--brand)]">Limpar filtros</button> : null}
          </div>
          {filtersActive ? <div className="mt-3 flex flex-wrap gap-2">{query ? <Chip label={`Busca: ${query}`} onRemove={() => setSearchInput("")}/> : null}{filter !== "all" ? <Chip label={filterLabels[filter]} onRemove={() => setFilter("all")}/> : null}{sort !== "expires-asc" ? <Chip label={sort === "deleted-desc" ? "Mais recentes" : "Ordem alfabética"} onRemove={() => setSort("expires-asc")}/> : null}</div> : null}
        </section>

        {selectionMode ? <SelectionBar count={selected.size} disabled={busy} onRestore={() => bulkAction("restore")} onDelete={() => bulkAction("delete")} /> : null}
        {error ? <ErrorState message={error} retry={() => fetchTrash(1)} /> : loadedQuery !== queryKey ? <TrashSkeleton /> : items.length === 0 ? <div className="vq-trash-empty contents"><EmptyState title={filtersActive ? "Nenhum item encontrado" : "Lixeira vazia"} description={filtersActive ? "Tente ajustar a busca ou limpar os filtros." : "Itens movidos para a lixeira aparecerão aqui durante o período de retenção."}/></div> : <>
          <div className="vq-trash-list space-y-3">{items.map((item) => <TrashCard key={itemKey(item)} item={item} mobile={mobile} selectionMode={selectionMode} selected={selected.has(itemKey(item))} busy={busy} onSelect={() => toggleSelection(item)} onRestore={() => restore(item)} onDelete={() => remove(item)}/>)}</div>
          {hasMore ? <div className="mt-8 flex justify-center"><button disabled={loading || loadingMore} onClick={() => fetchTrash(page + 1, true)} className="vq-btn-secondary">{loadingMore ? "Carregando..." : "Carregar mais"}</button></div> : null}
        </>}
      </div>
    </main>
  )
}

function TrashSearch({ value, onChange, mobile = false }: { value: string; onChange(value: string): void; mobile?: boolean }) {
  return <div className="vq-trash-search relative min-w-0 flex-1">
    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"/>
    <input aria-label="Buscar na lixeira" value={value} onChange={(event) => onChange(event.target.value)}
      placeholder={mobile ? "Buscar na lixeira" : "Buscar item, cliente ou projeto"}
      className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] py-2.5 pl-10 pr-10 text-sm outline-none focus:border-[var(--brand)]"/>
    {value && <button type="button" onClick={() => onChange("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--surface-subtle)]" aria-label="Limpar busca"><X size={15} aria-hidden="true"/></button>}
  </div>
}

function TrashSort({ value, onChange }: { value: string; onChange(value: string): void }) {
  return <select aria-label="Ordem dos itens" value={value} onChange={(event) => onChange(event.target.value)} className="vq-trash-sort rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-sm">
    <option value="expires-asc">Expiram primeiro</option><option value="deleted-desc">Excluídos recentemente</option><option value="name-asc">Nome</option>
  </select>
}

function MobileTrashToolbar({ company, counts, filter, sort, search, selectionMode, onFilter, onSort, onSearch, onClear, onToggleSelection }: {
  company: boolean; counts: Counts; filter: TrashFilter; sort: string; search: string; selectionMode: boolean
  onFilter(value: TrashFilter): void; onSort(value: string): void; onSearch(value: string): void; onClear(): void; onToggleSelection(): void
}) {
  const [open, setOpen] = useState(false)
  const active = filter !== "all" || sort !== "expires-asc"
  const selectionLabel = selectionMode ? "Sair da seleção" : "Selecionar itens"
  return <>
    <section className="vq-trash-mobile-toolbar md:hidden" aria-label="Buscar e filtrar itens da lixeira">
      <TrashSearch value={search} onChange={onSearch} mobile />
      <button type="button" className="vq-trash-icon vq-btn-secondary" data-active={active || undefined}
        aria-label={active ? "Filtros ativos" : "Filtros"} title="Filtros" aria-haspopup="dialog" onClick={(event) => { rememberMobilePanelTrigger(event.currentTarget); setOpen(true) }}>
        <SlidersHorizontal size={18} aria-hidden="true" />
      </button>
      <button type="button" className="vq-trash-icon vq-btn-secondary" aria-pressed={selectionMode}
        aria-label={selectionLabel} title={selectionLabel} onClick={onToggleSelection}>
        {selectionMode ? <X size={18} aria-hidden="true" /> : <SquareCheck size={18} aria-hidden="true" />}
      </button>
    </section>
    <MobileSheet title="Filtros da lixeira" open={open} close={() => setOpen(false)} lazy touchDismiss>
      <div className="vq-trash-sheet-fields">
        <label>
          <span>Tipo de item</span>
          <select value={filter} onChange={(event) => onFilter(event.target.value as TrashFilter)} className="vq-trash-sort rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-sm">
            {(Object.keys(filterLabels) as TrashFilter[]).filter(key => company || !["subtask", "checklist"].includes(key)).map((value) => <option key={value} value={value}>{filterLabels[value]} ({countForFilter(counts, value)})</option>)}
          </select>
        </label>
        <label>
          <span>Ordenar por</span>
          <TrashSort value={sort} onChange={onSort} />
        </label>
        <div className="vq-trash-sheet-actions">
          {(active || search) && <button type="button" className="vq-btn-secondary" onClick={onClear}>Limpar busca e filtros</button>}
          <button type="button" className="vq-btn-primary" onClick={() => dismissMobilePanel(() => setOpen(false))}>Concluir</button>
        </div>
      </div>
    </MobileSheet>
  </>
}

type TrashCardProps = { item: TrashItem; selectionMode: boolean; selected: boolean; busy: boolean; onSelect(): void; onRestore(): void; onDelete(): void }

function TrashCard({ mobile, ...props }: TrashCardProps & { mobile: boolean }) {
  const { item, selectionMode, selected, busy, onSelect, onRestore, onDelete } = props
  const urgency = item.daysRemaining <= 3 ? "critical" : item.daysRemaining <= 7 ? "warning" : "normal"
  const deleted = `Excluído em ${formatDateTime(item.deletedAt)}`
  const impact = item.restoreImpact.length ? `Ao restaurar, ${item.restoreImpact.map((parent) => parent.name).join(" e ")} também será recuperado.` : null
  return <article data-selected={selected || undefined} className={`vq-trash-compact vq-mobile-compact-card vq-surface p-4 sm:p-5 ${selected ? "ring-2 ring-[var(--brand)]" : ""}`}>
    {mobile && <MobileTrashRow {...props} />}
    <div className="hidden gap-3 md:flex">{selectionMode ? <button onClick={onSelect} className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${selected ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-[var(--border)]"}`} aria-label={selected ? "Remover da seleção" : "Selecionar item"}>{selected ? <Check size={15}/> : null}</button> : null}<div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-[var(--brand-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--brand)]">{typeLabels[item.type]}</span><h2 className="min-w-0 truncate text-base font-semibold text-[var(--foreground)]">{item.name}</h2></div>
      {item.parentName ? <p className="mt-1 text-sm text-[var(--muted-strong)]">Em {item.parentName}</p> : null}
      <div className="mt-3 grid gap-1 text-xs text-[var(--muted)] sm:grid-cols-2"><span>{deleted}</span><span>Exclusão definitiva em <time dateTime={item.expiresAt}>{formatDate(item.expiresAt)}</time></span></div>
      <p className={`mt-2 inline-flex items-center gap-1.5 text-xs font-semibold ${urgency === "critical" ? "text-red-600 dark:text-red-300" : urgency === "warning" ? "text-amber-700 dark:text-amber-300" : "text-[var(--muted-strong)]"}`}>{urgency !== "normal" ? <AlertTriangle size={14}/> : <Clock3 size={14}/>} {retentionText(item.daysRemaining)}</p>
      {impact && <p className="mt-2 rounded-lg bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--muted-strong)]">{impact}</p>}
    </div>{!selectionMode ? <div className="flex shrink-0 flex-col gap-2 sm:flex-row"><button disabled={busy} onClick={onRestore} className="vq-btn-primary"><RotateCcw size={15}/>Restaurar</button><button disabled={busy} onClick={onDelete} className="vq-btn-danger"><Trash2 size={15}/>Excluir</button></div> : null}</div>
  </article>
}

function MobileTrashRow({ item, selectionMode, selected, busy, onSelect, onRestore, onDelete }: TrashCardProps) {
  const [open, setOpen] = useState(false)
  const urgent = item.daysRemaining <= 7
  return <>
    <div className="vq-trash-mobile-row md:hidden" data-selection={selectionMode || undefined}>
      {selectionMode && <button type="button" className="vq-trash-icon vq-trash-checkbox vq-btn-secondary" aria-pressed={selected}
        aria-label={selected ? "Remover da seleção" : "Selecionar item"} onClick={onSelect}>
        <span className="vq-trash-checkbox-mark">{selected && <Check size={14} aria-hidden="true" />}</span>
      </button>}
      <div className="vq-trash-row-copy">
        <h2>{item.name}</h2>
        <p className="vq-trash-row-meta">{typeLabels[item.type]}{item.parentName ? ` · ${item.parentName}` : ""}</p>
        <p className="vq-trash-row-deadline" data-urgency={item.daysRemaining <= 3 ? "critical" : urgent ? "warning" : undefined}>
          <span>Até <time dateTime={item.expiresAt}>{formatDateShort(item.expiresAt)}</time></span>
          <span>{retentionText(item.daysRemaining)}</span>
        </p>
      </div>
      {!selectionMode && <>
        <button type="button" className="vq-trash-icon vq-trash-restore vq-btn-ghost" disabled={busy} aria-label="Restaurar" title="Restaurar" onClick={onRestore}>
          <RotateCcw size={18} aria-hidden="true" />
        </button>
        <button type="button" className="vq-trash-icon vq-btn-ghost" aria-label="Mais ações" title="Mais ações" aria-haspopup="dialog" onClick={(event) => { rememberMobilePanelTrigger(event.currentTarget); setOpen(true) }}>
          <Ellipsis size={20} aria-hidden="true" />
        </button>
      </>}
    </div>
    {open && !selectionMode && <MobileSheet title="Detalhes do item" open close={() => setOpen(false)} touchDismiss>
      <div className="vq-trash-sheet-fields">
        <div className="vq-trash-sheet-title">
          <h3 className="font-semibold">{item.name}</h3>
          <p className="vq-muted text-sm">{typeLabels[item.type]}{item.parentName ? ` · ${item.parentName}` : ""}</p>
        </div>
        <dl className="vq-trash-sheet-dates text-sm">
          <div><dt className="vq-muted">Excluído em</dt><dd><time dateTime={item.deletedAt}>{formatDateTime(item.deletedAt)}</time></dd></div>
          <div><dt className="vq-muted">Exclusão definitiva</dt><dd><time dateTime={item.expiresAt}>{formatDate(item.expiresAt)}</time></dd></div>
        </dl>
        {item.restoreImpact.length > 0 && <p className="vq-muted text-sm">A restauração também recupera: {item.restoreImpact.map((parent) => parent.name).join(", ")}.</p>}
        <button type="button" className="vq-btn-danger" disabled={busy} onClick={() => afterMobilePanelClose(onDelete)}>
          <Trash2 size={16} aria-hidden="true" />Excluir definitivamente
        </button>
      </div>
    </MobileSheet>}
  </>
}

function Summary({ label, value, attention }: { label: string; value: number; attention?: boolean }) { return <div><p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{label}</p><p className={`mt-1 text-2xl font-semibold ${attention ? "text-amber-700 dark:text-amber-300" : "text-[var(--foreground)]"}`}>{value}</p></div> }
function Chip({ label, onRemove }: { label: string; onRemove(): void }) { return <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-3 py-1 text-xs font-medium">{label}<button onClick={onRemove} aria-label={`Remover ${label}`}><X size={13}/></button></span> }
function SelectionBar({ count, disabled, onRestore, onDelete }: { count: number; disabled: boolean; onRestore(): void; onDelete(): void }) {
  return <div className="vq-mobile-trash-selection sticky top-3 z-20 mb-4 flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-raised)] p-3 shadow-lg sm:flex-row sm:items-center">
    <p className="flex-1 text-sm font-semibold">
      <span className="md:hidden">{count ? `${count} ${count === 1 ? "selecionado" : "selecionados"}` : "Até 100 itens"}</span>
      <span className="hidden md:inline">{count ? `${count} ${count === 1 ? "item selecionado" : "itens selecionados"}` : "Selecione até 100 itens"}</span>
    </p>
    <button disabled={!count || disabled} onClick={onRestore} className="vq-btn-secondary" aria-label="Restaurar selecionados"><RotateCcw size={15} aria-hidden="true" /><span>Restaurar<span className="hidden md:inline"> selecionados</span></span></button>
    <button disabled={!count || disabled} onClick={onDelete} className="vq-btn-danger" aria-label="Excluir definitivamente"><Trash2 size={15} aria-hidden="true" /><span>Excluir<span className="hidden md:inline"> definitivamente</span></span></button>
  </div>
}
function NoticeView({ notice, close }: { notice: Notice; close(): void }) { return <div className={`mt-5 flex items-center gap-3 rounded-xl border p-3 text-sm ${notice.type === "success" ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200" : "border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"}`}><span className="flex-1 font-medium">{notice.message}</span>{notice.href ? <Link href={notice.href} className="font-semibold underline">Abrir em Trabalho</Link> : null}<button onClick={close} aria-label="Fechar aviso"><X size={15}/></button></div> }
function ErrorState({ message, retry }: { message: string; retry(): void }) { return <div className="vq-trash-error vq-surface p-8 text-center"><AlertTriangle className="mx-auto h-8 w-8 text-red-500"/><h2 className="mt-3 font-semibold">Não foi possível carregar a lixeira</h2><p className="mt-1 text-sm text-[var(--muted)]">{message}</p><button onClick={retry} className="vq-btn-secondary mt-4">Tentar novamente</button></div> }
function TrashSkeleton() { return <div className="vq-trash-skeleton space-y-3" aria-label="Carregando lixeira">{Array.from({ length: 4 }, (_, index) => <div key={index} className="vq-surface animate-pulse p-5"><div className="h-5 w-2/5 rounded bg-[var(--surface-subtle)]"/><div className="mt-3 h-4 w-3/5 rounded bg-[var(--surface-subtle)]"/><div className="mt-4 h-3 w-1/3 rounded bg-[var(--surface-subtle)]"/></div>)}</div> }
function itemKey(item: Pick<TrashItem, "id" | "type">) { return `${item.type}:${item.id}` }
function formatDate(value: string) { return new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(new Date(value)) }
function formatDateShort(value: string) { return new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).format(new Date(value)) }
function formatDateTime(value: string) { return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value)) }
function retentionText(days: number) { return days <= 0 ? "Exclusão definitiva pendente" : days === 1 ? "1 dia restante" : `${days} dias restantes` }
function deleteImpactText(items: TrashItem[]) { const projects = items.reduce((sum, item) => sum + item.deleteImpact.projects, 0); const tasks = items.reduce((sum, item) => sum + item.deleteImpact.tasks, 0); const parts = [projects ? `${projects} ${projects === 1 ? "projeto relacionado" : "projetos relacionados"}` : "", tasks ? `${tasks} ${tasks === 1 ? "tarefa relacionada" : "tarefas relacionadas"}` : ""].filter(Boolean); return parts.length ? `${parts.join(" e ")} também serão excluídos.` : "" }
