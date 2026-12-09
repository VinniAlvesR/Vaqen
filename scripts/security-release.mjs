import { createHash } from "node:crypto"
import { appendFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

const prodEnvironment = "security-production"
const prodDomains = new Set(["vaqen.work", "www.vaqen.work"])
const deploymentId = /^dpl_[a-zA-Z0-9]+$/
const projectId = /^prj_[a-zA-Z0-9]+$/
const digest = /^[a-f0-9]{64}$/
export const manualControls = ["mfa-e-acessos", "isolamento-e-segredos", "https-e-cabecalhos", "google-oauth", "web-push", "stripe-teste", "restauracao-neon", "alertas-e-incidentes", "sem-bloqueadores"]

function requireControl(ok, reason) {
  if (!ok) throw new Error(reason)
}

export function readReleaseConfig(env) {
  requireControl(env.GITHUB_ACTIONS === "true" && env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.GITHUB_REF === "refs/heads/main" && env.GITHUB_REF_PROTECTED === "true", "A publicação exige execução manual do CI na main protegida.")
  requireControl(env.GITHUB_RUN_ATTEMPT === "1", "Use uma nova execução para uma nova aprovação.")
  requireControl(/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? "") && /^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPOSITORY ?? "") && /^\d+$/.test(env.GITHUB_REPOSITORY_ID ?? "") && /^\d+$/.test(env.GITHUB_RUN_ID ?? ""), "Identidade da execução indisponível.")
  requireControl(env.GITHUB_ACTOR?.trim() && env.GITHUB_TRIGGERING_ACTOR?.trim(), "Operador da execução indisponível.")
  requireControl(/^[1-9]\d{0,9}$/.test(env.RELEASE_EVIDENCE_ISSUE ?? ""), "Informe o número da issue de evidências.")
  requireControl(deploymentId.test(env.RELEASE_STAGING_ID ?? "") && deploymentId.test(env.RELEASE_PRODUCTION_ID ?? "") && env.RELEASE_STAGING_ID !== env.RELEASE_PRODUCTION_ID, "Informe IDs distintos para os dois deployments Vercel.")
  requireControl(projectId.test(env.RELEASE_STAGING_PROJECT ?? "") && projectId.test(env.RELEASE_PRODUCTION_PROJECT ?? "") && env.RELEASE_STAGING_PROJECT !== env.RELEASE_PRODUCTION_PROJECT, "Use projetos Vercel distintos para homologação e produção.")
  requireControl([env.RELEASE_STAGING_VERCEL_TEAM, env.RELEASE_PRODUCTION_VERCEL_TEAM].every((team) => !team || /^team_[a-zA-Z0-9]+$/.test(team)), "Identificador da equipe Vercel inválido.")
  const stageHost = env.RELEASE_STAGING_HOST ?? ""
  requireControl(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(stageHost) && !prodDomains.has(stageHost), "Configure o domínio dedicado à homologação.")
  requireControl(prodDomains.has(env.RELEASE_PRODUCTION_HOST), "Configure o domínio oficial de produção.")
  return {
    sha: env.GITHUB_SHA, repo: env.GITHUB_REPOSITORY, repoId: env.GITHUB_REPOSITORY_ID, runId: env.GITHUB_RUN_ID,
    actor: env.GITHUB_ACTOR, triggeringActor: env.GITHUB_TRIGGERING_ACTOR, issue: env.RELEASE_EVIDENCE_ISSUE,
    stagingId: env.RELEASE_STAGING_ID, productionId: env.RELEASE_PRODUCTION_ID,
    stagingProject: env.RELEASE_STAGING_PROJECT, productionProject: env.RELEASE_PRODUCTION_PROJECT,
    stageHost, prodHost: env.RELEASE_PRODUCTION_HOST, stagingTeam: env.RELEASE_STAGING_VERCEL_TEAM, productionTeam: env.RELEASE_PRODUCTION_VERCEL_TEAM,
  }
}

export function validateDeployment(deployment, config, stage) {
  requireControl(deployment?.id === (stage ? config.stagingId : config.productionId)
    && deployment.projectId === (stage ? config.stagingProject : config.productionProject)
    && deployment.readyState === "READY", "Deployment incorreto ou não está READY.")
  const git = deployment.gitSource
  requireControl(git?.type === "github" && git.sha === config.sha && git.ref === "main" && String(git.repoId) === config.repoId, "A Vercel não comprovou a origem e o SHA do commit candidato.")
  if (!stage) {
    requireControl(deployment.target === "production" && deployment.readySubstate === "STAGED" && deployment.aliasAssigned === false,
      "O candidato de produção deve estar STAGED e ainda sem o domínio público.")
  }
}

