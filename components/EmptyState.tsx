export default function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="vq-surface flex min-h-44 flex-col items-center justify-center p-8 text-center">
      <span className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--muted)]" aria-hidden="true">
        <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 7.5h16M7 4h10l2 3.5V20H5V7.5L7 4Z" />
          <path d="M9 12h6" />
        </svg>
      </span>
      <h2 className="text-base font-semibold text-[var(--foreground)]">{title}</h2>
      <p className="vq-muted mt-1 max-w-md text-sm leading-6">{description}</p>
    </div>
  )
}
