"use client"

import { MobileListTabs, MobileSheet, useMobileViewport } from "@/components/MobileSheet"
import WorkTransfer from "@/components/WorkTransfer"
import WorkReuse from "@/components/WorkReuse"
import WorkStarter from "@/components/WorkStarter"

import Link from "next/link"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { DndContext, DragEndEvent, PointerSensor, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core"
import { Archive, BriefcaseBusiness, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Filter, FolderKanban, GripVertical, LayoutList, Menu, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Plus, Search, X } from "lucide-react"
import WorkDetailPanel from "@/components/work/WorkDetailPanel"
import SavedViewsMenu, { WorkspaceViewItem } from "@/components/work/SavedViewsMenu"
import { openQuickCreate, WORK_CONTEXT_CREATE_EVENT } from "@/lib/quick-create-context"
import { afterMobilePanelClose, dismissMobilePanel, rememberMobilePanelTrigger } from "@/lib/mobile-panel-history"
import { useReadLane } from "@/hooks/useReadLane"
import type { WorkspaceEntity, WorkspaceResponse, WorkspaceTask } from "@/types/workspace"

type Mode = "list" | "board"
type DetailTab = "summary" | "execution" | "conversation"
type Toast = { message: string; undo?: () => void }
const statuses = ["Pendente", "Em andamento", "Concluída"]
const filterKeys = ["q", "due", "status", "priority", "lifecycle", "clientId", "projectId", "groupBy", "sort"] as const
const resetFilters = () => ({
  ...Object.fromEntries(filterKeys.map((key) => [key, null])),
  lifecycle: "active", groupBy: "project", sort: "custom", viewId: null,
})

export default function WorkCenter() {
  const router = useRouter(); const pathname = usePathname(); const search = useSearchParams(); const searchRef = useRef<HTMLInputElement>(null)
  const mobile = useMobileViewport()
  const mobileList = search.get("list") === "clients" ? "clients" : search.get("list") === "projects" ? "projects" : "tasks"
  const [listRevision, setListRevision] = useState(0)
  const [reorderMode, setReorderMode] = useState(false)
  const [navigatorOpen, setNavigatorOpen] = useState(false)
  const [draftFilters, setDraftFilters] = useState<Record<string, string | null>>({})
  const listScroll = useRef<number | null>(null)
  const detailRef = useRef<HTMLElement>(null)
  const [data, setData] = useState<WorkspaceResponse | null>(null); const [loadedQuery, setLoadedQuery] = useState<string | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState("")
  const [mode, setMode] = useState<Mode>(search.get("mode") === "board" ? "board" : "list"); const [filtersOpen, setFiltersOpen] = useState(false); const [treeOpen, setTreeOpen] = useState(true)
  const [storageReady, setStorageReady] = useState(false)
  const [selectionMode, setSelectionMode] = useState(false); const [selected, setSelected] = useState<string[]>([]); const [expanded, setExpanded] = useState<string[]>([])
  const [detailResult, setDetail] = useState<{ key: string; value: Record<string, unknown> } | null>(null); const [views, setViews] = useState<WorkspaceViewItem[]>([]); const [toast, setToast] = useState<Toast | null>(null); const [searchValue, setSearchValue] = useState(search.get("q") || "")
  const requestedEntity = search.get("entity")
  const entity = requestedEntity === "client" || requestedEntity === "project" || requestedEntity === "task" ? requestedEntity : null
  const entityId = search.get("id"); const detailTab = (search.get("detailTab") as DetailTab) || "summary"; const activeViewId = search.get("viewId")
  const filters = useMemo(() => ({ q: search.get("q") || "", due: search.get("due") || "", status: search.get("status") || "", priority: search.get("priority") || "", lifecycle: search.get("lifecycle") || "active", clientId: search.get("clientId") || "", projectId: search.get("projectId") || "", groupBy: search.get("groupBy") || "project", sort: search.get("sort") || "custom" }), [search])
  const visibleFilters = { ...filters, ...Object.fromEntries(Object.entries(draftFilters).map(([key, value]) => [key, value ?? ""])) }

  // These parameters only drive client-side views; keep Next's URL hooks and Back
  // in sync without asking the server to render the same page again.
  const setParams = useCallback((changes: Record<string, string | null>, replace = false) => {
    const params = new URLSearchParams(window.location.search)
    Object.entries(changes).forEach(([key, value]) => { if (value) params.set(key, value); else params.delete(key) })
    const href = `${pathname}${params.size ? `?${params}` : ""}`
    if (href === window.location.pathname + window.location.search) return
    if (replace) window.history.replaceState(null, "", href)
    else window.history.pushState(null, "", href)
  }, [pathname])
  const proViews = data?.access.pro === true
  const viewsRead = useReadLane(String(proViews))
  const loadViews = useCallback(async () => {
    const signal = viewsRead.start()
    try {
      const response = await fetch("/api/workspace/views", { signal, cache: "no-store" })
      if (response.ok) {
        const result = await response.json()
        if (!signal.aborted) setViews(result)
      }
    } catch { /* Keep the previously loaded views if refreshing fails. */ }
  }, [viewsRead])
  const listQuery = new URLSearchParams(search.toString())
  ;["entity", "id", "mode", "detailTab", "viewId", "list"].forEach((key) => listQuery.delete(key))
  const queryString = listQuery.toString()
  const waitingForList = loadedQuery !== queryString
  const listRead = useReadLane(queryString)
  const detailKey = entity && entityId ? `${entity}:${entityId}` : ""
  const detail = detailResult && detailResult.key === detailKey ? detailResult.value : null
  const detailRead = useReadLane(detailKey)
  const load = useCallback(async () => {
    const signal = listRead.start()
    if (signal.aborted) return
    setLoading(true); setError("")
    try {
      const response = await fetch(queryString ? `/api/workspace?${queryString}` : "/api/workspace", { signal, cache: "no-store" })
      if (!response.ok) throw new Error("Não foi possível carregar seu trabalho.")
      const result: WorkspaceResponse = await response.json()
      if (!signal.aborted) { setData(result); setLoadedQuery(queryString) }
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : "Erro inesperado")
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [listRead, queryString])
  const loadDetail = useCallback(async () => {
    if (!entity || !entityId) return
    const signal = detailRead.start()
    if (signal.aborted) return
    try {
      const response = await fetch(`/api/${entity}s/${encodeURIComponent(entityId)}`, { signal, cache: "no-store" })
      const result = response.ok ? await response.json() : { error: true }
      if (!signal.aborted) setDetail({ key: detailKey, value: result })
    } catch { if (!signal.aborted) setDetail({ key: detailKey, value: { error: true } }) }
  }, [detailKey, detailRead, entity, entityId])

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(timer)
  }, [load])
  useEffect(() => {
    const timer = window.setTimeout(() => void loadDetail(), 0)
    return () => window.clearTimeout(timer)
  }, [loadDetail])
  useEffect(() => {
    if (!proViews) return
    const timer = window.setTimeout(() => void loadViews(), 0)
    return () => window.clearTimeout(timer)
  }, [loadViews, proViews])
  useEffect(() => { const listener = () => { load(); loadDetail(); setListRevision((value) => value + 1) }; window.addEventListener("vaqen:data-changed", listener); return () => window.removeEventListener("vaqen:data-changed", listener) }, [load, loadDetail])
  useEffect(() => {
    if (mobile && filtersOpen) return
    const timer = setTimeout(() => { if (searchValue !== filters.q) setParams({ q: searchValue || null, cursor: null }, true) }, 350)
    return () => clearTimeout(timer)
  }, [filters.q, filtersOpen, mobile, searchValue, setParams])
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved: unknown = JSON.parse(sessionStorage.getItem("vaqen:work:expanded") ?? "[]")
        if (Array.isArray(saved) && saved.every((id) => typeof id === "string")) setExpanded(saved)
        setTreeOpen(localStorage.getItem("vaqen:work:tree") !== "closed")
      } catch { /* Browser storage is optional. */ }
      setStorageReady(true)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])
  useEffect(() => {
    if (!storageReady) return
    try {
      sessionStorage.setItem("vaqen:work:expanded", JSON.stringify(expanded))
      localStorage.setItem("vaqen:work:tree", treeOpen ? "open" : "closed")
    } catch { /* Browser storage is optional. */ }
  }, [expanded, storageReady, treeOpen])
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 5000); return () => clearTimeout(timer) }, [toast])

  const detailProjectId = typeof detail?.projectId === "string" ? detail.projectId : undefined
  const createContextual = useCallback(() => { if (entity === "client" && entityId) openQuickCreate("/work", { entity: "project", parentId: entityId }); else if (entity === "project" && entityId) openQuickCreate("/work", { entity: "task", parentId: entityId }); else if (entity === "task") openQuickCreate("/work", { entity: "task", parentId: detailProjectId }); else if (mobile && mobileList !== "tasks") openQuickCreate("/work", { entity: mobileList === "clients" ? "client" : "project" }); else openQuickCreate("/work") }, [detailProjectId, entity, entityId, mobile, mobileList])
  useEffect(() => {
    window.addEventListener(WORK_CONTEXT_CREATE_EVENT, createContextual)
    return () => window.removeEventListener(WORK_CONTEXT_CREATE_EVENT, createContextual)
  }, [createContextual])
  useEffect(() => { function shortcut(event: KeyboardEvent) { if (mobile && (filtersOpen || navigatorOpen || document.querySelector("[data-vq-touch-panel][open]"))) return; const target = event.target as HTMLElement; const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName); if (!typing && event.key === "/") { event.preventDefault(); searchRef.current?.focus() } else if (!typing && event.key.toLowerCase() === "f") setFiltersOpen((value) => !value); else if (!typing && event.key.toLowerCase() === "n") createContextual(); else if (event.key === "Escape") { if (selectionMode) { setSelectionMode(false); setSelected([]) } else if (filtersOpen) setFiltersOpen(false); else if (entity) setParams({ entity: null, id: null, detailTab: null }) } } window.addEventListener("keydown", shortcut); return () => window.removeEventListener("keydown", shortcut) }, [createContextual, entity, filtersOpen, mobile, navigatorOpen, selectionMode, setParams])

  const groups = useMemo(() => groupTasks(data?.tasks ?? [], filters.groupBy), [data?.tasks, filters.groupBy]); const activeFilters = Object.entries(filters).filter(([key, value]) => value && !(["lifecycle", "groupBy", "sort"].includes(key) && ["active", "project", "custom"].includes(value)))
  const activeView = views.find((view) => view.id === activeViewId) ?? null; const viewDirty = Boolean(activeView && (activeView.mode !== mode || JSON.stringify(activeView.filters) !== JSON.stringify(filters)))

  useEffect(() => {
    if (!mobile || entityId || listScroll.current === null) return
    const top = listScroll.current
    listScroll.current = null
    window.scrollTo({ top, behavior: "instant" })
  }, [entityId, mobile])

  useEffect(() => {
    if (mobile && entityId) detailRef.current?.focus({ preventScroll: true })
  }, [entityId, mobile])

  useEffect(() => {
    const originalHref = window.location.href
    const restore = () => {
      if (window.location.href === originalHref) return
      const params = new URLSearchParams(window.location.search)
      setSearchValue(params.get("q") ?? "")
      setMode(params.get("mode") === "board" ? "board" : "list")
      if (mobile) { setFiltersOpen(false); setDraftFilters({}); setNavigatorOpen(false) }
    }
    window.addEventListener("popstate", restore)
    return () => window.removeEventListener("popstate", restore)
  }, [mobile, pathname, search])

  function selectEntity(type: WorkspaceEntity, id: string, extra: Record<string, string | null> = {}) { if (mobile && !entityId) listScroll.current = window.scrollY; setParams({ entity: type, id, detailTab: type === "task" ? "summary" : null, ...extra }) }
  function closeDetail() {
    if (mobile && listScroll.current !== null) {
      router.back()
      return
    }
    setParams({ entity: null, id: null, detailTab: null }, mobile)
  }
  function clearFilters() { setSearchValue(""); setParams(resetFilters()) }
  function stageFilters(changes: Record<string, string | null>) { setDraftFilters((current) => ({ ...current, ...changes })) }
  function closeMobileFilters(navigated?: boolean) {
    setFiltersOpen(false)
    const changes = { ...draftFilters, ...(searchValue !== filters.q ? { q: searchValue || null, cursor: null } : {}) }
    if (!navigated && Object.keys(changes).length) setParams(changes, true)
    setDraftFilters({})
  }
  function closeMobileOptions(action: () => void, navigate = false) {
    afterMobilePanelClose(() => { setNavigatorOpen(false); action() }, !navigate)
  }
  function showToast(message: string, undo?: () => void) { setToast({ message, undo }) }
  async function toggleTask(task: WorkspaceTask) { const response = await fetch(`/api/tasks/${task.id}/complete`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ completed: !task.completedAt }) }); if (response.ok) { showToast(task.completedAt ? "Tarefa reaberta." : "Tarefa concluída."); load() } else setError("Não foi possível atualizar a tarefa.") }
  async function bulk(action: unknown) { const response = await fetch("/api/workspace/tasks/bulk", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskIds: selected, action }) }); if (response.ok) { showToast(`${selected.length} tarefas atualizadas.`); setSelected([]); setSelectionMode(false); load() } else setError("Não foi possível atualizar as tarefas.") }
  async function reorder(entityType: WorkspaceEntity, id: string, targetId: string | null, placement: "before" | "after" | "first" | "last", parentId?: string | null) { const response = await fetch("/api/workspace/reorder", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entity: entityType, id, targetId, placement, ...(parentId !== undefined ? { parentId } : {}) }) }); if (response.ok) { load(); setListRevision((value) => value + 1) } else setError("Não foi possível salvar a nova ordem.") }
  function applyView(view: WorkspaceViewItem | null, preset?: Record<string, string>) {
    const next = view?.filters ?? preset ?? {}
    setSearchValue(next.q ?? "")
    setMode(view?.mode ?? "list")
    setParams({ ...resetFilters(), cursor: null, entity: null, id: null, detailTab: null, list: null, ...next, mode: view?.mode ?? "list", viewId: view?.id ?? null })
  }

  if (mobile) return <main className="vq-page vq-work vq-compact-work" data-detail={Boolean(entity && entityId)} data-vq-route-ready={!waitingForList && !error ? "" : undefined} aria-busy={loading || waitingForList}>
    <div className="vq-work-list">
      <header className="vq-compact-heading">
        <h1 className="text-xl font-semibold">Trabalho</h1>
        <div className="flex items-center gap-1">
          <button type="button" className="vq-mobile-icon-button" aria-label="Busca e filtros" onClick={(event) => { rememberMobilePanelTrigger(event.currentTarget); setFiltersOpen(true) }}><Search size={19}/></button>
          <button type="button" className="vq-mobile-icon-button" aria-label="Mais opções de trabalho" onClick={(event) => { rememberMobilePanelTrigger(event.currentTarget); setNavigatorOpen(true) }}><MoreHorizontal size={20}/></button>
          <button type="button" className="vq-btn-primary px-2" onClick={createContextual}><Plus size={17}/>Novo</button>
        </div>
      </header>
      <MobileListTabs entries={[
        { label: "Tarefas", current: mobileList === "tasks", select: () => changeList("tasks") },
        { label: "Projetos", current: mobileList === "projects", select: () => changeList("projects") },
        { label: "Clientes", current: mobileList === "clients", select: () => changeList("clients") },
      ]}/>
      {activeFilters.length > 0 && <button type="button" className="mt-2 min-h-11 text-sm text-[var(--muted-strong)]" onClick={(event) => { rememberMobilePanelTrigger(event.currentTarget); setFiltersOpen(true) }}>{activeFilters.length} filtros · Editar</button>}
      {reorderMode && <button type="button" className="vq-btn-secondary mt-2" onClick={() => setReorderMode(false)}>Concluir ordenação</button>}
      {mobileList === "tasks" ? <div>
        {selectionMode && <button type="button" className="vq-btn-secondary mt-2" onClick={() => { setSelectionMode(false); setSelected([]) }}>Sair da seleção</button>}
        {error ? <ErrorBox message={error} retry={() => load()}/> : waitingForList ? <Skeleton compact/> : mode === "board" ? data?.access.pro && data ? <Board mobile={mobile} tasks={data.tasks} open={(id) => selectEntity("task", id)} move={async (id, status) => { const response = await fetch("/api/workspace/tasks/bulk", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskIds: [id], action: { type: "status", value: status } }) }); if (response.ok) load(); else showToast("Não foi possível mover a tarefa.") }}/> : <ProLock/> : data?.tasks.length ? <TaskList groups={groups} custom={reorderMode && filters.sort === "custom"} selectionMode={selectionMode} selected={selected} select={(id) => setSelected((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id])} open={(id) => selectEntity("task", id)} toggle={toggleTask} reorder={reorder}/> : <Empty filtered={Boolean(activeFilters.length)} create={createContextual} hideCreate/>} {!waitingForList && data?.pageInfo.hasMore ? <div className="mt-5 text-center"><button onClick={() => setParams({ cursor: data.pageInfo.nextCursor })} disabled={loading} className="vq-btn-secondary">Próxima página</button></div> : null}{selectionMode && selected.length ? <BulkBar count={selected.length} close={() => { setSelectionMode(false); setSelected([]) }} action={bulk}/> : null}
      </div> : <>
        {error && <ErrorBox message={error} retry={() => { load(); setListRevision((value) => value + 1) }}/>}
        <MobileEntityList type={mobileList} filters={filters} revision={listRevision} showOrder={reorderMode}
          open={(id) => selectEntity(mobileList === "projects" ? "project" : "client", id)}
          reorder={reorder} create={createContextual} />
      </>}
    </div>
    <MobileSheet title="Busca e filtros" open={filtersOpen} close={closeMobileFilters} touchDismiss>
      <label className="block text-sm font-medium">Buscar {mobileList === "tasks" ? "tarefas" : mobileList === "projects" ? "projetos" : "clientes"}<input ref={searchRef} className="vq-input mt-1 w-full" type="search" value={searchValue} onChange={(event) => setSearchValue(event.target.value)} /></label>
      {mobileList === "tasks" ? <Filters filters={visibleFilters} setParams={stageFilters} clear={() => { setSearchValue(""); stageFilters(resetFilters()) }}/> : <div className="mt-3 grid gap-3">
        <Select label="Ciclo" value={visibleFilters.lifecycle} onChange={(value) => stageFilters({ lifecycle: value, viewId: null })} options={mobileList === "projects" ? [["active", "Ativos"], ["completed", "Concluídos"], ["archived", "Arquivados"], ["all", "Todos"]] : [["active", "Ativos"], ["archived", "Arquivados"], ["all", "Todos"]]}/>
        <Select label="Ordenar" value={visibleFilters.sort} onChange={(value) => stageFilters({ sort: value, viewId: null })} options={[["custom", "Personalizada"], ["createdAt", "Mais recentes"], ["updatedAt", "Atualizados recentemente"], ...(mobileList === "projects" ? [["dueDate", "Por prazo"], ["priority", "Por prioridade"]] : [])]}/>
        <button type="button" className="vq-btn-ghost" onClick={() => { setSearchValue(""); stageFilters(resetFilters()) }}>Limpar filtros</button>
      </div>}
      <button type="button" className="vq-btn-primary mt-4 w-full" onClick={() => dismissMobilePanel(closeMobileFilters)}>Ver resultados</button>
    </MobileSheet>
    <MobileSheet title="Opções de trabalho" open={navigatorOpen} close={() => setNavigatorOpen(false)} lazy touchDismiss>
      <div className="grid gap-3">
        {mobileList === "tasks" && <div className="flex flex-wrap gap-2">
          <button type="button" className="vq-btn-secondary" onClick={() => closeMobileOptions(() => { const next = mode === "list" ? "board" : "list"; setMode(next); setParams({ mode: next }) }, true)}>{mode === "list" ? "Abrir quadro Pro" : "Voltar à lista"}</button>
          {data?.access.pro && mode === "list" && <button type="button" className="vq-btn-secondary" onClick={() => closeMobileOptions(() => { setSelected([]); setSelectionMode(true); setReorderMode(false) })}>Selecionar tarefas</button>}
        </div>}
        {(mobileList !== "tasks" || mode === "list") && <button type="button" className="vq-btn-secondary" onClick={() => closeMobileOptions(() => {
          setReorderMode(true)
          setSelectionMode(false)
          setSelected([])
          setParams({ sort: "custom", cursor: null, q: null, viewId: null }, true)
          setSearchValue("")
        })}>Reordenar itens</button>}
        <SavedViewsMenu pro={Boolean(data?.access.pro)} views={views} activeId={activeViewId} dirty={viewDirty} currentMode={mode} currentFilters={filters} onApply={(view, preset) => closeMobileOptions(() => applyView(view, preset), true)} onChange={loadViews}/>
        <WorkStarter origin="work" showIntro={false} />
        <WorkTransfer space="Pessoal" q={filters.q} parent={{ client: filters.clientId, project: filters.clientId, task: filters.projectId }} />
        <WorkReuse parent={{ project: filters.clientId, task: filters.projectId }} />
        {mobileList === "tasks" && <details className="vq-compact-disclosure"><summary>Filtrar por cliente ou projeto</summary>
          <Tree mobile data={data} expanded={expanded} setExpanded={setExpanded} filters={filters}
            selectEntity={(_type, _id, extra) => closeMobileOptions(() => setParams({ ...extra, cursor: null }), true)}
            setParams={(changes) => closeMobileOptions(() => setParams(changes), true)} reorder={reorder} close={() => dismissMobilePanel(() => setNavigatorOpen(false))} />
        </details>}
      </div>
    </MobileSheet>
    {entity && entityId && <aside ref={detailRef} tabIndex={-1} aria-label="Detalhes do trabalho" className="vq-work-detail fixed inset-0 overflow-y-auto bg-[var(--surface)] p-4">
      <WorkDetailPanel entity={entity} data={detail} tab={detailTab} onTab={(value) => setParams({ detailTab: value }, true)} onClose={closeDetail} onCreate={createContextual} onRefresh={() => { load(); loadDetail(); setListRevision((value) => value + 1) }} onToast={showToast}/>
    </aside>}
    {toast && <ToastView toast={toast} close={() => setToast(null)}/>}
  </main>

  function changeList(list: "tasks" | "projects" | "clients") {
    if (list === mobileList) return
    setSearchValue("")
    setSelected([])
    setSelectionMode(false)
    setReorderMode(false)
    setParams({ list: list === "tasks" ? null : list, q: null, cursor: null, clientId: null, projectId: null, viewId: null, sort: null })
  }

  return <main data-vq-route-ready={!waitingForList && !error ? "" : undefined} aria-busy={loading || waitingForList} className="vq-page vq-work min-h-screen px-3 py-4 md:px-5 md:py-6" data-detail={Boolean(entity && entityId)}><header className="mx-auto mb-4 flex max-w-[1700px] items-end justify-between gap-3"><div><p className="vq-label">Organização</p><h1 className="mt-1 text-2xl font-semibold md:text-3xl">Trabalho</h1><p className="mt-1 text-sm text-[var(--muted)]">Clientes, projetos e tarefas no mesmo contexto.</p></div><button onClick={createContextual} className="vq-btn-primary hidden md:flex"><Plus size={17}/>Criar</button></header><div className="mx-auto mb-4 flex max-w-[1700px] flex-wrap gap-2"><WorkStarter origin="work" showIntro={!entity && !filters.q && !filters.due && !filters.status && !filters.priority && !filters.clientId && !filters.projectId && filters.lifecycle === "active"} /><WorkTransfer space="Pessoal" q={filters.q} parent={{ client: filters.clientId, project: filters.clientId, task: filters.projectId }} /><WorkReuse parent={{ project: filters.clientId, task: filters.projectId }} /></div>
    <section className={`work-center-grid mx-auto grid max-w-[1700px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-sm md:min-h-[calc(100dvh-10.5rem)] ${treeOpen ? entity && entityId ? "md:grid-cols-[260px_minmax(0,1fr)_360px]" : "md:grid-cols-[260px_minmax(0,1fr)]" : entity && entityId ? "md:grid-cols-[minmax(0,1fr)_360px]" : "md:grid-cols-1"}`}>{treeOpen ? <Tree data={data} expanded={expanded} setExpanded={setExpanded} filters={filters} selectEntity={selectEntity} setParams={setParams} reorder={reorder} close={() => setTreeOpen(false)}/> : null}
      <section className="vq-work-list min-w-0 p-3 md:p-5"><div className="vq-work-tools sticky top-16 z-20 -mx-1 bg-[var(--surface)]/95 px-1 pb-3 backdrop-blur md:top-0"><div className="vq-work-toolbar flex items-center gap-2"><button onClick={() => setTreeOpen((value) => !value)} className="hidden rounded-xl border border-[var(--border)] p-2.5 md:block" aria-label={treeOpen ? "Recolher navegador" : "Abrir navegador"}>{treeOpen ? <PanelLeftClose size={18}/> : <PanelLeftOpen size={18}/>}</button><button onClick={() => setNavigatorOpen(true)} className="vq-btn-secondary md:hidden"><Menu size={18}/>Navegar</button><label className="relative min-w-0 flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-[var(--muted)]"/><input ref={searchRef} value={searchValue} onChange={(event) => setSearchValue(event.target.value)} placeholder="Buscar cliente, projeto ou tarefa" className="w-full rounded-xl border border-[var(--border)] bg-[var(--background)] py-2.5 pl-9 pr-10 text-sm outline-none focus:border-[var(--brand)]"/>{searchValue ? <button onClick={() => setSearchValue("")} className="absolute right-2 top-2 rounded-lg p-1.5" aria-label="Limpar busca"><X size={15}/></button> : null}</label><button onClick={() => setFiltersOpen((value) => !value)} className={`vq-btn-secondary whitespace-nowrap ${filtersOpen ? "border-[var(--brand)] text-[var(--brand)]" : ""}`}><Filter size={16}/>Filtros{activeFilters.length ? <span className="rounded-full bg-[var(--brand)] px-1.5 text-[10px] text-white">{activeFilters.length}</span> : null}</button><button onClick={() => { const next = mode === "list" ? "board" : "list"; setMode(next); setParams({ mode: next }) }} className="vq-btn-secondary whitespace-nowrap"><LayoutList size={16}/>{mode === "list" ? "Quadro" : "Lista"}</button><SavedViewsMenu pro={Boolean(data?.access.pro)} views={views} activeId={activeViewId} dirty={viewDirty} currentMode={mode} currentFilters={filters} onApply={applyView} onChange={loadViews}/></div>{mobile ? <MobileSheet title="Filtros do trabalho" open={filtersOpen} close={() => setFiltersOpen(false)}><Filters filters={filters} setParams={(changes) => setParams(changes, true)} clear={clearFilters}/><button type="button" className="vq-btn-primary mt-4 w-full" onClick={() => setFiltersOpen(false)}>Ver resultados</button></MobileSheet> : filtersOpen ? <Filters filters={filters} setParams={setParams} clear={clearFilters}/> : null}{activeFilters.length ? <div className="mt-2 flex flex-wrap gap-2">{activeFilters.map(([key, value]) => <button key={key} onClick={() => { if (key === "q") setSearchValue(""); setParams({ [key]: null, viewId: null }) }} className="flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2.5 py-1 text-xs"><span>{filterLabel(key, value)}</span><X size={12}/></button>)}<button onClick={clearFilters} className="px-2 text-xs font-semibold text-[var(--brand)]">Limpar filtros</button></div> : null}<div className="mt-3 flex items-center gap-2 text-xs text-[var(--muted)]"><span>{data?.counts.openTasks ?? 0} abertas</span><span>·</span><span>{data?.counts.overdueTasks ?? 0} atrasadas</span>{data?.access.pro && mode === "list" ? <button onClick={() => { setSelectionMode((value) => !value); setSelected([]) }} className="ml-auto font-semibold text-[var(--brand)]">{selectionMode ? "Sair da seleção" : "Selecionar"}</button> : null}</div></div>
        {error ? <ErrorBox message={error} retry={() => load()}/> : waitingForList ? <Skeleton compact/> : mode === "board" ? data?.access.pro && data ? <Board mobile={mobile} tasks={data.tasks} open={(id) => selectEntity("task", id)} move={async (id, status) => { const response = await fetch("/api/workspace/tasks/bulk", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskIds: [id], action: { type: "status", value: status } }) }); if (response.ok) load(); else showToast("Não foi possível mover a tarefa.") }}/> : <ProLock/> : data?.tasks.length ? <TaskList groups={groups} custom={filters.sort === "custom"} selectionMode={selectionMode} selected={selected} select={(id) => setSelected((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id])} open={(id) => selectEntity("task", id)} toggle={toggleTask} reorder={reorder}/> : <Empty filtered={Boolean(activeFilters.length)} create={createContextual}/>} {!waitingForList && data?.pageInfo.hasMore ? <div className="mt-5 text-center"><button onClick={() => setParams({ cursor: data.pageInfo.nextCursor })} disabled={loading} className="vq-btn-secondary">Próxima página</button></div> : null}{selectionMode && selected.length ? <BulkBar count={selected.length} close={() => { setSelectionMode(false); setSelected([]) }} action={bulk}/> : null}
      </section>{entity && entityId ? <aside ref={detailRef} tabIndex={mobile ? -1 : undefined} aria-label="Detalhes do trabalho" className="vq-work-detail fixed inset-0 z-50 overflow-y-auto border-l border-[var(--border)] bg-[var(--surface)] p-4 md:static md:z-auto"><WorkDetailPanel entity={entity} data={detail} tab={detailTab} onTab={(value) => setParams({ detailTab: value }, mobile)} onClose={closeDetail} onCreate={createContextual} onRefresh={() => { load(); loadDetail() }} onToast={showToast}/></aside> : null}
    </section>{mobile && <MobileSheet title="Navegar pelo trabalho" open={navigatorOpen} close={() => setNavigatorOpen(false)}>
      <Tree mobile data={data} expanded={expanded} setExpanded={setExpanded} filters={filters} selectEntity={(type, id, extra) => { selectEntity(type, id, extra); setNavigatorOpen(false) }} setParams={setParams} reorder={reorder} close={() => setNavigatorOpen(false)} />
    </MobileSheet>}{toast ? <ToastView toast={toast} close={() => setToast(null)}/> : null}</main>
}

