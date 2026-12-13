"use client"

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { usePathname, useRouter } from "next/navigation"
import { Check, Circle, Ellipsis, X } from "lucide-react"
import ContextMenu from "@/components/ContextMenu"
import { MobileSheet, useMobileViewport } from "@/components/MobileSheet"
import { useConfirm } from "@/components/ConfirmDialog"
import { afterMobilePanelClose, rememberMobilePanelTrigger } from "@/lib/mobile-panel-history"
import { companySlugFromPath } from "@/lib/company-navigation"

type RecordRef = {
  id: string; version: number; name: string; type: "CLIENT" | "PROJECT" | "TASK" | "CHECKLIST" | "SUBTASK"
  completedAt?: string | null; archivedAt?: string | null
}
type Action = "completion" | "move" | "archive"
type Notice = { text: string; undo?: () => Promise<void>; error?: boolean }
type Actions = { busy: boolean; run: (record: RecordRef, action: Action) => Promise<void> }
const Context = createContext<Actions | null>(null)
export const companyRecordsChanged = "vaqen:company-records-changed"

async function request(url: string, body?: object) {
  const response = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw new Error(result?.error?.message ?? result?.error ?? "Não foi possível atualizar o registro.")
  return result
}

export function CompanyActionsLayout({ children }: { children: ReactNode }) {
  const slug = companySlugFromPath(usePathname())
  return slug ? <CompanyActionHost key={slug} slug={slug}>{children}</CompanyActionHost> : children
}

function CompanyActionHost({ slug, children }: { slug: string; children: ReactNode }) {
  const confirm = useConfirm()
  const router = useRouter()
  const path = usePathname()
  const base = "/api/companies/" + encodeURIComponent(slug)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  useEffect(() => {
    if (!notice || notice.error) return
    const timer = setTimeout(() => setNotice(null), 7000)
    return () => clearTimeout(timer)
  }, [notice])

  function refresh() {
    window.dispatchEvent(new CustomEvent(companyRecordsChanged, { detail: base }))
  }
  async function perform(job: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try { await job() }
    catch (cause) {
      setNotice({ error: true, text: cause instanceof Error ? cause.message : "Não foi possível atualizar o registro." })
      refresh()
    } finally { setBusy(false); lock.current = false }
  }

  function run(record: RecordRef, action: Action) {
    return perform(async () => {
      const { id, version, type } = record
      if (action === "move") {
        const command = { action: "trash", operation: "move", items: [{ id, version }] }
        const preview = await request(base, { ...command, preview: true })
        const impact = preview.impact ? " Também ficarão ocultos " + preview.impact + " registros relacionados (" + preview.projects + " projetos e " + preview.tasks + " tarefas)." : ""
        if (!await confirm({ title: "Mover para a lixeira da empresa?", variant: "danger", confirmLabel: "Mover para a lixeira",
          description: "“" + record.name + "” deixará de aparecer para toda a equipe e poderá ser recuperado por 30 dias." + impact })) return
        await request(base, { ...command, impact: preview.impact })
        const params = new URLSearchParams(window.location.search)
        if (type === "PROJECT" && path.endsWith("/projects/" + id)) router.replace("/companies/" + slug + "/projects")
        else if (params.get("item") === id || params.get("client") === id) {
          params.delete(type === "CLIENT" ? "client" : "item")
          router.replace(path + (params.size ? "?" + params : ""), { scroll: false })
        }
        setNotice({ text: "Movido para a lixeira da empresa.", undo: () => perform(async () => {
          await request(base, { action: "trash", operation: "restore", items: [{ id, version: version + 1 }] })
          setNotice({ text: "Registro restaurado." }); refresh()
        }) })
      } else if (action === "completion" && type === "PROJECT") {
        const completed = !record.completedAt
        let pending
        if (completed) {
          const info = await request(base + "/projects/" + encodeURIComponent(id))
          const tasks = info.summary.total - info.summary.completed
          const milestones = info.milestones.filter((item: { completedAt: string | null }) => !item.completedAt).length
          pending = { tasks, milestones }
          if (!await confirm({ title: "Concluir projeto?", variant: "primary", confirmLabel: "Concluir projeto",
            description: "“" + record.name + "” tem " + tasks + " tarefa(s) e " + milestones + " marco(s) pendentes. As pendências saem das filas sem ser concluídas e voltam ao reabrir o projeto." })) return
        }
        await request(base, { action: "projectCompletion", id, version, completed, pending })
        setNotice({ text: completed ? "Projeto concluído." : "Projeto reaberto." })
      } else {
        const changes = action === "archive" ? { archived: !record.archivedAt } : { completed: !record.completedAt }
        await request(base, { action: "edit", id, version, changes })
        setNotice({ text: action === "archive" ? record.archivedAt ? "Registro restaurado." : "Registro arquivado." : record.completedAt ? "Item reaberto." : "Item concluído." })
      }
      refresh()
    })
  }
  return <Context.Provider value={{ run, busy }}>
    {children}
    {notice && <div role={notice.error ? "alert" : "status"} className="vq-surface fixed left-1/2 z-[90] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-2 p-3 text-sm shadow-lg bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-6">
      <p className="min-w-0 flex-1 break-words">{notice.text}</p>
      {notice.undo && <button className="vq-btn-ghost" disabled={busy} onClick={notice.undo}>Desfazer</button>}
      <button aria-label="Fechar aviso" className="vq-btn-ghost" onClick={() => setNotice(null)}><X size={16}/></button>
    </div>}
  </Context.Provider>
}

