export default function LoadingState({ message = "Carregando..." }: { message?: string }) {
  return (
    <div className="vq-surface p-5" role="status" aria-live="polite">
      <div className="flex items-center gap-3">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--brand)]" aria-hidden="true" />
        <p className="text-sm font-medium text-[var(--muted-strong)]">{message}</p>
      </div>
    </div>
  )
}
