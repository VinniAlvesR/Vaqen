import { describe, expect, it } from "vitest"
import { reportToCsv } from "@/lib/report-export"
import { reportToPdf } from "@/lib/report-pdf"
import type { ReportResponse } from "@/types/reports"

const report: ReportResponse = {
  access: { pro: true, preview: false },
  meta: {
    type: "clients",
    title: "Carteira de clientes",
    audience: "internal",
    period: { from: "2026-09-01", to: "2026-09-30" },
    comparisonPeriod: null,
    generatedAt: "2026-09-27T12:00:00.000Z",
    generatedBy: "Vinícius",
    filters: [{ label: "Situação", value: "Ativos" }],
  },
  summary: [],
  columns: [{ key: "client", label: "Cliente", type: "text" }, { key: "value", label: "Valor contratado", type: "currency" }],
  rows: [{ client: "José & Ação", value: 123450 }, { client: "=CMD()", value: 0 }],
}

describe("exportação CSV de relatórios", () => {
  it("usa BOM, separador brasileiro, cabeçalho e acentos", () => {
    const csv = reportToCsv(report)
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv).toContain('"Relatório";"Carteira de clientes"')
    expect(csv).toContain('"Responsável";"Vinícius"')
    expect(csv).toContain('"Cliente";"Valor contratado"')
    expect(csv).toContain("José & Ação")
    expect(csv).toContain("R$ 1.234,50")
  })

  it("neutraliza fórmulas em células", () => {
    expect(reportToCsv(report)).toContain("'=CMD()")
  })

  it("gera um PDF com fonte Unicode e a marca incorporada no cabeçalho", async () => {
    const pdf = await reportToPdf(report)
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF")
    expect(pdf.toString("latin1")).toContain("/Subtype /Image")
    expect(pdf.byteLength).toBeGreaterThan(1_000)
  })
})
