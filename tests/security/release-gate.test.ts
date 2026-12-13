import { expect, it, vi } from "vitest"
import { allMandatoryTestsPassed } from "../../scripts/assert-security-results.mjs"
import { manualControls, readReleaseConfig, runRelease, validateDeployment, verifyEvidence } from "../../scripts/security-release.mjs"

const sha = "a".repeat(40)
const env = {
  GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REF: "refs/heads/main", GITHUB_REF_PROTECTED: "true",
  GITHUB_RUN_ATTEMPT: "1", GITHUB_SHA: sha, GITHUB_REPOSITORY: "example/vaqen", GITHUB_REPOSITORY_ID: "123", GITHUB_RUN_ID: "9",
  GITHUB_ACTOR: "operator", GITHUB_TRIGGERING_ACTOR: "operator",
  RELEASE_EVIDENCE_ISSUE: "7", RELEASE_STAGING_ID: "dpl_stage", RELEASE_PRODUCTION_ID: "dpl_candidate",
  RELEASE_STAGING_PROJECT: "prj_stage", RELEASE_PRODUCTION_PROJECT: "prj_release", RELEASE_STAGING_HOST: "staging.example.test",
  RELEASE_PRODUCTION_HOST: "vaqen.work", RELEASE_VERCEL_TOKEN: "synthetic", GH_TOKEN: "synthetic",
  PLAYWRIGHT_BASE_URL: "https://staging.example.test",
}
const config = readReleaseConfig(env)
const issue = { body: [`SHA: ${sha}`, "Homologação: dpl_stage", "Produção: dpl_candidate", ...manualControls.map((control) => `- [x] ${control}: evidência fictícia registrada`)].join("\n") }
const evidence = verifyEvidence(issue, config)
const phrase = `LIBERAR ${sha} dpl_stage dpl_candidate ${evidence}`
const gitSource = { type: "github", sha, ref: "main", repoId: 123 }
const candidate = { projectId: "prj_release", id: "dpl_candidate", readyState: "READY", target: "production", readySubstate: "STAGED", aliasAssigned: false, gitSource }
const environment = { name: "security-production", id: 2, protection_rules: [{ type: "required_reviewers", prevent_self_review: true, reviewers: [{}] }], deployment_branch_policy: { protected_branches: true } }
const approval = { state: "approved", comment: phrase, user: { login: "reviewer" }, environments: [{ name: "security-production", id: 2 }] }

function fixtures({ reviews = [approval], policy = environment, changeEvidence = false, changeHead = false } = {}) {
  let promoted = false
  let headChecks = 0
  return vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(String(input))
    const path = url.pathname
    if (path.endsWith("/branches/main")) return Response.json({ protected: true, commit: { sha: changeHead && ++headChecks > 1 ? "b".repeat(40) : sha } })
    if (path === "/v13/deployments/dpl_candidate") return Response.json(candidate)
    if (path === "/v13/deployments/dpl_stage") return Response.json({ id: "dpl_stage", projectId: "prj_stage", readyState: "READY", gitSource })
    if (path.endsWith("/issues/7")) return Response.json(changeEvidence ? { body: `${issue.body}\nEvidência alterada.` } : issue)
    if (path.endsWith("/environments/security-production")) return Response.json(policy)
    if (path.endsWith("/approvals")) return Response.json(reviews)
    if (path === "/v4/aliases/staging.example.test") return Response.json({ deploymentId: "dpl_stage", projectId: "prj_stage" })
    if (path === "/v4/aliases/vaqen.work") return Response.json({ deploymentId: promoted ? "dpl_candidate" : "dpl_previous", projectId: "prj_release" })
    if (path === "/v10/projects/prj_release/promote/dpl_candidate" && options?.method === "POST") { promoted = true; return new Response(null, { status: 204 }) }
    if (url.hostname === "vaqen.work" && path === "/api/health") return Response.json({ status: "ok" })
    if (url.hostname === "vaqen.work" && path === "/") return new Response("Vaqen", { headers: {
      "strict-transport-security": "max-age=63072000; includeSubDomains", "content-security-policy": "default-src 'self'; frame-ancestors 'none'", "x-content-type-options": "nosniff",
    } })
    return new Response(null, { status: 404 })
  })
}