type MobileEntity = { id: string; name: string; clientId?: string | null; clientName?: string | null; company?: string | null; position: number; createdAt: string; updatedAt: string; priority?: string; dueDate?: string | null }

function MobileEntityList({ type, filters, revision, open, reorder, create, showOrder }: {
  type: "clients" | "projects"
  filters: Record<string, string>
  revision: number
  showOrder: boolean
  open: (id: string) => void
  reorder: (type: WorkspaceEntity, id: string, target: string | null, placement: "before" | "after", parentId?: string | null) => void
  create: () => void
}) {
  const query = new URLSearchParams({ lifecycle: filters.lifecycle, q: filters.q })
  const endpoint = `/api/${type}?${query}`
  const requestKey = `${endpoint}:${revision}`
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<{ key: string; items?: MobileEntity[]; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" })
        if (!response.ok) throw new Error("Não foi possível carregar a lista.")
        const items = await response.json()
        if (!controller.signal.aborted) setResult({ key: requestKey, items })
      } catch {
        if (!controller.signal.aborted) setResult({ key: requestKey, error: "Não foi possível carregar a lista." })
      }
    })()
    return () => controller.abort()
  }, [endpoint, requestKey, retry])
  if (result?.key !== requestKey) return <Skeleton compact/>
  if (result.error) return <ErrorBox message={result.error} retry={() => setRetry((value) => value + 1)}/>
  const items = [...(result.items ?? [])].sort((a, b) => {
    if (filters.sort === "createdAt" || filters.sort === "updatedAt") return b[filters.sort].localeCompare(a[filters.sort])
    if (filters.sort === "dueDate") return (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999")
    if (filters.sort === "priority") return ["Urgente", "Alta", "Média", "Baixa"].indexOf(a.priority ?? "") - ["Urgente", "Alta", "Média", "Baixa"].indexOf(b.priority ?? "")
    return a.position - b.position || a.name.localeCompare(b.name)
  })
  if (!items.length) return <Empty filtered={Boolean(filters.q || filters.lifecycle !== "active")} create={create} hideCreate/>
  return <ul className="mt-2 divide-y divide-[var(--border)]">
    {items.map((item) => {
      const peers = items.filter((peer) => type === "clients" || peer.clientId === item.clientId)
      const index = peers.findIndex((peer) => peer.id === item.id)
      const subtitle = type === "projects" ? item.clientName || "Sem cliente" : item.company
      return <li key={item.id} className="flex items-center gap-1">
        <button type="button" onClick={() => open(item.id)} className="min-h-12 min-w-0 flex-1 py-2 text-left">
          <span className="block truncate text-sm font-semibold">{item.name}</span>
          {subtitle && <span className="vq-muted block truncate text-xs">{subtitle}</span>}
        </button>
        {showOrder && filters.sort === "custom" && !filters.q && <OrderButtons first={index === 0} last={index === peers.length - 1}
          up={() => reorder(type === "projects" ? "project" : "client", item.id, peers[index - 1]?.id ?? null, "before", item.clientId)}
          down={() => reorder(type === "projects" ? "project" : "client", item.id, peers[index + 1]?.id ?? null, "after", item.clientId)}/>}
      </li>
    })}
  </ul>
}

