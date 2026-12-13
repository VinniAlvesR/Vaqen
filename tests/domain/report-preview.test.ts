import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import ReportPreview from "@/components/ReportPreview"
import type { ReportResponse } from "@/types/reports"

const report: ReportResponse = {
  access: { pro: true, preview: false },
  meta: {
    type: "projects", title: "Andamento de projetos", audience: "client",
    period: { from: "2026-12-01", to: "2026-12-31" }, comparisonPeriod: { from: "2026-11-01", to: "2026-11-30" },
    generatedAt: "2026-12-06T12:00:00Z", generatedBy: "Conta teste", filters: [],
  },
  columns: [{ key: "project", label: "Projeto", type: "text" }, { key: "progress", label: "Progresso", type: "percentage" }],
  rows: [{ project: "Projeto com nome inteiro", progress: 50 }],
  summary: [{ label: "Projetos", value: 2, previousValue: 0, change: null }],
}

function preview(data: ReportResponse) {
  return renderToStaticMarkup(createElement(ReportPreview, { report: data, csvUrl: "/api/reports?format=csv", pdfUrl: "/api/reports?format=pdf" }))
}

it("mostra os registros antes do resumo recolhido no celular e mantém os dados do PC", () => {
  const [mobile, desktop] = preview(report).split('<div class="vq-report-desktop-preview">')
  expect(mobile).toContain("01/12/2026 a 31/12/2026 · Para cliente")
  expect(mobile).toContain('href="/api/reports?format=csv"')
  expect(mobile).toContain('href="/api/reports?format=pdf"')
  expect(mobile).toContain("<summary><span>Projeto com nome inteiro</span>")
  expect(mobile).toContain("<dd>50%</dd>")
  expect(mobile).toContain('<details class="vq-report-mobile-summary vq-compact-disclosure">')
  expect(mobile.indexOf("Registros (1)")).toBeLessThan(mobile.indexOf("Ver resumo e comparação"))
  expect(mobile).toContain("Anterior: 0")
  expect(desktop).toContain("Prévia do relatório")
  expect(desktop).toContain("<table")
  expect(desktop.indexOf("Anterior: 0")).toBeLessThan(desktop.indexOf("<table"))
})

it("mantém a nota do plano gratuito abaixo dos resultados e não renderiza exportação", () => {
  const html = preview({ ...report, access: { pro: false, preview: true }, summary: [{ label: "Projetos", value: 2 }] })
  const [mobile] = html.split('<div class="vq-report-desktop-preview">')
  expect(mobile).toContain("Ver resumo</span>")
  expect(mobile.indexOf("Registros (1)")).toBeLessThan(mobile.indexOf("Conhecer o Pro"))
  expect(html).not.toMatch(/href="[^"]*format=(pdf|csv)/)
})

it("exibe aviso financeiro e estado vazio sem criar resumo ou lista artificial", () => {
  const notice = "Os dados financeiros ainda não estão disponíveis neste ambiente."
  const [mobile] = preview({ ...report, rows: [], summary: [], notice }).split('<div class="vq-report-desktop-preview">')
  expect(mobile).toContain(notice)
  expect(mobile).toContain("Nenhum dado no período.")
  expect(mobile).not.toContain("Registros (")
  expect(mobile).not.toContain("Ver resumo")
})
