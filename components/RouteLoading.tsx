export default function RouteLoading() {
  return (
    <div className="vq-page" data-vq-route-loading role="status">
      <span className="sr-only">Carregando página…</span>
      <div className="motion-safe:animate-pulse" aria-hidden="true">
        <div className="h-7 w-32 rounded bg-[var(--border)]" />
        <div className="mt-3 h-3 w-56 max-w-full rounded bg-[var(--border)]" />
        <div className="vq-surface mt-6 h-32 sm:h-44" />
      </div>
    </div>
  )
}
