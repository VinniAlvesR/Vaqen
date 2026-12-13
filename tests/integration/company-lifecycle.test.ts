import { randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const auth = vi.hoisted(() => ({ recent: true }))
vi.mock("@/lib/companies-mode", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/companies-mode")>(), companiesEnabled: () => true,
}))
vi.mock("@/services/auth", () => ({
  requireUser: async (req: NextRequest) => ({ id: req.headers.get("actor"), name: "Pessoa de teste", emailVerified: true }),
  getUserIdFromRequest: async (req: NextRequest) => req.headers.get("actor"),
}))
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async ({ headers }: { headers: Headers }) => ({
  user: { id: headers.get("actor") }, session: { createdAt: new Date(Date.now() - (auth.recent ? 0 : 900000)) },
}) } } }))
vi.mock("@/lib/rate-limit", () => ({ enforceAccountRateLimit: vi.fn(), enforceRateLimit: vi.fn() }))

const slug = randomUUID()
let db: typeof import("@/lib/prisma").prisma
let api: typeof import("@/app/api/companies/[[...path]]/route")
let org: string, owner: string, lead: string, peer: string, client: string, project: string, task: string, child: string
const request = (id: string, url: string, body?: object) => new NextRequest("https://local.example.test" + url,
  { headers: { actor: id }, ...(body && { method: "POST", body: JSON.stringify(body) }) })
const post = (id: string, body: object) => api.POST(request(id, "/api/companies/" + slug, body), { params: Promise.resolve({ path: [slug] }) })
const get = (id: string, section: string, query = "") => api.GET(request(id, "/api/companies/" + slug + "/" + section + query),
  { params: Promise.resolve({ path: [slug, ...section.split("/")] }) })