export function Completion({ item }: { item: RecordRef }) {
  const actions = useContext(Context)
  if (!actions || item.archivedAt) return null
  return <button type="button" className="flex h-11 w-11 shrink-0 items-center justify-center text-[var(--brand)]"
    disabled={actions.busy} aria-label={(item.completedAt ? "Reabrir " : "Concluir ") + item.name}
    onClick={() => actions.run(item, "completion")}>
    {item.completedAt ? <Check size={20}/> : <Circle size={19}/>}
  </button>
}

export function RecordActions({ item, primary = false, readOnly = false }: {
  item: RecordRef
  primary?: boolean
  readOnly?: boolean
}) {
  const actions = useContext(Context)
  const mobile = useMobileViewport()
  const [open, setOpen] = useState(false)
  if (!actions) return null
  const project = item.type === "PROJECT"
  const client = item.type === "CLIENT"
  const completeLabel = item.completedAt ? "Reabrir projeto" : "Concluir projeto"
  const button = (label: string, action: Action) => <button type="button" className={mobile ? "vq-mobile-menu-row disabled:opacity-60" : "whitespace-nowrap"}
    disabled={actions.busy || readOnly} onClick={event => {
      event.currentTarget.closest("details.group")?.removeAttribute("open")
      if (mobile) afterMobilePanelClose(() => { setOpen(false); void actions.run(item, action) })
      else void actions.run(item, action)
    }}>{label}</button>
  const options = <>
    {project && !item.archivedAt && !primary && button(completeLabel, "completion")}
    {["PROJECT", "TASK", "CLIENT"].includes(item.type) && button(item.archivedAt ? "Restaurar dos arquivados" : "Arquivar", "archive")}
    {button("Mover para a lixeira", "move")}
  </>
  return <div className="flex shrink-0 items-center gap-2">
    {primary && project && !item.archivedAt && <button type="button" className="vq-btn-secondary" disabled={actions.busy || readOnly} onClick={() => actions.run(item, "completion")}>{completeLabel}</button>}
    {mobile ? <>
      <button type="button" className={client ? "vq-mobile-icon-button border border-[var(--border)] bg-[var(--surface)]" : "vq-mobile-icon-button"}
        aria-label={"Ações de " + item.name} aria-haspopup="dialog" aria-expanded={open}
        onClick={event => { rememberMobilePanelTrigger(event.currentTarget); setOpen(true) }}>
        <Ellipsis size={client ? 22 : 18} aria-hidden="true"/>
      </button>
      <MobileSheet title={item.name} open={open} close={() => setOpen(false)} lazy touchDismiss>
        {options}
        {readOnly && <p className="vq-muted px-3 py-2 text-sm">Você não tem permissão para realizar essas ações nesta empresa.</p>}
      </MobileSheet>
    </> : <ContextMenu>{options}</ContextMenu>}
  </div>
}
