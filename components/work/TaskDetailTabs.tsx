"use client"

import { FormEvent, useState } from "react"
import { Check, ChevronDown, ChevronUp, MessageSquare, Pencil, Plus, Trash2 } from "lucide-react"
import { useAuth } from "@/hooks/useAuth"

type Item = { id: string; text?: string; title?: string; content?: string; completed?: boolean; completedAt?: string | null; status?: string; userId?: string; userName?: string; createdAt?: string }
type Detail = Record<string, unknown> & { id: string; checklist?: Item[]; subtasks?: Item[]; comments?: Item[] }
type Tab = "summary" | "execution" | "conversation"

export default function TaskDetailTabs({ data, tab, onTab, refresh, summary }: { data: Detail; tab: Tab; onTab(tab: Tab): void; refresh(): void; summary: React.ReactNode }) {
  const checklist = data.checklist ?? []
  const subtasks = data.subtasks ?? []
  const comments = data.comments ?? []
  const completed = checklist.filter((item) => item.completed).length + subtasks.filter((item) => item.completedAt).length
  const total = checklist.length + subtasks.length

  return <div className="mt-5">
    <div className="grid grid-cols-3 border-b border-[var(--border)]">
      <TabButton active={tab === "summary"} onClick={() => onTab("summary")}>Resumo</TabButton>
      <TabButton active={tab === "execution"} onClick={() => onTab("execution")}>Execução <Count>{total}</Count></TabButton>
      <TabButton active={tab === "conversation"} onClick={() => onTab("conversation")}>Conversa <Count>{comments.length}</Count></TabButton>
    </div>
    {tab === "summary" ? <div className="pt-5">{summary}</div> : null}
    {tab === "execution" ? <div className="space-y-6 pt-5"><div><div className="flex items-center justify-between"><div><h3 className="font-semibold">Progresso da execução</h3><p className="text-xs text-[var(--muted)]">{total ? `${completed} de ${total} itens concluídos` : "Adicione os passos necessários para concluir a tarefa."}</p></div><span className="text-sm font-semibold text-[var(--brand)]">{total ? Math.round(completed / total * 100) : 0}%</span></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--surface-subtle)]"><div className="h-full rounded-full bg-[var(--brand)] transition-all" style={{ width: `${total ? completed / total * 100 : 0}%` }}/></div></div><ExecutionList kind="checklist" title="Checklist" taskId={data.id} items={checklist} refresh={refresh}/><ExecutionList kind="subtasks" title="Subtarefas" taskId={data.id} items={subtasks} refresh={refresh}/></div> : null}
    {tab === "conversation" ? <Conversation taskId={data.id} comments={comments} refresh={refresh}/> : null}
  </div>
}