export function verifyEvidence(issue, config) {
  requireControl(typeof issue?.body === "string" && issue.body.length <= 48_000 && !issue.pull_request, "Registre a evidência numa issue do repositório.")
  const lines = issue.body.split(/\r?\n/)
  for (const [key, value] of [["SHA", config.sha], ["Homologação", config.stagingId], ["Produção", config.productionId]]) {
    const entries = lines.filter((line) => line.startsWith(`${key}:`))
    requireControl(entries.length === 1 && entries[0] === `${key}: ${value}`, `Identificação ausente ou divergente na issue: ${key}.`)
  }
  for (const control of manualControls) {
    const entries = lines.filter((line) => new RegExp(`^- \\[[ xX]\\] ${control}:`).test(line))
    const prefix = `- [x] ${control}: `
    requireControl(entries.length === 1 && entries[0].startsWith(prefix) && entries[0].slice(prefix.length).trim().length >= 12, `Falta evidência aprovada: ${control}.`)
  }
  return createHash("sha256").update(issue.body).digest("hex")
}

export function verifyApproval(environment, reviews, config, phrase) {
  const rule = environment?.protection_rules?.find((item) => item.type === "required_reviewers")
  requireControl(environment?.name === prodEnvironment && Number.isInteger(environment.id) && rule?.prevent_self_review === true
    && rule.reviewers?.length > 0 && environment.deployment_branch_policy?.protected_branches === true,
  "O ambiente de produção precisa exigir revisores independentes e branches protegidas.")
  const relevant = Array.isArray(reviews) ? reviews.filter((review) => review.environments?.some(({ id, name }) => id === environment.id && name === prodEnvironment)) : []
  const sameActor = (review) => [config.actor, config.triggeringActor].some((name) => name?.toLowerCase() === review.user?.login?.toLowerCase())
  requireControl(!relevant.some(({ state }) => state === "rejected") && relevant.some((review) => review.state === "approved" && review.comment?.trim() === phrase && review.user?.login && !sameActor(review)),
    "Falta aprovação independente para esta execução, estes deployments e esta evidência.")
}

