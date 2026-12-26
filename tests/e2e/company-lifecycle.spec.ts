import { test, expect } from "@playwright/test"

test("projeto sem cliente, conclusão, reabertura e lixeira contextual", async ({ page, isMobile, baseURL }) => {
  const email = process.env.E2E_LIFECYCLE_EMAIL
  const password = process.env.E2E_LIFECYCLE_PASSWORD
  const slug = process.env.E2E_LIFECYCLE_SLUG
  test.skip(!email || !password || !slug || baseURL !== "http://127.0.0.1:4334" || process.env.E2E_COMPANIES_LAB !== "true", "Requer o laboratório local ativo.")
  test.setTimeout(240000)
  await page.addInitScript((theme) => localStorage.setItem("vaqen:theme", theme), isMobile ? "dark" : "light")
  const login = await page.request.post("/api/auth/sign-in/email", {
    headers: { origin: new URL(baseURL!).origin }, data: { email, password }, timeout: 60000,
  })
  expect(login.status()).toBe(200)
  const noOverflow = async () => {
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  }
  await page.goto(isMobile ? "/work?list=projects" : "/work", { timeout: 90000 })
  const project = page.getByRole("button", { name: /Identidade sem vínculo/ }).first()
  await expect(project).toBeVisible({ timeout: 45000 })
  await noOverflow()
  await project.click()
  await expect(page.getByRole("heading", { name: "Identidade sem vínculo" })).toBeVisible({ timeout: 30000 })

  const company = "/companies/" + slug
  await page.goto(company + "/projects", { timeout: 90000 })
  const link = page.getByRole("link", { name: /Entrega empresarial/ }).first()
  await expect(link).toBeVisible({ timeout: 30000 })
  await noOverflow()
  await link.click()
  const complete = page.getByRole("button", { name: "Concluir projeto", exact: true })
  await expect(complete).toBeVisible({ timeout: 30000 })
  await complete.click()
  const dialog = page.getByRole("dialog", { name: "Concluir projeto?" })
  await expect(dialog).toContainText("1 tarefa")
  await dialog.getByRole("button", { name: "Concluir projeto" }).click()
  await page.getByRole("button", { name: "Reabrir projeto" }).click()
  await expect(complete).toBeVisible()
  await page.getByRole("navigation", { name: "Áreas do projeto" }).getByText("Tarefas", { exact: true }).click()
  const check = page.getByRole("button", { name: "Concluir Revisar entrega" })
  await expect(check).toBeVisible()
  if (isMobile) {
    for (const width of [360, 390, 414, 430]) {
      await page.setViewportSize({ width, height: 800 })
      await noOverflow()
    }
  }
  await check.click()
  await page.getByRole("button", { name: "Reabrir Revisar entrega" }).click()
  await expect(check).toBeVisible()
  const row = page.locator("li.vq-company-row").filter({ hasText: "Revisar entrega" }).first()
  if (isMobile) {
    await row.getByRole("button", { name: "Ações de Revisar entrega" }).click()
    await page.goBack()
    await expect(page.locator("dialog[open]")).toHaveCount(0)
    await row.getByRole("button", { name: "Ações de Revisar entrega" }).click()
  } else await row.locator("summary").click()
  await page.getByRole("button", { name: "Mover para a lixeira", exact: true }).click()
  await page.getByRole("dialog", { name: "Mover para a lixeira da empresa?" }).getByText("Mover para a lixeira", { exact: true }).click()
  await expect(page.getByRole("button", { name: "Desfazer" })).toBeVisible()
  await expect(check).toHaveCount(0)
  await page.goto(company + "/trash")
  await expect(page.getByText("Estúdio de teste", { exact: true }).first()).toBeVisible()
  const card = page.locator("article.vq-trash-compact").first()
  await expect(card).toBeVisible({ timeout: 25000 })
  await noOverflow()
  await card.getByRole("button", { name: /Restaurar/ }).first().click()
  await expect(card).toHaveCount(0, { timeout: 30000 })
  await page.goto(company + "/queue?bucket=undated")
  await expect(check).toBeVisible({ timeout: 25000 })
  await page.goto(company + "/settings")
  await page.getByRole("button", { name: "Excluir empresa" }).click()
  const close = page.getByRole("dialog", { name: "Excluir esta empresa?" })
  await close.getByRole("textbox").fill("Estúdio de teste")
  await close.getByRole("button", { name: "Excluir empresa" }).click()
  await expect(page.getByRole("heading", { name: "Empresas excluídas" })).toBeVisible({ timeout: 30000 })
  await noOverflow()
  await page.getByRole("button", { name: "Restaurar", exact: true }).click()
  await page.getByRole("dialog", { name: "Restaurar empresa?" }).getByRole("button", { name: "Restaurar", exact: true }).click()
  await expect(page.getByText(/Empresa restaurada\./).first()).toBeVisible({ timeout: 25000 })
  await page.goto(company + "/projects")
  await expect(link).toBeVisible()
})
