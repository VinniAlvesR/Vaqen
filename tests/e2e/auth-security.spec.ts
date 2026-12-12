import { expect, test } from "@playwright/test"

test("cookie de sessão forjado não autoriza APIs", async ({ request }) => {
  const response = await request.get("/api/clients", {
    headers: { cookie: "better-auth.session_token=forged-session-token" },
  })
  expect(response.status()).toBe(401)
})

test("logout revoga a sessão persistida", async ({ playwright }) => {
  const email = process.env.E2E_TEST_EMAIL
  const password = process.env.E2E_TEST_PASSWORD
  test.skip(!email || !password, "Credenciais da conta de staging não configuradas")

  const context = await playwright.request.newContext({
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000",
    extraHTTPHeaders: { origin: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000" },
  })
  try {
    const login = await context.post("/api/auth/sign-in/email", {
      maxRedirects: 0,
      data: { email, password },
    })
    expect(login.ok()).toBe(true)
    expect((await context.get("/api/clients")).status()).toBe(200)

    const logout = await context.post("/api/auth/sign-out", { data: {}, maxRedirects: 0 })
    expect(logout.ok()).toBe(true)
    expect((await context.get("/api/clients")).status()).toBe(401)
  } finally {
    await context.dispose()
  }
})

test("gerenciamento de dispositivos não expõe credenciais e encerra a outra sessão", async ({ playwright }) => {
  const email = process.env.E2E_TEST_EMAIL
  const password = process.env.E2E_TEST_PASSWORD
  test.skip(!email || !password, "Credenciais da conta de homologação não configuradas")

  const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000"
  const options = { baseURL, extraHTTPHeaders: { origin: baseURL } }
  const primary = await playwright.request.newContext(options)
  const secondary = await playwright.request.newContext(options)
  try {
    const credentials = { data: { email, password }, maxRedirects: 0 }
    expect((await primary.post("/api/auth/sign-in/email", credentials)).ok()).toBe(true)
    expect((await secondary.post("/api/auth/sign-in/email", credentials)).ok()).toBe(true)

    const devices = await secondary.get("/api/account/sessions")
    expect(devices.ok()).toBe(true)
    expect(devices.headers()["cache-control"]).toContain("no-store")
    const { sessions } = await devices.json()
    expect(sessions.every((session: Record<string, unknown>) =>
      Object.keys(session).sort().join(",") === "createdAt,current,id,userAgent",
    )).toBe(true)
    const target = sessions.find((session: { current: boolean }) => session.current)
    expect(typeof target?.id).toBe("string")
    expect((await primary.delete("/api/account/sessions", { params: { id: target.id }, maxRedirects: 0 })).ok()).toBe(true)
    expect((await secondary.get("/api/account/sessions")).status()).toBe(401)
    expect((await primary.get("/api/account/sessions")).status()).toBe(200)
  } finally {
    await Promise.allSettled([primary, secondary].map(async (context) => {
      try { await context.post("/api/auth/sign-out", { data: {}, maxRedirects: 0 }) }
      finally { await context.dispose() }
    }))
  }
})

test("pagina interna sem sessao redireciona para login", async ({ page }) => {
  await page.goto("/dashboard")
  await expect(page).toHaveURL(/\/auth\/login/)
})

test("API privada sem sessao retorna 401", async ({ request }) => {
  const routes = ["/api/clients", "/api/projects", "/api/tasks", "/api/today", "/api/trash", "/api/billing/status", "/api/companies", "/api/companies/received", "/api/account/export"]
  for (const route of routes) {
    const response = await request.get(route)
    expect(response.status(), route).toBe(401)
  }
})

test("respostas de segurança de APIs não entram em cache compartilhado", async ({ request }) => {
  for (const route of ["/api/notifications", "/api/account/profile"]) {
    const response = await request.get(route, { maxRedirects: 0 })
    expect(response.status(), route).toBe(401)
    expect(response.headers()["cache-control"], route).toContain("no-store")
  }
})

test("write API com origem invalida retorna 403", async ({ playwright }) => {
  const context = await playwright.request.newContext({
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000",
    extraHTTPHeaders: { origin: "https://evil.example" },
  })
  try {
    const response = await context.post("/api/clients", { data: { name: "Cliente fictício", email: "" }, maxRedirects: 0 })
    expect(response.status()).toBe(403)
  } finally {
    await context.dispose()
  }
})
