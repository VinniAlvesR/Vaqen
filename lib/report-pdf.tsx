import path from "node:path"
import { readFile } from "node:fs/promises"
import React from "react"
import { Document, Font, Image as PdfImage, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer"
import { brandImages, wordmarkRatio } from "@/lib/brand"
import { formatCell } from "@/lib/report-export"
import type { ReportResponse } from "@/types/reports"

let fontsRegistered = false

function registerFonts() {
  if (fontsRegistered) return
  Font.register({
    family: "Noto Sans",
    fonts: [
      { src: path.join(process.cwd(), "node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff"), fontWeight: 400 },
      { src: path.join(process.cwd(), "node_modules/@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff"), fontWeight: 700 },
    ],
  })
  fontsRegistered = true
}

const styles = StyleSheet.create({
  page: { paddingTop: 42, paddingHorizontal: 34, paddingBottom: 46, fontFamily: "Noto Sans", fontSize: 8, color: "#20242c" },
  brand: { width: 76, height: 76 / wordmarkRatio },
  header: { borderBottomWidth: 1, borderBottomColor: "#dfe2e8", paddingBottom: 12, marginBottom: 16 },
  title: { marginTop: 12, fontSize: 18, fontWeight: 700, color: "#111318" },
  meta: { marginTop: 4, color: "#626978", lineHeight: 1.5 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 5, marginTop: 8 },
  filter: { paddingVertical: 4, paddingHorizontal: 7, backgroundColor: "#f1f2f5", borderRadius: 4, color: "#454b57" },
  summary: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 },
  summaryItem: { width: "23%", borderWidth: 1, borderColor: "#dfe2e8", borderRadius: 6, padding: 8 },
  summaryLabel: { color: "#626978", fontSize: 7 },
  summaryValue: { marginTop: 4, fontSize: 12, fontWeight: 700 },
  table: { borderWidth: 1, borderColor: "#dfe2e8", borderRadius: 5, overflow: "hidden" },
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#eceef2", minHeight: 25, alignItems: "center" },
  headerRow: { backgroundColor: "#f1f2f5" },
  cell: { flex: 1, paddingHorizontal: 5, paddingVertical: 6, overflow: "hidden" },
  cellText: { fontSize: 6.8, lineHeight: 1.35 },
  headerText: { fontSize: 6.7, fontWeight: 700, color: "#454b57" },
  empty: { padding: 20, textAlign: "center", color: "#626978" },
  footer: { position: "absolute", left: 34, right: 34, bottom: 20, flexDirection: "row", justifyContent: "space-between", color: "#7b8290", fontSize: 7 },
})

function ReportDocument({ report, logo }: { report: ReportResponse; logo: Buffer }) {
  const shownColumns = report.columns.slice(0, 9)
  return (
    <Document title={report.meta.title} author={report.meta.generatedBy} creator="Vaqen">
      <Page size="A4" orientation={shownColumns.length > 6 ? "landscape" : "portrait"} style={styles.page} wrap>
        <View style={styles.header} fixed>
          <PdfImage style={styles.brand} src={{ data: logo, format: "png" }} />
          <Text style={styles.title}>{report.meta.title}</Text>
          <Text style={styles.meta}>
            {report.meta.generatedBy} · {formatCell(report.meta.period.from, "date")} a {formatCell(report.meta.period.to, "date")} · {report.meta.audience === "client" ? "Para cliente" : "Uso interno"}
          </Text>
          {report.meta.filters.length ? <View style={styles.filters}>{report.meta.filters.map((filter) => <Text key={`${filter.label}-${filter.value}`} style={styles.filter}>{filter.label}: {filter.value}</Text>)}</View> : null}
        </View>

        {report.summary.length ? <View style={styles.summary}>{report.summary.map((item) => <View key={item.label} style={styles.summaryItem}><Text style={styles.summaryLabel}>{item.label}</Text><Text style={styles.summaryValue}>{item.value}</Text></View>)}</View> : null}

        {report.rows.length ? (
          <View style={styles.table}>
            <View style={[styles.row, styles.headerRow]} fixed>{shownColumns.map((column) => <View key={column.key} style={styles.cell}><Text style={styles.headerText}>{column.label}</Text></View>)}</View>
            {report.rows.map((row, index) => <View key={index} style={styles.row} wrap={false}>{shownColumns.map((column) => <View key={column.key} style={styles.cell}><Text style={styles.cellText}>{formatCell(row[column.key], column.type)}</Text></View>)}</View>)}
          </View>
        ) : <Text style={styles.empty}>Nenhum dado encontrado para os filtros selecionados.</Text>}

        <View style={styles.footer} fixed>
          <Text>Gerado pelo Vaqen em {new Date(report.meta.generatedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</Text>
          <Text render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`} />
        </View>
      </Page>
    </Document>
  )
}

export async function reportToPdf(report: ReportResponse) {
  registerFonts()
  const logo = await readFile(path.join(process.cwd(), "public", brandImages.gradient))
  return renderToBuffer(<ReportDocument report={report} logo={logo} />)
}
