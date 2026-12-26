import { expect, test, type Locator } from "@playwright/test"
import type { ReportResponse } from "../../types/reports"

const longName = "Projeto-com-nome-longo-para-validar-a-quebra-de-linha-sem-rolagem-horizontal"
const demoReport: ReportResponse = {
  access: { pro: true, preview: false },
  meta: { type: "clients", title: "Carteira de clientes", audience: "internal", period: { from: "2026-12-01", to: "2026-12-31" }, comparisonPeriod: { from: "2026-11-01", to: "2026-11-30" }, generatedAt: "2026-12-06T12:00:00Z", generatedBy: "Conta teste", filters: [] },
  summary: [{ label: "Clientes ativos", value: 1, previousValue: 0, change: null }],
  columns: [{ key: "client", label: "Cliente", type: "text" }, { key: "tasks", label: "Tarefas", type: "number" }],
  rows: [{ client: longName, tasks: 2 }],
}
const freeReport: ReportResponse = {
  ...demoReport,
  access: { pro: false, preview: true },
  meta: { ...demoReport.meta, comparisonPeriod: null },
  summary: [{ label: "Clientes ativos", value: 1 }],
}
const financeNotice = "Os dados financeiros ainda não estão disponíveis neste ambiente."

async function expectSameRow(controls: Locator) {
  const boxes = await controls.evaluateAll((nodes) => nodes.map((node) => {
    const { top, left, right, height, width } = node.getBoundingClientRect()
    return { top, left, right, height, width }
  }))
  expect(boxes.length).toBeGreaterThan(1)
  for (const [index, box] of boxes.entries()) {
    expect(box.top).toBeCloseTo(boxes[0].top)
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(box.width).toBeGreaterThanOrEqual(44)
    if (index > 0) expect(box.left).toBeGreaterThanOrEqual(boxes[index - 1].right)
  }
}

