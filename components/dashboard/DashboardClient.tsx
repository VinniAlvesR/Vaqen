"use client"

import DashboardChartPicker from "@/components/dashboard/DashboardChartPicker"
import { MobileDisclosure, useMobileViewport } from "@/components/MobileSheet"
import MobileSummary, { type MobileMetric } from "@/components/MobileSummary"

import { calendarDays, dashboardWeekdays, type WeekStart } from "@/lib/account-settings"

import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { ChevronLeft, ChevronRight, LockKeyhole } from "lucide-react"
import dynamic from "next/dynamic"
import DeferredPlot from "@/components/DeferredPlot"
import PageHeader from "@/components/PageHeader"
import type { ComparativeMetric, DashboardCalendarEvent, DashboardResponse } from "@/types/dashboard"

type EventFilter = "all" | DashboardCalendarEvent["type"]
const eventLabels = { all: "Todos", task: "Tarefas", project: "Projetos", payment: "Pagamentos" }
const eventColors = { task: "bg-indigo-500", project: "bg-sky-500", payment: "bg-emerald-500" }
const DeliveriesChart = dynamic(() => import("./AnalyticsCharts").then((module) => module.DeliveriesChart), { ssr: false })
const DeadlinesChart = dynamic(() => import("./AnalyticsCharts").then((module) => module.DeadlinesChart), { ssr: false })
const FinanceFlowChart = dynamic(() => import("./AnalyticsCharts").then((module) => module.FinanceFlowChart), { ssr: false })

