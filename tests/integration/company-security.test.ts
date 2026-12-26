import { randomUUID } from "node:crypto"
import JSZip from "jszip"
import { NextRequest } from "next/server"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

const sessions = vi.hoisted(() => new Map<string, { id: string; name: string; email: string; emailVerified: boolean }>())
vi.mock("@/lib/companies-mode", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/companies-mode")>(), companiesEnabled: () => true,
}))
vi.mock("@/services/auth", () => ({
  requireUser: (request: NextRequest) => sessions.get(request.headers.get("x-test-session") ?? "") ?? null,
  getUserIdFromRequest: (request: NextRequest) => sessions.get(request.headers.get("x-test-session") ?? "")?.id ?? null,
}))
vi.mock("@/lib/rate-limit", () => ({ enforceAccountRateLimit: vi.fn(), enforceRateLimit: vi.fn() }))

const stamp = randomUUID()
const slug = `security-${stamp}`
const otherSlug = `${slug}-other`
const roles = ["owner", "admin", "peerAdmin", "member", "lead", "participant", "outsider"] as const
type Role = typeof roles[number]
type Api = typeof import("@/app/api/companies/[[...path]]/route")
let prisma: typeof import("@/lib/prisma")["prisma"]
let companyApi: Api
let ids: Record<Role, string>
let companyId: string
let otherId: string
let clientId: string
let projectId: string
let taskId: string
let foreignProjectId: string
let inviteId: string

function browserRequest(role: Role, url: string, data?: object) {
  return new NextRequest(`https://local.example.test${url}`, {
    headers: { "x-test-session": ids[role] },
    ...(data && { method: "POST", body: JSON.stringify(data) }),
  })
}

function get(role: Role, path: string[], query = "") {
  return companyApi.GET(browserRequest(role, `/api/companies/${path.join("/")}${query}`), { params: Promise.resolve({ path }) })
}

function post(role: Role, data: object, company = slug) {
  return companyApi.POST(browserRequest(role, `/api/companies/${company}`, data), { params: Promise.resolve({ path: [company] }) })
}

