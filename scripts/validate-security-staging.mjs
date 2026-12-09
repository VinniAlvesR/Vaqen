const env = process.env
const protectedDatabase = "vaqen_staging"
const allowedSsl = new Set(["require", "verify-ca", "verify-full"])
const errors = []

function parse(value) {
  try { return new URL(value) } catch { return null }
}

function canonicalDbHost(host) {
  return host.replace(/-pooler(?=\.)/, "")
}

const app = parse(env.PLAYWRIGHT_BASE_URL)
if (!app || app.protocol !== "https:" || app.username || app.password || app.pathname !== "/" || app.search || app.hash
  || app.port || app.hostname !== env.SECURITY_STAGING_HOST
  || ["vaqen.work", "www.vaqen.work"].includes(app.hostname)) {
  errors.push("PLAYWRIGHT_BASE_URL deve ser a origem HTTPS de homologação aprovada")
}

const dbHost = env.SECURITY_STAGING_DB_HOST
const runtime = parse(env.DATABASE_URL)
const migration = parse(env.DIRECT_URL)
for (const [key, url] of [["DATABASE_URL", runtime], ["DIRECT_URL", migration]]) {
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol) || !url.username || !url.password || url.hash || url.port
    || !dbHost || !dbHost.endsWith(".neon.tech") || canonicalDbHost(url.hostname) !== dbHost
    || url.pathname !== `/${protectedDatabase}` || !allowedSsl.has(url.searchParams.get("sslmode"))) {
    errors.push(`${key} deve apontar para o banco Neon dedicado ${protectedDatabase}, com TLS`)
  }
}
if (runtime && migration && runtime.username === migration.username) errors.push("Use papéis separados para aplicação e migração")
if (migration && canonicalDbHost(migration.hostname) !== migration.hostname) errors.push("Use o endpoint direto para migrações")
if (!env.E2E_TEST_EMAIL?.trim() || !env.E2E_TEST_PASSWORD?.trim()) errors.push("Configure a conta fictícia do Playwright")
if ((env.BETTER_AUTH_SECRET?.length ?? 0) < 32) errors.push("Configure BETTER_AUTH_SECRET de homologação")

if (errors.length === 0 && process.argv.includes("--probe-role")) {
  try {
    const { neon } = await import("@neondatabase/serverless")
    const sql = neon(env.DATABASE_URL)
    const [role] = await sql`
      SELECT current_database() = 'vaqen_staging' AS correct_database,
        r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolbypassrls AS elevated,
        EXISTS (SELECT FROM pg_roles nr WHERE nr.rolname = 'neon_superuser' AND pg_has_role(nr.oid, 'MEMBER')) AS neon_admin,
        pg_has_role(d.datdba, 'MEMBER') OR has_database_privilege(d.oid, 'CREATE') AS database_admin,
        has_schema_privilege('public', 'CREATE') AS schema_admin,
        EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S', 'v', 'm') AND pg_has_role(c.relowner, 'MEMBER')) AS object_owner
      FROM pg_roles r JOIN pg_database d ON d.datname = current_database()
      WHERE r.rolname = current_user
    `
    if (!role?.correct_database || role.elevated || role.neon_admin || role.database_admin || role.schema_admin || role.object_owner) {
      errors.push("O papel de execução tem privilégios elevados ou o banco informado não é o dedicado")
    }
  } catch {
    errors.push("Não foi possível verificar o papel de execução do banco dedicado")
  }
}

if (errors.length) {
  console.error(`Homologação bloqueada: ${errors.join("; ")}.`)
  process.exitCode = 1
} else {
  console.log("Configuração de homologação validada.")
}
