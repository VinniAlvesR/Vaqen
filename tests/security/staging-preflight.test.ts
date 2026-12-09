import { spawnSync } from "node:child_process"
import { expect, it } from "vitest"

const password = "synthetic-test-value"
const host = "ep-fixture.us-east-1.aws.neon.tech"
function dbUrl(user: string, server = host, database = "vaqen_staging", sslmode = "require") {
  const url = new URL(`postgresql://${server}/${database}`)
  url.username = user
  url.password = password
  url.searchParams.set("sslmode", sslmode)
  return url.toString()
}

const config = {
  PLAYWRIGHT_BASE_URL: "https://staging.example.test",
  SECURITY_STAGING_HOST: "staging.example.test",
  SECURITY_STAGING_DB_HOST: host,
  DATABASE_URL: dbUrl("app_user", "ep-fixture-pooler.us-east-1.aws.neon.tech"),
  DIRECT_URL: dbUrl("migration_user"),
  E2E_TEST_EMAIL: "fixture@example.test",
  E2E_TEST_PASSWORD: password,
  BETTER_AUTH_SECRET: "fixture-only-value-long-enough-for-local-tests",
}

function run(overrides: Record<string, string> = {}) {
  return spawnSync(process.execPath, ["scripts/validate-security-staging.mjs"], {
    encoding: "utf8", env: { ...process.env, ...config, ...overrides },
  })
}

it("aceita o mesmo banco isolado com endpoints e papéis de execução/migração corretos sem imprimir credenciais", () => {
  const result = run()
  expect(result.status).toBe(0)
  expect(result.stdout + result.stderr).not.toContain(password)
})

it("bloqueia domínio de produção, banco fora da homologação e ausência da conta de teste", () => {
  const result = run({
    PLAYWRIGHT_BASE_URL: "https://vaqen.work",
    SECURITY_STAGING_HOST: "vaqen.work",
    DATABASE_URL: dbUrl("app_user", "ep-other.us-east-1.aws.neon.tech", "neondb", "disable"),
    E2E_TEST_PASSWORD: "",
  })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain("PLAYWRIGHT_BASE_URL")
  expect(result.stderr).toContain("DATABASE_URL")
  expect(result.stderr).toContain("Playwright")
  expect(result.stderr).not.toContain(password)
})

it("não aceita papel compartilhado nem endpoint de pool para migrações", () => {
  const result = run({ DIRECT_URL: config.DATABASE_URL })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain("papéis separados")
  expect(result.stderr).toContain("endpoint direto")
})
