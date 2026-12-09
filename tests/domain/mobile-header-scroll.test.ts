import { describe, expect, it } from "vitest"
import { createMobileHeaderScroll } from "@/lib/mobile-header-scroll"

describe("visibilidade da barra superior mobile", () => {
  it("espera a altura da barra e 24 px de descida, e só volta após subir 16 px", () => {
    const scroll = createMobileHeaderScroll(0)
    const height = 76 // Inclui a área segura do dispositivo.
    expect(scroll.update(76, height)).toBe(false)
    expect(scroll.update(99, height)).toBe(false)
    expect(scroll.update(100, height)).toBe(true)
    expect(scroll.update(91, height)).toBe(true)
    expect(scroll.update(85, height)).toBe(true)
    expect(scroll.update(84, height)).toBe(false)
  })

  it("não alterna com pequenos movimentos, mas volta imediatamente perto do topo", () => {
    const scroll = createMobileHeaderScroll(70)
    expect(scroll.update(90, 56)).toBe(false)
    expect(scroll.update(88, 56)).toBe(false)
    expect(scroll.update(96, 56)).toBe(false)
    expect(scroll.update(120, 56)).toBe(true)
    expect(scroll.update(109, 56)).toBe(true)
    expect(scroll.update(111, 56)).toBe(true)
    expect(scroll.update(104, 56)).toBe(true)
    expect(scroll.update(8, 56)).toBe(false)
  })

  it("ignora a rolagem enquanto um painel está aberto e limpa o movimento acumulado", () => {
    const scroll = createMobileHeaderScroll(0)
    expect(scroll.update(79, 56)).toBe(false)
    expect(scroll.update(200, 56, true)).toBe(false)
    expect(scroll.update(209, 56)).toBe(false)
    expect(scroll.update(224, 56)).toBe(true)
    expect(scroll.update(190, 56, true)).toBe(true)
    expect(scroll.update(186, 56)).toBe(true)
  })

  it("reinicia visível ao mudar de página ou ao revelar com foco", () => {
    const scroll = createMobileHeaderScroll(0)
    expect(scroll.update(200, 56)).toBe(true)
    scroll.reset(200)
    expect(scroll.update(200, 56)).toBe(false)
    expect(scroll.update(223, 56)).toBe(false)
    expect(scroll.update(224, 56)).toBe(true)
  })
})
