import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"
import { companiesEnabled } from "@/lib/companies-mode"
import * as companies from "@/app/api/companies/[[...path]]/route"
import * as workspace from "@/app/api/workspace/route"

const mocks = vi.hoisted(() => ({ user: vi.fn(), transaction: vi.fn() }))
vi.mock("@/services/auth", () => ({ requireUser: mocks.user }))
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }))
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: () => null }))

const url = "postgresql://vaqen_lab:" + "a".repeat(64) + "@127.0.0.1:57946/vaqen_companies"
const local = {
  VAQEN_COMPANIES_ENABLED: "true", VAQEN_LOCAL_SANDBOX: "companies", NODE_ENV: "development",
  DATABASE_URL: url, DIRECT_URL: url, BETTER_AUTH_URL: "http://127.0.0.1:4334",
} as const

it("só habilita Empresas no laboratório local isolado", () => {
  expect(companiesEnabled(local)).toBe(true)
  for (const patch of [
    { NODE_ENV: "production" as const }, { VERCEL: "1" }, { VERCEL_ENV: "preview" },
    { VAQEN_COMPANIES_ENABLED: undefined }, { VAQEN_LOCAL_SANDBOX: undefined },
    { BETTER_AUTH_URL: "https://vaqen.work" }, { DIRECT_URL: "postgresql://example.test/db" },
    { DIRECT_URL: url + "?host=example.test", DATABASE_URL: url + "?host=example.test" },
  ]) expect(companiesEnabled({ ...local, ...patch })).toBe(false)
})

const request = (path: string, body?: object) => new NextRequest("http://localhost/api/" + path,
  body ? { method: "POST", body: JSON.stringify(body) } : {})
const context = { params: Promise.resolve({ path: ["received"] }) }
beforeEach(() => {
  vi.stubEnv("VAQEN_COMPANIES_ENABLED", "false")
  mocks.user.mockReturnValue({ id: "owner", name: "Ana" })
  mocks.transaction.mockClear()
})

it("mantém 401 quando não há sessão", async () => {
  mocks.user.mockReturnValue(null)
  expect((await companies.GET(request("companies"), context)).status).toBe(401)
  expect((await companies.POST(request("companies", {}), context)).status).toBe(401)
  expect((await workspace.GET(request("workspace?transfer=export&company=demo"))).status).toBe(401)
})

it("bloqueia leituras, convites e transferências antes de consultar a empresa", async () => {
  const responses = await Promise.all([
    companies.GET(request("companies/received"), context),
    companies.POST(request("companies/demo", { action: "accept" }), context),
    ...["export", "templates", "targets"].map(t => workspace.GET(request("workspace?transfer=" + t + "&company=demo"))),
    ...["import", "preview", "duplicate", "saveTemplate"].map(action =>
      workspace.POST(request("workspace", { company: "demo", action }))),
  ])
  for (const response of responses) {
    expect(response.status).toBe(403)
    expect(response.headers.get("cache-control")).toContain("no-store")
    expect(await response.json()).toMatchObject({ error: { code: "COMPANIES_DISABLED" } })
  }
  expect(mocks.transaction).not.toHaveBeenCalled()
})

it("preserva o campo empresa no CSV de clientes pessoais", async () => {
  mocks.transaction.mockResolvedValueOnce({ created: 0 })
  const response = await workspace.POST(request("workspace", {
    entity: "client", action: "preview", key: crypto.randomUUID(), rows: [{ name: "Ana", company: "Estúdio" }],
  }))
  expect(response.status).toBe(200)
  expect(mocks.transaction).toHaveBeenCalledOnce()
})