test("ações compactas cabem lado a lado do menor celular até 430 px", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Cenário de dispositivo móvel")
  await page.goto("/")
  const styles = await page.locator('style, link[rel="stylesheet"]').evaluateAll((nodes) => nodes.map((node) => node.outerHTML).join(""))
  await page.route("**/__test-compact-pages", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles}</head>
    <body><div class="vq-mobile-app">
      <main class="vq-page vq-trash-page">
        <div class="vq-finance-toolbar flex flex-wrap gap-2"><div class="vq-finance-month flex items-center gap-1">
          <button class="vq-btn-secondary" aria-label="Mês anterior">‹</button><input aria-label="Mês" type="month" value="2026-12" class="w-full"><button class="vq-btn-secondary" aria-label="Próximo mês">›</button>
        </div><div class="vq-finance-shortcuts contents">
          <button class="vq-btn-secondary" aria-label="Planejamento"><svg aria-hidden="true" width="17" height="17"></svg><span class="hidden md:inline">Planejamento</span></button>
          <button class="vq-btn-secondary">Despesa</button><button class="vq-btn-primary">Recebimento</button>
        </div></div>
        <section class="vq-report-config vq-mobile-compact-card vq-surface mt-6 p-5">
          <button class="vq-btn-secondary mt-3 w-full">Filtros</button><div class="vq-report-generate flex flex-col"><button class="vq-btn-primary">Gerar relatório</button></div>
        </section>
        <section id="report-pro" class="vq-report-compact vq-surface mt-6 overflow-hidden" aria-label="Prévia do relatório">
          <div class="vq-report-mobile-preview">
            <header class="vq-report-mobile-head"><h2>Carteira de clientes</h2><div class="vq-report-exports"><a href="#csv" class="vq-btn-secondary">CSV</a><a href="#pdf" class="vq-btn-primary">PDF</a></div><p>01/12/2026 a 31/12/2026 · Uso interno</p></header>
            <div class="vq-report-records"><h3>Registros (1)</h3>
              <details class="vq-report-record vq-compact-disclosure"><summary><span>${longName}</span></summary><dl><div class="vq-mobile-summary-row"><dt>Cliente</dt><dd>${longName}</dd></div><div class="vq-mobile-summary-row"><dt>Tarefas</dt><dd>2</dd></div></dl></details>
            </div>
            <details class="vq-report-mobile-summary vq-compact-disclosure"><summary>Ver resumo e comparação</summary><dl><div class="vq-mobile-summary-row"><dt>Clientes ativos<small>Anterior: 0</small></dt><dd>1</dd></div></dl></details>
          </div>
          <div class="vq-report-desktop-preview"><p>Anterior: 0</p><table><tbody><tr><td>Cliente</td></tr></tbody></table></div>
        </section>
        <section id="report-free" class="vq-report-compact vq-surface">
          <div class="vq-report-mobile-preview"><details class="vq-report-mobile-summary vq-compact-disclosure"><summary>Ver resumo</summary><p>1 cliente ativo</p></details><div class="vq-report-mobile-plan"><p>Prévia gratuita.</p><a href="/pricing">Conhecer o Pro</a></div></div>
        </section>
        <section id="report-empty" class="vq-report-compact vq-surface">
          <div class="vq-report-mobile-preview"><p class="vq-report-mobile-notice">${financeNotice}</p><p class="vq-report-mobile-empty">Nenhum dado no período. Tente ajustar o período ou os filtros.</p></div>
        </section>
        <header class="vq-trash-mobile-heading md:hidden"><h1>Lixeira</h1><p>Itens excluídos ficam aqui por 30 dias.</p><p class="vq-trash-counts"><span>123 itens</span><span>12 expiram em até 7 dias</span></p></header>
        <section class="vq-trash-mobile-toolbar md:hidden">
          <div class="vq-trash-search relative min-w-0"><input class="w-full rounded-xl border" placeholder="Buscar na lixeira"></div>
          <button class="vq-trash-icon vq-btn-secondary" data-active="true" aria-label="Filtros ativos"></button>
          <button class="vq-trash-icon vq-btn-secondary" aria-label="Selecionar itens"></button>
        </section>
        <section class="vq-trash-list"><article class="vq-trash-compact vq-mobile-compact-card vq-surface p-4">
          <div class="vq-trash-mobile-row md:hidden">
            <div class="vq-trash-row-copy"><h2>${longName}</h2><p class="vq-trash-row-meta">Projeto · ${longName}</p>
              <p class="vq-trash-row-deadline" data-urgency="critical"><span>Até 31 de dez.</span><span>2 dias restantes</span></p>
            </div>
            <button class="vq-trash-icon vq-trash-restore vq-btn-ghost" aria-label="Restaurar"></button>
            <button class="vq-trash-icon vq-btn-ghost" aria-label="Mais ações"></button>
          </div>
          <div class="vq-trash-fixture-desktop hidden gap-3 md:flex"><button class="vq-btn-primary">Restaurar</button><button class="vq-btn-danger">Excluir</button></div>
        </article></section>
        <div class="vq-mobile-trash-selection flex flex-col gap-3 p-3"><p>100 selecionados</p><button class="vq-btn-secondary">Restaurar</button><button class="vq-btn-danger">Excluir</button></div>
      </main></div></body></html>`,
  }))
  await page.goto("/__test-compact-pages")

  for (const dark of [false, true]) {
    await page.evaluate((enabled) => document.documentElement.classList.toggle("dark", enabled), dark)
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 800 })
      for (const group of [".vq-finance-shortcuts button", ".vq-report-config button", "#report-pro .vq-report-exports a", ".vq-trash-mobile-toolbar :is(input, button)", ".vq-trash-mobile-row button", ".vq-mobile-trash-selection button"]) {
        await expectSameRow(page.locator(group))
      }
      expect((await page.locator("#report-pro .vq-report-mobile-head").boundingBox())?.height, `Cabeçalho do relatório em ${width}px`).toBeLessThanOrEqual(84)
      expect((await page.locator("#report-pro .vq-report-record summary").boundingBox())?.height, `Registro em ${width}px`).toBeLessThanOrEqual(48)
      expect((await page.locator(".vq-trash-mobile-heading").boundingBox())?.height, `Cabeçalho em ${width}px`).toBeLessThanOrEqual(80)
      expect((await page.locator(".vq-trash-compact").boundingBox())?.height, `Item em ${width}px`).toBeLessThanOrEqual(100)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
    }
  }
  const pro = page.locator("#report-pro")
  const free = page.locator("#report-free")
  const empty = page.locator("#report-empty")
  const record = pro.locator(".vq-report-record")
  const summary = pro.locator(".vq-report-mobile-summary")
  await expect(record.locator("dd").first()).toBeHidden()
  await expect(summary.locator("dl")).toBeHidden()
  expect((await record.boundingBox())!.y).toBeLessThan((await summary.boundingBox())!.y)
  await expect(pro.getByRole("link", { name: "CSV" })).toHaveAttribute("href", "#csv")
  await expect(pro.getByRole("link", { name: "PDF" })).toHaveAttribute("href", "#pdf")
  await record.locator("summary").click()
  await expect(record.locator("dd")).toHaveText([longName, "2"])
  await pro.getByText("Ver resumo e comparação").click()
  await expect(summary.getByText("Anterior: 0")).toBeVisible()
  await expect(free.getByText("Ver resumo", { exact: true })).toBeVisible()
  await expect(free.getByRole("link", { name: "Conhecer o Pro" })).toBeVisible()
  await expect(free.getByRole("link", { name: "PDF" })).toHaveCount(0)
  await expect(empty.locator(".vq-report-mobile-preview").getByText(financeNotice)).toBeVisible()
  await expect(empty.getByText("Nenhum dado no período.", { exact: false })).toBeVisible()
  await expect(empty.getByText("Ver resumo", { exact: true })).toHaveCount(0)
  for (const width of [768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(page.locator(".vq-finance-shortcuts")).toHaveCSS("display", "contents")
    await expect(record).toBeHidden()
    await expect(pro.getByRole("table")).toBeVisible()
    await expect(pro.getByText("Anterior: 0").filter({ visible: true })).toBeVisible()
    await expect(page.locator(".vq-trash-mobile-toolbar")).toBeHidden()
    await expect(page.locator(".vq-trash-mobile-row")).toBeHidden()
    await expect(page.locator(".vq-trash-fixture-desktop")).toBeVisible()
  }
})

test("Relatórios, Lixeira e Financeiro preservam as ações no mobile", async ({ page, isMobile }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!isMobile || !email || !password, "Requer conta de homologação")
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto("/reports")
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page).not.toHaveURL(/\/auth\/login/)

  let pro = true
  await page.route("**/api/reports?**", (route) => route.fulfill({ json: pro ? demoReport : freeReport }))
  await page.goto("/reports")
  await page.getByRole("button", { name: "Filtros", exact: true }).click()
  const filters = page.getByRole("dialog", { name: "Filtros" })
  await filters.getByLabel("Período").selectOption("previous-month")
  await filters.getByRole("button", { name: "Ver resultados" }).click()
  await page.getByRole("button", { name: "Gerar relatório" }).click()
  const preview = page.getByRole("region", { name: "Prévia do relatório" })
  await expect(preview.getByRole("heading", { name: "Registros (1)" })).toBeVisible()
  await expect(preview.getByText("Anterior: 0").filter({ visible: true })).toHaveCount(0)
  await preview.getByText("Ver resumo e comparação").click()
  await expect(preview.getByText("Anterior: 0").filter({ visible: true })).toBeVisible()
  await expect(preview.getByRole("link", { name: "PDF" })).toHaveAttribute("href", /format=pdf&preset=previous-month/)
  await expect(preview.getByRole("link", { name: "CSV" })).toHaveAttribute("href", /format=csv/)
  await preview.locator("summary").filter({ hasText: longName }).click()
  await expect(preview.locator(".vq-report-record dd").filter({ hasText: /^2$/ })).toBeVisible()
  pro = false
  await page.getByRole("button", { name: "Gerar relatório" }).click()
  await expect(preview.getByRole("link", { name: "Conhecer o Pro" })).toBeVisible()
  await expect(preview.getByRole("link", { name: "PDF" })).toHaveCount(0)

  const item = { id: "item-demo", type: "project", name: longName, parentName: "Cliente de teste", deletedAt: "2026-12-01T12:00:00Z", expiresAt: "2026-12-31T12:00:00Z", daysRemaining: 2, restoreImpact: [{ id: "parent-demo", type: "client", name: "Cliente de teste" }], deleteImpact: { projects: 1, tasks: 1 } }
  let restored = false
  await page.route("**/api/trash?**", (route) => route.fulfill({ json: { items: restored ? [] : [item], counts: { total: Number(!restored), clients: 0, projects: Number(!restored), tasks: 0, expiringSoon: Number(!restored) }, hasMore: false, retentionDays: 30 } }))
  await page.route("**/api/trash/actions", (route) => {
    expect(route.request().postDataJSON()).toEqual({ action: "restore", items: [{ id: item.id, type: item.type }] })
    restored = true
    return route.fulfill({ json: { restoredToArchive: false } })
  })
  await page.goto("/trash")
  const toolbar = page.locator(".vq-trash-mobile-toolbar")
  await expect(page.locator(".vq-trash-counts")).toHaveText(/1 item.*1 expira/)
  await expectSameRow(toolbar.locator("input, button"))
  const search = toolbar.getByRole("textbox", { name: "Buscar na lixeira" })
  const searched = page.waitForRequest((request) => new URL(request.url()).searchParams.get("q") === "Projeto")
  await search.fill("Projeto")
  await searched
  await toolbar.getByRole("button", { name: "Filtros", exact: true }).click()
  const sort = page.getByRole("dialog", { name: "Filtros da lixeira" })
  const filtered = page.waitForRequest((request) => new URL(request.url()).searchParams.get("entity") === "project")
  await sort.getByLabel("Tipo de item").selectOption("project")
  await filtered
  const sorted = page.waitForRequest((request) => new URL(request.url()).searchParams.get("sort") === "name-asc")
  await sort.getByLabel("Ordem dos itens").selectOption("name-asc")
  await sorted
  await sort.getByRole("button", { name: "Concluir" }).click()
  await expect(toolbar.getByRole("button", { name: "Filtros ativos" })).toBeVisible()
  await toolbar.getByRole("button", { name: "Filtros ativos" }).click()
  await sort.getByRole("button", { name: "Limpar busca e filtros" }).click()
  await expect(sort.getByLabel("Tipo de item")).toHaveValue("all")
  await sort.getByRole("button", { name: "Concluir" }).click()
  await expect(search).toHaveValue("")
  const card = page.locator(".vq-trash-list article").first()
  await toolbar.getByRole("button", { name: "Selecionar itens" }).click()
  await expect(card.getByRole("button", { name: "Restaurar", exact: true })).toBeHidden()
  await card.getByRole("button", { name: "Selecionar item" }).click()
  const selection = page.locator(".vq-mobile-trash-selection")
  await expect(selection).toContainText("1 selecionado")
  await expect(selection.getByRole("button", { name: "Restaurar selecionados" })).toBeEnabled()
  await toolbar.getByRole("button", { name: "Sair da seleção" }).click()
  await expect(selection).toBeHidden()
  await card.getByRole("button", { name: "Mais ações" }).click()
  const itemDetails = page.getByRole("dialog", { name: "Detalhes do item" })
  await expect(itemDetails.getByRole("heading", { name: longName })).toBeVisible()
  await expect(itemDetails).toContainText("A restauração também recupera: Cliente de teste.")
  await itemDetails.getByRole("button", { name: "Excluir definitivamente" }).click()
  await expect(itemDetails).toBeHidden()
  const deleteDialog = page.getByRole("dialog", { name: "Excluir definitivamente?" })
  await expect(deleteDialog.getByRole("button", { name: "Excluir definitivamente", exact: true })).toBeDisabled()
  await deleteDialog.getByRole("button", { name: "Cancelar", exact: true }).click()
  await card.getByRole("button", { name: "Restaurar", exact: true }).click()
  const restoreDialog = page.getByRole("dialog", { name: "Restaurar a hierarquia?" })
  await expect(restoreDialog).toContainText("Cliente de teste")
  await restoreDialog.getByRole("button", { name: "Restaurar", exact: true }).click()
  await expect(page.getByText("Item restaurado.")).toBeVisible()

  await page.route("**/api/finance/overview?**", (route) => route.fulfill({ json: {
    access: { pro: true, preview: false },
    period: { key: new URL(route.request().url()).searchParams.get("month") },
    settings: { monthlyRevenueGoalCents: 0, taxReservePercent: 0 },
    kpis: { realizedBalanceCents: 0, forecastBalanceCents: 0, overdueCents: 0, overdueExpenseCents: 0, taxReserveCents: 0, goalProgress: null, receivedCents: 0, paidExpensesCents: 0 },
    today: { collections: 0, upcomingReceipts: 0, dueExpenses: 0, deferredActions: 0 },
    cashFlow: [], collectionQueue: [], projectProfit: [], ledger: [], diagnostics: { projectsWithoutPlan: [] },
  } }))
  await page.goto("/finance")
  await expect(page.getByRole("heading", { name: "Financeiro", exact: true })).toBeVisible()
  await expectSameRow(page.locator(".vq-finance-shortcuts button"))
  const month = page.getByLabel("Mês", { exact: true })
  const originalMonth = await month.inputValue()
  await page.getByRole("button", { name: "Mês anterior", exact: true }).click()
  await expect(month).not.toHaveValue(originalMonth)
  for (const [trigger, heading] of [["Planejamento", "Planejamento financeiro"], ["Despesa", "Registrar despesa"], ["Recebimento", "Criar recebimento"]]) {
    await page.getByRole("button", { name: trigger, exact: true }).click()
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible()
    await page.locator(".vq-mobile-finance-dialog").getByRole("button", { name: "Cancelar", exact: true }).click()
  }
})