export default function DashboardClient({ initialData, weekStart = "sunday" }: { initialData: DashboardResponse; weekStart?: WeekStart }) {
  const mobile = useMobileViewport()
  const [selectedData, setData] = useState<DashboardResponse | null>(null)
  const [monthOverride, setMonth] = useState<string | null>(null)
  const [dayOverride, setSelectedDay] = useState<string | null>(null)
  const [filter, setFilter] = useState<EventFilter>("all")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const data = selectedData ?? initialData
  const month = monthOverride ?? initialData.period.key
  const selectedDay = dayOverride?.startsWith(data.period.key) ? dayOverride : defaultSelectedDay(data)

  useEffect(() => {
    if (reloadKey === 0) return
    const controller = new AbortController()
    const timeout = window.setTimeout(() => {
      setLoading(true); setError(null)
      fetch(`/api/dashboard?month=${month}`, { signal: controller.signal, cache: "no-store" })
        .then(async (response) => {
          const body = await response.json().catch(() => null)
          if (!response.ok) throw new Error(body?.error?.message ?? "Não foi possível carregar o período")
          if (!controller.signal.aborted) { setData(body); setSelectedDay(defaultSelectedDay(body)) }
        })
        .catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Erro desconhecido") })
        .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    }, 0)
    return () => { window.clearTimeout(timeout); controller.abort() }
  }, [month, reloadKey])

  function changeMonth(next: string) {
    if (next === month) return
    setMonth(next)
    setReloadKey((value) => value + 1)
  }

  const filteredEvents = useMemo(() => data.calendar.filter((event) => filter === "all" || event.type === filter), [data.calendar, filter])
  const availableFilters = useMemo(() => (Object.keys(eventLabels) as EventFilter[]).filter((key) => data.access.finance || key !== "payment"), [data.access.finance])
  const dayEvents = filteredEvents.filter((event) => event.date === selectedDay).slice(0, 8)
  const flowTotals = data.charts.deliveryFlow.reduce((total, item) => ({ created: total.created + item.created, completed: total.completed + item.completed }), { created: 0, completed: 0 })
  const flowReading = data.insights.taskBalance > 0 ? `O mês acumulou ${data.insights.taskBalance} tarefa${data.insights.taskBalance === 1 ? "" : "s"}.` : data.insights.taskBalance < 0 ? `O mês reduziu ${Math.abs(data.insights.taskBalance)} pendência${Math.abs(data.insights.taskBalance) === 1 ? "" : "s"}.` : "Entradas e conclusões estão equilibradas."

  const summary: MobileMetric[] = [
    dashboardMetric("Entregas concluídas", data.kpis.completedDeliveries),
    dashboardMetric("Entregas no prazo", data.kpis.onTimeRate, { suffix: "%" }),
  ]
  if (data.kpis.receivedCents && data.kpis.receivableCents) {
    const overdue = data.kpis.receivableCents.overdueCents
    const receivable = dashboardMetric("A receber", data.kpis.receivableCents, { money: true })
    summary.push(dashboardMetric("Recebido", data.kpis.receivedCents, { money: true }), {
      ...receivable,
      detail: [receivable.detail, overdue ? `${formatMoney(overdue)} atrasados` : "Sem valores atrasados"].filter(Boolean).join(" · "),
    })
  }

  return (
    <main className="vq-page min-h-screen" data-vq-route-ready="/dashboard">
      <PageHeader title="Dashboard" description="Visão mensal de entregas, prazos e financeiro." actions={<MobileDisclosure title={formatMonth(month)}><MonthControls month={month} pro={data.access.pro} onChange={changeMonth} /></MobileDisclosure>} />
      {error ? <ErrorState message={error} onRetry={() => setReloadKey((value) => value + 1)} /> : null}
      <div className={loading ? "pointer-events-none mt-6 opacity-50 transition" : "mt-6 transition"} aria-busy={loading}>
        <MobileSummary title="Resumo do mês" items={summary} footer={!data.access.finance && (
          <Link href="/pricing" className="flex min-h-11 items-center justify-between gap-2 py-2.5 text-sm text-[var(--muted-strong)]">
            <span>Comparações e dados financeiros</span><span className="shrink-0 font-semibold text-[var(--brand)]">Conhecer o Pro</span>
          </Link>
        )}/>
        <section className="hidden grid-cols-2 gap-3 md:grid xl:grid-cols-4">
          <Kpi label="Entregas concluídas" metric={data.kpis.completedDeliveries} />
          <Kpi label="Entregas no prazo" metric={data.kpis.onTimeRate} suffix="%" />
          {data.kpis.receivedCents && data.kpis.receivableCents ? <>
            <Kpi label="Recebido" metric={data.kpis.receivedCents} money />
            <Kpi label="A receber" metric={data.kpis.receivableCents} money helper={data.kpis.receivableCents.overdueCents ? `${formatMoney(data.kpis.receivableCents.overdueCents)} atrasados` : "Sem valores atrasados"} />
          </> : <FinanceKpiPreview />}
        </section>

        <MobileDisclosure title="Calendário e agenda" defer><section className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="vq-surface min-w-0 p-4 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div><p className="vq-label">Calendário operacional</p><h2 className="mt-1 text-xl font-semibold">{formatMonth(data.period.key)}</h2></div>
              <div className="flex flex-wrap gap-2">{availableFilters.map((key) => <button key={key} onClick={() => setFilter(key)} className={filter === key ? "rounded-lg bg-[var(--brand)] px-3 py-2 text-xs font-semibold text-white" : "rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-semibold text-[var(--muted-strong)] hover:bg-[var(--surface-subtle)]"}>{eventLabels[key]}</button>)}</div>
            </div>
            <CalendarGrid month={data.period.key} events={filteredEvents} selectedDay={selectedDay} onSelect={setSelectedDay} weekStart={weekStart} />
          </div>
          <Agenda day={selectedDay} events={dayEvents} />
        </section></MobileDisclosure>

        <DashboardChartPicker
          deliveries={<ChartCard title="Ritmo de entregas" description="Tarefas criadas e concluídas por semana." alternative={`${flowTotals.created} criadas e ${flowTotals.completed} concluídas. ${flowReading}`}>
            <DeferredPlot height={mobile ? 210 : 260}><DeliveriesChart rows={data.charts.deliveryFlow}/></DeferredPlot>
            <p className="mt-3 text-sm text-[var(--muted)]">{flowReading}</p>
          </ChartCard>}
          deadlines={<ChartCard title="Saúde dos prazos" description="Situação atual das entregas com vencimento no mês." alternative={data.charts.deadlineHealth.map((item) => `${item.label}: ${item.value}`).join(", ")}>
            <DeferredPlot height={mobile ? 210 : 260}><DeadlinesChart rows={data.charts.deadlineHealth}/></DeferredPlot>
            <p className="mt-2 text-sm text-[var(--muted)]">{data.insights.tasksWithoutDueDate} tarefa(s) criada(s) sem prazo no mês.</p>
          </ChartCard>}
          finance={<ChartCard title="Movimento financeiro" description="Recebimentos e vencimentos distribuídos por semana." alternative={!data.access.finance ? "Análise financeira disponível no plano Pro." : data.insights.financeAvailable ? "Resumo financeiro semanal disponível." : "Módulo financeiro indisponível."}>
              {!data.access.finance ? <FinanceChartPreview /> : data.insights.financeAvailable && data.charts.financeFlow ? <DeferredPlot height={mobile ? 224 : 280}><FinanceFlowChart rows={data.charts.financeFlow}/></DeferredPlot> : <EmptyChart text="O financeiro ficará disponível após a configuração das tabelas de pagamentos." />}
            </ChartCard>}
          mobileFinance={!data.access.finance ? (
            <div className="vq-mobile-chart-note py-3 text-sm">
              <p className="font-semibold">Movimento financeiro é Pro</p>
              <p className="vq-muted mt-1">Veja recebimentos e vencimentos das próximas semanas.</p>
              <Link href="/pricing" className="vq-btn-secondary mt-2">Conhecer o Pro</Link>
            </div>
          ) : !data.insights.financeAvailable || !data.charts.financeFlow ? (
            <p className="vq-muted py-4 text-sm">Nenhum dado financeiro disponível para este mês.</p>
          ) : undefined}
        />
      </div>
    </main>
  )
}

