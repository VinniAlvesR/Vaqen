import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

export function allMandatoryTestsPassed(kind, report) {
  const integer = (value) => Number.isInteger(value) && value > 0
  if (kind === "integration") {
    return report?.success === true && integer(report.numTotalTests) && report.numPassedTests === report.numTotalTests
      && report.numPendingTests === 0 && report.numFailedTests === 0 && (report.numTodoTests ?? 0) === 0
  }
  if (kind === "playwright") {
    const stats = report?.stats
    return integer(stats?.expected) && stats.skipped === 0 && stats.unexpected === 0 && stats.flaky === 0 && report.errors?.length === 0
  }
  return false
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const report = JSON.parse(readFileSync(process.argv[3], "utf8"))
    if (!allMandatoryTestsPassed(process.argv[2], report)) throw new Error()
    console.log("Todos os testes obrigatórios desta suíte rodaram e passaram.")
  } catch {
    console.error("Liberação bloqueada: testes obrigatórios ausentes, pulados, instáveis ou reprovados.")
    process.exitCode = 1
  }
}