describe.skipIf(process.env.RUN_COMPANY_INTEGRATION_TESTS !== "true")("ciclo de vida e lixeira da empresa", () => {
  beforeAll(async () => {
    db = (await import("@/lib/prisma")).prisma
    api = await import("@/app/api/companies/[[...path]]/route")
    const people = await db.user.createManyAndReturn({ data: ["owner", "lead", "peer"].map(name => ({ name, email: slug + name + "@example.test" })) })
    ;[owner, lead, peer] = people.map(p => p.id)
    org = (await db.organization.create({ data: { slug, name: "Organização", ownerId: owner } })).id
    await db.organizationMember.createMany({ data: people.map(p => ({ userId: p.id, organizationId: org, role: p.id === owner ? "OWNER" : "MEMBER" })) })
    await db.user.update({ where: { id: owner }, data: { activeCompanyId: org } })
    await db.subscription.create({ data: { userId: owner, plan: "PRO", status: "ACTIVE", stripeSubscriptionId: "sub_" + slug, trialEndsAt: new Date() } })
    client = (await db.organizationRecord.create({ data: { organizationId: org, name: "Cliente", type: "CLIENT" } })).id
    project = (await db.organizationRecord.create({ data: { organizationId: org, parentId: client, name: "Projeto", type: "PROJECT" } })).id
    await db.organizationProjectMember.createMany({ data: [lead, peer].map(userId => ({ userId, organizationId: org, projectId: project, role: userId === lead ? "LEAD" : "PARTICIPANT" })) })
    task = (await db.organizationRecord.create({ data: { organizationId: org, parentId: project, projectId: project, name: "Entrega", type: "TASK", assigneeId: peer } })).id
    child = (await db.organizationRecord.create({ data: { organizationId: org, parentId: task, projectId: project, name: "Revisão", type: "CHECKLIST" } })).id
  })
  afterAll(async () => {
    if (!db || !owner) return
    await db.organization.deleteMany({ where: { ownerId: owner } })
    await db.user.deleteMany({ where: { id: { in: [owner, lead, peer] } } })
  })

  it("exibe e filtra projetos pessoais sem cliente, inclusive vazios e fora da página de tarefas", async () => {
    const { GET } = await import("@/app/api/workspace/route")
    await db.project.createMany({ data: [{ userId: owner, name: "Livre" }, { userId: peer, name: "Privado" },
      { userId: owner, name: "Apagado", deletedAt: new Date() }, { userId: owner, name: "Arquivado", archivedAt: new Date() }] })
    const workspace = async (lifecycle: string) => (await GET(request(owner, "/api/workspace?limit=1&lifecycle=" + lifecycle))).json()
    expect((await workspace("active")).unassignedProjects).toMatchObject([{ name: "Livre", openTasks: 0 }])
    expect((await workspace("archived")).unassignedProjects).toMatchObject([{ name: "Arquivado" }])
    expect((await workspace("all")).unassignedProjects).toHaveLength(2)
  })

  it("exige confirmação, preserva tarefas e devolve a fila ao reabrir", async () => {
    const command = { action: "projectCompletion", id: project, version: 0, completed: true }
    expect((await post(peer, command)).status).toBe(403)
    expect((await post(lead, command)).status).toBe(409)
    expect((await post(lead, { ...command, pending: { tasks: 1, milestones: 0 } })).status).toBe(200)
    expect((await (await get(peer, "queue", "?bucket=undated")).json()).items).toHaveLength(0)
    expect((await (await get(owner, "projects", "?lifecycle=completed")).json()).records).toMatchObject([{ id: project }])
    expect((await post(peer, { action: "edit", id: task, version: 0, changes: { completed: true } })).status).toBe(409)
    expect((await post(owner, { ...command, completed: false, version: 1 })).status).toBe(200)
    expect((await (await get(peer, "queue", "?bucket=undated")).json()).items).toMatchObject([{ id: task, completedAt: null }])
  })

  it("isola a lixeira, mantém exclusões independentes e restaura só os pais necessários", async () => {
    const move = (id: string, version: number, impact: number) => ({ action: "trash", operation: "move", items: [{ id, version }], impact })
    expect((await post(peer, move(child, 0, 0))).status).toBe(404)
    expect((await post(lead, move(child, 0, 0))).status).toBe(200)
    expect((await post(lead, move(task, 0, 1))).status).toBe(200)
    expect((await post(owner, move(client, 0, 3))).status).toBe(200)
    expect((await get(owner, "projects/" + project)).status).toBe(404)
    expect((await get(peer, "records/" + child)).status).toBe(404)
    expect((await (await get(peer, "trash")).json()).items).toHaveLength(0)
    expect((await (await get(lead, "trash", "?entity=task&q=Entrega")).json()).items).toHaveLength(1)
    const restore = { action: "trash", operation: "restore", items: [{ id: task, version: 1 }] }
    expect((await post(lead, restore)).status).toBe(403)
    expect((await post(owner, { ...restore, items: [...restore.items, { id: "missing", version: 0 }] })).status).toBe(404)
    expect((await get(owner, "records/" + task)).status).toBe(404)
    expect((await post(owner, restore)).status).toBe(200)
    expect((await get(peer, "records/" + task)).status).toBe(200)
    expect((await get(peer, "records/" + child)).status).toBe(404)
    expect((await post(lead, { ...restore, items: [{ id: child, version: 1 }] })).status).toBe(200)
  })

  it("respeita o prazo, confirma impactos e não permite excluir itens de outra equipe", async () => {
    const expired = await db.organizationRecord.create({ data: { organizationId: org, type: "PROJECT", name: "Expirado", deletedAt: new Date(Date.now() - 31 * 86400000) } })
    const archived = await db.organizationRecord.create({ data: { organizationId: org, type: "PROJECT", name: "Arquivo", archivedAt: new Date(), completedAt: new Date() } })
    const move = { action: "trash", operation: "move", items: [{ id: archived.id, version: 0 }], impact: 0 }
    expect((await post(lead, move)).status).toBe(404)
    expect((await post(owner, move)).status).toBe(200)
    const restore = { action: "trash", operation: "restore", items: [{ id: archived.id, version: 1 }] }
    expect((await post(owner, { ...restore, items: [{ id: expired.id, version: 0 }] })).status).toBe(409)
    expect(await (await post(owner, restore)).json()).toMatchObject({ restoredToArchive: true })
    const recovered = await db.organizationRecord.findUniqueOrThrow({ where: { id: archived.id } })
    expect(recovered.completedAt).toEqual(archived.completedAt)
    expect(recovered.archivedAt).toEqual(archived.archivedAt)
    expect((await post(owner, { ...move, items: [{ id: archived.id, version: 2 }] })).status).toBe(200)
    const purge = { ...move, operation: "delete", items: [{ id: archived.id, version: 3 }] }
    expect((await post(owner, purge)).status).toBe(400)
    expect((await post(owner, { ...purge, confirmation: "EXCLUIR" })).status).toBe(200)
    expect(await db.organizationRecord.findUnique({ where: { id: archived.id } })).toBeNull()
  })

  it("protege a exclusão da empresa, revoga convites e preserva a nova vaga ocupada", async () => {
    const close = { action: "deleteCompany", confirmation: "Organização" }
    expect((await post(lead, close)).status).toBe(403)
    auth.recent = false
    expect((await post(owner, close)).status).toBe(403)
    auth.recent = true
    await db.organizationInviteLink.create({ data: { organizationId: org, tokenHash: slug, remainingUses: 1, expiresAt: new Date(Date.now() + 100000) } })
    const result = await post(owner, close)
    expect(result.status).toBe(200)
    expect((await get(lead, "team")).status).toBe(404)
    expect(await db.organizationInviteLink.count({ where: { organizationId: org } })).toBe(0)
    const other = await api.POST(request(owner, "/api/companies", { action: "create", name: "Outra" }), { params: Promise.resolve({}) })
    expect(other.status).toBe(201)
    const restore = { action: "restoreCompany", deletedAt: (await result.json()).deletedAt }
    expect((await post(peer, restore)).status).toBe(404)
    expect((await post(owner, restore)).status).toBe(200)
    expect((await (await get(owner, "overview")).json()).access.mode).toBe("read-only")
    expect((await post(owner, { action: "trash", operation: "move", items: [{ id: task, version: 2 }], impact: 1 })).status).toBe(403)
    expect((await get(owner, "trash")).status).toBe(403)
  })
})
