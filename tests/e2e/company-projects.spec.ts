import { expect, test, type Page } from "@playwright/test"

test.skip(({ baseURL }) => baseURL !== "http://127.0.0.1:4334" || process.env.E2E_COMPANIES_LAB !== "true",
  "Os projetos empresariais só estão disponíveis no laboratório ativo.")

const configuredPath = process.env.E2E_COMPANY_RESTRICTED_PROJECT_PATH
const projectUrl = configuredPath && /^\/companies\/[a-zA-Z0-9_-]+\/projects\/[a-zA-Z0-9_-]+$/.test(configuredPath)
  ? configuredPath
  : undefined
const participantEmail = process.env.E2E_COMPANY_PARTICIPANT_EMAIL
const participantPassword = process.env.E2E_COMPANY_PARTICIPANT_PASSWORD
const viewerEmail = process.env.E2E_COMPANY_VIEWER_EMAIL
const viewerPassword = process.env.E2E_COMPANY_VIEWER_PASSWORD

async function login(page: Page, email: string, password: string) {
  await page.goto("/auth/login")
  await page.getByLabel("Email", { exact: true }).fill(email)
  await page.getByLabel("Senha", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page).toHaveURL(/\/today(?:$|\?)/)
}

test("empresa em consulta mostra upgrade apenas ao proprietário", async ({ page }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!email || !password, "Configure uma conta de homologação")
  let role = "MEMBER"
  const base = "/companies/empresa-pro-teste"
  await page.route(`**/api${base}/work`, (route) => route.fulfill({ json: {
    organization: { name: "Empresa em consulta" }, role, records: [], nextCursor: null,
    access: { mode: "read-only", reason: "owner_pro_required", canActivate: false },
  } }))
  await login(page, email!, password!)
  await page.goto(`${base}/work`)
  const notice = page.getByRole("complementary", { name: "Acesso da empresa" })
  await expect(notice).toContainText("A edição volta quando o proprietário reativar o Pro.")
  await expect(notice.getByRole("link", { name: "Conhecer o Pro" })).toHaveCount(0)
  await expect(page.getByRole("button", { name: /^(Novo|Criar projeto|Criar cliente)$/ })).toHaveCount(0)

  role = "OWNER"
  await page.reload()
  await expect(notice.getByRole("link", { name: "Conhecer o Pro" })).toHaveAttribute("href", "/pricing")
  await expect(page.getByRole("button", { name: /^(Novo|Criar projeto|Criar cliente)$/ })).toHaveCount(0)
})

test("participante abre projeto restrito e navega pelas abas", async ({ page, isMobile }) => {
  test.skip(!projectUrl || !participantEmail || !participantPassword, "Projeto e conta de homologação não configurados")
  await login(page, participantEmail!, participantPassword!)
  await page.goto(projectUrl!)
  const navigation = page.getByRole("navigation", { name: "Áreas do projeto" }).getByRole("link", { name: "Visão geral", exact: true })
  await expect(navigation).toBeVisible()
  await page.getByRole("link", { name: "Tarefas", exact: true }).click()
  await expect(page).toHaveURL(/tab=tasks/)
  await page.getByRole("link", { name: "Histórico", exact: true }).click()
  await expect(page).toHaveURL(/tab=history/)
  const companyNavigation = page.getByRole("navigation", { name: isMobile ? "Navegação principal" : "Navegação empresarial" })
  await companyNavigation.getByRole("link", { name: isMobile ? "Hoje" : "Minha fila", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Minha fila", exact: true })).toBeVisible()
  if (isMobile) await page.getByRole("button", { name: "Busca e filtros", exact: true }).click()
  await page.getByRole("link", { name: "Sem prazo", exact: true }).click()
  await expect(page).toHaveURL(/bucket=undated/)
  const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
  expect(hasHorizontalOverflow).toBe(false)
})

test("resumo empresarial é compacto no celular e mantém cartões no PC", async ({ page }) => {
  test.skip(!projectUrl || !participantEmail || !participantPassword, "Projeto e conta de homologação não configurados")
  const companyPath = projectUrl!.split("/projects/")[0]
  const companyName = "Empresa de teste"
  let withMilestones = false
  await page.route(`**/api${companyPath}/overview`, (route) => route.fulfill({ json: {
    organization: { name: companyName },
    activeProjects: withMilestones ? 2 : 0,
    overdue: withMilestones ? 12 : 0,
    unassigned: withMilestones ? 8 : 0,
    milestones: withMilestones ? [{
      id: "milestone-1", name: "Apresentação e validação com toda a equipe da empresa",
      dueDate: "2026-12-08T12:00:00.000Z",
      project: { id: projectUrl!.split("/").at(-1), name: "Projeto com um nome comprido para telas pequenas" },
    }] : [],
  } }))
  await login(page, participantEmail!, participantPassword!)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(`${companyPath}/overview`)
  const summary = page.getByRole("region", { name: "Resumo da empresa" })
  await expect(summary.locator("dd")).toHaveText(["0", "0", "0"])
  await expect(page.getByText("Nenhum marco pendente nos projetos que você pode consultar.")).toBeVisible()
  await expect(page.locator(".vq-company-milestone-summary")).toHaveCSS("box-shadow", "none")
  withMilestones = true
  await page.reload()
  await expect(summary.locator("dd")).toHaveText(["2", "12", "8"])
  const milestone = page.locator(".vq-company-milestone-row")
  await expect(milestone.getByRole("link")).toHaveAttribute("href", projectUrl!)
  await expect(milestone.locator("time")).toHaveAttribute("datetime", "2026-12-08")
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 800 })
    const milestoneBounds = await milestone.getByRole("link").boundingBox()
    expect(milestoneBounds?.height).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
  }
  for (const width of [768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(page.locator(".vq-mobile-summary")).toBeHidden()
    const desktopCards = page.locator('dl[aria-label="Resumo da empresa"].md\\:grid')
    await expect(desktopCards).toBeVisible()
    await expect(desktopCards.locator(".vq-surface")).toHaveCount(3)
  }
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(projectUrl!)
  await expect(page.getByRole("region", { name: "Progresso do projeto" }).locator("dd")).toHaveCount(4)
})

