import { expect, test } from "@playwright/test"

const layoutFixture = test.extend({ serviceWorkers: "block" })

test("Ajuda e Sobre usam superfícies compactas somente em telas menores", async ({ page }) => {
  await page.goto("/help")
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 800 })
    const topic = page.locator(".vq-help-topic").first()
    await expect(topic).toBeVisible()
    expect(await topic.locator("summary").evaluate((item) => item.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
  }
  const topic = page.locator(".vq-help-topic").first()
  await expect(topic.locator("p")).toBeHidden()
  await topic.locator("summary").click()
  await expect(topic.locator("p")).toBeVisible()
  for (const width of [768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(topic).toBeHidden()
    await expect(page.getByRole("heading", { name: "Primeiros passos" })).toBeVisible()
    await expect(page.locator(".vq-help-compact")).not.toHaveCSS("border-top-width", "0px")
  }

  await page.goto("/about")
  await expect(page.locator(".vq-about-compact")).toBeVisible()
  const desktopPadding = await page.locator(".vq-about-compact").evaluate((item) => parseFloat(getComputedStyle(item).paddingTop))
  await page.setViewportSize({ width: 360, height: 800 })
  const mobilePadding = await page.locator(".vq-about-compact").evaluate((item) => parseFloat(getComputedStyle(item).paddingTop))
  expect(mobilePadding).toBeLessThan(desktopPadding)
  await expect(page.getByRole("link", { name: "Criar conta grátis" }).last()).toBeVisible()
})

test("apenas o gráfico escolhido é montado no Dashboard mobile", async ({ page, isMobile }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!isMobile || !email || !password, "Use o projeto mobile e uma conta de homologação")
  await page.goto("/dashboard")
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  const picker = page.getByRole("region", { name: "Gráficos do mês" })
  const toggle = picker.getByRole("button", { name: "Gráficos do mês" })
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  await expect(picker.locator(".recharts-responsive-container")).toHaveCount(0)
  await toggle.click()
  await expect(picker.getByRole("heading", { name: "Ritmo de entregas" })).toBeVisible()
  await expect(picker.getByRole("heading", { name: "Saúde dos prazos" })).toHaveCount(0)
  await picker.getByRole("button", { name: "Prazos" }).click()
  await expect(picker.getByRole("heading", { name: "Saúde dos prazos" })).toBeVisible()
  await expect(picker.getByRole("heading", { name: "Ritmo de entregas" })).toHaveCount(0)
  await toggle.click()
  await expect(picker.locator(".recharts-responsive-container")).toHaveCount(0)
  await toggle.click()
  await expect(picker.getByRole("button", { name: "Prazos" })).toHaveAttribute("aria-pressed", "true")
  await picker.getByRole("button", { name: "Financeiro" }).click()
  await expect(picker.getByRole("region", { name: "Financeiro" })).toBeVisible()
  await expect(picker.getByRole("heading", { name: "Saúde dos prazos" })).toHaveCount(0)
})

