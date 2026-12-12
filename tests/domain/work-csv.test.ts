import { describe, expect, it } from "vitest"
import { parseWorkCsv } from "@/lib/work-csv"
import { toCsv } from "@/lib/csv"

describe("CSV de Trabalho", () => {
  it("lê BOM, separador brasileiro, acentos e células de várias linhas", () => {
    const parsed = parseWorkCsv('\uFEFFNome;Descrição\r\n"Projeto João";"Linha 1; ""revisar""\nLinha 2"\r\n')
    expect(parsed).toEqual({ headers: ["Nome", "Descrição"], rows: [["Projeto João", 'Linha 1; "revisar"\nLinha 2']] })
  })

  it("lê arquivos separados por vírgulas", () => {
    expect(parseWorkCsv('Nome,Descrição\n"Site, fase 2",Entrega').rows).toEqual([["Site, fase 2", "Entrega"]])
  })

  it("rejeita arquivos sem registros, aspas malformadas e colunas inconsistentes", () => {
    expect(() => parseWorkCsv("Nome\n")).toThrow()
    expect(() => parseWorkCsv('Nome\n"João')).toThrow()
    expect(() => parseWorkCsv("Nome;Descrição\nProjeto")).toThrow()
  })

  it("limita o número de registros e o tamanho em bytes", () => {
    expect(() => parseWorkCsv("Nome\n" + "Ana\n".repeat(101))).toThrow()
    expect(() => parseWorkCsv("Nome\n" + "á".repeat(524288))).toThrow()
  })

  it("exporta células com aspas, mas neutraliza fórmulas diretas ou com espaços", () => {
    const csv = toCsv([{ Nome: 'João "site"', Projeto: " =SUM(A1)", Outro: "\t@acao" }, { Nome: "Normal", Projeto: "+123", Outro: "-123" }])
    expect(csv).toContain('"João ""site"""')
    for (const cell of [" =SUM(A1)", "\t@acao", "+123", "-123"]) expect(csv).toContain(`"'${cell}"`)
  })
})
