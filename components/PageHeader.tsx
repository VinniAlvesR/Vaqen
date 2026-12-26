import { ReactNode } from "react"

type PageHeaderProps = {
  title: string
  description: string
  actions?: ReactNode
  stats?: ReactNode
  statsClassName?: string
}

export default function PageHeader({ title, description, actions, stats, statsClassName }: PageHeaderProps) {
  return (
    <header className="border-b border-[var(--border)] pb-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--foreground)] sm:text-3xl">{title}</h1>
          <p className="vq-muted mt-1.5 max-w-2xl text-sm leading-6 sm:text-base">{description}</p>
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {stats ? <div className={`mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4${statsClassName ? ` ${statsClassName}` : ""}`}>{stats}</div> : null}
    </header>
  )
}

export function SummaryStat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="vq-surface-subtle px-4 py-3.5">
      <p className="vq-label">{label}</p>
      <p className="mt-1 text-xl font-semibold tracking-tight text-[var(--foreground)]">{value}</p>
    </div>
  )
}