function Filters({ filters, setParams, clear }: { filters: Record<string, string>; setParams(changes: Record<string, string | null>): void; clear(): void }) { return <div className="mt-3 grid gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3 sm:grid-cols-2 xl:grid-cols-5"><Select label="Prazo" value={filters.due} onChange={(value) => setParams({ due: value || null, cursor: null, viewId: null })} options={[["", "Em andamento"], ["overdue", "Atrasadas"], ["today", "Vencem hoje"], ["no-date", "Sem prazo"], ["recent", "Concluídas recentemente"]]}/><Select label="Prioridade" value={filters.priority} onChange={(value) => setParams({ priority: value || null, cursor: null, viewId: null })} options={[["", "Todas"], ["Urgente", "Urgente"], ["Alta", "Alta"], ["Média", "Média"], ["Baixa", "Baixa"]]}/><Select label="Ciclo" value={filters.lifecycle} onChange={(value) => setParams({ lifecycle: value, cursor: null, viewId: null })} options={[["active", "Ativos"], ["completed", "Concluídos"], ["archived", "Arquivados"], ["all", "Todo o ciclo"]]}/><Select label="Agrupar" value={filters.groupBy} onChange={(value) => setParams({ groupBy: value, viewId: null })} options={[["project", "Por projeto"], ["client", "Por cliente"], ["none", "Sem agrupamento"]]}/><Select label="Ordenar" value={filters.sort} onChange={(value) => setParams({ sort: value, cursor: null, viewId: null })} options={[["custom", "Personalizada"], ["dueDate", "Por prazo"], ["priority", "Por prioridade"], ["createdAt", "Mais recentes"], ["updatedAt", "Atualizadas recentemente"]]}/><button onClick={clear} className="text-left text-xs font-semibold text-[var(--brand)] sm:col-span-2 xl:col-span-5">Limpar todos os filtros</button></div> }
function Select({ label, value, options, onChange }: { label: string; value: string; options: string[][]; onChange(value: string): void }) { return <label className="text-xs font-semibold text-[var(--muted)]">{label}<select value={value} onChange={(event) => onChange(event.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--foreground)]">{options.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label> }

function Tree({ mobile, data, expanded, setExpanded, filters, selectEntity, setParams, reorder, close }: { mobile?: boolean; data: WorkspaceResponse | null; expanded: string[]; setExpanded(value: string[] | ((current: string[]) => string[])): void; filters: Record<string, string>; selectEntity(type: WorkspaceEntity, id: string, extra?: Record<string, string | null>): void; setParams(changes: Record<string, string | null>): void; reorder(type: WorkspaceEntity, id: string, target: string | null, placement: "before" | "after" | "first" | "last", parentId?: string | null): void; close(): void }) {
  const q = filters.q.trim().toLocaleLowerCase("pt-BR")
  const matches = (name: string) => name.toLocaleLowerCase("pt-BR").includes(q)
  const custom = filters.sort === "custom" && !q
  const groups = (data?.tree ?? []).filter(client => matches(client.name) || client.projects.some(project => matches(project.name)))
  function projectsFor(items: WorkspaceResponse["unassignedProjects"], clientId: string | null) {
    return items.map((project, index) => <div key={project.id} className="flex min-w-0 items-center gap-1">
      <button type="button" onClick={() => selectEntity("project", project.id, { projectId: project.id, clientId, cursor: null })}
        aria-current={filters.projectId === project.id ? "true" : undefined}
        className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-sm hover:bg-[var(--surface-subtle)] aria-current:bg-[var(--brand-soft)]">
        <FolderKanban size={14} className="shrink-0"/><span className="truncate">{project.name}</span>
        <span className="ml-auto shrink-0 text-xs text-[var(--muted)]">{project.archivedAt ? "Arquiv." : project.completedAt ? "Concluído" : project.openTasks}</span>
      </button>
      {custom && <OrderButtons first={index === 0} last={index === items.length - 1}
        up={() => reorder("project", project.id, items[index - 1]?.id ?? null, "before", clientId)}
        down={() => reorder("project", project.id, items[index + 1]?.id ?? null, "after", clientId)}/>}
    </div>)
  }
  const loose = (data?.unassignedProjects ?? []).filter(project => matches(project.name) || matches("Sem cliente"))
  const looseKey = "group:no-client"
  const looseOpen = !expanded.includes(looseKey) || Boolean(q)
  function toggle(key: string) {
    setExpanded((items) => items.includes(key) ? items.filter(id => id !== key) : [...items, key])
  }
  const clear = { clientId: null, projectId: null, entity: null, id: null, cursor: null }
  return <aside className={mobile ? "vq-mobile-work-tree" : "hidden border-r border-[var(--border)] p-3 md:block"}>
    <div className="flex items-center gap-2">
      <button onClick={() => setParams({ ...clear, lifecycle: "active" })} className="flex flex-1 items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-semibold hover:bg-[var(--surface-subtle)]"><BriefcaseBusiness size={17}/>Todo o trabalho</button>
      <button onClick={close} className="rounded-lg p-2 text-[var(--muted)]" aria-label="Recolher navegador"><ChevronLeft size={16}/></button>
    </div>
    <button onClick={() => setParams({ ...clear, lifecycle: filters.lifecycle === "archived" ? "active" : "archived" })} className="mt-2 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-[var(--surface-subtle)]"><Archive size={16}/>{filters.lifecycle === "archived" ? "Voltar aos ativos" : "Arquivados"}</button>
    <p className="mb-2 mt-5 px-3 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Clientes e projetos</p>
    <div className="max-h-[calc(100dvh-20rem)] space-y-1 overflow-y-auto">
      {loose.length > 0 && <div>
        <button type="button" aria-expanded={looseOpen} className="flex min-h-10 w-full items-center gap-2 px-2 text-sm font-semibold" onClick={() => toggle(looseKey)}>
          {looseOpen ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}Sem cliente
          <span className="ml-auto text-xs text-[var(--muted)]">{loose.reduce((sum, p) => sum + p.openTasks, 0)}</span>
        </button>
        {looseOpen && <div className="ml-4 border-l border-[var(--border)] pl-1">{projectsFor(loose, null)}</div>}
      </div>}
      {groups.map((client, index) => {
        const open = expanded.includes(client.id) || Boolean(q)
        return <div key={client.id}>
          <div className="flex items-center gap-1">
            <button aria-label={client.name} aria-expanded={open} onClick={() => toggle(client.id)} className="p-2">{open ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}</button>
            <button onClick={() => selectEntity("client", client.id, { clientId: client.id, projectId: null, cursor: null })} className="min-w-0 flex-1 truncate py-2 text-left text-sm font-semibold">{client.name}</button>
            <span className="text-xs text-[var(--muted)]">{client.openTasks}</span>
            {custom && <OrderButtons first={index === 0} last={index === groups.length - 1}
              up={() => reorder("client", client.id, groups[index - 1]?.id ?? null, "before")}
              down={() => reorder("client", client.id, groups[index + 1]?.id ?? null, "after")}/>}
          </div>
          {open && <div className="ml-4 border-l border-[var(--border)] pl-1">{projectsFor(client.projects.filter(p => matches(client.name) || matches(p.name)), client.id)}</div>}
        </div>
      })}
    </div>
  </aside>
}

function TaskList({ groups, custom, selectionMode, selected, select, open, toggle, reorder }: { groups: Array<[string, WorkspaceTask[]]>; custom: boolean; selectionMode: boolean; selected: string[]; select(id: string): void; open(id: string): void; toggle(task: WorkspaceTask): void; reorder(type: WorkspaceEntity, id: string, target: string | null, placement: "before" | "after" | "first" | "last", parentId?: string | null): void }) { return <div className="mt-4 space-y-5">{groups.map(([name, tasks]) => <section key={name}><h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">{name}</h2><div className="overflow-hidden rounded-xl border border-[var(--border)]">{tasks.map((task, index) => <div key={task.id} className="vq-work-task-row group flex items-center gap-3 border-b border-[var(--border)] p-3 last:border-0 hover:bg-[var(--surface-subtle)]">{custom ? <GripVertical size={15} className="hidden text-[var(--muted)] md:block"/> : null}<button onClick={() => selectionMode ? select(task.id) : toggle(task)} className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${selectionMode && selected.includes(task.id) ? "border-[var(--brand)] bg-[var(--brand)] text-white" : task.completedAt ? "border-emerald-500 bg-emerald-500 text-white" : "border-[var(--border-strong)]"}`} aria-label={selectionMode ? "Selecionar tarefa" : task.completedAt ? "Reabrir tarefa" : "Concluir tarefa"}>{selectionMode && selected.includes(task.id) || task.completedAt ? <Check size={13}/> : null}</button><button onClick={() => open(task.id)} className="min-w-0 flex-1 text-left"><span className={`block truncate text-sm font-semibold ${task.completedAt ? "line-through text-[var(--muted)]" : ""}`}>{task.title}</span><span className="mt-1 block truncate text-xs text-[var(--muted)]">{task.clientName || "Sem cliente"} · {task.projectName || "Sem projeto"}</span></button><span className="hidden rounded-full bg-[var(--surface-subtle)] px-2 py-1 text-xs sm:block">{task.priority}</span><span className={`text-xs ${overdue(task) ? "font-semibold text-red-600" : "text-[var(--muted)]"}`}>{formatDate(task.dueDate)}</span>{custom ? <OrderButtons first={index === 0} last={index === tasks.length - 1} up={() => reorder("task", task.id, tasks[index - 1]?.id ?? null, "before", task.projectId)} down={() => reorder("task", task.id, tasks[index + 1]?.id ?? null, "after", task.projectId)}/> : null}</div>)}</div></section>)}</div> }
function OrderButtons({ first, last, up, down }: { first: boolean; last: boolean; up(): void; down(): void }) { return <span className="flex items-center"><button disabled={first} onClick={up} className="rounded p-1 text-[var(--muted)] opacity-50 hover:bg-[var(--surface)] hover:opacity-100 disabled:opacity-15" aria-label="Mover para cima"><ChevronUp size={14}/></button><button disabled={last} onClick={down} className="rounded p-1 text-[var(--muted)] opacity-50 hover:bg-[var(--surface)] hover:opacity-100 disabled:opacity-15" aria-label="Mover para baixo"><ChevronDown size={14}/></button></span> }

function Board({ mobile, tasks, open, move }: { mobile: boolean; tasks: WorkspaceTask[]; open(id: string): void; move(id: string, status: string): void }) {
  return mobile ? <TouchBoard tasks={tasks} open={open} move={move} /> : <DesktopBoard tasks={tasks} open={open} move={move} />
}

function TouchBoard({ tasks, open, move }: { tasks: WorkspaceTask[]; open(id: string): void; move(id: string, status: string): void }) {
  const [lane, setLane] = useState(statuses[0])
  const matching = tasks.filter((item) => normalize(item.status) === normalize(lane))
  return <section className="mt-4 space-y-3" aria-label="Quadro de tarefas">
    <div className="grid grid-cols-3 gap-1" aria-label="Etapas do quadro">
      {statuses.map((status) => <button key={status} type="button" aria-pressed={lane === status} className={lane === status ? "vq-btn-primary px-1 text-xs" : "vq-btn-secondary px-1 text-xs"} onClick={() => setLane(status)}>{status}</button>)}
    </div>
    {!matching.length && <p className="vq-muted py-5 text-sm">Nenhuma tarefa nesta etapa.</p>}
    {matching.map((task) => <article key={task.id} className="vq-surface-subtle p-3">
      <button type="button" onClick={() => open(task.id)} className="min-h-11 w-full text-left font-semibold">{task.title}</button>
      <p className="vq-muted text-sm">{task.projectName || "Sem projeto"} · {task.priority} · {formatDate(task.dueDate)}</p>
      <label className="mt-3 block text-xs font-medium">Mover tarefa
        <select className="vq-input mt-1 w-full" value={lane} onChange={(event) => move(task.id, event.target.value)}>
          {statuses.map((status) => <option key={status}>{status}</option>)}
        </select>
      </label>
    </article>)}
  </section>
}

function DesktopBoard({ tasks, open, move }: { tasks: WorkspaceTask[]; open(id: string): void; move(id: string, status: string): void }) { const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } })); function end(event: DragEndEvent) { if (event.over && event.active.data.current?.status !== event.over.id) move(String(event.active.id), String(event.over.id)) } return <DndContext sensors={sensors} onDragEnd={end}><div className="mt-4 flex gap-3 overflow-x-auto pb-3">{statuses.map((status) => <BoardColumn key={status} status={status} tasks={tasks.filter((task) => normalize(task.status) === normalize(status))} open={open}/>)}</div></DndContext> }
function BoardColumn({ status, tasks, open }: { status: string; tasks: WorkspaceTask[]; open(id: string): void }) { const { setNodeRef, isOver } = useDroppable({ id: status }); return <div ref={setNodeRef} className={`w-72 shrink-0 rounded-xl border p-3 ${isOver ? "border-[var(--brand)] bg-[var(--brand-soft)]" : "border-[var(--border)] bg-[var(--surface-subtle)]"}`}><div className="mb-3 flex justify-between text-sm font-semibold"><span>{status}</span><span>{tasks.length}</span></div><div className="space-y-2">{tasks.map((task) => <BoardCard key={task.id} task={task} open={open}/>)}</div></div> }
function BoardCard({ task, open }: { task: WorkspaceTask; open(id: string): void }) { const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id, data: { status: task.status } }); return <article ref={setNodeRef} style={{ transform: transform ? `translate3d(${transform.x}px,${transform.y}px,0)` : undefined }} {...listeners} {...attributes} className={`cursor-grab rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-sm ${isDragging ? "opacity-60" : ""}`}><button onClick={() => open(task.id)} className="w-full text-left"><p className="text-sm font-semibold">{task.title}</p><p className="mt-2 truncate text-xs text-[var(--muted)]">{task.projectName || "Sem projeto"}</p><div className="mt-3 flex justify-between text-xs"><span>{task.priority}</span><span>{formatDate(task.dueDate)}</span></div></button></article> }

