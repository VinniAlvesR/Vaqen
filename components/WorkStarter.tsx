"use client"

import Link from "next/link"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import { LayoutTemplate } from "lucide-react"
import WorkTargetPicker from "@/components/WorkTargetPicker"
import WorkTransfer from "@/components/WorkTransfer"
import { openQuickCreate } from "@/lib/quick-create-context"
import { starterModels, type StarterInput, type StarterResult } from "@/lib/starter-models"

type State = { eligible: boolean; browserKey: string }
const field = "min-w-0 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2"

export default function WorkStarter({ origin, showIntro = true }: { origin: "today" | "work"; showIntro?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const pending = useRef(false)
  const submission = useRef<{ fingerprint: string; key: string } | null>(null)
  const [state, setState] = useState<State | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [model, setModel] = useState<StarterInput["model"] | null>(null)
  const [name, setName] = useState("")
  const [tasks, setTasks] = useState<Array<{ slot: number; title: string }>>([])
  const [clientId, setClientId] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState<StarterResult | null>(null)

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/workspace/starter", { signal, cache: "no-store" })
    if (!response.ok) throw new Error("Não foi possível verificar o espaço disponível. Tente novamente.")
    const next: State = await response.json()
    if (signal?.aborted) return
    setState(next)
    try { setDismissed(localStorage.getItem(`vaqen:starter:${next.browserKey}`) === "dismissed") } catch {}
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const load = () => void refresh(controller.signal).catch(() => {})
    load()
    window.addEventListener("vaqen:data-changed", load)
    return () => {
      controller.abort()
      window.removeEventListener("vaqen:data-changed", load)
    }
  }, [refresh])

  function open() {
    setModel(null); setClientId(""); setResult(null)
    if (result) submission.current = null
    dialog.current?.showModal()
  }

  function choose(template: typeof starterModels[number]) {
    setModel(template.id)
    setName(template.name)
    setTasks(template.tasks.map((title, slot) => ({ slot, title })))
  }

  function dismiss() {
    setDismissed(true)
    try { if (state) localStorage.setItem(`vaqen:starter:${state.browserKey}`, "dismissed") } catch {}
  }

  async function submit() {
    if (!model || pending.current || !tasks.length) return
    const draft = { model, name: name.trim(), tasks: tasks.map(({ title }) => title.trim()), clientId: clientId || null }
    if (!draft.name || draft.tasks.some((task) => !task)) return
    const fingerprint = JSON.stringify(draft)
    if (submission.current?.fingerprint !== fingerprint) submission.current = { fingerprint, key: crypto.randomUUID() }
    pending.current = true
    setBusy(true); setError("")
    try {
      const response = await fetch("/api/workspace/starter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, key: submission.current.key }),
      })
      const body = await response.json()
      if (!response.ok) {
        throw new Error(body.error?.message || "Não foi possível criar o projeto. Tente novamente.")
      }
      setResult(body)
      window.dispatchEvent(new Event("vaqen:data-changed"))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível criar o projeto.")
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const intro = importOpen || (showIntro && state?.eligible && !dismissed)

  return <>
    {intro ? <section className={`vq-surface w-full space-y-3 p-4 sm:p-5 ${origin === "today" ? "mt-5" : ""}`} aria-label="Primeiros passos">
      <div><h2 className="text-lg font-semibold">Comece com algo para fazer</h2><p className="mt-1 text-sm text-[var(--muted)]">Escolha um tipo de trabalho e adapte as tarefas ao que você precisa entregar.</p></div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="vq-btn-primary" onClick={open}><LayoutTemplate size={17} />Começar com um modelo</button>
        <button type="button" className="vq-btn-secondary" onClick={() => openQuickCreate(`/${origin}`, { entity: "task", origin })}>Criar uma tarefa</button>
        {origin === "today" && <WorkTransfer space="Pessoal" importOnly onOpenChange={setImportOpen} />}
        <button type="button" className="vq-btn-ghost" onClick={dismiss}>Agora não</button>
      </div>
    </section> : origin === "work" && <button type="button" className="vq-btn-secondary" onClick={open}><LayoutTemplate size={17} />Começar com um modelo</button>}
    <dialog ref={dialog} aria-labelledby={titleId} onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => { if (busy) event.preventDefault() }} className="vq-surface m-auto max-h-[90dvh] w-[min(94vw,36rem)] overflow-auto p-4 text-[var(--foreground)] backdrop:bg-black/60 sm:p-6">
      <div className="space-y-4">
        <header className="flex items-start justify-between gap-2">
          <div><p className="vq-label">Espaço pessoal</p><h2 id={titleId} className="text-xl font-semibold">{result ? "Projeto criado" : model ? "Revise seu projeto" : "Escolha um modelo"}</h2></div>
          <button type="button" className="vq-btn-secondary" disabled={busy} onClick={() => dialog.current?.close()}>Fechar</button>
        </header>
        {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
        {result ? <div className="space-y-4">
          <p role="status">{result.taskIds.length === 1 ? "Uma tarefa pronta para começar." : `${result.taskIds.length} tarefas prontas para começar.`}</p>
          <div className="flex flex-wrap gap-2">
            <Link className="vq-btn-primary" href={`/work?entity=project&id=${result.projectId}`} onClick={() => dialog.current?.close()}>Abrir projeto</Link>
            <Link className="vq-btn-secondary" href={`/today?starterProject=${result.projectId}`} onClick={() => dialog.current?.close()}>Planejar meu dia</Link>
          </div>
        </div> : <>
          {!model ? <div className="grid gap-2">
            {starterModels.map((template) => <button type="button" className="vq-surface-subtle p-3 text-left focus-visible:outline-2" key={template.id} onClick={() => choose(template)}>
              <strong className="block">{template.name}</strong><span className="text-sm text-[var(--muted)]">{template.tasks.join(" · ")}</span>
            </button>)}
          </div> : <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit() }}>
            <fieldset className="min-w-0 space-y-4" disabled={busy}>
              <label className="grid gap-1">Nome do projeto<input className={field} value={name} required maxLength={200} onChange={(event) => setName(event.target.value)} /></label>
              <WorkTargetPicker entity="project" label="Cliente (opcional)" value={clientId} onChange={setClientId} />
              <div className="space-y-2">
                {tasks.map(({ slot, title }, index) => <div className="flex items-end gap-2" key={slot}>
                  <label className="grid min-w-0 flex-1 gap-1">Tarefa {index + 1}<input className={field} value={title} maxLength={240} required onChange={(event) => setTasks((current) => current.map((task) => task.slot === slot ? { ...task, title: event.target.value } : task))} /></label>
                  <button className="vq-btn-ghost shrink-0" type="button" aria-label={`Remover tarefa ${index + 1}`} disabled={tasks.length === 1} onClick={() => setTasks((current) => current.filter((task) => task.slot !== slot))}>Remover</button>
                </div>)}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="vq-btn-ghost" onClick={() => { setModel(null); setError("") }}>Trocar modelo</button>
              </div>
            </fieldset>
          </form>}
        </>}
      </div>
    </dialog>
  </>
}
