"use client"

import WorkReuse from "@/components/WorkReuse"

import Link from "next/link"
import { FormEvent, useEffect, useState } from "react"
import { Archive, CheckCircle2, Edit3, FileText, Plus, RotateCcw, Trash2, X } from "lucide-react"
import TaskDetailTabs from "@/components/work/TaskDetailTabs"
import type { WorkspaceEntity } from "@/types/workspace"

type DetailTab = "summary" | "execution" | "conversation"
type Props = { entity: WorkspaceEntity; data: Record<string, unknown> | null; tab: DetailTab; onTab(tab: DetailTab): void; onClose(): void; onCreate(): void; onRefresh(): void; onToast(message: string, undo?: () => void): void }

export default function WorkDetailPanel({ entity, data, tab, onTab, onClose, onCreate, onRefresh, onToast }: Props) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  if (!data) return <div className="animate-pulse space-y-3"><div className="h-8 rounded-xl bg-[var(--surface-subtle)]"/><div className="h-32 rounded-xl bg-[var(--surface-subtle)]"/></div>
  if (data.error) return <p className="rounded-xl border border-red-300 p-4 text-sm text-red-700">Registro não encontrado.</p>
  const record = data as Record<string, unknown>
  const title = String(record.name || record.title || "Detalhes")
  const summary = <Summary data={data}/>

  async function archive(value: boolean) {
    if (entity === "task") return
    setBusy(true)
    const response = await fetch(`/api/${entity}s/${record.id}/archive`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ archived: value }) })
    setBusy(false)
    if (!response.ok) return setError("Não foi possível alterar o arquivamento.")
    onToast(value ? `${title} foi arquivado.` : `${title} foi restaurado.`, () => archive(!value)); onClose(); onRefresh()
  }

  async function completeProject(value: boolean) {
    setBusy(true); const response = await fetch(`/api/projects/${record.id}/complete`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ completed: value }) }); setBusy(false)
    if (response.ok) { onToast(value ? "Projeto concluído." : "Projeto reaberto."); onRefresh() } else setError("Não foi possível atualizar o projeto.")
  }

  async function remove() {
    setBusy(true); const response = await fetch(`/api/${entity}s`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: record.id }) }); setBusy(false)
    if (response.ok) {
      onToast(`${title} foi movido para a lixeira.`, async () => {
        const restored = await fetch(`/api/${entity}s/${record.id}/restore`, { method: "POST" })
        if (restored.ok) { onToast(`${title} foi restaurado.`); onRefresh() }
        else onToast(`Não foi possível restaurar ${title}.`)
      })
      onClose(); onRefresh()
    } else setError("Não foi possível mover para a lixeira.")
  }

  return <div className="min-h-full"><header className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="vq-label">{entity === "client" ? "Cliente" : entity === "project" ? "Projeto" : "Tarefa"}</p><h2 className="mt-1 truncate text-xl font-semibold">{title}</h2><Breadcrumb data={data}/></div><button onClick={onClose} className="rounded-lg p-2 hover:bg-[var(--surface-subtle)]" aria-label="Fechar detalhes"><X size={18}/></button></header>{entity !== "client" && <div className="my-3"><WorkReuse key={String(data.id)} source={{ id: String(data.id), entity, name: String(title), description: typeof data.description === "string" ? data.description : null }} /></div>}{error ? <p className="mt-4 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-200">{error}</p> : null}{editing ? <EditForm entity={entity} data={data} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); onToast("Alterações salvas."); onRefresh() }}/>: entity === "task" ? <TaskDetailTabs data={data as Record<string, unknown> & { id: string }} tab={tab} onTab={onTab} refresh={onRefresh} summary={summary}/> : <div className="mt-5">{summary}<Related entity={entity} data={data}/></div>}
    {!editing ? <div className="mt-6 grid gap-2 border-t border-[var(--border)] pt-4"><button onClick={() => setEditing(true)} className="vq-btn-secondary w-full"><Edit3 size={16}/>Editar</button><button onClick={onCreate} className="vq-btn-primary w-full"><Plus size={16}/>{entity === "client" ? "Criar projeto" : "Criar tarefa"}</button>{entity === "project" ? <button disabled={busy} onClick={() => completeProject(!data.completedAt)} className="vq-btn-secondary w-full"><CheckCircle2 size={16}/>{data.completedAt ? "Reabrir projeto" : "Concluir projeto"}</button> : null}{entity !== "task" ? <button disabled={busy} onClick={() => archive(!data.archivedAt)} className="vq-btn-secondary w-full">{data.archivedAt ? <RotateCcw size={16}/> : <Archive size={16}/>} {data.archivedAt ? "Restaurar do arquivo" : "Arquivar"}</button> : null}<Link href={`/reports?${entity === "client" ? `clientId=${data.id}` : entity === "project" ? `projectId=${data.id}` : "report=productivity"}`} className="vq-btn-secondary w-full"><FileText size={16}/>Gerar relatório</Link><button disabled={busy} onClick={remove} className="vq-btn-danger w-full"><Trash2 size={16}/>Mover para a lixeira</button></div> : null}
  </div>
}

