"use client"

import { ResponsiveFilters } from "@/components/MobileSheet"

import { useMemo, useRef, useState } from "react"
import { BarChart3, BriefcaseBusiness, Landmark, Users } from "lucide-react"
import PageHeader from "@/components/PageHeader"
import LoadingState from "@/components/LoadingState"
import ReportPreview from "@/components/ReportPreview"
import { useReadLane } from "@/hooks/useReadLane"
import type { ReportAudience, ReportResponse, ReportType } from "@/types/reports"

type Option = { id: string; name: string }
type Preset = "current-month" | "previous-month" | "quarter" | "custom"

const reportOptions: Array<{ id: ReportType; title: string; description: string; icon: typeof Users }> = [
  { id: "clients", title: "Carteira de clientes", description: "Relacionamento, projetos e valor contratado.", icon: Users },
  { id: "projects", title: "Andamento de projetos", description: "Progresso, entregas, prazos e visão para o cliente.", icon: BriefcaseBusiness },
  { id: "productivity", title: "Produtividade", description: "Criação, conclusão e pontualidade das tarefas.", icon: BarChart3 },
  { id: "finance", title: "Financeiro", description: "Receitas, despesas e resultado do período.", icon: Landmark },
]

const inputClass = "w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-[var(--foreground)] outline-none transition focus:border-[var(--brand)] focus:bg-[var(--surface)] focus:ring-2 focus:ring-[var(--brand-soft)]"