describe.skipIf(process.env.RUN_COMPANY_INTEGRATION_TESTS !== "true")("fronteiras de autorização das empresas", () => {
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma
    companyApi = await import("@/app/api/companies/[[...path]]/route")
    const people = await prisma.user.createManyAndReturn({
      data: roles.map((role) => ({ name: role, email: `${slug}-${role.toLowerCase()}@example.test`, emailVerified: true })),
    })
    ids = Object.fromEntries(people.map((person) => [person.name, person.id])) as Record<Role, string>
    people.forEach((person) => sessions.set(person.id, person))
    const organization = await prisma.organization.create({ data: { name: "Equipe de teste", slug, ownerId: ids.owner } })
    companyId = organization.id
    const other = await prisma.organization.create({ data: { name: "Outra equipe", slug: otherSlug, ownerId: ids.outsider } })
    otherId = other.id
    await prisma.organizationMember.createMany({ data: roles.map((role) => ({
      organizationId: role === "outsider" ? otherId : companyId, userId: ids[role],
      role: role === "owner" || role === "outsider" ? "OWNER" : role === "admin" || role === "peerAdmin" ? "ADMIN" : "MEMBER",
    })) })
    await prisma.user.update({ where: { id: ids.owner }, data: { activeCompanyId: companyId } })
    await prisma.subscription.create({ data: { userId: ids.owner, plan: "PRO", status: "ACTIVE", stripeSubscriptionId: `test-${stamp}`, trialEndsAt: new Date() } })
    clientId = (await prisma.organizationRecord.create({ data: { organizationId: companyId, type: "CLIENT", name: "Cliente compartilhado" } })).id
    projectId = (await prisma.organizationRecord.create({ data: {
      organizationId: companyId, parentId: clientId, type: "PROJECT", visibility: "RESTRICTED", name: "Projeto reservado",
    } })).id
    foreignProjectId = (await prisma.organizationRecord.create({ data: { organizationId: otherId, type: "PROJECT", name: "Projeto da outra equipe" } })).id
    taskId = (await prisma.organizationRecord.create({ data: {
      organizationId: companyId, parentId: projectId, projectId, type: "TASK", name: "Tarefa reservada",
    } })).id
    await prisma.organizationProjectMember.createMany({ data: [
      { organizationId: companyId, projectId, userId: ids.lead, role: "LEAD" },
      { organizationId: companyId, projectId, userId: ids.participant, role: "PARTICIPANT" },
    ] })
    await prisma.organizationEvent.create({ data: { organizationId: companyId, recordId: taskId, authorName: "Titular de teste", authorId: ids.owner, kind: "Comentou", message: "Histórico reservado" } })
    inviteId = (await prisma.organizationInvite.create({ data: {
      organizationId: companyId, targetUserId: ids.outsider, email: sessions.get(ids.outsider)!.email,
      tokenHash: stamp, expiresAt: new Date(Date.now() + 300_000),
    } })).id
  }, 60_000)

  afterAll(async () => {
    sessions.clear()
    if (!prisma) return
    await prisma.organization.deleteMany({ where: { slug: { in: [slug, otherSlug] } } })
    await prisma.user.deleteMany({ where: { email: { startsWith: `${slug}-`, endsWith: "@example.test" } } })
  })

  it("isola empresas e aplica a mesma visibilidade aos detalhes, históricos e contadores", async () => {
    const inaccessible = await get("outsider", [slug, "overview"])
    expect(inaccessible.status).toBe(404)
    expect(inaccessible.headers.get("cache-control")).toBe("private, no-store")
    expect((await get("owner", [slug, "projects", foreignProjectId])).status).toBe(404)
    expect((await get("member", [slug, "records", taskId])).status).toBe(404)
    expect((await get("member", [slug, "history", taskId])).status).toBe(404)
    expect(await (await get("member", [slug, "projects"], `?parentId=${clientId}`)).json()).toMatchObject({ records: [] })
    expect(await (await get("member", [slug, "overview"])).json()).toMatchObject({ activeProjects: 0, unassigned: 0 })
    for (const actor of ["owner", "admin", "lead", "participant"] as const) {
      expect((await get(actor, [slug, "history", taskId])).status).toBe(200)
      expect(await (await get(actor, [slug, "overview"])).json()).toMatchObject({ activeProjects: 1, unassigned: 1 })
    }
  })

  it("separa edição de tarefas, administração de projetos e administração da empresa", async () => {
    expect((await post("member", { action: "comment", id: taskId, message: "Não deve ser publicado" })).status).toBe(404)
    expect((await post("participant", { action: "comment", id: taskId, message: "Comentário autorizado" })).status).toBe(200)
    expect((await post("participant", { action: "projectMember", projectId, userId: ids.member, role: "PARTICIPANT" })).status).toBe(403)
    expect((await post("lead", { action: "projectMember", projectId, userId: ids.outsider, role: "PARTICIPANT" })).status).toBe(404)
    expect((await post("admin", { action: "role", userId: ids.member, role: "ADMIN" })).status).toBe(403)
    expect((await post("admin", { action: "remove", userId: ids.peerAdmin })).status).toBe(403)
    expect(await prisma.organizationEvent.count({ where: { organizationId: companyId, recordId: taskId, kind: "Comentou" } })).toBe(2)
  })

  it("limita convites ao destinatário ou a quem os administra e revoga acesso de ex-membros", async () => {
    expect((await get("member", [slug, "invites"])).status).toBe(403)
    const manager = await get("admin", [slug, "invites"])
    expect(manager.status).toBe(200)
    expect(await manager.json()).toMatchObject({ direct: [{ id: inviteId }] })
    expect(await (await get("member", ["received"])).json()).toMatchObject({ invites: [] })
    expect((await post("member", { action: "acceptDirect", id: inviteId })).status).toBe(404)
    expect(await (await get("outsider", ["received"])).json()).toMatchObject({ invites: [{ id: inviteId }] })
    expect((await post("owner", { action: "remove", userId: ids.participant })).status).toBe(200)
    expect((await get("participant", [slug, "history", taskId])).status).toBe(404)
    expect((await post("participant", { action: "comment", id: taskId, message: "Não deve ser publicado" })).status).toBe(404)
  })

  it("aplica a mesma autorização ao CSV de trabalho da empresa", async () => {
    const { GET } = await import("@/app/api/workspace/route")
    const url = `/api/workspace?transfer=export&entity=task&company=${slug}&parent=${projectId}`
    const outsider = await GET(browserRequest("outsider", url))
    expect(outsider.status).toBe(403)
    expect(outsider.headers.get("cache-control")).toBe("private, no-store")
    const member = await GET(browserRequest("member", url))
    expect(await member.text()).not.toContain("Tarefa reservada")
    const lead = await GET(browserRequest("lead", url))
    expect(lead.status).toBe(200)
    expect(await lead.text()).toContain("Tarefa reservada")
  })

  it("mantém dados de outras contas e das empresas fora da exportação pessoal", async () => {
    const { GET } = await import("@/app/api/account/export/route")
    await prisma.client.createMany({ data: [
      { userId: ids.owner, name: `Meu cliente ${stamp}` },
      { userId: ids.outsider, name: `Cliente da outra conta ${stamp}` },
    ] })
    const response = await GET(browserRequest("owner", "/api/account/export"))
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    const archive = await JSZip.loadAsync(await response.arrayBuffer())
    const json = await archive.file("vaqen-dados.json")!.async("string")
    expect(json).toContain(`Meu cliente ${stamp}`)
    expect(json).not.toContain(`Cliente da outra conta ${stamp}`)
    expect(json).not.toContain("Cliente compartilhado")
    expect(json).not.toContain("Histórico reservado")
    expect(json).not.toContain("stripeSubscriptionId")
  })
})