test("Montar meu dia mantém a confirmação acessível e o limite de três", async ({ page, isMobile }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!isMobile || !email || !password, "Use o projeto mobile e uma conta de homologação")
  await page.setViewportSize({ width: 360, height: 800 })
  let suggestionCount = 0
  await page.route("**/api/today*", async (route) => {
    if (route.request().method() !== "GET") return route.abort()
    await route.fulfill({ json: {
      user: { name: "Pessoa de teste", dateKey: "2026-12-06", timezone: "America/Sao_Paulo" },
      plan: null,
      suggestions: Array.from({ length: suggestionCount }, (_, index) => ({
        id: `task-${index + 1}`, title: `Tarefa ${index + 1}`, projectName: null,
      })),
      attention: [], agenda: [], streak: 0,
      pro: { access: true, recommendedTaskId: "task-1", recommendationReason: "Próxima entrega relevante" },
    } })
  })
  await page.goto("/today")
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  const open = page.getByText("Montar meu dia", { exact: true })
  const plan = page.getByRole("region", { name: "Plano diário" })
  const confirm = plan.getByRole("button", { name: "Confirmar plano" })
  await open.click()
  await expect(plan.getByText("Seu dia está livre.")).toBeVisible()
  await expect(confirm).toBeDisabled()

  suggestionCount = 1
  await page.reload()
  await open.click()
  await plan.getByRole("button", { name: /Tarefa 1/ }).click()
  await expect(confirm).toBeEnabled()
  const button = await confirm.boundingBox()
  const nav = await page.getByRole("navigation", { name: "Navegação principal" }).boundingBox()
  expect(button && nav && button.y + button.height <= nav.y).toBeTruthy()

  suggestionCount = 4
  await page.reload()
  await open.click()
  for (const number of [1, 2, 3]) await plan.getByRole("button", { name: new RegExp(`Tarefa ${number}`) }).click()
  await expect(plan.getByRole("button", { name: /Tarefa 4/ })).toBeDisabled()
  await expect(plan.getByText("3 de 3 selecionadas")).toBeVisible()
})

test("o manifesto usa ícones válidos e abre o fluxo de Hoje", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest")
  expect(response.ok()).toBeTruthy()
  const manifest = await response.json()
  expect(manifest).toMatchObject({ start_url: "/today", display: "standalone", scope: "/" })
  expect(manifest.icons.map((item: { sizes: string }) => item.sizes)).toEqual(["192x192", "512x512"])
  for (const { src } of manifest.icons) {
    const icon = await request.get(src)
    expect(icon.ok()).toBeTruthy()
    expect(icon.headers()["content-type"]).toContain("image/png")
  }
})

test("telas públicas funcionam sem rolagem horizontal em larguras de celular", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Cenário de dispositivo móvel")
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 760 })
    for (const href of ["/", "/pricing", "/auth/login", "/auth/signup", "/auth/forgot-password", "/help", "/about", "/terms", "/privacy"]) {
      await page.goto(href)
      await expect(page.locator("h1")).toBeVisible()
      await expect(page.getByRole("navigation", { name: "Navegação principal", exact: true })).not.toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth), href).toBeLessThanOrEqual(width + 1)
    }
  }
})

