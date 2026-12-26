import { expect, test } from "@playwright/test"

const taskId = "cm12345678901234567890"
const projectId = "st_0123456789abcdef0123456789abcdef"
const taskHref = `/work?entity=task&id=${taskId}`
const projectHref = `/work?entity=project&id=${projectId}`

test("links da Agenda de hoje abrem os detalhes em Trabalho", async ({ page, isMobile }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!email || !password, "Configure uma conta de homologação com E2E_SETTINGS_EMAIL e E2E_SETTINGS_PASSWORD")

  await page.route(/\/api\/today(?:\?|$)/, (route) => route.fulfill({ json: {
    user: { name: "Conta de teste", dateKey: "2026-12-08", timezone: "America/Sao_Paulo" },
    plan: null, suggestions: [], attention: [], streak: 0,
    agenda: [
      { id: taskId, type: "task", title: "Revisar a entrega", date: "2026-12-08T13:00:00Z", href: taskHref, context: "Novo site" },
      { id: projectId, type: "project", title: "Novo site", date: "2026-12-08T14:00:00Z", href: projectHref, context: null },
    ],
    pro: { access: false, recommendedTaskId: null, recommendationReason: null },
  } }))
  await page.route(/\/api\/workspace(?:\?|$)/, (route) => route.fulfill({ json: {
    access: { pro: false }, tree: [], tasks: [], pageInfo: { nextCursor: null, hasMore: false },
    counts: { activeClients: 0, activeProjects: 0, openTasks: 0, overdueTasks: 0 },
  } }))
  await page.route(`**/api/tasks/${taskId}`, (route) => route.fulfill({ json: { id: taskId, title: "Revisar a entrega" } }))
  await page.route(`**/api/projects/${projectId}`, (route) => route.fulfill({ json: { id: projectId, name: "Novo site" } }))

  await page.goto("/today")
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page).toHaveURL(/\/today$/)

  for (const [title, href] of [["Revisar a entrega", taskHref], ["Novo site", projectHref]]) {
    if (isMobile) await page.locator(".vq-today-agenda summary").filter({ hasText: /Agenda/ }).click()
    const link = page.locator(".vq-today-agenda").getByRole("link", { name: new RegExp(`^${title}`) })
    await expect(link).toHaveAttribute("href", href)
    await link.click()
    await expect(page).toHaveURL((url) => url.pathname + url.search === href)
    const details = page.getByRole("complementary", { name: "Detalhes do trabalho" })
    await expect(details.getByRole("heading", { name: title, exact: true })).toBeVisible()
    if (href === taskHref) await page.goto("/today")
  }
})
