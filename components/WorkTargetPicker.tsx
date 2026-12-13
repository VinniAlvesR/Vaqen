"use client"

import { useEffect, useId, useState } from "react"

type Target = { id: string; name: string }
const field = "min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2"

export default function WorkTargetPicker({ company, entity, value, onChange, label }: {
  company?: string
  entity: "project" | "task"
  value: string
  onChange: (value: string) => void
  label: string
}) {
  const searchId = useId()
  const selectId = useId()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const [items, setItems] = useState<Target[]>([])
  const [selected, setSelected] = useState<Target | null>(null)
  const [status, setStatus] = useState("")
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setStatus("Buscando vínculos…")
      const params = new URLSearchParams({ transfer: "targets", entity, q: q.trim() })
      if (company) params.set("company", company)
      try {
        const response = await fetch(`/api/workspace?${params}`, { signal: controller.signal, cache: "no-store" })
        if (!response.ok) throw new Error()
        const targets: Target[] = await response.json()
        if (controller.signal.aborted) return
        setItems(targets)
        setStatus(targets.length ? "" : "Nenhum vínculo encontrado.")
      } catch {
        if (!controller.signal.aborted) setStatus("Não foi possível buscar vínculos. Tente novamente.")
      }
    }, 200)
    return () => { clearTimeout(timer); controller.abort() }
  }, [open, company, entity, q])

  const current = items.find((item) => item.id === value) ?? (selected?.id === value ? selected : null)
  return <div className="grid min-w-0 gap-1">
    <button type="button" className="vq-btn-secondary justify-self-start" aria-expanded={open} onClick={() => setOpen(!open)}>{current?.name ?? (value ? "Vínculo atual" : label)} · {open ? "Fechar busca" : "Escolher"}</button>
    {open && <>
      <label htmlFor={searchId}>Buscar {entity === "task" ? "projeto" : "cliente"}</label>
      <input id={searchId} className={field} value={q} maxLength={120} onChange={(event) => setQ(event.target.value)} />
      <label htmlFor={selectId}>{label}</label>
      <select id={selectId} className={field} value={value} onChange={(event) => {
        setSelected(items.find((item) => item.id === event.target.value) ?? null)
        onChange(event.target.value)
      }}>
        <option value="">Não definir vínculo</option>
        {value && !items.some((item) => item.id === value) && <option value={value}>{current?.name ?? "Vínculo atual"}</option>}
        {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      {status && <p role="status" className="text-sm">{status}</p>}
    </>}
  </div>
}