test("membro fora da equipe não abre um projeto restrito por link direto", async ({ page }) => {
  test.skip(!projectUrl || !viewerEmail || !viewerPassword, "Projeto e conta de homologação não configurados")
  await login(page, viewerEmail!, viewerPassword!)
  await page.goto(projectUrl!)
  await expect(page.getByRole("alert")).toContainText("Projeto não encontrado.")
  await expect(page.getByRole("navigation", { name: "Áreas do projeto" })).toHaveCount(0)
})

test("menu do cliente no celular independe dos projetos e respeita as permissões", async ({ page, isMobile, baseURL }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!isMobile || !email || !password || !baseURL, "Requer celular e conta de homologação")
  test.setTimeout(120000)
  const base = "/companies/empresa-layout-teste"
  const name = "Cliente com nome longo para testar a tela do celular"
  const client = { id: "cliente-teste", type: "CLIENT", name, version: 0, archivedAt: null }
  let canManage = true
  await page.route(`**/api${base}/clients?**`, route => route.fulfill({ json: {
    organization: { name: "Empresa de teste" }, role: canManage ? "OWNER" : "MEMBER",
    access: { mode: "active" }, records: [{ ...client, canManage }], nextCursor: null,
  } }))
  await page.route(`**/api${base}/work?**`, route => route.fulfill({ json: { records: [], nextCursor: null } }))
  await page.route(`**/api${base}/records/cliente-teste*`, route => route.fulfill({ json: {
    record: client, canEdit: false, canManage: false, children: [], nextCursor: null,
  } }))
  const auth = await page.request.post("/api/auth/sign-in/email", {
    headers: { origin: new URL(baseURL!).origin }, data: { email, password }, timeout: 60000,
  })
  expect(auth.status()).toBe(200)
  await page.goto(base + "/clients", { timeout: 90000 })
  const menu = page.getByRole("button", { name: "Ações de " + name })
  const expand = page.getByRole("button", { name, exact: true })
  const sheet = page.getByRole("dialog", { name })
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(menu).toBeVisible({ timeout: 30000 })
    const box = await menu.boundingBox()
    expect(box!.width).toBeGreaterThanOrEqual(44)
    expect(box!.height).toBeGreaterThanOrEqual(44)
    expect(box!.x + box!.width).toBeLessThanOrEqual(width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
  }
  await page.setViewportSize({ width: 360, height: 800 })
  await menu.tap()
  const archive = sheet.getByRole("button", { name: "Arquivar", exact: true })
  const trash = sheet.getByRole("button", { name: "Mover para a lixeira", exact: true })
  await expect(archive).toBeEnabled()
  await expect(trash).toBeEnabled()
  await expect(sheet.getByText("Ver cliente")).toHaveCount(0)
  await page.goBack()
  await expect(sheet).toBeHidden()
  await expect(expand).toHaveAttribute("aria-expanded", "false")
  await expand.tap()
  await expect(page.getByText("Nenhum projeto disponível.")).toBeVisible()
  await menu.tap()
  await expect(sheet).toBeVisible()
  await sheet.getByRole("button", { name: "Fechar" }).tap()
  await expect(sheet).toBeHidden()
  await expect(expand).toHaveAttribute("aria-expanded", "true")
  await page.setViewportSize({ width: 1280, height: 800 })
  const desktopRow = page.locator("li.vq-company-client-row")
  await expect(desktopRow.locator("details > summary").first()).toHaveText(name)
  await expect(desktopRow.getByText("Ver cliente e criar projeto")).toBeVisible()
  await expect(menu).toHaveCount(0)
  await page.setViewportSize({ width: 360, height: 800 })
  canManage = false
  await page.reload()
  await menu.tap()
  await expect(archive).toBeDisabled()
  await expect(trash).toBeDisabled()
  await expect(sheet.getByText(/não tem permissão/)).toBeVisible()
  await expect(sheet.getByText("Ver cliente")).toHaveCount(0)
  await sheet.getByRole("button", { name: "Fechar" }).tap()
  await expect(sheet).toBeHidden()
  await expand.tap()
  await page.getByRole("link", { name: "Ver cliente e criar projeto" }).tap()
  await expect(page).toHaveURL(/client=cliente-teste/, { timeout: 30000 })
  await expect(page.getByRole("heading", { name })).toBeVisible({ timeout: 30000 })
})

