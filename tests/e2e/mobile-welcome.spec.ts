import { expect, test, type Page } from "@playwright/test"

const tests = test.extend({ serviceWorkers: "block" })
const config = { emailDeliveryEnabled: true, billingEnabled: false, pushNotificationsEnabled: false, vapidPublicKey: null }

async function mockGuest(page: Page, googleAuthEnabled: boolean) {
  await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }))
  await page.route("**/api/config", (route) => route.fulfill({ json: { ...config, googleAuthEnabled } }))
}

tests("Home mobile abre o login por e-mail na mesma tela", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Cenário mobile")
  await mockGuest(page, true)
  await page.goto("/")
  const welcome = page.locator(".vq-mobile-welcome")
  const logo = welcome.getByRole("img", { name: "Vaqen" })
  await expect(logo).toHaveAttribute("src", /vaqen-wordmark-white/)
  await expect(logo).toHaveCSS("width", "152px")
  await expect(welcome.locator(".vq-mobile-welcome-brand")).toHaveText("")
  await expect(welcome.getByRole("heading", { name: "Seu trabalho, em ordem." })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Organize seu trabalho sem começar do zero." })).toBeHidden()
  await expect(page.getByRole("navigation", { name: "Navegação principal" })).toBeHidden()
  await expect(page.getByRole("navigation", { name: "Links do rodapé" })).toBeHidden()
  await expect(welcome.getByRole("button", { name: "Continuar com Google" })).toBeVisible()
  await expect(welcome.getByRole("link", { name: "Criar conta grátis" })).toHaveAttribute("href", "/auth/signup")
  await expect(welcome.getByRole("link", { name: "Privacidade" })).toHaveAttribute("href", "/privacy")
  await expect(welcome.getByRole("link", { name: "Termos de Uso" })).toHaveAttribute("href", "/terms")
  const art = welcome.locator(".vq-mobile-welcome-art")
  await expect(art).toHaveCSS("background-image", /vaqen-mobile-creative-desk\.webp/)
  const imageResponse = await page.request.get("/vaqen-mobile-creative-desk.webp")
  expect(imageResponse.ok()).toBe(true)
  expect(imageResponse.headers()["content-type"]).toContain("image/webp")
  expect((await imageResponse.body()).byteLength).toBeLessThanOrEqual(150_000)

  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 740 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
    expect(await art.boundingBox()).toEqual(await welcome.boundingBox())
    expect((await art.boundingBox())?.height).toBeGreaterThanOrEqual(740)
    for (const area of await welcome.getByRole("button").all()) {
      expect((await area.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    }
  }

  await page.setViewportSize({ width: 320, height: 568 })
  await welcome.getByRole("button", { name: "Entrar com e-mail" }).click()
  await expect(page).toHaveURL(/\/$/)
  const form = page.locator(".vq-mobile-welcome-form")
  await expect(art).toHaveCSS("background-image", /vaqen-mobile-creative-desk\.webp/)
  expect(await art.boundingBox()).toEqual(await welcome.boundingBox())
  await expect(form.getByLabel("Email", { exact: true })).toBeFocused()
  await expect(form.getByRole("link", { name: "Esqueci minha senha" })).toHaveAttribute("href", "/auth/forgot-password")
  let attempts = 0
  await page.route("**/api/auth/sign-in/email", async (route) => {
    attempts++
    expect(route.request().postDataJSON()).toMatchObject({ email: "teste@example.test", password: "senha-ficticia" })
    await route.fulfill({ status: 401, json: { code: "INVALID_EMAIL_OR_PASSWORD", message: "E-mail ou senha incorretos." } })
  })
  await form.getByLabel("Email", { exact: true }).fill("teste@example.test")
  await form.getByLabel("Senha", { exact: true }).fill("senha-ficticia")
  await form.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page.locator(".vq-mobile-welcome").getByRole("alert")).toContainText("E-mail ou senha incorretos.")
  expect(attempts).toBe(1)
  await form.getByRole("button", { name: "Voltar às opções" }).click()
  await expect(page.getByRole("button", { name: "Entrar com e-mail" })).toBeFocused()
  await expect(form).toBeHidden()
})

