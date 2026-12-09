import { expect, test, type Page } from "@playwright/test"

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
