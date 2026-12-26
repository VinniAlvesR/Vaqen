import { spawnSync } from "node:child_process"
import { expect, it } from "vitest"

const valid = {
  BETTER_AUTH_URL: "https://vaqen.example",
  UPSTASH_REDIS_REST_URL: "https://cache.example",
  UPSTASH_REDIS_REST_TOKEN: "synthetic-private-token",
  CRON_SECRET: "synthetic-credential-used-only-in-tests",
}

function runPreflight(overrides: Record<string, string> = {}) {
  return spawnSync(process.execPath, ["scripts/validate-security-env.mjs"], {
    encoding: "utf8",
    env: { ...process.env, ...valid, ...overrides },
  })
}

it("aceita a configuração de segurança sem imprimir credenciais", () => {
  const result = runPreflight()
  expect(result.status).toBe(0)
  expect(result.stdout).toContain("homologação")
  expect(result.stdout + result.stderr).not.toContain(valid.UPSTASH_REDIS_REST_TOKEN)
  expect(result.stdout + result.stderr).not.toContain(valid.CRON_SECRET)
})

it("bloqueia URLs inseguras e configuração de cron ausente sem revelar valores", () => {
  const result = runPreflight({
    BETTER_AUTH_URL: "http://vaqen.example",
    UPSTASH_REDIS_REST_URL: "https://user:synthetic-password@cache.example",
    CRON_SECRET: "",
  })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain("BETTER_AUTH_URL")
  expect(result.stderr).toContain("UPSTASH_REDIS_REST_URL")
  expect(result.stderr).toContain("CRON_SECRET")
  expect(result.stdout + result.stderr).not.toContain("synthetic-password")
})
