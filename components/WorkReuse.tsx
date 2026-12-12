"use client"

import { useRef, useState } from "react"
import WorkTargetPicker from "@/components/WorkTargetPicker"

type Template = { id: string; name: string }
type Props = {
  className?: string
  company?: string
  source?: { id: string; name: string; description?: string | null; entity: "project" | "task" }
  canPublish?: boolean
  parent?: { project?: string; task?: string }
}

export default function WorkReuse({ className, company, source, canPublish, parent }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef(false)
  const [mode, setMode] = useState<"duplicate" | "saveTemplate" | "applyTemplate">("duplicate")
  const [catalog, setCatalog] = useState<{ projects: Template[]; checklists: Template[]; locked?: boolean } | null>(null)
  const [kind, setKind] = useState<"project" | "task">("project")
  const [destination, setDestination] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const field = "min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
  async function open(next: typeof mode) {
    setMode(next); setError(""); setNotice(""); setKind("project"); setDestination(parent?.project ?? "")
    dialog.current?.showModal()
    if (next === "applyTemplate") {
      setCatalog(null)
      const query = new URLSearchParams({ transfer: "templates" })
      if (company) query.set("company", company)
      try {
        const response = await fetch(`/api/workspace?${query}`, { cache: "no-store" })
        if (!response.ok) throw new Error("Não foi possível carregar os modelos.")
        setCatalog(await response.json())
      } catch { setError("Não foi possível carregar os modelos.") }
    }
  }
  const choices = kind === "project" ? catalog?.projects : catalog?.checklists
  return <div className={`flex flex-wrap gap-2 ${className ?? ""}`}>
    {source ? <>
      <button className="vq-btn-secondary" onClick={() => open("duplicate")}>{source.entity === "task" ? "Duplicar tarefa" : "Duplicar projeto"}</button>
      {canPublish && <button className="vq-btn-secondary" onClick={() => open("saveTemplate")}>Salvar como modelo</button>}
    </> : <button className="vq-btn-secondary" onClick={() => open("applyTemplate")}>Usar modelo</button>}
    <dialog ref={dialog} aria-label="Reaproveitar trabalho" onCancel={(event) => { if (busy) event.preventDefault() }} className="vq-surface m-auto max-h-[90dvh] w-[min(94vw,36rem)] overflow-auto p-5 text-[var(--foreground)] backdrop:bg-black/60">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{mode === "duplicate" ? "Revisar cópia" : mode === "saveTemplate" ? "Publicar modelo para a equipe" : "Usar modelo"}</h2>
        <button className="vq-btn-secondary" disabled={busy} onClick={() => dialog.current?.close()}>Fechar</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {notice ? <p role="status">{notice}</p> : mode === "applyTemplate" && !catalog ? (!error && <p role="status">Carregando modelos…</p>) : catalog?.locked && mode === "applyTemplate" ? <p>Modelos pessoais estão disponíveis no plano Pro.</p> : <form key={mode} className="space-y-3" onSubmit={async (event) => {
        event.preventDefault()
        if (pending.current) return
        const form = new FormData(event.currentTarget)
        pending.current = true
        setBusy(true); setError("")
        try {
          const response = await fetch("/api/workspace", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: mode, company, entity: source?.entity ?? kind, source: source?.id ?? form.get("template"),
              name: form.get("name"), ...(mode === "duplicate" ? { description: form.get("description") } : {}),
              structure: form.has("structure"), parent: mode === "applyTemplate" ? destination : undefined,
            }),
          })
          const result = await response.json()
          if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "Não foi possível salvar.")
          setNotice(mode === "saveTemplate" ? "Modelo publicado." : "Registro criado.")
          window.dispatchEvent(new Event("vaqen:data-changed"))
        } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível salvar.") }
        finally { setBusy(false); pending.current = false }
      }}>
        <fieldset disabled={busy} className="space-y-3">
          {mode === "applyTemplate" && <>
            {!company && <label className="grid gap-1">Tipo<select className={field} value={kind} onChange={(event) => {
              const next = event.target.value === "task" ? "task" : "project"
              setKind(next); setDestination(parent?.[next] ?? "")
            }}><option value="project">Projeto</option><option value="task">Tarefa com checklist</option></select></label>}
            <label className="grid gap-1">Modelo<select name="template" className={field} required key={kind}><option value="">Selecione um modelo</option>{choices?.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}</select></label>
            {!choices?.length && <p>Nenhum modelo disponível.</p>}
            <WorkTargetPicker key={kind} company={company} entity={kind} label={kind === "project" ? "Cliente (opcional)" : "Projeto (opcional)"} value={destination} onChange={setDestination} />
          </>}
          <label className="grid gap-1">Nome<input name="name" className={field} maxLength={120} required defaultValue={source ? (mode === "duplicate" ? `${source.name} — cópia`.slice(0, 120) : source.name) : ""} /></label>
          {mode === "duplicate" && <>
            <label className="grid gap-1">Descrição<textarea name="description" maxLength={4000} className={field} defaultValue={source?.description ?? ""} /></label>
            <label className="flex gap-2"><input type="checkbox" name="structure" />{source?.entity === "task" ? "Copiar checklist e subtarefas" : "Copiar tarefas, checklists e subtarefas"}</label>
            <p className="text-sm">A cópia começa sem responsáveis, datas e histórico.</p>
          </>}
          <button className="vq-btn-primary" disabled={mode === "applyTemplate" && !choices?.length}>{busy ? "Salvando…" : "Confirmar"}</button>
        </fieldset>
      </form>}
    </dialog>
  </div>
}
