import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"

const allowedEnvExamples = new Set([".env.example", ".env.sample", ".env.template"])
const assignment = (key, pattern) => new RegExp(`(?:^|[ \\t])${key}[ \\t]*[=:][ \\t]*(["']?)${pattern}\\1[ \\t]*;?[ \\t]*(?:#.*)?$`, "m")
const patterns = [
  { name: "Stripe live secret", regex: /sk_live_[A-Za-z0-9_]+/ },
  { name: "Stripe test secret", regex: /sk_test_[A-Za-z0-9_]+/ },
  { name: "Stripe webhook secret", regex: /whsec_[A-Za-z0-9_]+/ },
  { name: "Google API key", regex: /AIza[0-9A-Za-z\-_]{35}/ },
  { name: "Gmail app password value", regex: assignment("GMAIL_SMTP_APP_PASSWORD", "[a-zA-Z0-9]{12,}") },
  { name: "Vercel Blob token value", regex: /vercel_blob_rw_[A-Za-z0-9_-]{12,}/ },
  { name: "Database credentials", regex: /postgres(?:ql)?:\/\/[^\s:/'"]+:[^\s@/'"]+@[^\s/'"]+/ },
  { name: "Better Auth secret value", regex: assignment("BETTER_AUTH_SECRET", "[a-zA-Z0-9_./+=-]{16,}") },
  { name: "Upstash token value", regex: assignment("UPSTASH_REDIS_REST_TOKEN", "[a-zA-Z0-9_./+=-]{12,}") },
  { name: "VAPID private key value", regex: assignment("VAPID_PRIVATE_KEY", "[a-zA-Z0-9_-]{24,}") },
  { name: "Google OAuth secret", regex: /GOCSPX-[a-zA-Z0-9_-]{18,}/ },
  { name: "Private key", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
]

const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).split("\0").filter(Boolean)
const findings = new Set()

function report(file, finding, scope) {
  findings.add(`${scope} — ${file.replace(/[\u0000-\u001f\u007f]/g, "?")}: ${finding}`)
}

function scan(file, bytes, scope) {
  if (file === "scripts/check-secrets.mjs" || bytes.includes(0)) return
  let content = bytes.toString("utf8")
  if (file === ".github/workflows/ci.yml") {
    content = content
      .replace(/\b(?:sk_test_ci|whsec_ci)\b/g, "")
      .replace(/postgres(?:ql)?:\/\/(?:user:password|postgres:(?:postgres|password|test))@(?:localhost|127\.0\.0\.1):\d+\/[A-Za-z0-9_-]+(?=[\s'"`]|$)/g, "")
      .replaceAll("ci-secret-with-at-least-32-characters-long", "").replaceAll("integration-secret-with-at-least-32-characters", "")
  }
  for (const pattern of patterns) {
    if (pattern.regex.test(content)) report(file, pattern.name, scope)
  }
}

function sensitiveName(file) {
  const name = file.split("/").at(-1)
  return (name.startsWith(".env") && !allowedEnvExamples.has(name)) || /^client_secret.*\.json$/i.test(name)
}

for (const file of new Set(files)) {
  if (sensitiveName(file)) report(file, "arquivo de credenciais", "cópia de trabalho")
  else {
    let bytes
    try { bytes = readFileSync(file) } catch { continue }
    scan(file, bytes, "cópia de trabalho")
  }
}

if (process.argv.includes("--history")) {
  const output = execFileSync("git", ["-c", "core.quotePath=false", "rev-list", "--objects", "--all"], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
  const paths = new Map(output.split("\n").flatMap((line) => {
    const match = /^([a-f0-9]{40,64}) (.+)$/.exec(line)
    return match ? [[match[1], match[2]]] : []
  }))
  const metadata = execFileSync("git", ["cat-file", "--batch-check"], { input: [...paths.keys()].join("\n") + "\n", encoding: "utf8", maxBuffer: 32 * 1024 * 1024 })
  let large = 0
  let batch = []
  let size = 0
  function flush() {
    if (!batch.length) return
    const bytes = execFileSync("git", ["cat-file", "--batch"], { input: batch.map(({ id }) => id).join("\n") + "\n", maxBuffer: 5 * 1024 * 1024 })
    let start = 0
    for (const { file, id, length } of batch) {
      const header = bytes.indexOf(10, start)
      if (header < 0 || bytes.toString("ascii", start, header) !== `${id} blob ${length}`) throw new Error("Resposta inesperada ao consultar o histórico Git.")
      start = header + 1
      scan(file, bytes.subarray(start, start + length), "histórico Git")
      start += length + 1
    }
    batch = []
    size = 0
  }
  for (const line of metadata.split("\n")) {
    const match = /^([a-f0-9]{40,64}) blob (\d+)$/.exec(line)
    if (!match) continue
    const [, id, rawLength] = match
    const length = Number(rawLength)
    const file = paths.get(id)
    if (sensitiveName(file)) report(file, "arquivo de credenciais", "histórico Git")
    if (length > 2 * 1024 * 1024) { large++; continue }
    if (size + length > 4 * 1024 * 1024 || batch.length >= 1000) flush()
    batch.push({ file, id, length })
    size += length
  }
  flush()
  const shallow = execFileSync("git", ["rev-parse", "--is-shallow-repository"], { encoding: "utf8" }).trim() === "true"
  console.log(`Histórico pesquisado nos refs locais. Blobs acima de 2 MiB fora da análise de conteúdo: ${large}.${shallow ? " O clone é raso." : ""}`)
}

if (findings.size) {
  console.error("Possíveis segredos (somente caminho e categoria):")
  for (const finding of findings) console.error("- " + finding)
  process.exit(1)
}

console.log("Nenhum padrão conhecido de segredo encontrado no escopo verificado.")

