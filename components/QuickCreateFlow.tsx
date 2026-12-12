"use client"

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { usePathname, useRouter } from "next/navigation"
import { Check, ChevronDown, X } from "lucide-react"
import { useAuth } from "@/hooks/useAuth"
import { useMobileViewport } from "@/components/MobileSheet"
import { useConfirm } from "@/components/ConfirmDialog"
import { canUseQuickCreate, getQuickCreateContext, QUICK_CREATE_EVENT, type QuickCreateContext, type QuickCreateEntity } from "@/lib/quick-create-context"
import { suggestedChecklists } from "@/lib/suggested-checklists"

type Entity = QuickCreateEntity
type Option = { id: string; name?: string; title?: string }
type CreatedRecord = { id: string; title?: string; name?: string }
type ToastState = { entity: Entity; record: CreatedRecord; context: QuickCreateContext; canAddToPlan: boolean; addedToPlan?: boolean; planError?: string }

const labels: Record<Entity, string> = { task: "Tarefa", project: "Projeto", client: "Cliente" }
const statusOptions = ["Planejamento", "Em andamento"]
const taskStatusOptions = ["Pendente", "Em andamento", "Concluída"]
const priorityOptions = ["Baixa", "Média", "Alta", "Urgente"]

export default function QuickCreateFlow() {
  const { user } = useAuth()
  return user ? <AccountQuickCreate key={user.id} /> : null
}

