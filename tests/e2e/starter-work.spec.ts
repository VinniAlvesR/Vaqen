import { expect, test } from "@playwright/test"

const email = process.env.E2E_STARTER_EMAIL
const password = process.env.E2E_STARTER_PASSWORD
const projectId = "st_0123456789abcdef0123456789abcdef"

test("revisa o modelo sem cota comercial e sugere as tarefas em Hoje", async ({ page }) => {
  test.skip(!email || !password, "Defina E2E_STARTER_EMAIL e E2E_STARTER_PASSWORD para uma conta de teste autenticada.")
  let draft: { name: string; tasks: string[] } | undefined
  let planWrites = 0

  await page.route("**/api/workspace/starter", async (route) => {
    if (route.request().method() === "POST") {
      draft = route.request().postDataJSON()
      await route.fulfill({ json: { projectId, taskIds: ["starter-1", "starter-2"] } })
      return
    }
    await route.fulfill({ json: {
      eligible: !draft, browserKey: "starter-e2e", capacity: { project: 1, task: 2 },
    } })
  })
  await page.route(/\/api\/today(?:\?|$)/, async (route) => {
    const fromStarter = new URL(route.request().url()).searchParams.get("starterProject") === projectId
    const suggestions = fromStarter ? (draft?.tasks ?? []).map((title, index) => ({
      id: `starter-${index + 1}`, title, projectName: draft?.name, fromStarter: true,
    })) : []
    await route.fulfill({ json: {
      user: { name: "Conta Teste", dateKey: "2026-12-03", timezone: "America/Sao_Paulo" },
      plan: null, suggestions, attention: [], agenda: [], streak: 0,
      pro: { access: false, recommendedTaskId: null, recommendationReason: null },
    } })
  })
  await page.route("**/api/today/plan", async (route) => {
    if (route.request().method() !== "GET") planWrites++
    await route.fulfill({ json: {} })
  })

  await page.goto("/auth/login")
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page).toHaveURL(/\/today(?:$|\?)/)
  await page.getByRole("button", { name: "Começar com um modelo" }).click()
  await page.getByRole("button", { name: /Entrega para cliente/ }).click()
  const dialog = page.getByRole("dialog", { name: "Revise seu projeto" })
  await expect(dialog.getByRole("button", { name: "Criar projeto e tarefas" })).toBeEnabled()
  await dialog.getByLabel("Nome do projeto").fill("Site de teste")
  await dialog.getByLabel("Tarefa 1", { exact: true }).fill("Confirmar briefing")
  await dialog.getByRole("button", { name: "Remover tarefa 3" }).click()
  await dialog.getByRole("button", { name: "Criar projeto e tarefas" }).click()
  await page.getByRole("link", { name: "Planejar meu dia" }).click()
  await expect(page.getByText("Confirmar briefing")).toBeVisible()
  await expect(page.getByText("2 de 3 selecionadas")).toBeVisible()
  expect(draft).toMatchObject({ name: "Site de teste", tasks: ["Confirmar briefing", "Preparar a entrega"] })
  expect(planWrites).toBe(0)
})