function Summary({ data }: { data: Record<string, unknown> }) { return <div className="space-y-3"><Line label="Situação" value={data.status}/><Line label="Prioridade" value={data.priority}/><Line label="Cliente" value={data.clientName}/><Line label="Projeto" value={data.projectName}/><Line label="Empresa" value={data.company}/><Line label="Email" value={data.email}/><Line label="Telefone" value={data.phone}/><Line label="Prazo" value={formatDate(data.dueDate)}/>{data.description ? <div><p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Descrição</p><p className="mt-1 whitespace-pre-wrap text-sm">{String(data.description)}</p></div> : null}</div> }
function Line({ label, value }: { label: string; value: unknown }) { if (value === null || value === undefined || value === "") return null; return <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] pb-3 text-sm"><span className="text-[var(--muted)]">{label}</span><span className="text-right font-medium">{String(value)}</span></div> }
function Breadcrumb({ data }: { data: Record<string, unknown> }) { const parts = [data.clientName, data.projectName].filter(Boolean); return parts.length ? <p className="mt-1 truncate text-xs text-[var(--muted)]">{parts.map(String).join(" / ")}</p> : null }
function Related({ entity, data }: { entity: WorkspaceEntity; data: Record<string, unknown> }) { const projects = Array.isArray(data.projects) ? data.projects as Array<Record<string, unknown>> : []; const tasks = Array.isArray(data.tasks) ? data.tasks as Array<Record<string, unknown>> : []; return <div className="mt-6 space-y-5 border-t border-[var(--border)] pt-5">{entity === "client" ? <List title="Projetos" rows={projects} label="name" entity="project"/> : null}<List title="Tarefas relacionadas" rows={tasks} label="title" entity="task"/></div> }
function List({ title, rows, label, entity }: { title: string; rows: Array<Record<string, unknown>>; label: string; entity: WorkspaceEntity }) { return <section><h3 className="font-semibold">{title} <span className="text-[var(--muted)]">{rows.length}</span></h3><div className="mt-2 space-y-2">{rows.slice(0, 8).map((row) => <Link key={String(row.id)} href={`/work?entity=${entity}&id=${row.id}`} className="block rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-sm hover:text-[var(--brand)]">{String(row[label])}</Link>)}{!rows.length ? <p className="text-sm text-[var(--muted)]">Nenhum item relacionado.</p> : null}</div></section> }

function EditForm({ entity, data, onCancel, onSaved }: { entity: WorkspaceEntity; data: Record<string, unknown>; onCancel(): void; onSaved(): void }) {
  const [busy, setBusy] = useState(false); const [error, setError] = useState("")
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setBusy(true); setError(""); const values = Object.fromEntries(new FormData(event.currentTarget).entries()); const payload = entity === "client" ? { id: data.id, name: values.name, email: values.email, phone: values.phone, company: values.company } : entity === "project" ? { id: data.id, name: values.name, clientId: values.clientId === undefined ? data.clientId || null : values.clientId || null, status: values.status, priority: values.priority, startDate: dateValue(data.startDate), dueDate: values.dueDate || null, description: values.description, projectValueCents: data.projectValueCents || null, commercialStatus: data.commercialStatus || null, internalNotes: data.internalNotes || null } : { id: data.id, title: values.name, projectId: data.projectId || null, status: values.status, priority: values.priority, dueDate: values.dueDate || null, description: values.description }; const response = await fetch(`/api/${entity}s`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }); setBusy(false); if (response.ok) onSaved(); else { const body = await response.json().catch(() => null); setError(body?.error?.message || "Não foi possível salvar.") } }
  return <form onSubmit={submit} className="mt-5 space-y-3 rounded-2xl border border-[var(--border)] p-4"><Field label={entity === "task" ? "Título" : "Nome"} name="name" value={String(data.name || data.title || "")} required/>{entity === "client" ? <><Field label="Email" name="email" type="email" value={String(data.email || "")}/><Field label="Telefone" name="phone" value={String(data.phone || "")}/><Field label="Empresa" name="company" value={String(data.company || "")}/></> : <>{entity === "project" && <ClientField data={data}/>}<Field label="Situação" name="status" value={String(data.status || "Pendente")}/><Field label="Prioridade" name="priority" value={String(data.priority || "Média")}/><Field label="Prazo" name="dueDate" type="date" value={dateValue(data.dueDate)}/><label className="block text-sm font-medium">Descrição<textarea name="description" defaultValue={String(data.description || "")} rows={4} className={inputClass}/></label></>}{error ? <p className="text-sm text-red-600">{error}</p> : null}<div className="flex gap-2"><button disabled={busy} className="vq-btn-primary">{busy ? "Salvando..." : "Salvar"}</button><button type="button" onClick={onCancel} className="vq-btn-secondary">Cancelar</button></div></form>
}
function ClientField({ data }: { data: Record<string, unknown> }) {
  const [clients, setClients] = useState<Array<{ id: string; name: string }> | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    fetch("/api/clients", { signal: controller.signal, cache: "no-store" })
      .then(response => { if (!response.ok) throw new Error(); return response.json() })
      .then(items => { if (!controller.signal.aborted) setClients(items) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [])
  const current = String(data.clientId ?? "")
  return <label className="block text-sm font-medium">Cliente
    <select name="clientId" className={inputClass} disabled={!clients} defaultValue={current}>
      <option value="">Sem cliente</option>
      {current && !clients?.some(c => c.id === current) && <option value={current}>{String(data.clientName ?? "Cliente atual")}</option>}
      {clients?.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
    {failed && <span role="alert">Não foi possível listar clientes. O vínculo atual será mantido.</span>}
  </label>
}

function Field({ label, name, value, type = "text", required }: { label: string; name: string; value: string; type?: string; required?: boolean }) { return <label className="block text-sm font-medium">{label}<input name={name} type={type} required={required} defaultValue={value} className={inputClass}/></label> }
const inputClass = "mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2.5 text-sm"
function dateValue(value: unknown) { return value ? new Date(String(value)).toISOString().slice(0, 10) : "" }
function formatDate(value: unknown) { return value ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(new Date(String(value))) : null }