function MonthControls({ month, pro, onChange }: { month: string; pro: boolean; onChange: (value: string) => void }) {
  const current = currentMonthKey()
  const min = shiftMonth(current, -24)
  const max = shiftMonth(current, 12)
  return <div className="flex flex-wrap items-center gap-2"><button disabled={!pro || month <= min} className="vq-btn-secondary px-3 disabled:cursor-not-allowed disabled:opacity-40" aria-label="Mês anterior" onClick={() => onChange(shiftMonth(month, -1))}><ChevronLeft size={17}/></button><input type="month" value={month} min={min} max={max} disabled={!pro} onChange={(event) => event.target.value && onChange(event.target.value)} className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-70"/><button disabled={!pro || month >= max} className="vq-btn-secondary px-3 disabled:cursor-not-allowed disabled:opacity-40" aria-label="Próximo mês" onClick={() => onChange(shiftMonth(month, 1))}><ChevronRight size={17}/></button>{pro ? <button className="vq-btn-secondary" onClick={() => onChange(current)}>Mês atual</button> : <span className="inline-flex items-center gap-1 rounded-full bg-[var(--brand-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--brand)]"><LockKeyhole size={12}/>Histórico Pro</span>}</div>
}

function dashboardMetric(label: string, metric: ComparativeMetric, { suffix = "", money = false }: { suffix?: string; money?: boolean } = {}): MobileMetric {
  const value = money ? formatMoney(metric.value) : `${metric.value}${suffix}`
  const detail = metric.previousValue === null || metric.difference === null ? undefined : metric.percentageChange === null
    ? `${metric.difference >= 0 ? "+" : ""}${money ? formatMoney(metric.difference) : `${metric.difference}${suffix}`} ante o mês anterior`
    : `${metric.percentageChange >= 0 ? "+" : ""}${metric.percentageChange}% ante o mês anterior`
  return { label, value, detail }
}

function Kpi({ label, metric, suffix = "", money = false, helper }: { label: string; metric: ComparativeMetric; suffix?: string; money?: boolean; helper?: string }) {
  const display = money ? formatMoney(metric.value) : `${metric.value}${suffix}`
  const trend = metric.previousValue === null || metric.difference === null ? "Resultado do mês atual" : metric.percentageChange === null ? `${metric.difference >= 0 ? "+" : ""}${metric.difference}${suffix} ante o mês anterior` : `${metric.percentageChange >= 0 ? "+" : ""}${metric.percentageChange}% ante o mês anterior`
  return <article className="vq-surface p-4 sm:p-5"><p className="text-sm font-medium text-[var(--muted)]">{label}</p><p className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{display}</p><p className="mt-2 text-xs text-[var(--muted)]">{helper ?? trend}</p></article>
}

