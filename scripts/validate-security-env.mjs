function httpsEndpoint(value) {
  try {
    const url = new URL(value)
    return url.protocol === "https:" && !url.username && !url.password
  } catch { return false }
}

const env = process.env
const invalid = []
if (!httpsEndpoint(env.BETTER_AUTH_URL)) invalid.push("BETTER_AUTH_URL (HTTPS)")
if (!httpsEndpoint(env.UPSTASH_REDIS_REST_URL)) invalid.push("UPSTASH_REDIS_REST_URL (HTTPS)")
if (!env.UPSTASH_REDIS_REST_TOKEN?.trim()) invalid.push("UPSTASH_REDIS_REST_TOKEN")
if ((env.CRON_SECRET?.trim().length ?? 0) < 32) invalid.push("CRON_SECRET (32 caracteres ou mais)")

if (invalid.length) {
  console.error(`Publicação bloqueada: configuração de segurança ausente ou inválida: ${invalid.join(", ")}.`)
  process.exitCode = 1
} else {
  console.log("Configuração de segurança presente. A conectividade deve ser validada em homologação.")
}
