"use client"

import Link from "next/link"
import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import { useSearchParams } from "next/navigation"
import { AlertTriangle, CalendarDays, Check, CheckCircle2, ChevronDown, ChevronUp, Clock3, MessageSquare, Pause, Play, Plus, RotateCcw } from "lucide-react"
import PageHeader, { SummaryStat } from "@/components/PageHeader"
import { MobileDisclosure, useMobileViewport } from "@/components/MobileSheet"
import WorkStarter from "@/components/WorkStarter"
import { openQuickCreate } from "@/lib/quick-create-context"
import { useReadLane } from "@/hooks/useReadLane"

type TaskView = { id: string; title: string; status: string; priority: string; dueDate: string | null; updatedAt: string; projectName: string | null; clientName: string | null; rollover?: boolean; fromStarter?: boolean }
type PlanItem = { id: string; taskId: string | null; taskTitle: string; position: number; isBonus: boolean; completedAt: string | null; status: string | null; priority: string | null; dueDate: string | null; projectName: string | null; clientName: string | null; unavailable: boolean }
type TodayData = { user: { name: string; dateKey: string; timezone: string }; plan: null | { id: string; completedAt: string | null; items: PlanItem[]; coreCompleted: number; coreTotal: number }; suggestions: TaskView[]; attention: Array<TaskView & { reasons: string[] }>; agenda: Array<{ id: string; type: "task" | "project"; title: string; date: string | null; href: string; context: string | null }>; streak: number; pro: { access: boolean; recommendedTaskId: string | null; recommendationReason: string | null } }

export default function TodayPage() {
  return <Suspense fallback={<main className="vq-page"><div className="vq-surface p-8 text-sm text-[var(--muted)]">Preparando seu dia...</div></main>}><TodayContent /></Suspense>
}

