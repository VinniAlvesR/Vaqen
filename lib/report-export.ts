import type { ReportResponse } from "@/types/reports"

function safeCsvCell(value: unknown) {
  const raw = value === null || value === undefined ? "" : String(value)
  const neutralized = /^[=+\-@]/.test(raw) ? `'${raw}` : raw
  return `"${neutralized.replaceAll('"', '""')}"`
}

export function reportToCsv(report: ReportResponse) {
  const lines: string[] = [
    ["Relatório", report.meta.title],
    ["Responsável", report.meta.generatedBy],
    ["Período", `${formatDate(report.meta.period.from)} a ${formatDate(report.meta.period.to)}`],
    ["Emitido em", new Date(report.meta.generatedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })],
    ["Visualização", report.meta.audience === "client" ? "Para cliente" : "Interna"],
    ...report.meta.filters.map((filter) => [filter.label, filter.value]),
  ].map((row) => row.map(safeCsvCell).join(";"))

  lines.push("")
  lines.push(report.columns.map((column) => safeCsvCell(column.label)).join(";"))
  for (const row of report.rows) {
    lines.push(report.columns.map((column) => safeCsvCell(formatCell(row[column.key], column.type))).join(";"))
  }

  return `\uFEFF${lines.join("\r\n")}`
}

export function formatCell(value: string | number | null | undefined, type: string) {
  if (value === null || value === undefined || value === "") return "—"
  if (type === "currency" && typeof value === "number") return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value / 100)
  if (type === "percentage" && typeof value === "number") return `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`
  if (type === "date") return formatDate(String(value))
  if (type === "number" && typeof value === "number") return value.toLocaleString("pt-BR")
  return String(value)
}

export function reportFilename(report: ReportResponse, extension: "csv" | "pdf") {
  const base = report.meta.title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")
  return `${base}-${report.meta.period.from}-${report.meta.period.to}.${extension}`
}

function formatDate(value: string) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00.000Z`) : new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })
}
