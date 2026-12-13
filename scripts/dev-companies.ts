import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import EmbeddedPostgres from "embedded-postgres"
import { PrismaPg } from "@prisma/adapter-pg"
import { hashPassword } from "better-auth/crypto"
import { PrismaClient } from "../generated/prisma/client"
import { isCompaniesLab } from "../lib/companies-mode"

const directory = join(homedir(), ".vaqen", "companies-lab")
const host = "127.0.0.1"
const port = 57946
const user = "vaqen_lab"
const database = "vaqen_companies"
const localOrigin = "http://127.0.0.1:4334"
const mode = process.argv[2]

function localSecret(name: string) {
  const path = join(directory, name)
  if (!existsSync(path)) writeFileSync(path, randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 })
  return readFileSync(path, "utf8").trim()
}

function configure() {
  if (process.env.VERCEL || process.env.VERCEL_ENV || process.env.NODE_ENV === "production") {
    throw new Error("O laboratório só pode ser iniciado localmente.")
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const password = localSecret("postgres.key")
  const connection = new URL(`postgresql://${host}:${port}/${database}`)
  connection.username = user
  connection.password = password
  const url = connection.href
  // Set empty values explicitly so Next and dotenv cannot fill them from the app's .env.
  const blocked = [
    "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRO_PRICE_ID", "NEXT_PUBLIC_STRIPE_PAYMENT_LINK_URL",
    "STRIPE_PAYMENT_LINK_RETURN_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "BETTER_AUTH_TRUSTED_ORIGINS",
    "GMAIL_SMTP_USER", "GMAIL_SMTP_APP_PASSWORD", "RESEND_API_KEY", "BLOB_READ_WRITE_TOKEN",
    "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "CRON_SECRET", "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY", "SENTRY_AUTH_TOKEN", "NEXT_PUBLIC_SENTRY_DSN", "VAQEN_MOBILE_AUTH_SCHEME",
  ]
  for (const key of blocked) process.env[key] = ""
  for (const key of Object.keys(process.env)) if (key.startsWith("PG")) delete process.env[key]
  Object.assign(process.env, {
    NODE_ENV: mode === "--integration" ? "test" : "development",
    VAQEN_LOCAL_SANDBOX: "companies", VAQEN_COMPANIES_ENABLED: String(mode !== "--personal"),
    DATABASE_URL: url, DIRECT_URL: url, BETA_INVITE_ONLY: "false",
    BETTER_AUTH_URL: localOrigin, BETTER_AUTH_SECRET: localSecret("auth.key"), NEXT_TELEMETRY_DISABLED: "1",
  })
  if (!isCompaniesLab()) throw new Error("Configuração local inválida. Nenhuma migração foi iniciada.")
  return { password, url }
}

function run(moduleName: string, args: string[]) {
  if (!isCompaniesLab()) throw new Error("Banco de dados fora do laboratório.")
  return new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [require.resolve(moduleName), ...args], { stdio: "inherit" })
    child.once("error", reject)
    child.once("exit", code => code === 0 ? resolve() : reject(new Error(`${moduleName} terminou com código ${code}.`)))
  })
}

async function seed(url: string) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  try {
    if (await db.organization.findUnique({ where: { slug: "estudio-lab" } })) return
    const password = await hashPassword("Vaqen-local-2026!")
    await db.$transaction(async tx => {
      const people = [
        ["ana", "Ana Martins", "OWNER"], ["bia", "Bia Costa", "ADMIN"], ["caio", "Caio Alves", "MEMBER"],
      ] as const
      for (const [id, name] of people) {
        await tx.user.create({ data: {
          id, name, email: id + "@example.test", emailVerified: true,
          accounts: { create: { providerId: "credential", accountId: id, password } },
        } })
      }
      const { id: organizationId } = await tx.organization.create({ data: {
        slug: "estudio-lab", name: "Estúdio Horizonte · Local", ownerId: "ana",
        members: { create: people.map(([userId, , role]) => ({ userId, role })) },
      } })
      await tx.user.update({ where: { id: "ana" }, data: {
        activeCompanyId: organizationId,
        subscription: { create: { plan: "PRO", status: "ACTIVE", stripeSubscriptionId: "local-fixture-only", trialEndsAt: new Date() } },
      } })
      for (const [name, title] of [["Café do Lago", "Novo cardápio"], ["Casa Aurora", "Site institucional"]]) {
        const client = await tx.organizationRecord.create({ data: { organizationId, type: "CLIENT", name } })
        const project = await tx.organizationRecord.create({ data: { organizationId, type: "PROJECT", parentId: client.id, name: title } })
        const projectId = project.id
        await tx.organizationProjectMember.createMany({ data: [
          { organizationId, projectId, userId: "bia", role: "LEAD" },
          { organizationId, projectId, userId: "caio", role: "PARTICIPANT" },
        ] })
        await tx.organizationRecord.createMany({ data: [
          { organizationId, projectId, parentId: projectId, type: "TASK", name: "Revisar o briefing", completedAt: new Date() },
          { organizationId, projectId, parentId: projectId, type: "TASK", name: "Preparar a apresentação", assigneeId: "caio", dueDate: new Date() },
        ] })
      }
    })
  } finally { await db.$disconnect() }
}

async function main() {
  const { password, url } = configure()
  const databaseDir = join(directory, "data")
  const pg = new EmbeddedPostgres({
    databaseDir, user, port, password, authMethod: "scram-sha-256", persistent: true,
    postgresFlags: ["-h", host], initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {},
  })
  if (!existsSync(join(databaseDir, "PG_VERSION"))) await pg.initialise()
  await pg.start()
  try {
    const client = pg.getPgClient("postgres", host)
    await client.connect()
    try {
      const result = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [database])
      if (!result.rowCount) await client.query("CREATE DATABASE vaqen_companies")
    } finally { await client.end() }
    await run("prisma/build/index.js", ["migrate", "deploy"])
    await seed(url)
    if (mode === "--integration") {
      process.env.RUN_INTEGRATION_TESTS = process.env.RUN_COMPANY_INTEGRATION_TESTS = "true"
      await run(join(dirname(require.resolve("vitest/package.json")), "vitest.mjs"), ["run", "--config", "vitest.integration.config.ts"])
      return
    }
    console.log(`Laboratório local: ${localOrigin} · Empresas ${mode === "--personal" ? "pausada" : "ativa"}`)
    console.log("Contas fictícias: ana@example.test, bia@example.test, caio@example.test · Senha: Vaqen-local-2026!")
    await run("next/dist/bin/next", ["dev", "--webpack", "--hostname", host, "--port", "4334"])
  } finally { await pg.stop() }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Não foi possível iniciar o PostgreSQL local. Verifique a porta 57946.")
  process.exitCode = 1
})
