import { describe, expect, it } from "vitest"
import { calendarDays, companyNameInput, dashboardWeekdays, postLoginPath, preferencePatch, safeLoginDestination } from "@/lib/account-settings"

describe("preferências da conta", () => {
  it("mantém os clientes antigos e só aceita destinos e opções previstos", () => {
    expect(preferencePatch.safeParse({ locale: "pt-BR", timezone: "America/Recife" }).success).toBe(true)
    expect(preferencePatch.parse({ landingPage: "work" })).toEqual({ landingPage: "work" })
    for (const input of [{ landingPage: "https://example.com" }, { weekStart: "friday" }, { userId: "other" }]) {
      expect(preferencePatch.safeParse(input).success).toBe(false)
    }
  })

  it("trim e limpeza do nome empresarial", () => {
    expect(companyNameInput.parse("  Meu estúdio  ")).toBe("Meu estúdio")
    expect(companyNameInput.parse("   ")).toBeNull()
    expect(companyNameInput.parse(null)).toBeNull()
    expect(companyNameInput.safeParse("a".repeat(121)).success).toBe(false)
  })

  it("dá prioridade a links internos, sem aceitar redirecionamentos externos", () => {
    expect(safeLoginDestination("/work?entity=task&id=123")).toBe("/work?entity=task&id=123")
    expect(safeLoginDestination("/companies/exemplo/invite?token=abc")).toBe("/companies/exemplo/invite?token=abc")
    expect(postLoginPath("/settings?tab=account")).toBe("/auth/continue?callbackURL=%2Fsettings%3Ftab%3Daccount")
    for (const value of ["https://external.example", "//external.example", "/\\external.example", "/work/../api/account", "/today%2f..%2f..%2fapi", "/%5Cexternal.example", "/auth/login"]) {
      expect(safeLoginDestination(value)).toBeNull()
    }
  })

  it("alinha as colunas do calendário em meses que começam no domingo ou na segunda", () => {
    expect(dashboardWeekdays("monday")[0]).toBe("Seg")
    expect(dashboardWeekdays("sunday")[0]).toBe("Dom")
    expect(calendarDays("2026-11", "sunday")[0]).toEqual({ key: "2026-11-01", number: 1, current: true })
    expect(calendarDays("2026-11", "monday")[0].key).toBe("2026-10-26")
    expect(calendarDays("2026-06", "sunday")[0].key).toBe("2026-05-31")
    expect(calendarDays("2026-06", "monday")[0].key).toBe("2026-06-01")
    expect(calendarDays("2026-06", "monday")).toHaveLength(42)
  })
})
