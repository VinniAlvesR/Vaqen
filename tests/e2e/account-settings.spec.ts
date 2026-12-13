import { expect, test } from "@playwright/test"
import { AUTOMATION_PRO_FEATURE, PUBLIC_PRODUCT } from "../../lib/public-product"

test("cadastro por email mostra o nome opcional da empresa", async ({ page }) => {
  await page.goto("/auth/signup")
  const company = page.getByLabel("Nome da empresa (opcional)", { exact: true })
  await expect(company).toBeVisible()
  await expect(company).toHaveJSProperty("required", false)
  await expect(company).toHaveAttribute("autocomplete", "organization")
})

for (const theme of ["light", "dark"] as const) {
  test(`Configurações mantém um formulário por seção no tema ${theme}`, async ({ page }) => {
    const email = process.env.E2E_SETTINGS_EMAIL
    const password = process.env.E2E_SETTINGS_PASSWORD
    test.skip(!email || !password, "Configure uma conta dedicada de homologação.")
    await page.addInitScript((value) => localStorage.setItem("vaqen:theme", value), theme)
    await page.goto("/settings?tab=account")
    await expect(page).toHaveURL(/\/auth\/login/)
    await page.getByLabel("Email", { exact: true }).fill(email!)
    await page.getByLabel("Senha", { exact: true }).fill(password!)
    await page.getByRole("button", { name: "Entrar", exact: true }).click()
    await expect(page).toHaveURL(/\/settings\?tab=account/)
    await expect(page.getByLabel("Nome da empresa (opcional)", { exact: true })).toHaveCount(1)
    await expect(page.getByRole("heading", { name: "Email de acesso" })).toBeVisible()
    await page.locator("a[href='/settings?tab=general']").click()
    await expect(page.getByLabel("Página ao entrar", { exact: true })).toBeEnabled()
    await expect(page.getByLabel("Início da semana", { exact: true })).toBeEnabled()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  })
}

test("Plano e cobrança compacta os dois estados apenas no celular", async ({ page, isMobile }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!email || !password, "Configure uma conta de homologação para abrir Configurações.")

  let proAccess = false
  let billingEnabled = true
  let failBilling = false
  let blockBilling = false
  let releaseBilling: () => void = () => undefined
  const waitForBilling = new Promise<void>((resolve) => { releaseBilling = resolve })
  await page.route("**/api/config", (route) => route.fulfill({ json: {
    billingEnabled, emailDeliveryEnabled: true, googleAuthEnabled: false, pushNotificationsEnabled: false, vapidPublicKey: null,
  } }))
  await page.route("**/api/billing/status", async (route) => {
    if (blockBilling) await waitForBilling
    return failBilling ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: {
      proAccess, subscription: proAccess ? { status: "ACTIVE", trialEndsAt: "2026-12-31", cancelAtPeriodEnd: false, hasStripeCustomer: true } : null,
    } })
  })

  await page.goto("/settings?tab=billing")
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page).toHaveURL(/\/settings\?tab=billing$/)
  if (!isMobile) await page.setViewportSize({ width: 768, height: 800 })

  const panel = page.locator(".vq-settings-billing")
  const disclosure = panel.locator("details.vq-compact-disclosure")
  const subscribe = panel.getByRole("button", { name: "Assinar Pro" })
  const example = panel.getByText("Exemplo de Quadro Pro", { exact: true })
  const offer = panel.locator(".vq-settings-billing-offer")
  const price = panel.getByText(`${PUBLIC_PRODUCT.pro.priceLabel}/mês`, { exact: true })
  await expect(panel.getByText("Gratuito", { exact: true })).toBeVisible()
  await expect(subscribe).toBeVisible()
  await expect(price).toBeVisible()
  if (isMobile) {
    await expect(example).toBeHidden()
    await expect(disclosure).toHaveJSProperty("open", false)
    const summary = disclosure.locator("summary")
    await expect(summary).toHaveText("Ver benefícios do Pro")
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 760 })
      const closedHeight = await offer.evaluate((element) => element.getBoundingClientRect().height)
      if (width === 320) await summary.press("Enter")
      else await summary.tap()
      await expect(disclosure).toHaveJSProperty("open", true)
      await expect(disclosure.getByRole("listitem")).toHaveCount(4)
      await expect(disclosure.getByText("Automatize tarefas recorrentes.")).toBeVisible()
      await expect(example).toHaveCount(0)
      const openHeight = await offer.evaluate((element) => element.getBoundingClientRect().height)
      expect(openHeight - closedHeight).toBeLessThanOrEqual(160)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await expect(price).toBeVisible()
      expect((await subscribe.boundingBox())?.height).toBeGreaterThanOrEqual(44)
      await summary.tap()
      await expect(disclosure).toHaveJSProperty("open", false)
      await expect(subscribe).toBeVisible()
    }
  } else {
    await expect(disclosure).toHaveCount(0)
    await expect(example).toBeVisible()
    await expect(offer).toHaveCSS("padding", "20px")
    await expect(panel.locator(".vq-settings-billing-benefits")).toHaveCount(0)
  }

  proAccess = true
  await page.reload()
  await expect(panel.getByText("Assinatura ativa", { exact: true })).toBeVisible()
  await expect(panel.getByRole("button", { name: "Gerenciar cobrança" })).toBeVisible()
  await expect(subscribe).toBeHidden()
  const shortcuts = panel.locator(".vq-settings-billing-shortcuts")
  for (const [label, href] of [["Trabalho", "/work"], ["Relatórios", "/reports"], ["Financeiro", "/finance"], ["Dashboard", "/dashboard"]]) {
    const link = shortcuts.getByRole("link", { name: label, exact: true })
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute("href", href)
    if (isMobile) expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  }
  await expect(panel.locator('a[href^="/companies"]')).toHaveCount(0)
  const benefit = panel.getByText(AUTOMATION_PRO_FEATURE, { exact: true })
  if (isMobile) {
    await expect(shortcuts).toHaveCSS("display", "grid")
    await expect(benefit).toBeHidden()
    const summary = disclosure.locator("summary")
    await expect(summary).toHaveText("Recursos do Pro")
    await summary.click()
  } else {
    await expect(shortcuts).toHaveCSS("display", "flex")
    await expect(disclosure).toHaveCount(0)
  }
  await expect(benefit).toBeVisible()

  await page.goto("/settings?tab=billing&billing=canceled")
  await expect(panel.getByRole("status")).toContainText("Checkout cancelado.")
  proAccess = false
  failBilling = true
  blockBilling = true
  try {
    await page.goto("/settings?tab=billing")
    await expect(panel.getByText("Carregando plano…", { exact: true })).toBeVisible()
    await expect(subscribe).toBeHidden()
  } finally { blockBilling = false; releaseBilling() }
  await expect(panel.getByText("Não foi possível carregar o plano.")).toBeVisible()
  failBilling = false
  billingEnabled = false
  await panel.getByRole("button", { name: "Tentar novamente" }).click()
  await expect(panel.getByText("Gratuito", { exact: true })).toBeVisible()
  await page.reload()
  await expect(panel.getByText("A assinatura não está disponível neste momento.")).toBeVisible()
})