function BulkBar({ count, close, action }: { count: number; close(): void; action(value: unknown): void }) { return <div className="fixed bottom-24 left-1/2 z-40 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface-raised)] p-2 shadow-xl md:bottom-6"><span className="whitespace-nowrap px-2 text-sm font-semibold">{count} selecionadas</span><button onClick={() => action({ type: "completion", value: true })} className="vq-btn-primary text-xs">Concluir</button><select onChange={(event) => event.target.value && action({ type: "priority", value: event.target.value })} className="rounded-xl border border-[var(--border)] bg-[var(--background)] px-2 py-2 text-xs"><option value="">Prioridade</option><option>Urgente</option><option>Alta</option><option>Média</option><option>Baixa</option></select><button onClick={close} className="p-2"><X size={16}/></button></div> }
function ToastView({ toast, close }: { toast: Toast; close(): void }) { return <div className="fixed bottom-24 right-4 z-[90] flex max-w-sm items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] px-4 py-3 text-sm shadow-xl md:bottom-6"><span>{toast.message}</span>{toast.undo ? <button onClick={() => { toast.undo?.(); close() }} className="font-semibold text-[var(--brand)]">Desfazer</button> : null}<button onClick={close}><X size={14}/></button></div> }
function ProLock() { return <div className="vq-mobile-compact-card mt-5 rounded-2xl border border-[var(--border)] p-8 text-center"><Filter className="mx-auto text-[var(--brand)]"/><h3 className="mt-3 font-semibold">Quadro Pro</h3><p className="mt-1 text-sm text-[var(--muted)]">Organize tarefas visualmente e mova cada entrega entre etapas.</p><Link href="/pricing" className="vq-btn-primary mt-4 inline-flex">Ver plano Pro</Link></div> }
function Empty({ filtered, create, hideCreate = false }: { filtered: boolean; create(): void; hideCreate?: boolean }) { return <div className="vq-work-compact-empty py-20 text-center"><BriefcaseBusiness className="mx-auto text-[var(--muted)]"/><h3 className="mt-3 font-semibold">{filtered ? "Nenhum resultado encontrado" : "Seu trabalho começa aqui"}</h3><p className="mt-1 text-sm text-[var(--muted)]">{filtered ? "Remova alguns filtros ou tente outra busca." : "Crie um cliente, projeto ou tarefa para organizar a próxima entrega."}</p>{!filtered && !hideCreate ? <button onClick={create} className="vq-btn-primary mt-4">Criar agora</button> : null}</div> }
function ErrorBox({ message, retry }: { message: string; retry(): void }) { return <div className="mt-5 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-200">{message}<button onClick={retry} className="ml-2 font-semibold underline">Tentar novamente</button></div> }
function Skeleton({ compact = false }: { compact?: boolean }) { return <div className={`${compact ? "mt-5" : "min-h-screen p-8"} animate-pulse space-y-3`}><div className="h-10 rounded-xl bg-[var(--surface-subtle)]"/><div className="h-24 rounded-xl bg-[var(--surface-subtle)]"/><div className="h-24 rounded-xl bg-[var(--surface-subtle)]"/></div> }
function groupTasks(tasks: WorkspaceTask[], group: string): Array<[string, WorkspaceTask[]]> { if (group === "none") return [["Tarefas", tasks]]; const map = new Map<string, WorkspaceTask[]>(); tasks.forEach((task) => { const key = group === "client" ? task.clientName || "Sem cliente" : task.projectName || "Sem projeto"; map.set(key, [...(map.get(key) || []), task]) }); return [...map.entries()] }
function filterLabel(key: string, value: string) { const names: Record<string, string> = { q: `Busca: ${value}`, due: value === "overdue" ? "Atrasadas" : value === "today" ? "Vencem hoje" : value === "no-date" ? "Sem prazo" : value, priority: `Prioridade: ${value}`, lifecycle: value === "archived" ? "Arquivados" : "Todo o ciclo", clientId: "Cliente selecionado", projectId: "Projeto selecionado", groupBy: `Agrupamento: ${value}`, sort: `Ordem: ${value}` }; return names[key] || value }
function normalize(value: string) { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() }
function overdue(task: WorkspaceTask) { return Boolean(task.dueDate && !task.completedAt && new Date(task.dueDate) < new Date()) }
function formatDate(value: string | null) { return value ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" }).format(new Date(value)) : "Sem prazo" }