export default function ReportsPage() {
  const [reportType, setReportType] = useState<ReportType>("clients")
  const [preset, setPreset] = useState<Preset>("current-month")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [clientId, setClientId] = useState("")
  const [projectId, setProjectId] = useState("")
  const [status, setStatus] = useState("")
  const [audience, setAudience] = useState<ReportAudience>("internal")
  const [compare, setCompare] = useState(true)
  const clients = useOptions<Option>("/api/clients")
  const projects = useOptions<Option & { clientId?: string | null }>("/api/projects?lifecycle=all")
  const [report, setReport] = useState<{ url: string; data: ReportResponse } | null>(null)
  const [pending, setPending] = useState<{ url: string; signal: AbortSignal } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const visibleProjects = useMemo(() => clientId ? projects.items.filter((project) => project.clientId === clientId) : projects.items, [clientId, projects.items])

  function query(format: "json" | "csv" | "pdf" = "json") {
    const params = new URLSearchParams({ report: reportType, format, preset, audience, compare: String(compare) })
    if (preset === "custom") { if (from) params.set("from", from); if (to) params.set("to", to) }
    if (clientId) params.set("clientId", clientId)
    if (projectId) params.set("projectId", projectId)
    if (status) params.set("status", status)
    return `/api/reports?${params.toString()}`
  }
  const requestUrl = query()
  const read = useReadLane(requestUrl)
  const loading = pending?.url === requestUrl && !pending.signal.aborted

  async function generate() {
    if (preset === "custom" && (!from || !to)) { setError("Informe as datas inicial e final."); return }
    const signal = read.start()
    try {
      setPending({ url: requestUrl, signal })
      setError(null)
      const response = await fetch(requestUrl, { cache: "no-store", signal })
      const payload = await response.json().catch(() => null)
      if (signal.aborted) return
      if (!response.ok) throw new Error(payload?.error?.message ?? "Não foi possível carregar o relatório.")
      setReport({ url: requestUrl, data: payload })
    } catch (cause) {
      if (!signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Não foi possível carregar o relatório.")
        setReport(null)
      }
    } finally {
      if (!signal.aborted) setPending(null)
    }
  }

  function changeType(value: ReportType) {
    setReportType(value)
    setReport(null)
    setStatus("")
    setAudience("internal")
  }

  return (
    <main className="vq-reports-page vq-page min-h-screen" data-vq-route-ready>
      <PageHeader title="Relatórios" description="Transforme seus dados em decisões e documentos profissionais." />

      <label className="mt-4 block md:hidden"><span className="vq-label">Tipo de relatório</span><select className={inputClass} value={reportType} onChange={(event) => changeType(event.target.value as ReportType)}>{reportOptions.map((option) => <option key={option.id} value={option.id}>{option.title}</option>)}</select></label>
      <section className="vq-mobile-report-types mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Tipos de relatório">
        {reportOptions.map((option) => {
          const Icon = option.icon
          const active = reportType === option.id
          return <button key={option.id} type="button" onClick={() => changeType(option.id)} className={`min-h-36 rounded-[var(--radius-lg)] border p-5 text-left transition ${active ? "border-[var(--brand)] bg-[var(--brand-soft)] shadow-[var(--shadow-sm)]" : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]"}`}>
            <Icon className={`h-5 w-5 ${active ? "text-[var(--brand)]" : "text-[var(--muted)]"}`} aria-hidden="true" />
            <h2 className="mt-5 font-semibold text-[var(--foreground)]">{option.title}</h2>
            <p className="vq-muted mt-1 text-sm leading-5">{option.description}</p>
          </button>
        })}
      </section>

      <section className="vq-report-config vq-mobile-compact-card vq-surface mt-6 p-5 sm:p-6" aria-label="Configurar relatório">
        <div className="hidden flex-col gap-1 border-b border-[var(--border)] pb-5 md:flex">
          <h2 className="text-lg font-semibold text-[var(--foreground)]">Configurar relatório</h2>
          <p className="vq-muted text-sm">Escolha o período e refine somente o que precisa analisar.</p>
        </div>
        <ResponsiveFilters title="Filtros" onOpen={() => { void clients.load(); if (reportType !== "clients") void projects.load() }}>
        <div className="vq-report-filter-fields mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Field label="Período"><select className={inputClass} value={preset} onChange={(event) => { setPreset(event.target.value as Preset); setReport(null) }}><option value="current-month">Mês atual</option><option value="previous-month">Mês anterior</option><option value="quarter">Trimestre atual</option><option value="custom">Personalizado</option></select></Field>
          {preset === "custom" ? <><Field label="Data inicial"><input type="date" className={inputClass} value={from} onChange={(event) => setFrom(event.target.value)} /></Field><Field label="Data final"><input type="date" className={inputClass} value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} /></Field></> : null}
          <Field label="Cliente"><select className={inputClass} value={clientId} onPointerEnter={clients.warm} onFocus={clients.warm} onChange={(event) => { setClientId(event.target.value); setProjectId("") }}><option value="">Todos os clientes</option>{clients.state === "loading" && <option disabled>Carregando clientes…</option>}{clients.items.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select>{clients.state === "error" && <button type="button" className="mt-2 text-sm underline" onClick={clients.load}>Tentar carregar clientes</button>}</Field>
          {reportType !== "clients" ? <Field label="Projeto"><select className={inputClass} value={projectId} onPointerEnter={projects.warm} onFocus={projects.warm} onChange={(event) => setProjectId(event.target.value)}><option value="">Todos os projetos</option>{projects.state === "loading" && <option disabled>Carregando projetos…</option>}{visibleProjects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>{projects.state === "error" && <button type="button" className="mt-2 text-sm underline" onClick={projects.load}>Tentar carregar projetos</button>}</Field> : null}
          {reportType === "projects" ? <Field label="Visualização"><select className={inputClass} value={audience} onChange={(event) => setAudience(event.target.value as ReportAudience)}><option value="internal">Uso interno</option><option value="client">Para cliente</option></select></Field> : null}
          {reportType === "projects" || reportType === "productivity" ? <Field label="Situação"><select className={inputClass} value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Todas</option>{reportType === "projects" ? <><option value="Planejamento">Planejamento</option><option value="Em andamento">Em andamento</option><option value="completed">Concluídos</option><option value="archived">Arquivados</option></> : <><option value="Pendente">Pendente</option><option value="Em andamento">Em andamento</option><option value="Concluída">Concluída</option></>}</select></Field> : null}
          <label className="flex min-h-11 items-center gap-3 self-end rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm font-medium text-[var(--foreground)]"><input type="checkbox" checked={compare} onChange={(event) => setCompare(event.target.checked)} className="h-4 w-4 accent-indigo-600" />Comparar período anterior</label>
        </div>
        </ResponsiveFilters>
        <div className="vq-report-generate mt-5 flex flex-col gap-3 border-t border-[var(--border)] pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="vq-muted hidden text-sm md:block">Os dados exportados respeitam exatamente estes filtros.</p>
          <button type="button" onClick={generate} disabled={loading} className="vq-btn-primary sm:min-w-40">{loading ? "Gerando..." : "Gerar relatório"}</button>
        </div>
        {error ? <p role="alert" className="vq-report-error mt-4 rounded-[var(--radius-sm)] border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{error}</p> : null}
      </section>

      {loading ? <div className="mt-6"><LoadingState message="Preparando relatório..." /></div> : null}
      {!loading && report?.url === requestUrl ? <ReportPreview key={report.data.meta.generatedAt} report={report.data} csvUrl={query("csv")} pdfUrl={query("pdf")} /> : null}
    </main>
  )
}

function useOptions<T>(url: string) {
  const read = useReadLane(url)
  const [items, setItems] = useState<T[]>([])
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle")
  const running = useRef<AbortSignal | null>(null)
  async function load() {
    if ((running.current && !running.current.aborted) || state === "ready") return
    const signal = read.start()
    running.current = signal
    setState("loading")
    try {
      const response = await fetch(url, { signal, cache: "no-store" })
      if (!response.ok) throw new Error()
      const result: T[] = await response.json()
      if (!signal.aborted) { setItems(result); setState("ready") }
    } catch {
      if (!signal.aborted) setState("error")
    } finally {
      if (running.current === signal) running.current = null
    }
  }
  return { items, state, load, warm: () => { if (state === "idle") void load() } }
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label><span className="mb-2 block text-sm font-medium text-[var(--muted-strong)]">{label}</span>{children}</label>
}
