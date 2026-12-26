import { expect, test } from "@playwright/test"
import { AUTOMATION_PRO_FEATURE, PUBLIC_FREE_FEATURES, PUBLIC_PRODUCT } from "../../lib/public-product"

test("Home pública apresenta a proposta e o caminho de cadastro no PC", async ({ page, isMobile }) => {
  test.skip(isMobile, "A Home mobile mostra a entrada do app")
  await page.goto("/")

  await expect(page).toHaveTitle(/Vaqen/i)
  await expect(page.locator(".vaqen-public-dark")).toBeVisible()
  await expect(page.getByRole("heading", { name: "Organize seu trabalho sem começar do zero." })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Três formas de começar" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Criar conta grátis" }).first()).toHaveAttribute("href", "/auth/signup")
  await expect(page.getByRole("link", { name: "Ver como funciona" })).toHaveAttribute("href", "#como-funciona")
  for (const area of ["header", "footer"]) {
    const logo = page.locator(`${area} a[href="/"]`).first()
    await expect(logo).toHaveText("")
    await expect(logo.locator("img")).toHaveAttribute("src", /vaqen-wordmark-white/)
  }
  await expect(page.getByText(AUTOMATION_PRO_FEATURE, { exact: true })).toBeVisible()
  await expect(page.getByText(/Em Empresas|Convide a equipe|minha equipe/)).toHaveCount(0)

  const demo = page.getByRole("region", { name: "Começar com um modelo" })
  await demo.getByLabel("Tipo de projeto").selectOption({ label: "Projeto interno" })
  await expect(demo.getByText("Definir o resultado", { exact: true })).toBeVisible()
  await demo.getByRole("button", { name: "Abrir projeto de exemplo" }).click()
  await expect(demo.getByText("Projeto de exemplo", { exact: true })).toBeVisible()

  const workTab = page.getByRole("tab", { name: /Trabalho/ })
  const todayTab = page.getByRole("tab", { name: /Hoje/ })
  await expect(workTab).toHaveAttribute("aria-selected", "true")
  await workTab.focus()
  await page.keyboard.press("ArrowRight")
  await expect(todayTab).toHaveAttribute("aria-selected", "true")
  await expect(todayTab).toBeFocused()
  await expect(page.getByRole("tabpanel")).toContainText("O dia começa com uma escolha clara.")
})

test("Pricing prioriza benefícios e explica as regras nos detalhes", async ({ page }) => {
  await page.goto("/pricing")
  const comparison = page.getByRole("group", { name: "Comparação de planos" })
  const free = comparison.getByRole("region", { name: "Gratuito", exact: true })
  const pro = comparison.getByRole("region", { name: "Pro", exact: true })

  for (const feature of PUBLIC_FREE_FEATURES) await expect(free.getByText(feature, { exact: true })).toBeVisible()
  await expect(pro.getByText(AUTOMATION_PRO_FEATURE, { exact: true })).toBeVisible()
  await expect(page.getByText(/empresa ativa|convide até|Participe das empresas/)).toHaveCount(0)
  await expect(free.getByRole("link", { name: "Criar conta grátis" })).toHaveAttribute("href", "/auth/signup")
  await expect(pro.getByRole("link", { name: `Testar ${PUBLIC_PRODUCT.pro.trialDays} dias grátis` })).toHaveAttribute("href", /^https:\/\//)
  await expect(comparison.getByRole("table")).toHaveCount(0)
  const details = page.getByRole("region", { name: "Detalhes do plano" })
  await expect(details).toContainText("sem teto de registros ou cota de criação")
  await expect(details.getByRole("table")).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
})

test("navegação autenticada exibe uma única marca integrada, conforme o tema", async ({ page, isMobile }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!email || !password, "Configure uma conta de homologação.")
  await page.goto("/work")
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page).toHaveURL(/\/work/)
  const chrome = isMobile ? page.locator("header.md\\:hidden").first() : page.locator(".vaqen-desktop-sidebar")
  await expect(chrome.getByRole("link", { name: /Vaqen/ }).first()).toHaveAttribute("href", "/today")
  for (const theme of ["light", "dark"]) {
    await page.evaluate(t => document.documentElement.classList.toggle("dark", t === "dark"), theme)
    const logo = chrome.locator('a[href="/today"] img:visible')
    await expect(logo).toHaveCount(1)
    await expect(logo).toHaveAttribute("src", theme === "dark" ? /vaqen-wordmark-white/ : /vaqen-wordmark-gradient/)
    await expect.poll(() => logo.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  }
  if (isMobile) {
    await page.getByRole("button", { name: "Abrir mais opções" }).click()
    const menu = page.getByRole("dialog", { name: "Mais", exact: true })
    await expect(menu.getByRole("link", { name: "Perfil" })).toBeVisible()
    await expect(menu.getByRole("link", { name: "Gerenciar espaços" })).toHaveCount(0)
    await expect(menu.locator("img[src*='vaqen-icon']")).toHaveCount(0)
  }
})

test("páginas públicas compartilham o tema escuro e uma hierarquia acessível", async ({ page }) => {
  await page.goto("/auth/login")
  await expect(page.locator(".vaqen-public-dark")).toBeVisible()
  await expect(page.locator("h1")).toHaveCount(1)
  await expect(page.getByRole("heading", { name: "Acesse sua conta" })).toBeVisible()

  await page.goto("/terms")
  await expect(page.getByRole("heading", { name: "Termos de Uso" })).toBeVisible()
  await expect(page.locator(".vaqen-public-dark")).toBeVisible()

  await page.goto("/privacy")
  await expect(page.getByRole("heading", { name: "Política de Privacidade", exact: true })).toBeVisible()
})

test("Home não gera rolagem horizontal", async ({ page }) => {
  await page.goto("/")
  const dimensions = await page.evaluate(() => ({ documentWidth: document.documentElement.scrollWidth, viewportWidth: window.innerWidth }))
  expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewportWidth + 1)
})
