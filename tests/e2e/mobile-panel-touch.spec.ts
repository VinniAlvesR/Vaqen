import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { expect, test } from "@playwright/test"
import ts from "typescript"

const compile = (file: string) => ts.transpileModule(readFileSync(resolve(process.cwd(), file), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

test("painel usa histórico real e só fecha para gestos intencionais", async ({ page, isMobile }) => {
  test.skip(!isMobile, "Cenário mobile")
  await page.setViewportSize({ width: 390, height: 800 })
  await page.route("**/__test-mobile-panel**", (route) => route.fulfill({
    contentType: "text/html; charset=utf-8",
    body: `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    body { margin: 0; } button { min-height: 44px; } dialog { position: fixed; inset: auto 0 0; margin: 0; width: 100%; max-width: none; box-sizing: border-box; padding: 0 12px 12px; }
    [data-vq-panel-drag] { height: 44px; touch-action: none; } #content { height: 130px; overflow-y: auto; } #content > div { height: 540px; }
    </style><button id="open">Abrir Mais</button><dialog aria-labelledby="title">
    <div data-vq-panel-drag aria-hidden="true"></div><h2 id="title">Mais</h2>
    <div id="content"><button id="help">Ajuda</button><div>Conteúdo rolável</div></div>
    <button id="navigate">Ver relatórios</button><button id="protect">Editar</button></dialog></html>`,
  }))
  await page.goto("/__test-mobile-panel?step=prior")
  await page.addScriptTag({ content: `(() => {
    const historyModule = (() => { const exports = {}; ${compile("lib/mobile-panel-history.ts")}; return exports })();
    const gestureModule = (() => { const exports = {}; const require = () => historyModule; ${compile("lib/mobile-panel-gestures.ts")}; return exports })();
    const dialog = document.querySelector("dialog");
    const title = document.querySelector("#title");
    const open = document.querySelector("#open");
    let panel;
    history.replaceState({ __NA: true, tree: "preservado" }, "");
    history.pushState(history.state, "", "?step=current");
    open.addEventListener("click", () => {
      historyModule.rememberMobilePanelTrigger(open);
      panel = historyModule.beginMobilePanel((depth) => {
        if (depth === 0) { dialog.close(); title.textContent = "Mais"; }
        else title.textContent = depth === 1 ? "Mais" : "Ajuda";
      }, () => Boolean(document.querySelector("#protected")));
      dialog.showModal();
    });
    document.querySelector("#help").addEventListener("click", () => {
      panel.push();
      title.textContent = "Ajuda";
    });
    document.querySelector("#navigate").addEventListener("click", () => panel.close({ after: () => history.pushState(history.state, "", "?step=destination") }));
    document.querySelector("#protect").addEventListener("click", () => {
      const input = document.createElement("input");
      input.id = "protected";
      input.value = "Rascunho";
      dialog.append(input);
    });
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); panel.back(); });
    gestureModule.bindMobilePanelGestures(dialog, () => panel.close());
  })();` })
  const dialog = page.locator("dialog")
  const open = page.getByRole("button", { name: "Abrir Mais" })
  const back = () => page.evaluate(() => new Promise<void>((resolvePop) => {
    window.addEventListener("popstate", () => resolvePop(), { once: true })
    history.back()
  }))
  const markerDepth = () => page.evaluate(() => history.state?.vaqenMobilePanel?.depth)

  await open.tap()
  await expect.poll(markerDepth).toBe(1)
  await dialog.getByRole("button", { name: "Ajuda" }).tap()
  await expect(page.getByRole("dialog", { name: "Ajuda" })).toBeVisible()
  await back()
  await expect(page.getByRole("dialog", { name: "Mais" })).toBeVisible()
  await back()
  await expect(dialog).toBeHidden()
  await expect(open).toBeFocused()
  await expect(page).toHaveURL(/step=current$/)
  expect(await page.evaluate(() => history.state.tree)).toBe("preservado")

  await open.tap()
  const client = await page.context().newCDPSession(page)
  const swipe = async (x: number, y: number, dx: number, dy: number) => {
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    for (const part of [0.35, 0.7, 1]) {
      await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx * part, y: y + dy * part }] })
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  }
  const handle = (await page.locator("[data-vq-panel-drag]").boundingBox())!
  await swipe(100, handle.y + 15, 70, 15)
  await expect(dialog).toBeVisible()
  await swipe(100, handle.y + 15, 0, 24)
  await expect(dialog).toBeVisible()
  const content = (await page.locator("#content").boundingBox())!
  await swipe(175, content.y + 105, 0, -80)
  await expect.poll(() => page.locator("#content").evaluate((node) => node.scrollTop)).toBeGreaterThan(0)
  await expect(dialog).toBeVisible()
  await swipe(100, handle.y + 15, 0, 90)
  await expect(dialog).toBeHidden()

  await open.tap()
  await page.touchscreen.tap(180, 70)
  await expect(dialog).toBeHidden()
  await open.tap()
  await dialog.getByRole("button", { name: "Editar" }).tap()
  await back()
  await expect.poll(markerDepth).toBe(1)
  await expect(dialog.locator("#protected")).toHaveValue("Rascunho")
  await dialog.locator("#protected").evaluate((node) => node.remove())
  await dialog.getByRole("button", { name: "Ajuda" }).tap()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog", { name: "Mais" })).toBeVisible()
  await dialog.getByRole("button", { name: "Ver relatórios" }).tap()
  await expect(page).toHaveURL(/step=destination$/)
  await back()
  await expect(page).toHaveURL(/step=current$/)
  await expect(dialog).toBeHidden()
  await back()
  await expect(page).toHaveURL(/step=prior$/)
})

test("Mais e filtros fecham sem sair da página na sessão autenticada", async ({ page, isMobile }) => {
  const email = process.env.E2E_SETTINGS_EMAIL
  const password = process.env.E2E_SETTINGS_PASSWORD
  test.skip(!isMobile || !email || !password, "Requer conta de homologação")
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto("/today")
  await page.getByLabel("Email", { exact: true }).fill(email!)
  await page.getByLabel("Senha", { exact: true }).fill(password!)
  await page.getByRole("button", { name: "Entrar", exact: true }).click()
  await expect(page).toHaveURL(/\/today(?:[?#]|$)/)

  const more = page.getByRole("button", { name: "Abrir mais opções" })
  const back = () => page.evaluate(() => history.back())
  await more.tap()
  await page.getByRole("dialog", { name: "Mais" }).getByRole("button", { name: "Ajuda" }).tap()
  await expect(page.getByRole("dialog", { name: "Ajuda" })).toBeVisible()
  await back()
  await expect(page.getByRole("dialog", { name: "Mais" })).toBeVisible()
  await back()
  await expect(page.getByRole("dialog", { name: "Mais" })).toBeHidden()
  await expect(more).toBeFocused()

  await more.tap()
  await page.getByRole("dialog", { name: "Mais" }).getByRole("link", { name: "Relatórios" }).tap()
  await expect(page).toHaveURL(/\/reports$/)
  await back()
  await expect(page).toHaveURL(/\/today$/)

  await page.getByRole("navigation", { name: "Navegação principal" }).getByRole("link", { name: "Trabalho" }).tap()
  await page.getByRole("button", { name: "Busca e filtros" }).tap()
  const filters = page.getByRole("dialog", { name: "Busca e filtros" })
  await filters.getByRole("searchbox").fill("teste touch")
  await expect(page).toHaveURL(/\/work$/)
  await back()
  await expect(filters).toBeHidden()
  await expect(page).toHaveURL(/\/work\?q=teste\+touch$/)
})