tests("login direto no mobile preserva o destino do Google e desativa a opção quando indisponível", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Cenário mobile")
  let googleAuthEnabled = true
  await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }))
  await page.route("**/api/config", (route) => route.fulfill({ json: { ...config, googleAuthEnabled } }))
  await page.route("**/api/auth/sign-in/social", async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ provider: "google", callbackURL: "/auth/continue?callbackURL=%2Fwork%3Flist%3Dprojects" })
    await route.fulfill({ status: 503, json: { message: "Provedor indisponível" } })
  })
  await page.goto("/auth/login?callbackURL=%2Fwork%3Flist%3Dprojects")
  await expect(page.getByRole("heading", { name: "Acesse sua conta" })).toBeVisible()
  const art = page.locator(".vq-mobile-welcome-art")
  await expect(art).toHaveCSS("background-image", /vaqen-mobile-creative-desk\.webp/)
  expect(await art.boundingBox()).toEqual(await page.locator(".vq-mobile-welcome").boundingBox())
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Continuar com Google" }).click()
  await expect(page.locator(".vq-mobile-welcome").getByRole("alert")).toContainText("Não foi possível entrar com Google")
  googleAuthEnabled = false
  await page.reload()
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Continuar com Google" })).toBeHidden()
  await page.goto("/pricing")
  await page.getByRole("button", { name: "Abrir menu" }).click()
  const menu = page.getByRole("navigation", { name: "Navegação mobile" })
  await expect(menu.getByRole("link", { name: "Planos" })).toHaveAttribute("href", "/pricing")
  await expect(menu.getByRole("link", { name: "Ajuda" })).toHaveAttribute("href", "/help")
})

tests("login por e-mail encaminha à rota solicitada pela entrada protegida", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Cenário mobile")
  await mockGuest(page, false)
  await page.route("**/api/auth/sign-in/email", (route) => route.fulfill({ json: { redirect: false, token: "token-ficticio" } }))
  await page.route("**/auth/continue**", (route) => route.fulfill({ status: 200, body: "Redirecionamento de teste" }))
  await page.goto("/auth/login?callbackURL=%2Fwork%3Flist%3Dprojects")
  const forwarded = page.waitForRequest((request) => new URL(request.url()).pathname === "/auth/continue")
  await page.getByLabel("Email", { exact: true }).fill("teste@example.test")
  await page.getByLabel("Senha", { exact: true }).fill("senha-ficticia")
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  expect(new URL((await forwarded).url()).searchParams.get("callbackURL")).toBe("/work?list=projects")
})

tests("Home mobile com sessão ativa continua para a página inicial da conta", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Cenário mobile")
  await page.route("**/api/auth/get-session**", (route) => route.fulfill({
    json: { session: { id: "sessao-ficticia" }, user: { id: "pessoa-teste", name: "Pessoa de teste", email: "teste@example.test" } },
  }))
  await page.route("**/api/config", (route) => route.fulfill({ json: { ...config, googleAuthEnabled: false } }))
  await page.route("**/auth/continue**", (route) => route.fulfill({ status: 200, body: "Redirecionamento de teste" }))
  const forwarded = page.waitForRequest((request) => new URL(request.url()).pathname === "/auth/continue")
  await page.goto("/")
  expect(new URL((await forwarded).url()).searchParams.get("callbackURL")).toBeNull()
})

tests("ilustração e entrada não aparecem nem são baixadas no breakpoint do PC", async ({ page, isMobile }) => {
  test.skip(isMobile, "Cenário do PC")
  await page.setViewportSize({ width: 768, height: 800 })
  const artRequests: string[] = []
  page.on("request", (request) => {
    if (/vaqen-mobile-(creative-desk|workflow|welcome)\.webp/.test(request.url())) artRequests.push(request.url())
  })
  await mockGuest(page, true)
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "Organize seu trabalho sem começar do zero." })).toBeVisible()
  await expect(page.locator(".vq-mobile-welcome")).toBeHidden()
  await page.getByRole("button", { name: "Abrir menu" }).click()
  await expect(page.getByRole("navigation", { name: "Navegação mobile" }).getByRole("link", { name: "Planos" })).toHaveAttribute("href", "/#planos")
  await page.goto("/auth/login")
  await expect(page.getByRole("heading", { name: "Acesse sua conta" })).toBeVisible()
  await expect(page.locator(".vq-mobile-welcome")).toBeHidden()
  for (const width of [768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto("/auth/signup")
    await expect(page.getByRole("heading", { name: "Criar conta grátis" })).toBeVisible()
    await expect(page.getByLabel("Nome da empresa (opcional)")).toBeVisible()
    await expect(page.getByRole("button", { name: "Adicionar nome da empresa" })).toBeHidden()
    await expect(page.locator(".vq-mobile-signup-legal")).toHaveCSS("padding", "16px")
    if (width === 768) {
      await page.getByRole("button", { name: "Abrir menu" }).click()
      await expect(page.getByRole("navigation", { name: "Navegação mobile" }).getByRole("link", { name: "Entrar" })).toBeVisible()
      await page.setViewportSize({ width: 767, height: 800 })
      await expect(page.getByRole("navigation", { name: "Navegação mobile" })).toBeHidden()
      await expect(page.getByRole("button", { name: "Fechar menu" })).toBeHidden()
    } else {
      await expect(page.getByRole("navigation", { name: "Navegação principal" })).toBeVisible()
      await expect(page.getByRole("banner").getByRole("link", { name: "Entrar" })).toBeVisible()
    }
  }
  expect(artRequests).toEqual([])
})