function CalendarGrid({ month, events, selectedDay, onSelect, weekStart }: { month: string; events: DashboardCalendarEvent[]; selectedDay: string; onSelect: (day: string) => void; weekStart: WeekStart }) {
  const days = calendarDays(month, weekStart)
  const eventsByDay = useMemo(() => {
    const grouped = new Map<string, DashboardCalendarEvent[]>()
    for (const event of events) {
      const sameDay = grouped.get(event.date)
      if (sameDay) sameDay.push(event)
      else grouped.set(event.date, [event])
    }
    return grouped
  }, [events])
  return <div className="vq-mobile-calendar mt-5 overflow-x-auto"><div className="min-w-[620px] overflow-hidden rounded-xl border border-[var(--border)]"><div className="grid grid-cols-7 border-b border-[var(--border)] bg-[var(--surface-subtle)]">{dashboardWeekdays(weekStart).map((day) => <div key={day} className="px-2 py-2 text-center text-xs font-semibold text-[var(--muted)]">{day}</div>)}</div><div className="grid grid-cols-7">{days.map((day) => { const dayEvents = eventsByDay.get(day.key) ?? []; return <button key={day.key} onClick={() => day.current && onSelect(day.key)} disabled={!day.current} aria-label={`${formatDay(day.key)}${dayEvents.length ? `, ${dayEvents.length} eventos` : ""}`} aria-pressed={selectedDay === day.key} className={`min-h-20 border-b border-r border-[var(--border)] p-2 text-left transition ${day.current ? "hover:bg-[var(--surface-subtle)]" : "bg-[var(--surface-subtle)] opacity-35"} ${selectedDay === day.key ? "ring-2 ring-inset ring-[var(--brand)]" : ""}`}><span className="text-xs font-semibold">{day.number}</span>{dayEvents.length ? <div className="mt-4 flex items-center gap-1"><div className="flex gap-1">{dayEvents.slice(0,3).map((event) => <span key={event.id} className={`h-2 w-2 rounded-full ${eventColors[event.type]}`} />)}</div><span className="text-[10px] text-[var(--muted)]">{dayEvents.length}</span></div> : null}</button> })}</div></div></div>
}

function Agenda({ day, events }: { day: string; events: DashboardCalendarEvent[] }) {
  return <aside className="vq-surface p-5"><p className="vq-label">Agenda do dia</p><h2 className="mt-2 text-xl font-semibold">{formatDay(day)}</h2><div className="mt-5 space-y-2">{events.length ? events.map((event) => <Link href={event.href} key={event.id} className="vq-surface-subtle flex items-start gap-3 p-3 transition hover:border-[var(--border-strong)]"><span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${eventColors[event.type]}`}/><span className="min-w-0"><strong className="block truncate text-sm font-semibold">{event.title}</strong><span className="text-xs capitalize text-[var(--muted)]">{eventLabels[event.type]} · {statusLabel(event.status)}</span></span></Link>) : <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted)]">Nenhum evento neste dia.</p>}</div></aside>
}

function ChartCard({ title, description, alternative, children }: { title: string; description: string; alternative: string; children: React.ReactNode }) { return <section className="vq-dashboard-chart-card vq-surface p-5 sm:p-6"><h2 className="text-xl font-semibold">{title}</h2><p className="mt-1 text-sm text-[var(--muted)]">{description}</p><p className="sr-only">{alternative}</p><div className="mt-6">{children}</div></section> }
function FinanceKpiPreview() { return <article className="vq-surface col-span-2 flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"><div className="flex items-start gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)]"><LockKeyhole size={17}/></span><div><p className="font-semibold">Resumo financeiro</p><p className="mt-1 max-w-lg text-sm text-[var(--muted)]">Acompanhe valores recebidos, a receber e atrasados junto das entregas.</p></div></div><Link href="/pricing" className="vq-btn-primary shrink-0">Conhecer o Pro</Link></article> }
function FinanceChartPreview() { return <div className="relative flex h-64 items-end gap-3 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-5 pb-5 pt-16" aria-label="Prévia do gráfico financeiro disponível no plano Pro"><div className="absolute inset-x-5 top-5 flex items-center gap-2 text-sm font-semibold text-[var(--muted-strong)]"><LockKeyhole size={15}/><span>Análise financeira disponível no Pro</span></div>{[38,62,48,78,56,88,68,92,72,84,64,96].map((height, index) => <span key={index} className="flex-1 rounded-t bg-[var(--brand)] opacity-20" style={{ height: `${height}%` }}/>)}</div> }
function EmptyChart({ text }: { text: string }) { return <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-[var(--border)] px-6 text-center text-sm text-[var(--muted)]">{text}</div> }
function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) { return <div className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"><span>{message}</span><button onClick={onRetry} className="font-semibold underline">Tentar novamente</button></div> }

function formatMoney(value: number) { return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value / 100) }
function currentMonthKey() { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date()) }
function shiftMonth(key: string, amount: number) { const [year, month] = key.split("-").map(Number); const date = new Date(Date.UTC(year, month - 1 + amount, 1)); return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2,"0")}` }
function formatMonth(key: string) { const [year, month] = key.split("-").map(Number); return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1))) }
function formatDay(key: string) { const [year, month, day] = key.split("-").map(Number); return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day))) }
function defaultSelectedDay(data: DashboardResponse) { const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); return today.startsWith(data.period.key) ? today : data.calendar[0]?.date ?? `${data.period.key}-01` }
function statusLabel(status: string) { return ({ completed: "Concluído", pending: "Pendente", overdue: "Atrasado", paid: "Recebido" } as Record<string,string>)[status] ?? status }