test("visão geral do projeto ocupa menos espaço no mobile", async ({ page, isMobile, baseURL }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!email || !password || !baseURL, "Configure uma conta de homologação")
  test.setTimeout(150000)

  const path = "/companies/empresa-layout-teste/projects/projeto-layout-teste"
  const name = "Projeto de implantação com um nome longo para telas pequenas"
  let completed = false
  await page.route(`**/api${path}?**`, (route) => route.fulfill({ json: {
    organization: { name: "Empresa de teste" },
    access: { mode: "active", reason: null, canActivate: false },
    role: "OWNER",
    canManage: true,
    project: { id: "projeto-layout-teste", type: "PROJECT", name, visibility: "RESTRICTED", version: 0, completedAt: completed ? "2026-12-01T12:00:00.000Z" : null },
    records: [], members: [], phases: [], events: [],
    milestones: [{ id: "marco-1", name: "Entrega e validação com toda a equipe do projeto", dueDate: "2026-12-20T12:00:00.000Z", completedAt: null }],
    summary: { total: completed ? 12 : 0, completed: completed ? 7 : 0, overdue: completed ? 3 : 0, unassigned: completed ? 2 : 0, byPhase: [] },
  } }))

  const auth = await page.request.post("/api/auth/sign-in/email", {
    headers: { origin: new URL(baseURL!).origin }, data: { email, password }, timeout: 60_000,
  })
  expect(auth.status()).toBe(200)
  await page.goto(`${path}?tab=overview`, { timeout: 90_000 })
  await expect(page.getByRole("heading", { name })).toBeVisible({ timeout: 30_000 })

  const tabs = page.getByRole("navigation", { name: "Áreas do projeto" })
  await expect(tabs.getByRole("link", { name: "Visão geral" })).toHaveAttribute("aria-current", "page")
  const summary = page.getByRole("region", { name: "Progresso do projeto" })
  const reuse = page.getByRole("button", { name: "Duplicar projeto", exact: true })
  const template = page.getByRole("button", { name: "Salvar como modelo", exact: true })

  if (!isMobile) {
    await expect(tabs).toHaveCSS("display", "flex")
    await expect(summary).toBeHidden()
    await expect(page.getByRole("heading", { name: "Progresso do projeto" })).toBeVisible()
    return
  }

  await expect(summary.locator("dd")).toHaveText(["0", "0", "0", "0"])
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 800 })
    const tabBounds = await tabs.getByRole("link").evaluateAll(links => links.map(link => {
      const { top, width, height } = link.getBoundingClientRect()
      return { top, width, height }
    }))
    expect(tabBounds).toHaveLength(4)
    expect(tabBounds.every(box => box.top === tabBounds[0].top && box.width >= 44 && box.height >= 44)).toBe(true)
    const metricRows = await summary.locator("dt").evaluateAll(labels => labels.map(label => label.parentElement!.getBoundingClientRect().top))
    expect(new Set(metricRows).size).toBe(2)
    const [copyBox, templateBox] = await Promise.all([reuse.boundingBox(), template.boundingBox()])
    expect(copyBox?.y).toBe(templateBox?.y)
    expect(copyBox?.height).toBeGreaterThanOrEqual(44)
    expect(templateBox?.height).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
  }
  await reuse.click()
  const dialog = page.getByRole("dialog", { name: "Reaproveitar trabalho" })
  await expect(dialog.getByRole("heading", { name: "Revisar cópia" })).toBeVisible()
  await dialog.getByRole("button", { name: "Fechar" }).click()
  await expect(page.getByRole("button", { name: "Concluir projeto" })).toBeVisible()
  completed = true
  await page.reload()
  await expect(summary.locator("dd")).toHaveText(["12", "7", "3", "2"])
  await expect(summary.getByText("3", { exact: true })).toHaveAttribute("data-tone", "danger")
  await expect(page.getByRole("button", { name: "Reabrir projeto" })).toBeVisible()
  await page.getByRole("button", { name: "Ações de " + name }).click()
  await expect(page.getByRole("dialog", { name }).getByRole("button", { name: "Arquivar", exact: true })).toBeVisible()
})
