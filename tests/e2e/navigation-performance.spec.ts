import { expect, test, type Page } from "@playwright/test"

const email = process.env.E2E_PERFORMANCE_EMAIL
const password = process.env.E2E_PERFORMANCE_PASSWORD
const expectedStage = process.env.SECURITY_STAGING_HOST?.toLowerCase()
const samples = Number(process.env.E2E_PERFORMANCE_SAMPLES ?? 5)

async function signIn(page: Page, baseURL?: string) {
  test.skip(!email || !password || !baseURL, "Use uma conta exclusiva de teste e um ambiente autorizado.")
  const origin = new URL(baseURL!).origin
  const host = new URL(origin).hostname.toLowerCase()
  if (!["localhost", "127.0.0.1"].includes(host) && (host !== expectedStage || ["vaqen.work", "www.vaqen.work"].includes(host))) {
    throw new Error("Use somente localhost ou o host de homologação configurado.")
  }
  const response = await page.request.post("/api/auth/sign-in/email", { headers: { origin }, data: { email, password } })
  expect(response.ok()).toBe(true)
}

test("não antecipa consultas privadas auxiliares", async ({ page, baseURL, isMobile }) => {
  await signIn(page, baseURL)
  const requests: string[] = []
  page.on("request", (request) => { if (request.method() === "GET") requests.push(new URL(request.url()).pathname) })
  await page.goto("/dashboard")
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible()
  await expect(page.locator("[data-vq-route-ready]")).toBeVisible()
  expect(requests).not.toContain("/api/dashboard")
  await page.goto("/settings?tab=general")
  await expect(page.getByLabel("Início da semana", { exact: true })).toBeVisible()
  expect(requests).not.toContain("/api/billing/status")
  await page.goto("/reports")
  await expect(page.getByRole("heading", { name: "Relatórios", exact: true })).toBeVisible()
  expect(requests).not.toContain("/api/clients")
  expect(requests).not.toContain("/api/projects")
  const loaded = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/clients")
  if (isMobile) await page.getByRole("button", { name: "Filtros", exact: true }).click()
  else await page.getByLabel("Cliente", { exact: true }).focus()
  expect((await loaded).ok()).toBe(true)
  await page.goto("/finance")
  await expect(page.getByRole("heading", { name: "Financeiro", exact: true })).toBeVisible()
  expect(requests).not.toContain("/api/projects")
  const expense = page.getByRole("button", { name: isMobile ? "Despesa" : "Registrar despesa", exact: true })
  if (await expense.isVisible()) {
    const projects = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/projects")
    await expense.click()
    expect((await projects).ok()).toBe(true)
  }
})

test("mede navegação aquecida no browser", async ({ page, baseURL }, info) => {
  await signIn(page, baseURL)
  test.setTimeout(180_000)
  const routes = ["/work", "/dashboard", "/finance", "/today"]
  await page.goto("/today")
  const data: Record<string, { feedbackMs: number[]; readyMs: number[] }> = Object.fromEntries(routes.map((path) => [path, { feedbackMs: [], readyMs: [] }]))
  for (let i = 0; i <= Math.max(3, Math.min(samples || 5, 20)); i++) {
    for (const path of routes) {
      const link = page.locator(`a[href="${path}"]:visible`).filter({ hasText: /Hoje|Trabalho|Dashboard|Financeiro/ }).first()
      await link.evaluate((anchor, targetPath) => {
        const metrics = { started: 0, feedback: 0, ready: 0 }
        Object.assign(window, { __vqNavMetrics: metrics })
        anchor.addEventListener("click", () => {
          metrics.started = performance.now()
          const observe = () => {
            const time = performance.now() - metrics.started
            if (!metrics.feedback && document.querySelector("[data-vq-navigation-pending], [data-vq-route-loading]")) metrics.feedback = time
            const ready = targetPath === "/work" ? document.querySelector(".vq-work[data-vq-route-ready]") : document.querySelector(`[data-vq-route-ready="${targetPath}"]`)
            if (location.pathname === targetPath && ready) {
              metrics.ready = time
              metrics.feedback ||= time
            } else if (time < 15_000) requestAnimationFrame(observe)
          }
          requestAnimationFrame(observe)
        }, { once: true, capture: true })
      }, path)
      await link.click()
      await expect(page).toHaveURL(new RegExp(`${path}$`))
      const result = await page.waitForFunction(() => {
        const metrics = (window as Window & { __vqNavMetrics?: { feedback: number; ready: number } }).__vqNavMetrics
        return metrics?.ready ? metrics : false
      }, undefined, { timeout: 15_000 })
      const metrics = await result.jsonValue()
      if (metrics && i > 0) { data[path].feedbackMs.push(metrics.feedback); data[path].readyMs.push(metrics.ready) }
    }
  }
  const p75 = (values: number[]) => Math.round([...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.75) - 1])
  const summary = Object.fromEntries(Object.entries(data).map(([path, values]) => [path, { feedbackP75: p75(values.feedbackMs), readyP75: p75(values.readyMs), ...values }]))
  await info.attach("navigation-timings", { body: JSON.stringify(summary, null, 2), contentType: "application/json" })
})
