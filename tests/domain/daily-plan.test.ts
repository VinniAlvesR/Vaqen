import { describe, expect, it } from "vitest"
import { dateKey, scoreTask } from "../../lib/daily-plan-logic"

describe("plano diário", () => {
  it("calcula a data no fuso do usuário", () => {
    expect(dateKey(new Date("2026-09-27T01:30:00.000Z"), "America/Sao_Paulo")).toBe("2026-09-26")
  })

  it("prioriza pendências do plano anterior", () => {
    const now = new Date("2026-09-26T03:00:00.000Z")
    const task = { dueDate: null, priority: "Baixa", status: "Pendente", updatedAt: now }
    expect(scoreTask(task, now, true)).toBeGreaterThan(scoreTask(task, now, false))
  })

  it("prioriza tarefa atrasada sobre tarefa sem prazo", () => {
    const now = new Date("2026-09-26T03:00:00.000Z")
    const common = { priority: "Média", status: "Pendente", updatedAt: now }
    expect(scoreTask({ ...common, dueDate: new Date("2026-09-23T03:00:00.000Z") }, now)).toBeGreaterThan(scoreTask({ ...common, dueDate: null }, now))
  })
})
