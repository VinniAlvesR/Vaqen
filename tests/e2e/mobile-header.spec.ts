import { expect, test } from "@playwright/test"

test("barra superior recolhida libera o topo no mobile sem mover o conteúdo nem a barra inferior", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Cenário mobile")
  await page.goto("/")
  const styles = await page.locator('style, link[rel="stylesheet"]').evaluateAll((nodes) => nodes.map((node) => node.outerHTML).join(""))
  await page.route("**/__test-mobile-header", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles}</head><body>
      <header class="vq-mobile-header md:hidden"><a class="vq-mobile-wordmark" href="#top">Vaqen</a><button class="vq-mobile-workspace-trigger">Pessoal</button></header>
      <main class="vq-mobile-app"><div class="vq-work-tools sticky">Trabalho</div><div style="height:900px">Conteúdo</div>
      <div class="vq-mobile-trash-selection sticky"><span>1 selecionado</span><button>Restaurar</button><button>Excluir</button></div><div style="height:900px"></div></main>
      <nav class="vq-mobile-bottom md:hidden" aria-label="Navegação principal">Hoje · Trabalho · Dashboard · Financeiro · Mais</nav>
      <aside class="vaqen-desktop-sidebar hidden md:block">Navegação do PC</aside>
      </body></html>`,
  }))
  await page.goto("/__test-mobile-header")

  const root = page.locator("html")
  const header = page.locator(".vq-mobile-header")
  const bottom = page.getByRole("navigation", { name: "Navegação principal" })
  const main = page.locator(".vq-mobile-app")
  const work = page.locator(".vq-work-tools")
  const trash = page.locator(".vq-mobile-trash-selection")

  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(header).toHaveCSS("transform", "none")
    const originalBottom = await bottom.boundingBox()
    const originalHeight = await main.evaluate((node) => node.getBoundingClientRect().height)
    await expect(work).toHaveCSS("top", "56px")
    await expect(trash).toHaveCSS("top", "56px")
    await root.evaluate((node) => { node.dataset.vqMobileHeader = "hidden" })
    await expect.poll(() => header.evaluate((node) => node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0.5)
    await expect(header).toHaveCSS("pointer-events", "none")
    await expect(work).toHaveCSS("top", "0px")
    await expect(trash).toHaveCSS("top", "0px")
    await expect(main).toHaveCSS("padding-top", "56px")
    expect(await main.evaluate((node) => node.getBoundingClientRect().height)).toBe(originalHeight)
    expect(await bottom.boundingBox()).toEqual(originalBottom)
    await root.evaluate((node) => { delete node.dataset.vqMobileHeader })
  }

  await page.emulateMedia({ reducedMotion: "reduce" })
  await expect(header).toHaveCSS("transition-duration", "0s")
  await expect(work).toHaveCSS("transition-duration", "0s")
  await root.evaluate((node) => { node.dataset.vqMobileHeader = "hidden" })
  await page.setViewportSize({ width: 768, height: 800 })
  await expect(header).toBeHidden()
  await expect(page.locator(".vaqen-desktop-sidebar")).toBeVisible()
})

test("barra reage à rolagem da página, ao teclado e à troca de rota", async ({ page, isMobile }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!isMobile || !email || !password, "Requer conta de homologação")
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto("/today")
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page).toHaveURL(/\/today(?:[?#]|$)/)
  const header = page.locator(".vq-mobile-header")
  const root = page.locator("html")
  const bottom = page.getByRole("navigation", { name: "Navegação principal" })
  await expect(header).toBeVisible()
  await page.locator(".vq-mobile-app").evaluate((node) => {
    node.insertAdjacentHTML("beforeend", '<div id="scroll-test-panel" style="height:60px;overflow-y:auto"><div style="height:400px"></div></div><div style="height:1500px"></div>')
  })
  const scroll = (y: number) => page.evaluate((position) => window.scrollTo(0, position), y)
  const isHidden = () => root.evaluate((node) => node.dataset.vqMobileHeader === "hidden")

  await page.locator("#scroll-test-panel").evaluate((panel) => { panel.scrollTop = 300 })
  await expect(root).not.toHaveAttribute("data-vq-mobile-header", "hidden")
  await scroll(180)
  await expect.poll(isHidden).toBe(true)
  await expect(bottom).toBeVisible()
  await scroll(176)
  await expect(root).toHaveAttribute("data-vq-mobile-header", "hidden")
  await scroll(155)
  await expect.poll(isHidden).toBe(false)
  await scroll(280)
  await expect.poll(isHidden).toBe(true)
  await scroll(0)
  await expect.poll(isHidden).toBe(false)

  await header.getByRole("button", { name: /Trocar espaço de trabalho/ }).tap()
  const switcher = page.getByRole("dialog", { name: "Trocar espaço de trabalho" })
  await expect(switcher).toBeVisible()
  await scroll(200)
  await expect(root).not.toHaveAttribute("data-vq-mobile-header", "hidden")
  await switcher.getByRole("button", { name: "Fechar", exact: true }).tap()
  await expect(switcher).toBeHidden()
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
  await scroll(360)
  await expect.poll(isHidden).toBe(true)

  await header.getByRole("link", { name: "Vaqen" }).focus()
  await expect.poll(isHidden).toBe(false)
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
  await scroll(480)
  await expect.poll(isHidden).toBe(true)
  await bottom.getByRole("link", { name: "Dashboard" }).tap()
  await expect(page).toHaveURL(/\/dashboard/)
  await expect.poll(isHidden).toBe(false)
  await page.setViewportSize({ width: 768, height: 800 })
  await expect(header).toBeHidden()
  await expect(root).not.toHaveAttribute("data-vq-mobile-header", "hidden")
})
