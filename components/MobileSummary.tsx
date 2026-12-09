import type { ReactNode } from "react"
import { ChevronRight } from "lucide-react"

export type MobileMetric = {
  label: string
  value: string
  detail?: string
  tone?: "good" | "danger"
}

export default function MobileSummary({ title, items, footer }: {
  title: string
  items: readonly MobileMetric[]
  footer?: ReactNode
}) {
  return <section className="vq-mobile-summary mt-5 md:hidden" aria-label={title}>
    <h2 className="font-semibold">{title}</h2>
    <dl className="vq-mobile-summary-list">
      {items.map(({ label, value, tone }) => <div key={label} className="vq-mobile-summary-row">
        <dt>{label}</dt>
        <dd data-tone={tone}>{value}</dd>
      </div>)}
    </dl>
    {items.some((item) => item.detail) && <details className="vq-compact-disclosure">
      <summary>Detalhes do resumo <ChevronRight size={16} aria-hidden="true" /></summary>
      <dl className="space-y-3 pb-3 text-sm">{items.filter((item) => item.detail).map(({ label, detail }) => <div key={label}>
        <dt className="font-medium">{label}</dt><dd className="vq-muted">{detail}</dd>
      </div>)}</dl>
    </details>}
    {footer}
  </section>
}