function AccountQuickCreate() {
  const mobile = useMobileViewport()
  const pathname = usePathname()
  const router = useRouter()
  const confirmAction = useConfirm()
  const formRef = useRef<HTMLFormElement>(null)
  const requestRef = useRef<AbortController | null>(null)
  const optionCache = useRef<Partial<Record<"clients" | "projects", Option[]>>>({})
  const [open, setOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [context, setContext] = useState<QuickCreateContext>(() => getQuickCreateContext(pathname))
  const [entity, setEntity] = useState<Entity>("task")
  const [clients, setClients] = useState<Option[]>([])
  const [projects, setProjects] = useState<Option[]>([])
  const [proAccess, setProAccess] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loadingOptions, setLoadingOptions] = useState(false)
  const [error, setError] = useState("")
  const [toast, setToast] = useState<ToastState | null>(null)

  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [company, setCompany] = useState("")
  const [phone, setPhone] = useState("")
  const [parentId, setParentId] = useState("")
  const [status, setStatus] = useState(statusOptions[0])
  const [taskStatus, setTaskStatus] = useState(taskStatusOptions[0])
  const [priority, setPriority] = useState("Média")
  const [startDate, setStartDate] = useState(todayKey)
  const [dueDate, setDueDate] = useState("")
  const [description, setDescription] = useState("")
  const [projectValue, setProjectValue] = useState("")
  const [commercialStatus, setCommercialStatus] = useState("")
  const [internalNotes, setInternalNotes] = useState("")
  const [suggestedChecklistId, setSuggestedChecklistId] = useState("")

  const available = canUseQuickCreate(pathname)
  const dirty = Boolean(name || email || company || phone || dueDate || description || projectValue || commercialStatus || internalNotes || suggestedChecklistId || parentId !== (context.parentId ?? "") || status !== statusOptions[0] || taskStatus !== taskStatusOptions[0] || priority !== "Média")
  const duplicate = useMemo(() => {
    const value = normalize(name)
    if (!value) return null
    const options = entity === "client" ? clients : entity === "project" ? projects : []
    return options.find((item) => normalize(item.name || item.title || "") === value) ?? null
  }, [clients, entity, name, projects])

  const reset = useCallback((next?: QuickCreateContext) => {
    setEntity(next?.entity ?? "task"); setContext(next ?? { entity: "task", origin: pathname.startsWith("/work") ? "work" : "today" })
    setName(""); setEmail(""); setCompany(""); setPhone(""); setParentId(next?.parentId ?? "")
    setStatus(statusOptions[0]); setTaskStatus(taskStatusOptions[0]); setPriority("Média"); setStartDate(todayKey()); setDueDate("")
    setDescription(""); setProjectValue(""); setCommercialStatus(""); setInternalNotes(""); setSuggestedChecklistId("")
    setDetailsOpen(false); setError("")
  }, [pathname])

  const show = useCallback((next: QuickCreateContext) => { reset(next); setToast(null); setOpen(true) }, [reset])

  useEffect(() => {
    const handler = (event: Event) => show((event as CustomEvent<QuickCreateContext>).detail ?? getQuickCreateContext(pathname))
    window.addEventListener(QUICK_CREATE_EVENT, handler)
    return () => window.removeEventListener(QUICK_CREATE_EVENT, handler)
  }, [pathname, show])

  useEffect(() => {
    if (available) return
    const timer = window.setTimeout(() => setOpen(false), 0)
    return () => window.clearTimeout(timer)
  }, [available])

  useEffect(() => {
    if (!open || !available) return
    requestRef.current?.abort()
    const controller = new AbortController(); requestRef.current = controller
    const key = entity === "task" ? "projects" : entity === "project" ? "clients" : null
    const timer = window.setTimeout(async () => {
      if (!key) { setLoadingOptions(false); return }
      const cached = optionCache.current[key]
      let options = cached
      try {
        if (!options) {
          setLoadingOptions(true)
          const response = await fetch(`/api/${key}`, { signal: controller.signal })
          if (!response.ok) throw new Error("Não foi possível carregar as opções.")
          const data = await response.json()
          options = Array.isArray(data) ? data : []
        }
        if (controller.signal.aborted || !options) return
        optionCache.current[key] = options
        if (key === "projects") setProjects(options); else setClients(options)
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Não foi possível carregar as opções.")
      } finally { if (!controller.signal.aborted) setLoadingOptions(false) }
    }, 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [available, entity, open])

  useEffect(() => {
    if (!open || entity !== "task" || !detailsOpen) return
    const controller = new AbortController()
    fetch("/api/billing/status", { signal: controller.signal }).then((response) => response.ok ? response.json() : null).then((data) => setProAccess(Boolean(data?.proAccess))).catch(() => undefined)
    return () => controller.abort()
  }, [detailsOpen, entity, open])

  useEffect(() => {
    const invalidate = () => { optionCache.current = {} }
    window.addEventListener("vaqen:data-changed", invalidate)
    return () => window.removeEventListener("vaqen:data-changed", invalidate)
  }, [])

  useEffect(() => {
    if (pathname !== "/today") return
    const listener = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (event.key.toLowerCase() === "n" && !["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) { event.preventDefault(); show({ entity: "task", origin: "today" }) }
    }
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [pathname, show])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 8000)
    return () => window.clearTimeout(timer)
  }, [toast])

  async function requestClose() {
    if (busy) return
    if (dirty && !await confirmAction({ title: "Descartar este registro?", description: "As informações preenchidas ainda não foram salvas.", confirmLabel: "Descartar", variant: "danger" })) return
    requestRef.current?.abort(); setOpen(false); reset()
  }

  async function switchEntity(next: Entity) {
    if (next === entity) return
    if (dirty && !await confirmAction({ title: "Trocar o tipo de registro?", description: "Os dados preenchidos neste formulário serão descartados.", confirmLabel: "Trocar tipo", variant: "danger" })) return
    reset({ entity: next, origin: context.origin })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true); setError("")
    const parsedValue = projectValue ? Number(projectValue.replace(",", ".")) : null
    const payload = entity === "client"
      ? { name: name.trim(), email: email.trim(), company: company.trim() || null, phone: phone.trim() || null }
      : entity === "project"
        ? { name: name.trim(), clientId: parentId || null, status, priority, startDate, dueDate: dueDate || null, description, projectValueCents: parsedValue && parsedValue > 0 ? Math.round(parsedValue * 100) : null, commercialStatus: commercialStatus || null, internalNotes: internalNotes || null }
        : { title: name.trim(), projectId: parentId || null, status: taskStatus, priority, dueDate: dueDate || null, description, suggestedChecklistId: proAccess ? suggestedChecklistId || null : null }
    try {
      const response = await fetch(`/api/${entity}s`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error?.message ?? body?.error ?? "Não foi possível criar o registro.")
      const record = body as CreatedRecord
      const savedContext = { ...context, entity, parentId: parentId || context.parentId }
      window.dispatchEvent(new CustomEvent("vaqen:data-changed", { detail: { entity, id: record.id } }))
      window.dispatchEvent(new CustomEvent("vaqen:record-created", { detail: { entity, id: record.id, title: record.title || record.name, origin: savedContext.origin, parentId: savedContext.parentId } }))
      setOpen(false); reset()
      const canAddToPlan = entity === "task" && savedContext.origin === "today" ? await checkPlanCapacity(record.id) : false
      setToast({ entity, record, context: savedContext, canAddToPlan })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível criar o registro.")
    } finally { setBusy(false) }
  }

  async function checkPlanCapacity(taskId: string) {
    const response = await fetch("/api/today", { cache: "no-store" })
    if (!response.ok) return false
    const data = await response.json()
    const core = data.plan?.items?.filter((item: { isBonus: boolean }) => !item.isBonus) ?? []
    return !data.plan?.completedAt && core.length < 3 && !core.some((item: { taskId: string | null }) => item.taskId === taskId)
  }

  async function addToPlan() {
    if (!toast || toast.entity !== "task") return
    const response = await fetch("/api/today", { cache: "no-store" }); if (!response.ok) return
    const data = await response.json(); const core = data.plan?.items?.filter((item: { isBonus: boolean; taskId: string | null }) => !item.isBonus && item.taskId).map((item: { taskId: string }) => item.taskId) ?? []
    const saved = await fetch("/api/today/plan", { method: data.plan ? "PATCH" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ taskIds: [...core, toast.record.id].slice(0, 3) }) })
    if (!saved.ok) return setToast({ ...toast, planError: "Não foi possível adicionar a tarefa ao plano de hoje." })
    setToast({ ...toast, canAddToPlan: false, addedToPlan: true }); window.dispatchEvent(new CustomEvent("vaqen:data-changed", { detail: { entity: "task" } }))
  }

  if (!available) return null

  const relationships = <>
          {entity === "task" ? <><Field label="Projeto"><select disabled={loadingOptions} value={parentId} onChange={(event) => setParentId(event.target.value)} className={inputClass}><option value="">{loadingOptions ? "Carregando projetos..." : "Sem projeto"}</option>{projects.map((item) => <option key={item.id} value={item.id}>{item.name || item.title}</option>)}</select></Field><DatePicker value={dueDate} onChange={setDueDate}/></> : null}
          {entity === "project" ? <><Field label="Cliente"><select disabled={loadingOptions} value={parentId} onChange={(event) => setParentId(event.target.value)} className={inputClass}><option value="">{loadingOptions ? "Carregando clientes..." : "Sem cliente"}</option>{clients.map((item) => <option key={item.id} value={item.id}>{item.name || item.title}</option>)}</select></Field><DatePicker value={dueDate} onChange={setDueDate}/></> : null}
  </>

  return <>
    {open ? <div className="vq-mobile-create-overlay fixed inset-0 z-[70] flex items-end bg-slate-950/50 sm:items-center sm:justify-center sm:p-4" role="dialog" aria-modal="true" aria-label={`Nova ${labels[entity].toLowerCase()}`} onMouseDown={(event) => { if (event.currentTarget === event.target) void requestClose() }}>
      <form ref={formRef} onSubmit={submit} onKeyDown={(event) => { if (event.ctrlKey && event.key === "Enter") formRef.current?.requestSubmit(); if (event.key === "Escape") { event.preventDefault(); void requestClose() } }} className="vq-mobile-form max-h-[88dvh] w-full overflow-y-auto rounded-t-3xl border border-[var(--border)] bg-[var(--surface)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-lg sm:rounded-2xl sm:p-5">
        <header className="flex items-start justify-between gap-4"><div><p className="vq-label">Espaço pessoal</p><h2 className="mt-1 text-xl font-semibold">{entity === "task" ? "Nova tarefa" : entity === "client" ? "Novo cliente" : "Novo projeto"}</h2></div><button type="button" onClick={() => void requestClose()} className="vq-btn-ghost h-9 min-h-0 px-2" aria-label="Fechar"><X size={18}/></button></header>
        <div className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-[var(--surface-subtle)] p-1">{(["task", "project", "client"] as Entity[]).map((value) => <button key={value} type="button" onClick={() => void switchEntity(value)} className={`rounded-lg px-2 py-2 text-sm font-semibold ${entity === value ? "bg-[var(--surface)] text-[var(--foreground)] shadow-sm" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`}>{labels[value]}</button>)}</div>
        {error ? <p role="alert" className="mt-4 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">{error}</p> : null}
        <div className="mt-4 space-y-4">
          <Field label={entity === "task" ? "O que precisa ser feito?" : entity === "project" ? "Nome do projeto" : "Nome do cliente"}><input autoFocus required maxLength={entity === "task" ? 240 : 200} value={name} onChange={(event) => setName(event.target.value)} className={inputClass}/></Field>
          {duplicate ? <p className="text-xs text-[var(--warning)]">Já existe {entity === "client" ? "um cliente" : "um projeto"} com este nome. Você ainda pode continuar.</p> : null}
          {!mobile && <>{relationships}</>}
          {mobile && parentId && entity !== "client" && <p className="vq-muted text-xs">Vinculado a {(entity === "task" ? projects : clients).find((item) => item.id === parentId)?.name ?? (entity === "task" ? "um projeto" : "um cliente")}.</p>}
          <button type="button" onClick={() => setDetailsOpen((value) => !value)} className="flex w-full items-center justify-between rounded-xl border border-[var(--border)] px-3 py-2.5 text-left text-sm font-semibold"><span>Adicionar detalhes</span><ChevronDown size={17} className={`transition ${detailsOpen ? "rotate-180" : ""}`}/></button>
          {detailsOpen ? <div className="space-y-4 rounded-xl bg-[var(--surface-subtle)] p-3">
            {mobile && relationships}
            {entity === "client" ? <><Field label="Email"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass}/></Field><div className="grid gap-3 sm:grid-cols-2"><Field label="Telefone"><input value={phone} onChange={(event) => setPhone(event.target.value)} className={inputClass}/></Field><Field label="Empresa"><input value={company} onChange={(event) => setCompany(event.target.value)} className={inputClass}/></Field></div></> : null}
            {entity === "project" ? <><div className="grid gap-3 sm:grid-cols-2"><Field label="Situação"><select value={status} onChange={(event) => setStatus(event.target.value)} className={inputClass}>{statusOptions.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="Prioridade"><select value={priority} onChange={(event) => setPriority(event.target.value)} className={inputClass}>{priorityOptions.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="Início"><input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className={inputClass}/></Field><Field label="Valor"><input type="number" min="0" step="0.01" value={projectValue} onChange={(event) => setProjectValue(event.target.value)} className={inputClass}/></Field></div><Field label="Status comercial"><input value={commercialStatus} onChange={(event) => setCommercialStatus(event.target.value)} className={inputClass}/></Field><Field label="Descrição"><textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} className={inputClass}/></Field><Field label="Observações internas"><textarea rows={3} value={internalNotes} onChange={(event) => setInternalNotes(event.target.value)} className={inputClass}/></Field></> : null}
            {entity === "task" ? <><div className="grid gap-3 sm:grid-cols-2"><Field label="Situação"><select value={taskStatus} onChange={(event) => setTaskStatus(event.target.value)} className={inputClass}>{taskStatusOptions.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="Prioridade"><select value={priority} onChange={(event) => setPriority(event.target.value)} className={inputClass}>{priorityOptions.map((item) => <option key={item}>{item}</option>)}</select></Field></div><Field label="Descrição"><textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} className={inputClass}/></Field><Field label="Checklist Inteligente Pro"><select disabled={!proAccess} value={suggestedChecklistId} onChange={(event) => setSuggestedChecklistId(event.target.value)} className={inputClass}><option value="">{proAccess ? "Criar sem checklist" : "Disponível no plano Pro"}</option>{proAccess ? suggestedChecklists.map((item) => <option key={item.id} value={item.id}>{item.name}</option>) : null}</select></Field></> : null}
          </div> : null}
        </div>
        <footer className="vq-mobile-form-actions mt-5 flex items-center justify-between gap-3 border-t border-[var(--border)] pt-4"><p className="hidden text-xs text-[var(--muted)] sm:block">Ctrl + Enter para salvar</p><div className="ml-auto flex gap-2"><button type="button" onClick={() => void requestClose()} className="vq-btn-secondary">Cancelar</button><button disabled={busy || !name.trim()} className="vq-btn-primary">{busy ? "Salvando..." : "Criar"}</button></div></footer>
      </form>
    </div> : null}
    {toast ? <div className="fixed bottom-24 right-4 z-[80] w-[calc(100vw-2rem)] max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface-raised)] p-4 shadow-xl md:bottom-6"><div className="flex items-start gap-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><Check size={17}/></span><div className="min-w-0 flex-1"><p className="font-semibold">{labels[toast.entity]} {toast.entity === "task" ? "criada" : "criado"}</p><p className="truncate text-sm text-[var(--muted)]">{toast.record.title || toast.record.name}</p></div><button onClick={() => setToast(null)} className="p-1 text-[var(--muted)]" aria-label="Fechar aviso"><X size={16}/></button></div>{toast.planError ? <p className="mt-2 text-xs font-medium text-[var(--danger)]">{toast.planError}</p> : null}<div className="mt-3 flex flex-wrap gap-2"><button onClick={() => router.push(`/work?entity=${toast.entity}&id=${toast.record.id}`)} className="vq-btn-secondary text-xs">Abrir</button><button onClick={() => show(toast.context)} className="vq-btn-secondary text-xs">Criar outro</button>{toast.canAddToPlan ? <button onClick={addToPlan} className="vq-btn-primary text-xs">Adicionar ao plano</button> : null}{toast.addedToPlan ? <span className="self-center text-xs font-semibold text-emerald-600">Adicionada ao plano</span> : null}</div></div> : null}
  </>
}

function DatePicker({ value, onChange }: { value: string; onChange(value: string): void }) {
  const today = todayKey(); const tomorrow = offsetDate(1)
  return <Field label="Prazo"><div className="grid grid-cols-3 gap-1"><button type="button" onClick={() => onChange(today)} className={dateButton(value === today)}>Hoje</button><button type="button" onClick={() => onChange(tomorrow)} className={dateButton(value === tomorrow)}>Amanhã</button><button type="button" onClick={() => onChange("")} className={dateButton(!value)}>Sem prazo</button></div><input aria-label="Escolher outra data" type="date" value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClass} mt-2`}/></Field>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block text-sm font-semibold text-[var(--muted-strong)]">{label}{children}</label> }
const inputClass = "mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-sm text-[var(--foreground)] outline-none transition focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-soft)]"
function dateButton(active: boolean) { return `rounded-lg border px-2 py-2 text-xs font-semibold ${active ? "border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand)]" : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"}` }
function todayKey() { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}` }
function offsetDate(days: number) { const date = new Date(); date.setDate(date.getDate() + days); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}` }
function normalize(value: string) { return value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() }