layoutFixture("resumo compacto mantém rótulos e valores longos legíveis", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Cenário de dispositivo móvel")
  await page.goto("/")
  const longValue = "R$ 999.999.999.999,99"
  // Exercise the application CSS without requiring authenticated KPI data.
  const styles = await page.locator('style, link[rel="stylesheet"]').evaluateAll((nodes) => nodes.map((node) => node.outerHTML).join(""))
  await page.route("**/__test-mobile-summary", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles}</head>
    <body><main class="vq-page vq-company-page"><section aria-label="Resumo do mês" class="vq-mobile-summary md:hidden">
      <h2>Resumo do mês</h2><dl class="vq-mobile-summary-list">
        <div class="vq-mobile-summary-row"><dt>Entregas concluídas</dt><dd>999.999</dd></div>
        <div class="vq-mobile-summary-row"><dt>Recebido</dt><dd>${longValue}</dd></div>
        <div class="vq-mobile-summary-row"><dt>A receber</dt><dd>${longValue}</dd></div>
      </dl><details class="vq-compact-disclosure"><summary>Detalhes do resumo</summary><p>Comparação com o mês anterior</p></details>
    </section>
    <section aria-label="Marcos pendentes" class="vq-surface vq-company-compact vq-company-milestone-summary">
      <h2>Marcos pendentes</h2>
      <ul><li class="vq-company-milestone-row">
        <a href="#projeto">Marco-com-um-nome-muito-longo-para-testar-a-quebra-de-linha-no-celular</a>
        <time datetime="2026-12-08">08/12/2026</time>
      </li></ul>
    </section></main></body></html>`,
  }))
  await page.goto("/__test-mobile-summary")
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 760 })
    const region = page.getByRole("region", { name: "Resumo do mês" })
    await expect(region.locator(".vq-mobile-summary-row").first()).toHaveCSS("display", "grid")
    await expect(region.getByText(longValue)).toHaveCount(2)
    const bounds = await region.locator(".vq-mobile-summary-row").evaluateAll(
      (rows) => rows.every((row) => row.scrollWidth <= row.clientWidth + 1 && Array.from(row.children).every((cell) => cell.scrollWidth <= cell.clientWidth + 1)),
    )
    expect(bounds, `Resumo em ${width}px`).toBeTruthy()
    const milestone = page.getByRole("region", { name: "Marcos pendentes" })
    await expect(milestone).toHaveCSS("box-shadow", "none")
    await expect(milestone.locator("li")).toHaveCSS("display", "grid")
    await expect(milestone.getByRole("link")).toHaveCSS("min-height", "44px")
    expect(await milestone.locator("li").evaluate((row) => row.scrollWidth <= row.clientWidth + 1)).toBeTruthy()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
  }
  await expect(page.getByText("Comparação com o mês anterior")).toBeHidden()
  await page.getByText("Detalhes do resumo").click()
  await expect(page.getByText("Comparação com o mês anterior")).toBeVisible()
})

test("instalação oferece uma tela sem conexão sem cachear dados da conta", async ({ page, context, isMobile }) => {
  test.skip(!isMobile, "Registro automático apenas no mobile")
  await page.goto("/")
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBeTruthy()
  await context.setOffline(true)
  try {
    await page.goto("/today", { waitUntil: "domcontentloaded" })
    await expect(page.getByRole("heading", { name: "Sem conexão" })).toBeVisible()
    expect(await page.evaluate(() => caches.keys())).toEqual([])
  } finally {
    await context.setOffline(false)
  }
})

test("menu, filtros e índice de configurações têm fluxos próprios no celular", async ({ page, isMobile }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!isMobile || !email || !password, "Use o projeto mobile e uma conta de homologação")
  await page.goto("/work")
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page).toHaveURL(/\/work/)
  const bar = page.getByRole("navigation", { name: "Navegação principal" })
  await expect(bar.getByRole("link", { name: "Hoje" })).toBeVisible()
  await expect(bar.getByRole("link", { name: "Trabalho" })).toBeVisible()
  await expect(bar.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/dashboard")
  await expect(bar.getByRole("link", { name: "Financeiro" })).toHaveAttribute("href", "/finance")
  await expect(bar.locator(".vq-mobile-tab")).toHaveCount(5)
  await expect(bar.locator("[aria-current]")).toHaveCount(1)
  await expect(page.locator(".vaqen-desktop-sidebar")).toBeHidden()
  const lists = page.getByRole("navigation", { name: "Listas de trabalho" })
  await expect(lists.getByRole("button", { name: "Tarefas" })).toHaveAttribute("aria-current", "page")
  await expect(page.getByRole("button", { name: "Novo", exact: true })).toHaveCount(1)
  await expect(page.getByRole("button", { name: "Novo registro" })).toHaveCount(0)
  await lists.getByRole("button", { name: "Projetos" }).click()
  await expect(page).toHaveURL(/list=projects/)
  await lists.getByRole("button", { name: "Clientes" }).click()
  await expect(page).toHaveURL(/list=clients/)
  await page.goBack()
  await expect(lists.getByRole("button", { name: "Projetos" })).toHaveAttribute("aria-current", "page")
  await page.getByRole("button", { name: "Busca e filtros" }).click()
  const filters = page.getByRole("dialog", { name: "Busca e filtros" })
  await expect(filters).toBeVisible()
  await filters.getByRole("button", { name: "Ver resultados" }).click()
  await page.getByRole("button", { name: "Abrir mais opções" }).click()
  const menu = page.getByRole("dialog", { name: "Mais", exact: true })
  await expect(menu.getByRole("link", { name: "Hoje", exact: true })).toHaveCount(0)
  await expect(menu.getByRole("link", { name: "Dashboard", exact: true })).toHaveCount(0)
  await expect(menu.getByRole("link", { name: "Financeiro", exact: true })).toHaveCount(0)
  await expect(menu.getByRole("link", { name: "Plano e cobrança", exact: true })).toHaveCount(0)
  await menu.getByRole("button", { name: "Ajuda", exact: true }).click()
  const helpMenu = page.getByRole("dialog", { name: "Ajuda", exact: true })
  await expect(helpMenu.getByRole("link", { name: "Central de ajuda" })).toHaveAttribute("href", "/support/help")
  await helpMenu.getByRole("button", { name: "Voltar para Mais" }).click()
  await menu.getByRole("button", { name: "Configurações", exact: true }).click()
  const settingsMenu = page.getByRole("dialog", { name: "Configurações", exact: true })
  await expect(settingsMenu.getByRole("link", { name: "Plano e cobrança" })).toHaveAttribute("href", "/settings?tab=billing")
  await settingsMenu.getByRole("link", { name: "Configurações da conta" }).click()
  await expect(page.locator(".vq-mobile-settings-content")).toBeHidden()
  await page.getByRole("link", { name: /Segurança/ }).click()
  await expect(page.getByRole("link", { name: "Voltar às configurações" })).toBeVisible()
  await expect(page.locator(".vq-mobile-settings-content")).toBeVisible()
})

test("Dashboard e Financeiro usam linhas compactas no mobile", async ({ page, isMobile }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!email || !password, "Use uma conta de homologação")
  await page.goto("/dashboard")
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard/)
  if (isMobile) {
    await expect(page.getByRole("region", { name: "Resumo do mês" })).toBeVisible()
    await expect(page.locator(".vq-mobile-summary-row").first()).toContainText("Entregas concluídas")
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 760 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
      expect(await page.locator(".vq-mobile-tab").evaluateAll((items) => items.every((item) => item.getBoundingClientRect().width >= 44 && item.getBoundingClientRect().height >= 44))).toBeTruthy()
    }
    await page.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: "Financeiro" }).click()
    await expect(page.getByRole("region", { name: "Resumo financeiro" })).toBeVisible()
  } else {
    await expect(page.locator(".vq-mobile-summary")).toBeHidden()
    await expect(page.locator(".vaqen-desktop-sidebar")).toBeVisible()
  }
})

test("Financeiro explica a saída do espaço empresarial antes de navegar", async ({ page, isMobile }) => {
  const path = process.env.E2E_COMPANY_RESTRICTED_PROJECT_PATH
  const email = process.env.E2E_COMPANY_PARTICIPANT_EMAIL
  const password = process.env.E2E_COMPANY_PARTICIPANT_PASSWORD
  test.skip(!isMobile || !path || !/^\/companies\/[\w-]+\/projects\/[\w-]+$/.test(path) || !email || !password, "Use o projeto mobile e uma empresa de homologação")
  await page.goto(path!)
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page).toHaveURL(new RegExp(path!))
  const bar = page.getByRole("navigation", { name: "Navegação principal" })
  await expect(bar.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", `${path!.split("/projects/")[0]}/overview`)
  await expect(bar.getByRole("link", { name: "Trabalho" })).toHaveAttribute("aria-current", "page")
  await bar.getByRole("button", { name: "Financeiro" }).click()
  const confirm = page.getByRole("dialog", { name: "Abrir Financeiro pessoal" })
  await expect(confirm).toContainText("O Financeiro pertence ao seu espaço pessoal")
  await confirm.getByRole("button", { name: "Cancelar" }).click()
  await expect(page).toHaveURL(new RegExp(path!))
  await bar.getByRole("button", { name: "Financeiro" }).click()
  await confirm.getByRole("link", { name: "Abrir Financeiro pessoal" }).click()
  await expect(page).toHaveURL(/\/finance$/)
})