it("só compara deployments do mesmo commit, repositório e projeto, e rejeita produção já publicada", () => {
  expect(() => validateDeployment(candidate, config, false)).not.toThrow()
  expect(() => validateDeployment({ ...candidate, gitSource: { ...gitSource, sha: "b".repeat(40) } }, config, false)).toThrow()
  expect(() => validateDeployment({ ...candidate, projectId: "prj_other" }, config, false)).toThrow()
  expect(() => validateDeployment({ ...candidate, aliasAssigned: true }, config, false)).toThrow()
  expect(() => readReleaseConfig({ ...env, GITHUB_EVENT_NAME: "pull_request" })).toThrow()
  expect(() => readReleaseConfig({ ...env, GITHUB_RUN_ATTEMPT: "2" })).toThrow()
  expect(() => readReleaseConfig({ ...env, GITHUB_ACTOR: "" })).toThrow()
})

it("sela somente evidência completa e vinculada ao domínio aprovado em homologação", async () => {
  const request = fixtures()
  expect(await runRelease("seal", env, request)).toMatchObject({ evidence })
  expect(() => verifyEvidence({ body: issue.body.replace("[x] web-push", "[ ] web-push") }, config)).toThrow(/web-push/)
  expect(() => verifyEvidence({ body: `${issue.body}\nSHA: outro` }, config)).toThrow(/SHA/)
  await expect(runRelease("staging", { ...env, PLAYWRIGHT_BASE_URL: "https://vaqen.work" }, request)).rejects.toThrow(/domínio aprovado/)
})

it("não promove com evidência alterada, proteção ausente, autoaprovação ou main desatualizada", async () => {
  for (const request of [fixtures({ changeEvidence: true }), fixtures({ reviews: [] }), fixtures({ policy: { ...environment, protection_rules: [] } }), fixtures({ reviews: [{ ...approval, user: { login: env.GITHUB_ACTOR } }] }), fixtures({ changeHead: true })]) {
    await expect(runRelease("promote", { ...env, VERIFIED_EVIDENCE: evidence }, request)).rejects.toThrow()
    expect(request.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false)
  }
})

it("promove somente o candidato aprovado e faz smoke público sem credenciais", async () => {
  const request = fixtures()
  await expect(runRelease("promote", { ...env, VERIFIED_EVIDENCE: evidence }, request)).resolves.toMatchObject({ message: expect.stringContaining("verificações públicas concluídas") })
  expect(request.mock.calls.filter(([, options]) => options?.method === "POST").map(([url]) => new URL(String(url)).pathname)).toEqual(["/v10/projects/prj_release/promote/dpl_candidate"])
  for (const [, options] of request.mock.calls.filter(([url]) => new URL(String(url)).hostname === "vaqen.work")) {
    expect(new Headers(options?.headers).has("Authorization")).toBe(false)
  }
})

it("bloqueia relatórios sem testes, com skip e com resultado instável", () => {
  expect(allMandatoryTestsPassed("integration", { success: true, numTotalTests: 2, numPassedTests: 2, numPendingTests: 0, numFailedTests: 0 })).toBe(true)
  expect(allMandatoryTestsPassed("integration", { success: true, numTotalTests: 2, numPassedTests: 1, numPendingTests: 1, numFailedTests: 0 })).toBe(false)
  const stats = { expected: 2, skipped: 0, unexpected: 0, flaky: 0 }
  expect(allMandatoryTestsPassed("playwright", { stats, errors: [] })).toBe(true)
  for (const newStats of [{ expected: 0 }, { skipped: 1 }, { flaky: 1 }]) expect(allMandatoryTestsPassed("playwright", { stats: { ...stats, ...newStats }, errors: [] })).toBe(false)
})