tests("páginas legais ocultam o menu apenas no mobile", async ({ page, isMobile }) => {
  await mockGuest(page, true)
  await page.setViewportSize({ width: isMobile ? 390 : 768, height: 800 })
  for (const path of ["/privacy", "/terms"]) {
    await page.goto(path)
    const navbar = page.getByRole("banner")
    await expect(navbar.getByRole("link", { name: "Vaqen, página inicial" })).toBeVisible()
    const menuButton = navbar.getByRole("button", { name: "Abrir menu" })
    if (isMobile) {
      await expect(menuButton).toBeHidden()
    } else {
      await menuButton.click()
      await expect(navbar.getByRole("navigation", { name: "Navegação mobile" }).getByRole("link", { name: "Entrar" })).toBeVisible()
    }
  }
})

tests("cadastro mobile compacto mantém campos obrigatórios e envio por e-mail", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Cenário mobile")
  await mockGuest(page, true)
  let attempts = 0
  await page.route("**/api/auth/sign-up/email", async (route) => {
    attempts++
    expect(route.request().postDataJSON()).toMatchObject({ name: "Pessoa teste", email: "novo@example.test", companyName: "Estúdio teste" })
    expect(route.request().headers()["x-legal-accepted"]).toBe("true")
    expect(route.request().headers()["x-marketing-consent"]).toBe("false")
    await route.fulfill({ json: { token: null, user: { id: "novo-usuario", email: "novo@example.test" } } })
  })
  await page.goto("/auth/signup")
  const navbar = page.getByRole("banner")
  await expect(navbar.getByRole("link", { name: "Vaqen, página inicial" })).toBeVisible()
  await expect(navbar.getByRole("button", { name: "Abrir menu" })).toBeHidden()
  const signup = page.locator(".vq-mobile-signup")
  const google = signup.getByRole("button", { name: "Continuar com Google" })
  const submit = signup.getByRole("button", { name: "Criar com email" })
  const company = signup.getByLabel("Nome da empresa (opcional)")
  await expect(signup.getByRole("heading", { name: "Criar conta grátis" })).toBeVisible()
  await expect(signup.getByRole("link", { name: "Termos de Uso" })).toHaveAttribute("href", "/terms")
  await expect(signup.getByRole("link", { name: "Política de Privacidade" })).toHaveAttribute("href", "/privacy")
  await expect(signup.getByRole("checkbox", { name: /novidades/ })).not.toBeChecked()
  await expect(google).toBeDisabled()
  await expect(submit).toBeDisabled()
  await expect(company).toBeHidden()
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 740 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect((await signup.locator("section").last().boundingBox())?.height).toBeLessThan(640)
    for (const label of ["Nome", "Email", "Senha", "Confirmar senha"]) {
      expect((await signup.getByLabel(label, { exact: true }).boundingBox())?.height).toBeGreaterThanOrEqual(44)
    }
  }
  await signup.getByRole("button", { name: "Adicionar nome da empresa" }).click()
  await expect(company).toBeVisible()
  await company.fill("Estúdio teste")
  await signup.getByRole("button", { name: "Ocultar campo de empresa" }).click()
  await expect(company).toBeHidden()
  await signup.getByRole("button", { name: "Adicionar nome da empresa" }).click()
  await expect(company).toHaveValue("Estúdio teste")
  await page.setViewportSize({ width: 320, height: 440 })
  await signup.getByLabel("Nome", { exact: true }).fill("Pessoa teste")
  await signup.getByLabel("Email", { exact: true }).fill("novo@example.test")
  await signup.getByLabel("Senha", { exact: true }).fill("senha-ficticia")
  await signup.getByLabel("Confirmar senha", { exact: true }).fill("senha-invalida")
  await signup.getByRole("checkbox", { name: /Aceito os/ }).check()
  await expect(google).toBeEnabled()
  await submit.click()
  await expect(signup.getByRole("alert")).toContainText("As senhas não correspondem")
  expect(attempts).toBe(0)
  await signup.getByLabel("Confirmar senha", { exact: true }).fill("senha-ficticia")
  await submit.click()
  await expect(page).toHaveURL(/\/auth\/verify-email\?email=novo%40example\.test$/)
  expect(attempts).toBe(1)
})

tests("cadastro mobile inicia o Google após o aceite", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Cenário mobile")
  await mockGuest(page, true)
  await page.route("**/api/auth/sign-in/social", (route) => route.fulfill({ json: { redirect: false } }))
  await page.goto("/auth/signup")
  const google = page.getByRole("button", { name: "Continuar com Google" })
  await expect(google).toBeDisabled()
  await page.getByRole("checkbox", { name: /Aceito os/ }).check()
  const request = page.waitForRequest("**/api/auth/sign-in/social")
  await google.click()
  expect((await request).postDataJSON()).toMatchObject({ provider: "google" })
})