function ExecutionList({ kind, title, taskId, items, refresh }: { kind: "checklist" | "subtasks"; title: string; taskId: string; items: Item[]; refresh(): void }) {
  const [value, setValue] = useState("")
  const [busy, setBusy] = useState(false)
  const endpoint = `/api/tasks/${taskId}/${kind}`
  async function add(event: FormEvent) { event.preventDefault(); if (!value.trim()) return; setBusy(true); await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(kind === "checklist" ? { text: value } : { title: value }) }); setValue(""); setBusy(false); refresh() }
  async function patch(item: Item, body: Record<string, unknown>) { await fetch(endpoint, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [kind === "checklist" ? "itemId" : "subtaskId"]: item.id, ...body }) }); refresh() }
  async function remove(item: Item) { await fetch(endpoint, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [kind === "checklist" ? "itemId" : "subtaskId"]: item.id }) }); refresh() }
  async function move(index: number, direction: -1 | 1) { const target = index + direction; if (target < 0 || target >= items.length) return; const ordered = [...items]; const [item] = ordered.splice(index, 1); ordered.splice(target, 0, item); await fetch(endpoint, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderedIds: ordered.map((entry) => entry.id) }) }); refresh() }
  return <section><div className="flex items-center justify-between"><h3 className="font-semibold">{title}</h3><span className="text-xs text-[var(--muted)]">{items.length} {items.length === 1 ? "item" : "itens"}</span></div><div className="mt-3 space-y-2">{items.map((item, index) => { const done = kind === "checklist" ? item.completed : Boolean(item.completedAt); const label = item.text ?? item.title ?? "Item"; return <div key={item.id} className="group flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-2"><button onClick={() => patch(item, kind === "checklist" ? { completed: !done } : { status: done ? "Pendente" : "Concluída" })} className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${done ? "border-emerald-500 bg-emerald-500 text-white" : "border-[var(--border-strong)]"}`} aria-label={done ? "Reabrir" : "Concluir"}>{done ? <Check size={13}/> : null}</button><span className={`min-w-0 flex-1 text-sm ${done ? "line-through text-[var(--muted)]" : ""}`}>{label}</span><button onClick={() => { const next = prompt("Editar item", label)?.trim(); if (next) patch(item, kind === "checklist" ? { text: next } : { title: next }) }} className="rounded-lg p-1.5 opacity-60 hover:bg-[var(--surface)] hover:opacity-100" aria-label="Editar"><Pencil size={14}/></button><button onClick={() => move(index, -1)} disabled={index === 0} className="rounded-lg p-1 opacity-60 disabled:opacity-20" aria-label="Mover para cima"><ChevronUp size={14}/></button><button onClick={() => move(index, 1)} disabled={index === items.length - 1} className="rounded-lg p-1 opacity-60 disabled:opacity-20" aria-label="Mover para baixo"><ChevronDown size={14}/></button><button onClick={() => remove(item)} className="rounded-lg p-1.5 text-red-600 opacity-60 hover:bg-red-50 hover:opacity-100 dark:hover:bg-red-950/40" aria-label="Remover"><Trash2 size={14}/></button></div> })}{!items.length ? <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-center text-sm text-[var(--muted)]">Nenhum item adicionado.</p> : null}</div><form onSubmit={add} className="mt-3 flex gap-2"><input value={value} onChange={(event) => setValue(event.target.value)} placeholder={kind === "checklist" ? "Adicionar item ao checklist" : "Adicionar subtarefa"} className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"/><button disabled={busy || !value.trim()} className="rounded-xl bg-[var(--brand)] p-2.5 text-white disabled:opacity-50" aria-label={`Adicionar em ${title}`}><Plus size={17}/></button></form></section>
}

function Conversation({ taskId, comments, refresh }: { taskId: string; comments: Item[]; refresh(): void }) {
  const { user } = useAuth()
  const [content, setContent] = useState("")
  const [busy, setBusy] = useState(false)
  const endpoint = `/api/tasks/${taskId}/comments`
  async function add(event: FormEvent) { event.preventDefault(); if (!content.trim()) return; setBusy(true); await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content }) }); setContent(""); setBusy(false); refresh() }
  async function edit(item: Item) { const next = prompt("Editar comentário", item.content)?.trim(); if (!next) return; await fetch(endpoint, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commentId: item.id, content: next }) }); refresh() }
  async function remove(item: Item) { await fetch(endpoint, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ commentId: item.id }) }); refresh() }
  const ordered = [...comments].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
  return <div className="flex min-h-[24rem] flex-col pt-5"><div className="flex-1 space-y-3">{ordered.map((comment) => <article key={comment.id} className="rounded-xl bg-[var(--surface-subtle)] p-3"><div className="flex items-center justify-between gap-3"><p className="text-xs font-semibold">{comment.userName || "Usuário"}</p><time className="text-[11px] text-[var(--muted)]">{comment.createdAt ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(comment.createdAt)) : ""}</time></div><p className="mt-2 whitespace-pre-wrap text-sm">{comment.content}</p>{comment.userId === user?.id ? <div className="mt-2 flex justify-end gap-2"><button onClick={() => edit(comment)} className="text-xs font-semibold text-[var(--brand)]">Editar</button><button onClick={() => remove(comment)} className="text-xs font-semibold text-red-600">Apagar</button></div> : null}</article>)}{!ordered.length ? <div className="py-10 text-center"><MessageSquare className="mx-auto text-[var(--muted)]"/><p className="mt-2 text-sm text-[var(--muted)]">A conversa sobre esta tarefa começa aqui.</p></div> : null}</div><form onSubmit={add} className="sticky bottom-0 mt-4 flex gap-2 border-t border-[var(--border)] bg-[var(--surface)] pt-3"><textarea value={content} onChange={(event) => setContent(event.target.value)} rows={2} placeholder="Escreva um comentário" className="min-w-0 flex-1 resize-none rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"/><button disabled={busy || !content.trim()} className="self-end rounded-xl bg-[var(--brand)] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Enviar</button></form></div>
}

function TabButton({ active, onClick, children }: { active: boolean; onClick(): void; children: React.ReactNode }) { return <button onClick={onClick} className={`flex items-center justify-center gap-1 border-b-2 px-2 py-2.5 text-xs font-semibold ${active ? "border-[var(--brand)] text-[var(--brand)]" : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)]"}`}>{children}</button> }
function Count({ children }: { children: React.ReactNode }) { return <span className="rounded-full bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px]">{children}</span> }
