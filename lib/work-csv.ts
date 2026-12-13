export const workCsvFields = ["Nome", "Descrição", "E-mail", "Telefone", "Empresa", "Vínculo", "Prazo"] as const

export function parseWorkCsv(source: string) {
  if (new TextEncoder().encode(source).length > 1048576) throw new Error("O arquivo deve ter até 1 MB.")
  const text = source.replace(/^\uFEFF/, "")
  const first = text.split(/\r?\n/, 1)[0]
  const separator = first.replace(/"(?:[^"]|"")*"/g, "").includes(";") ? ";" : ","
  const rows: string[][] = []
  let row: string[] = [], cell = "", quoted = false, closed = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char !== '"') cell += char
      else if (text[i + 1] === '"') { cell += char; i++ }
      else { quoted = false; closed = true }
    } else if (char === separator || char === "\r" || char === "\n") {
      row.push(cell)
      cell = ""
      closed = false
      if (char !== separator) {
        if (char === "\r" && text[i + 1] === "\n") i++
        if (row.some((value) => value.trim())) rows.push(row)
        row = []
      }
    } else if (char === '"' && !cell && !closed) quoted = true
    else if (closed || char === '"') throw new Error("Aspas inválidas no CSV.")
    else cell += char
  }
  if (quoted) throw new Error("O CSV contém uma célula com aspas abertas.")
  if (row.length || cell) rows.push([...row, cell])
  const headers = rows.shift()
  if (!headers?.length || !rows.length) throw new Error("Inclua o cabeçalho e pelo menos um registro.")
  if (rows.length > 100) throw new Error("Importe até 100 linhas por arquivo.")
  if (rows.some((item) => item.length !== headers.length)) throw new Error("Todas as linhas devem ter o mesmo número de colunas.")
  return { headers, rows }
}
