import ContextMenu from "@/components/ContextMenu"

type ClientCardProps = {
  name: string
  company: string
  phone?: string
  createdAt?: string
  archivedAt?: string | null
  onDelete: () => void
  onEdit: () => void
  onView?: () => void
  onArchive: () => void
}

export default function ClientCard({
  name,
  company,
  phone,
  createdAt,
  archivedAt,
  onDelete,
  onEdit,
  onView,
  onArchive,
}: ClientCardProps) {
  return (
    <article className="vq-surface p-5 transition hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-md)]">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-lg font-semibold text-[var(--foreground)]">{name}</h3>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${archivedAt ? "bg-slate-200 text-slate-700" : "bg-emerald-100 text-emerald-700"}`}>
              {archivedAt ? "Arquivado" : "Ativo"}
            </span>
          </div>

          <p className="vq-muted mt-1 text-sm font-medium">{company}</p>
          <div className="vq-muted mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {phone ? <span>Telefone: {phone}</span> : null}
            {createdAt ? <span>Criado em: {new Date(createdAt).toLocaleDateString("pt-BR")}</span> : null}
          </div>
        </div>

        <div className="flex shrink-0 items-start gap-2">
          {onView ? (
            <button
              onClick={onView}
              className="vq-btn-secondary"
            >
              Detalhes
            </button>
          ) : null}
          <ContextMenu>
            <button onClick={onEdit}>Editar</button>
            <button onClick={onArchive}>{archivedAt ? "Reativar" : "Arquivar"}</button>
            <button onClick={onDelete} className="text-red-700">
              Apagar
            </button>
          </ContextMenu>
        </div>
      </div>
    </article>
  )
}
