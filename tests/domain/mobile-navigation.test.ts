import { describe, expect, it } from "vitest"
import { mobileNavigation } from "@/lib/mobile-navigation"

describe("navegação mobile", () => {
  it("organiza os destinos pessoais e mantém Mais nas telas secundárias", () => {
    expect(mobileNavigation("/dashboard").tabs.map((tab) => tab.href)).toEqual(["/today", "/work", "/dashboard", "/finance"])
    expect(mobileNavigation("/dashboard").current).toBe("dashboard")
    expect(mobileNavigation("/finance").current).toBe("finance")
    expect(mobileNavigation("/reports").current).toBe("more")
  })

  it("reconhece listas e detalhes de Empresa como Trabalho", () => {
    for (const section of ["work", "clients", "projects", "projects/project1"]) {
      expect(mobileNavigation(`/companies/acme/${section}`).current).toBe("work")
    }
  })

  it("mantém Hoje e Dashboard na empresa e marca o Financeiro como destino pessoal", () => {
    const nav = mobileNavigation("/companies/acme/overview")
    expect(nav.company).toBe("/companies/acme")
    expect(nav.tabs.map((tab) => tab.href)).toEqual(["/companies/acme/queue", "/companies/acme/work", "/companies/acme/overview", "/finance"])
    expect(nav.current).toBe("dashboard")
    expect(mobileNavigation("/companies/acme/queue").current).toBe("today")
    expect(mobileNavigation("/companies/acme/support/terms").current).toBe("more")
    expect(mobileNavigation("/companies/acme/trash")).toMatchObject({ company: "/companies/acme", current: "more" })
    expect(mobileNavigation("/trash").company).toBeNull()
  })
})
