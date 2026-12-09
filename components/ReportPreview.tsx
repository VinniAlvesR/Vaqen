import { ChevronRight, Download, FileText } from "lucide-react"
import EmptyState from "@/components/EmptyState"
import { formatCell } from "@/lib/report-export"
import type { ReportResponse } from "@/types/reports"

type PreviewProps = { report: ReportResponse; csvUrl: string; pdfUrl: string }

function comparisonText(item: ReportResponse["summary"][number]) {
  if (item.previousValue === undefined) return null
  const percent = item.change === undefined || item.change === null ? "" : ` · ${item.change > 0 ? "+" : ""}${item.change.toFixed(1)}%`
  return `Anterior: ${item.previousValue}${percent}`
}

function ExportLinks({ csvUrl, pdfUrl, mobile = false }: Omit<PreviewProps, "report"> & { mobile?: boolean }) {
  return <div className={mobile ? "vq-report-exports" : "flex flex-col gap-2 xs:flex-row"}>
    <a href={csvUrl} className="vq-btn-secondary">{!mobile && <Download className="h-4 w-4" aria-hidden="true" />}CSV</a>
    <a href={pdfUrl} className="vq-btn-primary">{!mobile && <FileText className="h-4 w-4" aria-hidden="true" />}PDF</a>
  </div>
}

export default function ReportPreview({ report, csvUrl, pdfUrl }: PreviewProps) {
  const { from, to } = report.meta.period
  const context = `${formatCell(from, "date")} a ${formatCell(to, "date")} · ${report.meta.audience === "client" ? "Para cliente" : "Uso interno"}`
  const recordTitle = (report.meta.type === "finance" ? report.columns.find(({ key }) => key === "description") : undefined) ?? report.columns[0]
  const summary = report.summary.map((item) => ({ ...item, comparison: comparisonText(item) }))
  const hasComparison = summary.some((item) => item.comparison !== null)

  return <section className="vq-report-compact vq-surface mt-6 overflow-hidden" aria-label="Prévia do relatório">
    <div className="vq-report-mobile-preview">
      <header className="vq-report-mobile-head">
        <h2>{report.meta.title}</h2>
        {report.access.pro && <ExportLinks csvUrl={csvUrl} pdfUrl={pdfUrl} mobile />}
        <p className="vq-muted">{context}</p>
      </header>
      {report.notice && <p className="vq-report-mobile-notice">{report.notice}</p>}
      {report.rows.length ? <div className="vq-report-records">
        <h3>Registros ({report.rows.length})</h3>
        {report.rows.map((row, index) => {
          const rawTitle = recordTitle ? row[recordTitle.key] : null
          const title = recordTitle && rawTitle != null && rawTitle !== "" ? formatCell(rawTitle, recordTitle.type) : `Registro ${index + 1}`
          return <details key={index} className="vq-report-record vq-compact-disclosure">
            <summary><span>{title}</span><ChevronRight size={16} aria-hidden="true" /></summary>
            <dl>{report.columns.map((column) => <div className="vq-mobile-summary-row" key={column.key}>
              <dt>{column.label}</dt><dd>{formatCell(row[column.key], column.type)}</dd>
            </div>)}</dl>
          </details>
        })}
      </div> : <p className="vq-report-mobile-empty vq-muted">Nenhum dado no período. Tente ajustar o período ou os filtros.</p>}
      {summary.length > 0 && <details className="vq-report-mobile-summary vq-compact-disclosure">
        <summary><span>{hasComparison ? "Ver resumo e comparação" : "Ver resumo"}</span><ChevronRight size={16} aria-hidden="true" /></summary>
        <dl aria-label="Resumo do relatório">{summary.map(({ label, value, comparison }) => <div key={label} className="vq-mobile-summary-row">
          <dt>{label}{comparison && <small className="vq-muted">{comparison}</small>}</dt>
          <dd>{value}</dd>
        </div>)}</dl>
      </details>}
      {!report.access.pro && <div className="vq-report-mobile-plan">
        <p className="vq-muted">Prévia gratuita. Use o Pro para comparar e exportar.</p>
        <a href="/pricing">Conhecer o Pro</a>
      </div>}
    </div>

    <div className="vq-report-desktop-preview">
      <div className="flex flex-col gap-4 border-b border-[var(--border)] p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--brand)]">Prévia do relatório</p>
          <h2 className="mt-2 text-2xl font-semibold text-[var(--foreground)]">{report.meta.title}</h2>
          <p className="vq-muted mt-1 text-sm">{context}</p>
        </div>
        {report.access.pro && <ExportLinks csvUrl={csvUrl} pdfUrl={pdfUrl} />}
      </div>
      {report.notice && <p className="m-5 rounded-[var(--radius-sm)] border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{report.notice}</p>}
      {summary.length > 0 && <div className="grid gap-px border-b border-[var(--border)] bg-[var(--border)] sm:grid-cols-2 xl:grid-cols-4">
        {summary.map(({ label, value, comparison }) => <div key={label} className="bg-[var(--surface)] p-5">
          <p className="vq-muted text-sm">{label}</p>
          <p className="mt-2 text-2xl font-semibold text-[var(--foreground)]">{value}</p>
          {comparison && <p className="vq-muted mt-1 text-xs">{comparison}</p>}
        </div>)}
      </div>}
      {!report.access.pro && <div className="m-5 flex flex-col gap-3 rounded-[var(--radius-md)] border border-[var(--brand)]/25 bg-[var(--brand-soft)] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div><p className="font-semibold text-[var(--foreground)]">Prévia do plano gratuito</p><p className="vq-muted mt-1 text-sm">Acesse filtros completos, comparação e exportações no Vaqen Pro.</p></div>
        <a href="/pricing" className="vq-btn-primary shrink-0">Conhecer o Pro</a>
      </div>}
      {report.rows.length ? <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead><tr className="bg-[var(--surface-subtle)]">{report.columns.map((column) => <th key={column.key} className="whitespace-nowrap border-b border-[var(--border)] px-4 py-3 text-xs font-semibold text-[var(--muted-strong)]">{column.label}</th>)}</tr></thead>
          <tbody>{report.rows.map((row, index) => <tr key={index} className="border-b border-[var(--border)] last:border-0">{report.columns.map((column) => <td key={column.key} className="max-w-72 px-4 py-3 text-[var(--foreground)]"><span className="line-clamp-3">{formatCell(row[column.key], column.type)}</span></td>)}</tr>)}</tbody>
        </table>
      </div> : <div className="p-5"><EmptyState title="Nenhum dado no período" description="Ajuste o período ou os filtros para gerar outra leitura." /></div>}
    </div>
  </section>
}
