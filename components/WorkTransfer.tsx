"use client"

import { useId, useRef, useState } from "react"
import { parseWorkCsv, workCsvFields } from "@/lib/work-csv"
import WorkTargetPicker from "@/components/WorkTargetPicker"

type Field = typeof workCsvFields[number]
const fields: Record<Field, string> = { Nome: "name", Descrição: "description", "E-mail": "email", Telefone: "phone", Empresa: "company", Vínculo: "parent", Prazo: "due" }
const schema = { client: ["Nome", "E-mail", "Telefone", "Empresa"], project: ["Nome", "Descrição", "Vínculo", "Prazo"], task: ["Nome", "Descrição", "Vínculo", "Prazo"] } satisfies Record<string, Field[]>
const inputStyle = "min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "")
const aliases: Partial<Record<Field, string[]>> = { Nome: ["nome", "titulo", "name", "title"], Prazo: ["prazo", "vencimento", "duedate"], Vínculo: ["vinculo", "clienteid", "projetoid", "clientid", "projectid"] }
type Review = { review: Array<{ index: number; error?: string; warning?: string }> }

export default function WorkTransfer({ company, space, q, parent, importOnly, allowImport = true, onOpenChange }: { company?: string; space: string; q?: string; parent?: Partial<Record<keyof typeof schema, string>>; importOnly?: boolean; allowImport?: boolean; onOpenChange?: (open: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [entity, setEntity] = useState<keyof typeof schema>("client")
  const [mode, setMode] = useState<"import" | "export">("import")
  const [file, setFile] = useState<ReturnType<typeof parseWorkCsv> | null>(null)
  const [mapping, setMapping] = useState<Partial<Record<Field, number>>>({})
  const [fixed, setFixed] = useState("")
  const [filtered, setFiltered] = useState(false)
  const [review, setReview] = useState<Review | null>(null)
  const key = useRef("")
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [created, setCreated] = useState<number | null>(null)
  const columns = schema[entity].filter((field) => field !== "Empresa" || !company)
  const rows = () => file?.rows.map((row) => {
    const mapped = Object.fromEntries(columns.flatMap((field) => mapping[field] === undefined ? [] : [[fields[field], row[mapping[field]!]]]))
    if (fixed.trim() && entity !== "client") mapped.parent = fixed.trim()
    return mapped
  }) ?? []
  const valid = review?.review.filter((item) => !item.error) ?? []
  const reset = () => { setFile(null); setReview(null); setCreated(null); setMessage(""); key.current = "" }
  const open = (choice: typeof mode) => { reset(); setFixed(parent?.[entity] ?? ""); setMode(choice); dialog.current?.showModal(); onOpenChange?.(true) }
  async function send(action: "preview" | "import") {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setMessage("")
    try {
      const mapped = rows()
      const response = await fetch("/api/workspace", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, entity, company, key: key.current, rows: action === "preview" ? mapped : valid.map(({ index }) => mapped[index]) }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : result.error?.message || "Não foi possível concluir.")
      if (action === "preview") setReview(result)
      else {
        setCreated(result.created)
        window.dispatchEvent(new Event("vaqen:data-changed"))
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : "Não foi possível concluir.") }
    finally { pending.current = false; setBusy(false) }
  }
  const exportParams = new URLSearchParams({ transfer: "export", entity })
  if (company) exportParams.set("company", company)
  if (filtered && q) exportParams.set("q", q)
  if (filtered && parent?.[entity]) exportParams.set("parent", parent[entity]!)
  return <div className="flex flex-wrap gap-2">
    {allowImport && <button className="vq-btn-secondary" onClick={() => open("import")}>Importar CSV</button>}
    {!importOnly && <button className="vq-btn-secondary" onClick={() => open("export")}>Exportar dados</button>}
    <dialog ref={dialog} aria-labelledby={titleId} onCancel={(event) => { if (busy) event.preventDefault() }} onClose={() => onOpenChange?.(false)} className="vq-surface m-auto max-h-[90dvh] w-[min(94vw,42rem)] overflow-auto p-5 text-[var(--foreground)] backdrop:bg-black/60">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-xl font-semibold">{mode === "import" ? "Importar CSV" : "Exportar dados"}</h2>
          <button className="vq-btn-secondary" disabled={busy} onClick={() => dialog.current?.close()}>Fechar</button>
        </div>
        <p>Espaço: <strong>{space}</strong></p>
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <label className="grid gap-1">Tipo de registro<select className={inputStyle} value={entity} onChange={(event) => {
            const next = event.target.value as typeof entity
            setEntity(next); setFixed(parent?.[next] ?? ""); reset()
          }}><option value="client">Clientes</option><option value="project">Projetos</option><option value="task">Tarefas</option></select></label>
          {mode === "export" ? <>
            {Boolean(q || parent?.[entity]) && <label className="flex gap-2"><input type="checkbox" checked={filtered} onChange={(event) => setFiltered(event.target.checked)} /> Aplicar busca e vínculo atuais</label>}
            <a className="vq-btn-primary" href={`/api/workspace?${exportParams}`} download>Baixar CSV</a>
          </> : created !== null ? <p role="status">{created} registros importados.</p> : <>
            <p>Até 100 linhas e 1 MB. Use UTF-8 e datas no formato AAAA-MM-DD.</p>
            <a className="underline" download={`vaqen-modelo-${entity}.csv`} href={`data:text/csv;charset=utf-8,${encodeURIComponent("\uFEFF" + columns.join(";") + "\r\n")}`}>Baixar modelo CSV</a>
            <label className="grid gap-1">Arquivo CSV<input key={entity} className={inputStyle} type="file" accept=".csv,text/csv" onChange={async (event) => {
              const selected = event.target.files?.[0]
              reset()
              if (!selected) return
              try {
                if (selected.size > 1048576) throw new Error("O arquivo deve ter até 1 MB.")
                const data = parseWorkCsv(await selected.text())
                setMapping(Object.fromEntries(columns.map((column) => [column, data.headers.findIndex((header) => (aliases[column] ?? [normalize(column)]).includes(normalize(header)))]).filter((pair) => Number(pair[1]) >= 0)))
                key.current = crypto.randomUUID()
                setFile(data)
              } catch (error) { setMessage(error instanceof Error ? error.message : "Não foi possível abrir o arquivo.") }
            }} /></label>
            {file && <>
              <div className="grid gap-2 sm:grid-cols-2">
                {columns.map((column) => <label key={column} className="grid gap-1">{column}
                  <select className={inputStyle} value={mapping[column] ?? ""} onChange={(event) => {
                    const index = event.target.value
                    setMapping((previous) => ({ ...previous, [column]: index === "" ? undefined : Number(index) }))
                    setReview(null); key.current = crypto.randomUUID()
                  }}>
                    <option value="">Não importar</option>
                    {file.headers.map((header, index) => <option value={index} key={index}>{header}</option>)}
                  </select>
                </label>)}
              </div>
              {entity !== "client" && <WorkTargetPicker key={entity} company={company} entity={entity} label={entity === "project" ? "Cliente para todas as linhas" : "Projeto para todas as linhas"} value={fixed} onChange={(id) => { setFixed(id); setReview(null); key.current = crypto.randomUUID() }} />}
              <button className="vq-btn-secondary" disabled={mapping.Nome === undefined} onClick={() => send("preview")}>Revisar {file.rows.length} linhas</button>
            </>}
            {review && <section className="space-y-2">
              <h3 className="font-semibold">Revisão do lote</h3>
              <p>{valid.length} linhas válidas.</p>
              <ul className="max-h-52 space-y-1 overflow-auto">
                {rows().map((row, index) => {
                  const result = review.review.find((item) => item.index === index)
                  return <li key={index} className="break-words">{index + 2}. {row.name || "Sem nome"} · {result?.error || result?.warning || "Pronto para criar"}</li>
                })}
              </ul>
              <button className="vq-btn-primary" disabled={!valid.length} onClick={() => send("import")}>Importar linhas válidas</button>
            </section>}
          </>}
        </fieldset>
        {busy && <p role="status">Processando…</p>}
        {message && <p role="alert">{message}</p>}
      </div>
    </dialog>
  </div>
}
