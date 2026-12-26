"use client"

import { useState } from "react"
import { Bookmark, Check, ChevronDown, ChevronUp, Copy, MoreHorizontal, Pencil, Plus, Star, Trash2, X } from "lucide-react"

export type WorkspaceViewItem = {
  id: string
  name: string
  mode: "list" | "board"
  filters: Record<string, string>
  position: number
  isDefault: boolean
}

type Props = {
  pro: boolean
  views: WorkspaceViewItem[]
  activeId: string | null
  dirty: boolean
  currentMode: "list" | "board"
  currentFilters: Record<string, string>
  onApply(view: WorkspaceViewItem | null, preset?: Record<string, string>): void
  onChange(): Promise<void> | void
}

const presets: Array<{ name: string; filters: Record<string, string> }> = [
  { name: "Trabalho em andamento", filters: {} },
  { name: "Atrasadas", filters: { due: "overdue" } },
  { name: "Hoje", filters: { due: "today" } },
  { name: "Sem prazo", filters: { due: "no-date" } },
]

export default function SavedViewsMenu(props: Props) {
  const [open, setOpen] = useState(false)
  const [modal, setModal] = useState<"create" | "rename" | "delete" | null>(null)
  const [selected, setSelected] = useState<WorkspaceViewItem | null>(null)
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)

  async function create(duplicate?: WorkspaceViewItem) {
    if (!name.trim()) return
    setBusy(true)
    await fetch("/api/workspace/views", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), mode: duplicate?.mode ?? props.currentMode, filters: duplicate?.filters ?? props.currentFilters, isDefault: false }),
    })
    setBusy(false); setModal(null); setName(""); await props.onChange()
  }

  async function update(view: WorkspaceViewItem, patch: Partial<WorkspaceViewItem>) {
    setBusy(true)
    await fetch(`/api/workspace/views/${view.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) })
    setBusy(false); setModal(null); await props.onChange()
  }

  async function remove() {
    if (!selected) return
    setBusy(true); await fetch(`/api/workspace/views/${selected.id}`, { method: "DELETE" }); setBusy(false); setModal(null); await props.onChange()
  }

  async function move(view: WorkspaceViewItem, direction: -1 | 1) {
    const index = props.views.findIndex((item) => item.id === view.id)
    const neighbor = props.views[index + direction]
    if (!neighbor) return
    await Promise.all([
      update(view, { position: neighbor.position }),
      fetch(`/api/workspace/views/${neighbor.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ position: view.position }) }),
    ])
    await props.onChange()
  }

  return <div className="relative">
    <button type="button" onClick={() => setOpen((value) => !value)} className="vq-btn-secondary whitespace-nowrap"><Bookmark size={16}/>Visualizações{props.dirty ? <span className="h-2 w-2 rounded-full bg-amber-500" aria-label="Alterações não salvas"/> : null}</button>
    {open ? <div className="vq-saved-views-options absolute right-0 top-12 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--surface-raised)] p-2 shadow-[var(--shadow-lg)]">
      <p className="px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Visões rápidas</p>
      {presets.map((preset) => <button key={preset.name} onClick={() => { props.onApply(null, preset.filters); setOpen(false) }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-[var(--surface-subtle)]"><span className="flex-1">{preset.name}</span></button>)}
      <div className="my-2 border-t border-[var(--border)]"/>
      <div className="flex items-center justify-between px-3 pb-2"><p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Minhas visualizações</p>{props.pro ? <button onClick={() => { setName(""); setSelected(null); setModal("create") }} className="rounded-lg p-1.5 hover:bg-[var(--surface-subtle)]" aria-label="Nova visualização"><Plus size={15}/></button> : null}</div>
      {!props.pro ? <p className="px-3 py-2 text-sm text-[var(--muted)]">Salvar visualizações está disponível no plano Pro.</p> : null}
      {props.views.map((view, index) => <div key={view.id} className="group flex items-center rounded-xl hover:bg-[var(--surface-subtle)]"><button onClick={() => { props.onApply(view); setOpen(false) }} className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-sm"><Star size={14} className={view.isDefault ? "fill-amber-400 text-amber-500" : "text-[var(--muted)]"}/><span className="truncate">{view.name}</span>{props.activeId === view.id ? <Check size={14} className="ml-auto text-[var(--brand)]"/> : null}</button><button disabled={index === 0} onClick={() => move(view, -1)} className="hidden p-1 opacity-60 disabled:opacity-20 sm:block" aria-label="Mover visualização para cima"><ChevronUp size={14}/></button><button disabled={index === props.views.length - 1} onClick={() => move(view, 1)} className="hidden p-1 opacity-60 disabled:opacity-20 sm:block" aria-label="Mover visualização para baixo"><ChevronDown size={14}/></button><button onClick={() => { setSelected(view); setName(view.name); setModal("rename") }} className="p-2 opacity-70 hover:opacity-100" aria-label={`Gerenciar ${view.name}`}><MoreHorizontal size={16}/></button></div>)}
      {props.activeId && props.dirty ? <button onClick={() => { const view = props.views.find((item) => item.id === props.activeId); if (view) update(view, { mode: props.currentMode, filters: props.currentFilters }) }} className="mt-2 w-full rounded-xl bg-[var(--brand-soft)] px-3 py-2 text-sm font-semibold text-[var(--brand)]">Atualizar visualização atual</button> : null}
    </div> : null}

    {modal ? <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/45 p-4" role="dialog" aria-modal="true"><div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface-raised)] p-5 shadow-xl"><div className="flex items-start justify-between"><div><p className="vq-label">Visualização</p><h3 className="mt-1 text-lg font-semibold">{modal === "create" ? "Salvar nova visualização" : modal === "rename" ? "Gerenciar visualização" : "Excluir visualização"}</h3></div><button onClick={() => setModal(null)} className="p-2"><X size={17}/></button></div>{modal !== "delete" ? <><label className="mt-4 block text-sm font-medium">Nome<input autoFocus value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5"/></label><div className="mt-4 flex flex-wrap gap-2">{modal === "create" ? <button disabled={busy} onClick={() => create(selected ?? undefined)} className="vq-btn-primary">Salvar</button> : <><button disabled={busy} onClick={() => selected && update(selected, { name: name.trim() })} className="vq-btn-primary"><Pencil size={15}/>Renomear</button><button onClick={() => selected && update(selected, { isDefault: true })} className="vq-btn-secondary"><Star size={15}/>Tornar padrão</button><button onClick={() => { if (!selected) return; setModal("create"); setName(`${selected.name} (cópia)`) }} className="vq-btn-secondary"><Copy size={15}/>Duplicar</button><button onClick={() => setModal("delete")} className="vq-btn-danger"><Trash2 size={15}/>Excluir</button></>}</div></> : <><p className="mt-4 text-sm text-[var(--muted)]">Excluir “{selected?.name}”? Os dados de trabalho não serão afetados.</p><div className="mt-4 flex gap-2"><button disabled={busy} onClick={remove} className="vq-btn-danger">Excluir</button><button onClick={() => setModal(null)} className="vq-btn-secondary">Cancelar</button></div></>}</div></div> : null}
  </div>
}
