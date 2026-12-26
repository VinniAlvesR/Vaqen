export type ReportType = "clients" | "projects" | "productivity" | "finance"
export type ReportAudience = "internal" | "client"
export type ReportColumnType = "text" | "number" | "date" | "currency" | "percentage"

export type ReportResponse = {
  access: { pro: boolean; preview: boolean }
  meta: {
    type: ReportType
    title: string
    audience: ReportAudience
    period: { from: string; to: string }
    comparisonPeriod: { from: string; to: string } | null
    generatedAt: string
    generatedBy: string
    filters: Array<{ label: string; value: string }>
  }
  summary: Array<{
    label: string
    value: string | number
    previousValue?: string | number
    change?: number | null
  }>
  columns: Array<{
    key: string
    label: string
    type: ReportColumnType
  }>
  rows: Array<Record<string, string | number | null>>
  notice?: string | null
}
