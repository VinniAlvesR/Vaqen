import { expect, test } from "@playwright/test"

test("Empresas fica disponível apenas no laboratório habilitado", async ({ page, baseURL }) => {
  test.skip(baseURL !== "http://127.0.0.1:4334", "Exclusivo para o PostgreSQL de demonstração")
  test.setTimeout(240_000)
  page.setDefaultTimeout(90_000)
  const enabled = process.env.E2E_COMPANIES_LAB === "true"
  const config = await page.request.get("/api/config", { timeout: 90_000 })
  expect(await config.json()).toMatchObject({
    billingEnabled: false, googleAuthEnabled: false, emailDeliveryEnabled: false, pushNotificationsEnabled: false,
  })
  const api = "/api/companies/received"
  expect((await page.request.get(api, { timeout: 90_000 })).status()).toBe(401)
  const login = await page.request.post("/api/auth/sign-in/email", {
    headers: { origin: baseURL! }, timeout: 90_000, maxRedirects: 0,
    data: { email: "ana@example.test", password: "Vaqen-local-2026!" },
  })
  expect(login.status()).toBe(200)
  const calls: string[] = []
  page.on("request", request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith("/api/companies")) calls.push(path)
  })
  await page.goto("/companies/estudio-lab/clients")
  const response = await page.request.get(api)
  if (enabled) {
    expect(response.status()).toBe(200)
    await expect(page.getByText("Café do Lago", { exact: true }).first()).toBeVisible({ timeout: 60_000 })
    return
  }
  expect(response.status()).toBe(403)
  expect(await response.json()).toMatchObject({ error: { code: "COMPANIES_DISABLED" } })
  await expect(page.getByRole("heading", { name: "Estamos aprimorando esta experiência." })).toBeVisible()
  await page.goto("/companies?inviteCompany=estudio-lab#token=demo")
  await expect(page).toHaveURL(/\/companies#pausa$/)
  await page.getByRole("link", { name: "Ir para meu espaço pessoal" }).click()
  await page.waitForURL("**/today")
  await expect(page.locator('a[href^="/companies"]')).toHaveCount(0)
  expect(calls).toEqual([])
})