export async function runRelease(mode, env, request = fetch) {
  const config = readReleaseConfig(env)
  requireControl(["staging", "seal", "promote"].includes(mode), "Modo de publicação desconhecido.")
  requireControl(env.RELEASE_VERCEL_TOKEN?.trim() && env.GH_TOKEN?.trim(), "Credenciais do ambiente protegido indisponíveis.")
  const api = async (url, token, label, method = "GET") => {
    let response
    try {
      response = await request(url, { method, redirect: "error", signal: AbortSignal.timeout(12_000), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), Accept: "application/json" } })
    } catch { throw new Error(`Não foi possível consultar ${label}.`) }
    requireControl(response.ok, `${label} recusou a operação (HTTP ${response.status}).`)
    if (method === "POST") return null
    try { return await response.json() } catch { throw new Error(`Resposta inválida de ${label}.`) }
  }
  const gh = (path) => api(`https://api.github.com/repos/${config.repo}${path}`, env.GH_TOKEN, "GitHub")
  const vercel = (path, git = false, method = "GET") => {
    const url = new URL(path, "https://api.vercel.com")
    const team = mode === "promote" ? config.productionTeam : config.stagingTeam
    if (team) url.searchParams.set("teamId", team)
    if (git) url.searchParams.set("withGitRepoInfo", "true")
    return api(url, env.RELEASE_VERCEL_TOKEN, "Vercel", method)
  }
  const head = await gh("/branches/main")
  requireControl(head?.protected === true && head.commit?.sha === config.sha, "A main mudou ou não está protegida. Abra uma nova execução.")
  const deployment = await vercel(`/v13/deployments/${mode === "promote" ? config.productionId : config.stagingId}`, true)
  validateDeployment(deployment, config, mode !== "promote")

  if (mode !== "promote") {
    requireControl(env.PLAYWRIGHT_BASE_URL === `https://${config.stageHost}`, "A URL do Playwright não é o domínio aprovado.")
    const alias = await vercel(`/v4/aliases/${config.stageHost}`)
    requireControl(alias?.projectId === config.stagingProject && alias.deploymentId === config.stagingId && !alias.redirect, "O domínio de homologação não está ligado ao candidato informado.")
    if (mode === "staging") return { message: "Homologação vinculada ao SHA e deployment informados." }
  }

  const evidence = verifyEvidence(await gh(`/issues/${config.issue}`), config)
  const phrase = `LIBERAR ${config.sha} ${config.stagingId} ${config.productionId} ${evidence}`
  const summary = `SHA: ${config.sha}\n\nHomologação: ${config.stagingId}\n\nProdução: ${config.productionId}\n\nEvidências: https://github.com/${config.repo}/issues/${config.issue}\n\nComentário obrigatório na aprovação:\n\n\`${phrase}\`\n`
  if (mode === "seal") return { message: "Homologação concluída. Aguardando aprovação humana.", evidence, summary }

  requireControl(digest.test(env.VERIFIED_EVIDENCE ?? "") && env.VERIFIED_EVIDENCE === evidence, "A evidência mudou ou não foi selada pela homologação.")
  const environment = await gh(`/environments/${prodEnvironment}`)
  const reviews = await gh(`/actions/runs/${config.runId}/approvals`)
  verifyApproval(environment, reviews, config, phrase)
  const previous = await vercel(`/v4/aliases/${config.prodHost}`)
  requireControl(previous.projectId === config.productionProject && deploymentId.test(previous.deploymentId ?? "") && previous.deploymentId !== config.productionId && !previous.redirect,
    "O domínio de produção não está ligado a um deployment anterior válido.")
  const currentHead = await gh("/branches/main")
  requireControl(currentHead?.protected === true && currentHead.commit?.sha === config.sha, "A main mudou durante a aprovação. Abra uma nova execução.")
  // Save these identifiers before the POST so an ambiguous provider outcome is diagnosable.
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\nRollback candidato: ${previous.deploymentId}\n`)
  await vercel(`/v10/projects/${config.productionProject}/promote/${config.productionId}`, false, "POST")
  let live = false
  for (let attempt = 0; attempt < 8; attempt++) {
    const alias = await vercel(`/v4/aliases/${config.prodHost}`)
    if (alias?.deploymentId === config.productionId && alias.projectId === config.productionProject && !alias.redirect) { live = true; break }
    if (attempt < 7) await new Promise((resolve) => setTimeout(resolve, 5_000))
  }
  requireControl(live, "A troca de domínio não foi confirmada. Confira a Vercel e o rollback registrado; não repita a promoção sem investigar.")
  const health = await api(`https://${config.prodHost}/api/health`, null, "saúde pública")
  requireControl(health?.status === "ok", "O smoke público reprovou após a promoção. Avalie o rollback registrado.")
  let home
  try { home = await request(`https://${config.prodHost}/`, { method: "GET", redirect: "error", signal: AbortSignal.timeout(12_000) }) }
  catch { throw new Error("Não foi possível verificar o site após a promoção. Avalie o rollback registrado.") }
  const csp = home.headers.get("content-security-policy") ?? ""
  const hsts = /(?:^|;)\s*max-age=(\d+)(?:;|$)/i.exec(home.headers.get("strict-transport-security") ?? "")
  requireControl(home.ok && Number(hsts?.[1]) >= 31_536_000
    && home.headers.get("x-content-type-options") === "nosniff" && csp.includes("frame-ancestors 'none'") && !csp.includes("'unsafe-eval'"),
  "Os cabeçalhos obrigatórios não foram confirmados. Avalie o rollback registrado.")
  return { message: "Promoção e verificações públicas concluídas." }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await runRelease(process.argv[2], process.env)
    if (result.evidence) {
      requireControl(process.env.GITHUB_OUTPUT && process.env.GITHUB_STEP_SUMMARY, "O CI não disponibilizou os arquivos da etapa.")
      appendFileSync(process.env.GITHUB_OUTPUT, `evidence=${result.evidence}\n`)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.summary)
    }
    console.log(result.message)
  } catch (error) {
    console.error(`Liberação bloqueada: ${error instanceof Error ? error.message : "falha inesperada"}`)
    process.exitCode = 1
  }
}