function TodayContent() {
  const mobile = useMobileViewport()
  const starterProject = useSearchParams().get("starterProject")
  const appliedStarter = useRef<string | null>(null)
  const read = useReadLane(starterProject ?? "")
  const [data, setData] = useState<TodayData | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [editing, setEditing] = useState(false)
  const [commentTask, setCommentTask] = useState<{ id: string; title: string } | null>(null)
  const [comment, setComment] = useState("")

  const loadToday = useCallback(async () => {
    const signal = read.start()
    if (signal.aborted) return
    try {
      setError(null)
      const query = starterProject ? `?${new URLSearchParams({ starterProject })}` : ""
      const response = await fetch(`/api/today${query}`, { cache: "no-store", signal })
      if (!response.ok) throw new Error("Não foi possível carregar seu dia")
      const next: TodayData = await response.json()
      if (signal.aborted) return
      setData(next)
      if (!next.plan) {
        const starter = next.suggestions.filter((task) => task.fromStarter).map((task) => task.id).slice(0, 3)
        const selectStarter = starter.length > 0 && appliedStarter.current !== starterProject
        appliedStarter.current = starterProject
        const available = new Set(next.suggestions.map(({ id }) => id))
        setSelected((current) => selectStarter ? starter : current.length
          ? current.filter((id) => available.has(id))
          : next.suggestions.slice(0, 3).map(({ id }) => id))
      }
    } catch (cause) { if (!signal.aborted) setError(cause instanceof Error ? cause.message : "Erro inesperado") }
    finally { if (!signal.aborted) setLoading(false) }
  }, [read, starterProject])

  useEffect(() => {
    const refresh = (event: Event) => {
      if ((event as CustomEvent).detail?.source !== "today") void loadToday()
    }
    const timer = window.setTimeout(() => void loadToday(), 0)
    window.addEventListener("vaqen:data-changed", refresh)
    return () => { window.clearTimeout(timer); window.removeEventListener("vaqen:data-changed", refresh) }
  }, [loadToday])

  async function request(url: string, method: string, body: unknown, refreshPlan = true) {
    setBusy(true); setError(null)
    try {
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const payload = await response.json().catch(() => null)
      if (!response.ok) throw new Error(payload?.error?.message || payload?.error || "Não foi possível concluir a ação")
      if (refreshPlan) {
        await loadToday()
        window.dispatchEvent(new CustomEvent("vaqen:data-changed", { detail: { entity: "task", source: "today" } }))
      }
      return true
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Erro inesperado"); return false }
    finally { setBusy(false) }
  }

  async function saveComment() {
    if (!commentTask || !comment.trim()) return
    if (await request(`/api/tasks/${commentTask.id}/comments`, "POST", { content: comment.trim() }, false)) {
      setComment(""); setCommentTask(null)
    }
  }

  if (loading) return <main className="vq-page"><div className="vq-surface animate-pulse p-8 text-sm text-[var(--muted)]">Preparando seu dia...</div></main>
  if (!data) return <main className="vq-page"><ErrorBox message={error || "Não foi possível carregar a página Hoje."} retry={loadToday} /></main>

  const core = data.plan?.items.filter((item) => !item.isBonus) ?? []
  const pending = core.filter((item) => !item.completedAt)
  const focus = pending[0]
  const bonus = data.plan?.items.filter((item) => item.isBonus) ?? []
  const greeting = new Date().getHours() < 12 ? "Bom dia" : new Date().getHours() < 18 ? "Boa tarde" : "Boa noite"
  const dateLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: data.user.timezone }).format(new Date())

  return (
    <main className="vq-page min-h-screen" data-vq-route-ready="/today">
      {mobile ? <header className="vq-compact-heading">
        <div className="min-w-0"><h1 className="truncate text-xl font-semibold">{greeting}, {firstName(data.user.name)}</h1><p className="vq-muted text-sm">{capitalize(dateLabel)}</p></div>
        <button type="button" onClick={() => openQuickCreate("/today", { entity: "task", origin: "today" })} className="vq-btn-primary shrink-0"><Plus size={17}/>Novo</button>
      </header> : <PageHeader title={`${greeting}, ${firstName(data.user.name)}`} description={`${capitalize(dateLabel)} · Defina o que precisa avançar hoje.`} actions={<button type="button" onClick={() => openQuickCreate("/today", { entity: "task", origin: "today" })} className="vq-btn-primary"><Plus size={17}/>Novo</button>} statsClassName="vq-today-desktop-stats" stats={<><SummaryStat label="Plano do dia" value={data.plan ? `${data.plan.coreCompleted} de ${data.plan.coreTotal}` : "Não definido"}/><SummaryStat label="Sequência" value={`${data.streak} ${data.streak === 1 ? "dia" : "dias"}`}/><SummaryStat label="Atenção" value={data.attention.length}/></>} />}
      {error ? <div className="mt-5"><ErrorBox message={error} /></div> : null}
      {!mobile && !data.plan && <WorkStarter origin="today" />}
      {starterProject && /^st_[a-f0-9]{32}$/.test(starterProject) && data.plan && <p className="mt-5 text-sm text-[var(--muted)]">Seu plano de hoje foi mantido. Você pode abrir as novas tarefas em <Link className="underline" href={`/work?entity=project&id=${starterProject}`}>Trabalho</Link>.</p>}

      {!data.plan ? <MobileDisclosure title="Montar meu dia" primary><PlanSetup suggestions={data.suggestions} selected={selected} setSelected={setSelected} recommendedId={data.pro.recommendedTaskId} recommendation={data.pro.recommendationReason} busy={busy} onSave={() => request("/api/today/plan", "PUT", { taskIds: selected })}/></MobileDisclosure> : data.plan.completedAt ? (
        <CompletedDay data={data} bonus={bonus} busy={busy} onBonus={(taskId) => request("/api/today/plan/bonus", "POST", { taskId })}/>
      ) : (
        <section className="vq-today-flow mt-6 grid items-stretch gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(18rem,0.75fr)]">
          <article className="vq-today-focus vq-surface flex min-h-[25rem] flex-col p-5 sm:p-7">
            <div className="flex items-center justify-between gap-3"><div><p className="vq-label">Foco atual</p><h2 className="mt-2 text-2xl font-semibold">{focus?.taskTitle ?? "Escolha o próximo passo"}</h2></div><span className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-semibold text-[var(--muted)]">{data.plan.coreCompleted + 1} de {data.plan.coreTotal}</span></div>
            {focus ? <><TaskContext item={focus}/><div className="vq-today-focus-actions mt-auto pt-7"><MobileDisclosure title="Timer de foco"><FocusTimer userKey={data.user.dateKey} taskId={focus.taskId || focus.id}/></MobileDisclosure><div className="vq-focus-controls mt-5 flex flex-wrap gap-2">{focus.taskId ? <Link className="vq-btn-secondary" href={`/work?entity=task&id=${focus.taskId}`}>Abrir</Link> : null}{focus.taskId ? <button className="vq-btn-ghost" aria-label="Comentar" onClick={() => setCommentTask({ id: focus.taskId!, title: focus.taskTitle })}><MessageSquare size={16}/><span className="hidden md:inline">Comentar</span></button> : null}{focus.taskId && !focus.unavailable ? <button disabled={busy} className="vq-btn-primary" onClick={() => request(`/api/tasks/${focus.taskId}/complete`, "PATCH", { completed: true })}><Check size={17}/>Concluir</button> : <p className="text-sm text-[var(--danger)]">A tarefa não está mais disponível.</p>}</div></div></> : null}
          </article>
          {mobile && pending[1] && <p className="vq-muted truncate text-sm"><strong className="text-[var(--foreground)]">Depois:</strong> {pending[1].taskTitle}</p>}
          <MobileDisclosure title="Ver ou ajustar o plano" count={core.length}>
          <article className="vq-today-queue vq-surface p-5 sm:p-6">
            <div className="flex items-center justify-between"><div><p className="vq-label">Depois</p><h2 className="mt-2 text-xl font-semibold">Próximos compromissos</h2></div><button className="vq-btn-ghost px-2" onClick={() => setEditing((value) => !value)}>{editing ? "Fechar" : "Ajustar"}</button></div>
            <div className="mt-5 space-y-3">{core.map((item, index) => <PlanRow key={item.id} item={item} index={index} total={core.length} editing={editing} busy={busy} onComment={() => item.taskId && setCommentTask({ id: item.taskId, title: item.taskTitle })} onMove={(direction) => { const ids = core.map((entry) => entry.taskId).filter((id): id is string => Boolean(id)); const target = index + direction; [ids[index], ids[target]] = [ids[target], ids[index]]; void request("/api/today/plan", "PATCH", { taskIds: ids }) }} onRemove={() => { const ids = core.filter((entry) => entry.id !== item.id).map((entry) => entry.taskId).filter((id): id is string => Boolean(id)); if (ids.length) void request("/api/today/plan", "PATCH", { taskIds: ids }) }}/>)}</div>
            {editing ? <Replacement suggestions={data.suggestions.filter((task) => !core.some((item) => item.taskId === task.id))} onAdd={(id) => { const ids = core.map((item) => item.taskId).filter((taskId): taskId is string => Boolean(taskId)); if (ids.length < 3) void request("/api/today/plan", "PATCH", { taskIds: [...ids, id] }) }} disabled={core.length >= 3 || busy}/> : null}
          </article>
          </MobileDisclosure>
        </section>
      )}

      {mobile && <p className="vq-muted mt-4 text-xs">{data.plan ? `${data.plan.coreCompleted} de ${data.plan.coreTotal} concluídas · ` : ""}Sequência: {data.streak} {data.streak === 1 ? "dia" : "dias"}</p>}
      {mobile && !data.plan && <MobileDisclosure title="Outras formas de começar" defer><WorkStarter origin="today" /></MobileDisclosure>}
      <section className="vq-today-agenda mt-6 grid gap-5 lg:grid-cols-2">
        <MobileDisclosure title="Atenção" count={data.attention.length}><ListPanel title="Precisa de atenção" icon={<AlertTriangle size={18}/>} empty="Nenhuma tarefa exige atenção agora.">{data.attention.map((task) => <Link href={`/work?entity=task&id=${task.id}`} key={task.id} className="vq-today-event vq-surface-subtle block p-4 transition hover:border-[var(--border-strong)]"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-semibold">{task.title}</p><p className="mt-1 truncate text-sm text-[var(--muted)]">{task.projectName || "Sem projeto"}</p></div><div className="flex flex-wrap justify-end gap-1">{task.reasons.map((reason) => <span key={reason} className="rounded-full bg-[var(--surface)] px-2 py-1 text-xs font-medium text-[var(--danger)]">{reason}</span>)}</div></div></Link>)}</ListPanel>{mobile && data.attention.length >= 5 && <Link className="vq-btn-secondary mt-2" href="/work?due=overdue">Ver todas as tarefas</Link>}</MobileDisclosure>
        <MobileDisclosure title="Agenda" count={data.agenda.length}><ListPanel title="Agenda de hoje" icon={<CalendarDays size={18}/>} empty="Nenhum prazo ou vencimento para hoje.">{data.agenda.map((event) => <Link href={event.href} key={`${event.type}-${event.id}`} className="vq-today-event vq-surface-subtle flex items-center gap-3 p-4 transition hover:border-[var(--border-strong)]"><Clock3 size={17} className="shrink-0 text-[var(--brand)]"/><span className="min-w-0"><strong className="block truncate">{event.title}</strong><span className="text-sm text-[var(--muted)]">{event.type === "task" ? "Tarefa" : "Projeto"}{event.context ? ` · ${event.context}` : ""}</span></span></Link>)}</ListPanel></MobileDisclosure>
      </section>
      {!mobile && data.attention.length >= 5 ? <div className="mt-3 text-right"><Link className="text-sm font-semibold text-[var(--brand)]" href="/work?due=overdue">Ver todas as tarefas</Link></div> : null}
      {commentTask ? <CommentDialog title={commentTask.title} value={comment} setValue={setComment} busy={busy} close={() => { setCommentTask(null); setComment("") }} save={saveComment}/> : null}
    </main>
  )
}

function PlanSetup({ suggestions, selected, setSelected, recommendedId, recommendation, busy, onSave }: { suggestions: TaskView[]; selected: string[]; setSelected: (ids: string[]) => void; recommendedId: string | null; recommendation: string | null; busy: boolean; onSave: () => void }) {
  return <section className="vq-today-setup vq-surface mt-6 p-5 sm:p-7" aria-label="Plano diário"><div className="hidden max-w-2xl md:block"><p className="vq-label">Plano diário</p><h2 className="mt-2 text-2xl font-semibold">Escolha até três entregas para avançar</h2><p className="mt-2 text-sm text-[var(--muted)]">Comece com uma, duas ou três tarefas. Você poderá ajustar a ordem durante o dia.</p></div><p className="vq-muted text-sm md:hidden">Escolha até três tarefas para hoje.</p>{suggestions.length ? <div className="vq-today-options mt-6 grid gap-3 md:grid-cols-2">{suggestions.map((task) => { const checked = selected.includes(task.id); const disabled = !checked && selected.length >= 3; return <button type="button" aria-pressed={checked} disabled={disabled} onClick={() => setSelected(checked ? selected.filter((id) => id !== task.id) : [...selected, task.id])} key={task.id} className={`vq-today-option rounded-[var(--radius-md)] border p-4 text-left transition ${checked ? "border-[var(--brand)] bg-[color-mix(in_srgb,var(--brand)_8%,var(--surface))]" : "border-[var(--border)] bg-[var(--surface-subtle)] hover:border-[var(--border-strong)]"} disabled:opacity-45`}><div className="flex items-start gap-3"><span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${checked ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-[var(--border-strong)]"}`}>{checked ? <Check size={14}/> : null}</span><span className="min-w-0"><strong className="vq-today-option-title block truncate">{task.title}</strong><span className="mt-1 block text-sm text-[var(--muted)]">{task.rollover ? "Pendente do plano anterior" : task.projectName || "Sem projeto"}</span>{task.id === recommendedId && recommendation ? <span className="mt-2 block text-xs font-semibold text-[var(--brand)]">Recomendação Pro · {recommendation}</span> : null}</span></div></button>})}</div> : <div className="vq-today-empty mt-6 rounded-[var(--radius-md)] border border-dashed border-[var(--border)] p-8 text-center"><p className="font-semibold">Seu dia está livre.</p><p className="mt-1 text-sm text-[var(--muted)]">Use o botão Novo para criar uma tarefa e começar seu plano.</p></div>}<div className="vq-today-actions mt-6 flex items-center justify-between gap-4"><p className="text-sm text-[var(--muted)]">{selected.length} de 3 selecionadas</p><button disabled={busy || selected.length < 1} className="vq-btn-primary" onClick={onSave}>{busy ? "Salvando..." : "Confirmar plano"}</button></div></section>
}

function CompletedDay({ data, bonus, busy, onBonus }: { data: TodayData; bonus: PlanItem[]; busy: boolean; onBonus: (id: string) => void }) { const available = data.suggestions.filter((task) => !data.plan?.items.some((item) => item.taskId === task.id)); return <section className="vq-today-complete vq-surface mt-6 p-6 sm:p-8"><div className="flex items-start gap-4"><span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><CheckCircle2 size={23}/></span><div><p className="vq-label">Plano concluído</p><h2 className="mt-2 text-2xl font-semibold">Os compromissos principais avançaram.</h2><p className="mt-2 text-sm text-[var(--muted)]">{data.plan?.coreCompleted} entregas concluídas. Sua sequência está em {data.streak} {data.streak === 1 ? "dia" : "dias"}.</p></div></div>{bonus.length ? <div className="mt-6 space-y-2"><p className="vq-label">Tarefas extras</p>{bonus.map((item) => <Link className="vq-surface-subtle block p-3 font-medium" href={item.taskId ? `/work?entity=task&id=${item.taskId}` : "/work"} key={item.id}>{item.taskTitle}{item.completedAt ? " · concluída" : ""}</Link>)}</div> : null}{available.length ? <div className="mt-6"><label className="text-sm font-semibold" htmlFor="bonus-task">Continuar com outra tarefa</label><select id="bonus-task" disabled={busy} defaultValue="" onChange={(event) => { if (event.target.value) onBonus(event.target.value) }} className="mt-2 block w-full max-w-lg rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5"><option value="">Escolha uma tarefa opcional</option>{available.map((task) => <option value={task.id} key={task.id}>{task.title}</option>)}</select></div> : null}</section> }

function PlanRow({ item, index, total, editing, busy, onMove, onRemove, onComment }: { item: PlanItem; index: number; total: number; editing: boolean; busy: boolean; onMove: (value: number) => void; onRemove: () => void; onComment: () => void }) { return <div className={`vq-today-queue-row rounded-[var(--radius-md)] border p-4 ${item.completedAt ? "border-emerald-300/50 bg-emerald-50/60 dark:bg-emerald-950/20" : "border-[var(--border)] bg-[var(--surface-subtle)]"}`}><div className="flex items-start gap-3"><span className="mt-0.5 text-[var(--muted)]">{item.completedAt ? <CheckCircle2 size={18}/> : <span className="flex h-5 w-5 items-center justify-center rounded-full border text-xs">{index + 1}</span>}</span><div className="min-w-0 flex-1"><p className={`truncate font-semibold ${item.completedAt ? "line-through opacity-70" : ""}`}>{item.taskTitle}</p><p className="mt-1 truncate text-sm text-[var(--muted)]">{item.projectName || "Sem projeto"}</p></div></div>{editing && !item.completedAt ? <div className="mt-3 flex flex-wrap gap-1"><button disabled={busy || index === 0} className="vq-btn-ghost px-2" aria-label="Mover para cima" onClick={() => onMove(-1)}><ChevronUp size={16}/></button><button disabled={busy || index === total - 1} className="vq-btn-ghost px-2" aria-label="Mover para baixo" onClick={() => onMove(1)}><ChevronDown size={16}/></button><button className="vq-btn-ghost px-2" onClick={onComment}><MessageSquare size={15}/>Comentar</button>{total > 1 ? <button disabled={busy} className="vq-btn-ghost px-2 text-[var(--danger)]" onClick={onRemove}>Remover</button> : null}</div> : null}</div> }

function Replacement({ suggestions, onAdd, disabled }: { suggestions: TaskView[]; onAdd: (id: string) => void; disabled: boolean }) { return <div className="mt-4 border-t border-[var(--border)] pt-4"><label className="text-sm font-semibold" htmlFor="add-plan-task">Adicionar ou substituir</label><select id="add-plan-task" disabled={disabled} defaultValue="" onChange={(event) => { if (event.target.value) onAdd(event.target.value) }} className="mt-2 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm"><option value="">{disabled ? "O plano já tem três tarefas" : "Escolha outra tarefa"}</option>{suggestions.map((task) => <option key={task.id} value={task.id}>{task.title}</option>)}</select></div> }

function FocusTimer({ userKey, taskId }: { userKey: string; taskId: string }) {
  const storageKey = `vaqen:focus:${userKey}:${taskId}`
  const [duration, setDuration] = useState(25 * 60)
  const [remaining, setRemaining] = useState(25 * 60)
  const [runningSince, setRunningSince] = useState<number | null>(null)
  useEffect(() => { const timeout = window.setTimeout(() => { try { const saved = JSON.parse(localStorage.getItem(storageKey) || "null"); if (saved) { setDuration(saved.duration); const next = saved.runningSince ? Math.max(0, saved.remaining - Math.floor((Date.now() - saved.runningSince) / 1000)) : saved.remaining; setRemaining(next); setRunningSince(next > 0 ? Date.now() : null) } } catch {} }, 0); return () => window.clearTimeout(timeout) }, [storageKey])
  useEffect(() => { const tick = () => { if (!runningSince) return; setRemaining((value) => { const next = Math.max(0, value - 1); if (next === 0) { setRunningSince(null); if (Notification.permission === "granted") new Notification("Sessão de foco concluída", { body: "Hora de revisar o avanço da tarefa." }) } return next }) }; const timer = window.setInterval(tick, 1000); return () => window.clearInterval(timer) }, [runningSince])
  useEffect(() => { localStorage.setItem(storageKey, JSON.stringify({ duration, remaining, runningSince: runningSince ? Date.now() : null })) }, [storageKey, duration, remaining, runningSince])
  const changeDuration = (minutes: number) => { const seconds = minutes * 60; setDuration(seconds); setRemaining(seconds); setRunningSince(null) }
  return <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-subtle)] p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="vq-label">Timer de foco</p><p className="mt-1 font-mono text-3xl font-semibold tabular-nums">{String(Math.floor(remaining / 60)).padStart(2, "0")}:{String(remaining % 60).padStart(2, "0")}</p></div><div className="flex gap-1"><button className={`vq-btn-ghost px-3 ${duration === 1500 ? "bg-[var(--surface)]" : ""}`} onClick={() => changeDuration(25)}>25 min</button><button className={`vq-btn-ghost px-3 ${duration === 3000 ? "bg-[var(--surface)]" : ""}`} onClick={() => changeDuration(50)}>50 min</button></div></div><div className="mt-3 flex gap-2">{runningSince ? <button className="vq-btn-secondary" onClick={() => setRunningSince(null)}><Pause size={16}/>Pausar</button> : <button disabled={remaining === 0} className="vq-btn-secondary" onClick={() => setRunningSince(Date.now())}><Play size={16}/>{remaining < duration ? "Continuar" : "Iniciar"}</button>}<button className="vq-btn-ghost" onClick={() => { setRemaining(duration); setRunningSince(null) }}><RotateCcw size={16}/>Reiniciar</button></div></div>
}

function TaskContext({ item }: { item: PlanItem }) { return <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[var(--muted)]"><span>{item.projectName || "Sem projeto"}</span>{item.clientName ? <span>{item.clientName}</span> : null}{item.dueDate ? <span>Prazo {new Date(item.dueDate).toLocaleDateString("pt-BR")}</span> : <span>Sem prazo</span>}</div> }
function ListPanel({ title, icon, empty, children }: { title: string; icon: React.ReactNode; empty: string; children: React.ReactNode[] }) { return <section className="vq-today-list-panel vq-surface p-5 sm:p-6"><div className="flex items-center gap-2"><span className="text-[var(--brand)]">{icon}</span><h2 className="text-xl font-semibold">{title}</h2></div><div className="mt-5 space-y-3">{children.length ? children : <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border)] p-5 text-sm text-[var(--muted)]">{empty}</p>}</div></section> }
function ErrorBox({ message, retry }: { message: string; retry?: () => void }) { return <div role="alert" className="rounded-[var(--radius-md)] border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"><div className="flex items-center justify-between gap-4"><span>{message}</span>{retry ? <button className="font-semibold underline" onClick={retry}>Tentar novamente</button> : null}</div></div> }
function CommentDialog({ title, value, setValue, busy, close, save }: { title: string; value: string; setValue: (value: string) => void; busy: boolean; close: () => void; save: () => void }) { return <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4"><div className="vq-surface w-full rounded-b-none p-5 shadow-2xl sm:max-w-lg sm:rounded-[var(--radius-lg)]"><h2 className="text-xl font-semibold">Comentar em {title}</h2><textarea autoFocus rows={4} maxLength={2000} value={value} onChange={(event) => setValue(event.target.value)} className="mt-4 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] p-3" placeholder="Registre uma observação..."/><div className="mt-4 flex justify-end gap-2"><button className="vq-btn-secondary" onClick={close}>Cancelar</button><button disabled={busy || !value.trim()} className="vq-btn-primary" onClick={save}>Salvar</button></div></div></div> }
function firstName(name: string) { return name.trim().split(/\s+/)[0] || "vamos começar" }
function capitalize(value: string) { return value.charAt(0).toUpperCase() + value.slice(1) }
