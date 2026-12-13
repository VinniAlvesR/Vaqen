import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { GET, POST } from "@/app/api/companies/[[...path]]/route"
import { importWork, reuseWork } from "@/lib/work-transfer"

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  accountLimit: vi.fn(),
  transaction: vi.fn(),
  findOrganization: vi.fn(),
  countOrganizations: vi.fn(),
  createOrganization: vi.fn(),
  updateOrganization: vi.fn(),
  findMembership: vi.fn(),
  query: vi.fn(),
  findInvite: vi.fn(),
  countMembers: vi.fn(),
  createMember: vi.fn(),
  deleteInvite: vi.fn(),
  findRecord: vi.fn(),
  listRecords: vi.fn(),
  updateRecord: vi.fn(),
  findLink: vi.fn(),
  updateLink: vi.fn(),
  findUser: vi.fn(),
  findOwnerPlan: vi.fn(),
  updateUser: vi.fn(),
  clearSlot: vi.fn(),
  updateMember: vi.fn(),
  countInvites: vi.fn(),
  aggregateLinks: vi.fn(),
  createLink: vi.fn(),
  revokeLink: vi.fn(),
  scope: vi.fn(),
}))

vi.mock("@/lib/companies-mode", () => ({ companiesEnabled: () => true }))
vi.mock("@/services/auth", () => ({ requireUser: mocks.requireUser }))
vi.mock("@/lib/rate-limit", () => ({ enforceAccountRateLimit: mocks.accountLimit }))
vi.mock("@/lib/email", () => ({ sendAuthEmail: vi.fn() }))
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }))

const tx = {
  $queryRaw: mocks.query,
  organization: { findFirst: mocks.findOrganization, count: mocks.countOrganizations, create: mocks.createOrganization, update: mocks.updateOrganization },
  organizationMember: { findUnique: mocks.findMembership, findFirst: mocks.scope, count: mocks.countMembers, create: mocks.createMember, update: mocks.updateMember },
  organizationInvite: { findFirst: mocks.findInvite, delete: mocks.deleteInvite, deleteMany: vi.fn(), count: mocks.countInvites },
  organizationInviteLink: { findFirst: mocks.findLink, update: mocks.updateLink, aggregate: mocks.aggregateLinks, create: mocks.createLink, deleteMany: mocks.revokeLink },
  user: { findFirst: mocks.findUser, findUnique: mocks.findOwnerPlan, update: mocks.updateUser, updateMany: mocks.clearSlot },
  organizationRecord: { findFirst: mocks.findRecord, findUnique: mocks.findRecord, findMany: mocks.listRecords, updateMany: mocks.updateRecord },
}

const context = (...path: string[]) => ({ params: Promise.resolve({ path }) })
const ownerPlan = { activeCompanyId: "company", subscription: { plan: "PRO", status: "ACTIVE", stripeSubscriptionId: "sub-test" } }
const company = { id: "company", name: "Empresa", memberLimit: 10, ownerId: "owner" }
function command(body: object) {
  return new NextRequest("http://localhost/api/companies/test", { method: "POST", body: JSON.stringify(body) })
}

describe("autorização do piloto empresarial", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.requireUser.mockResolvedValue({ id: "actor", name: "Pessoa", email: "actor@example.test", emailVerified: true })
    mocks.transaction.mockImplementation(async (run) => run(tx))
    mocks.query.mockImplementation(async (sql: TemplateStringsArray) => sql.join("").includes('FROM "OrganizationMember"') ? [{ userId: "actor", role: "MEMBER" }] : [company])
    mocks.findOrganization.mockResolvedValue({ ...company, owner: ownerPlan })
    mocks.findOwnerPlan.mockResolvedValue(ownerPlan)
  })

  it("exige sessão ao consultar a empresa", async () => {
    mocks.requireUser.mockResolvedValue(null)
    const response = await GET(new NextRequest("http://localhost/api/companies/test/work"), context("test", "work"))
    expect(response.status).toBe(401)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("oculta a empresa de quem não faz parte dela", async () => {
    mocks.findOrganization.mockResolvedValue(null)
    const response = await GET(new NextRequest("http://localhost/api/companies/test/work"), context("test", "work"))
    expect(response.status).toBe(404)
    expect(mocks.findOrganization).toHaveBeenCalledWith(expect.objectContaining({ where: { slug: "test", deletedAt: null, members: { some: { userId: "actor" } } } }))
  })

  it("impede aceitar com um e-mail diferente", async () => {
    mocks.findInvite.mockResolvedValue({ email: "other@example.test" })
    const response = await POST(command({ action: "accept", token: "a".repeat(64) }), context("test"))
    expect(response.status).toBe(403)
    expect(mocks.findMembership).not.toHaveBeenCalled()
  })

  it("restringe o registro pesquisado ao espaço atual", async () => {
    mocks.findRecord.mockResolvedValue(null)
    const response = await POST(command({ action: "edit", id: "other-record", version: 0, changes: { name: "Outro nome" } }), context("test"))
    expect(response.status).toBe(404)
    expect(mocks.findRecord).toHaveBeenCalledWith({ where: { organizationId_id: { organizationId: "company", id: "other-record" } } })
    expect(mocks.updateRecord).not.toHaveBeenCalled()
  })

  it("consome o convite após adicionar a conta verificada", async () => {
    mocks.findInvite.mockResolvedValue({ id: "invite", email: "actor@example.test" })
    mocks.countMembers.mockResolvedValue(9)
    const response = await POST(command({ action: "accept", token: "a".repeat(64) }), context("test"))
    expect(response.status).toBe(200)
    expect(mocks.createMember).toHaveBeenCalledWith({ data: { organizationId: "company", userId: "actor" } })
    expect(mocks.deleteInvite).toHaveBeenCalledWith({ where: { id: "invite" } })
  })

  it("preserva o convite se a equipe já estiver cheia", async () => {
    mocks.findInvite.mockResolvedValue({ id: "invite", email: "actor@example.test" })
    mocks.countMembers.mockResolvedValue(10)
    const response = await POST(command({ action: "accept", token: "a".repeat(64) }), context("test"))
    expect(response.status).toBe(409)
    expect(mocks.createMember).not.toHaveBeenCalled()
    expect(mocks.deleteInvite).not.toHaveBeenCalled()
  })

  it("busca apenas uma conta verificada pelo e-mail completo", async () => {
    mocks.findMembership.mockResolvedValue({ role: "ADMIN" })
    mocks.findUser.mockResolvedValue({ id: "recipient", name: "Pessoa convidada" })
    const response = await POST(command({ action: "lookup", email: "RECIPIENT@example.test" }), context("test"))
    expect(await response.json()).toMatchObject({ user: { id: "recipient", name: "Pessoa convidada" } })
    expect(mocks.accountLimit).toHaveBeenCalledWith("company-lookup", "actor", "lookup")
    expect(mocks.findUser).toHaveBeenCalledWith({
      where: { email: { equals: "recipient@example.test", mode: "insensitive" }, emailVerified: true },
      select: { id: true, name: true },
    })
  })

  it("impede que membros comuns façam buscas para convidar pessoas", async () => {
    mocks.findMembership.mockResolvedValue({ role: "MEMBER" })
    expect((await POST(command({ action: "lookup", email: "other@example.test" }), context("test"))).status).toBe(403)
    expect(mocks.findUser).not.toHaveBeenCalled()
  })

  it("bloqueia novas consultas na cota da conta antes de consultar o banco", async () => {
    mocks.accountLimit.mockResolvedValue(new Response(null, { status: 429 }))
    expect((await POST(command({ action: "lookup", email: "other@example.test" }), context("test"))).status).toBe(429)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("vincula aceite direto ao destinatário autenticado", async () => {
    expect((await POST(command({ action: "acceptDirect", id: "invite" }), context("test"))).status).toBe(404)
    expect(mocks.findInvite).toHaveBeenCalledWith({
      where: { organizationId: "company", id: "invite", targetUserId: "actor", expiresAt: { gt: expect.any(Date) } },
    })
    expect(mocks.createMember).not.toHaveBeenCalled()
  })

  it("desconta um uso ao admitir uma nova conta pelo link", async () => {
    mocks.findLink.mockResolvedValue({ id: "link", remainingUses: 1 })
    mocks.countMembers.mockResolvedValue(9)
    const result = await POST(command({ action: "accept", token: "b".repeat(64) }), context("test"))
    expect(result.status).toBe(200)
    expect(mocks.createMember).toHaveBeenCalledWith({ data: { organizationId: "company", userId: "actor" } })
    expect(mocks.updateLink).toHaveBeenCalledWith({ where: { id: "link" }, data: { remainingUses: { decrement: 1 } } })
  })

  it("permite que um membro existente volte pelo link sem gastar um uso", async () => {
    mocks.findLink.mockResolvedValue({ id: "link", remainingUses: 0 })
    mocks.findMembership.mockResolvedValue({ role: "MEMBER" })
    const response = await POST(command({ action: "accept", token: "b".repeat(64) }), context("test"))
    expect(response.status).toBe(200)
    expect(mocks.createMember).not.toHaveBeenCalled()
    expect(mocks.updateLink).not.toHaveBeenCalled()
  })

  it("impede membro comum de arquivar clientes da carteira", async () => {
    mocks.findRecord.mockResolvedValue({ id: "record", type: "CLIENT", version: 0 })
    const response = await POST(command({ action: "edit", id: "record", version: 0, changes: { archived: true } }), context("test"))
    expect(response.status).toBe(403)
    expect(mocks.updateRecord).not.toHaveBeenCalled()
  })

  it("cria e seleciona a primeira empresa apenas com Pro", async () => {
    mocks.findOwnerPlan.mockResolvedValueOnce(null)
    mocks.countOrganizations.mockResolvedValueOnce(0).mockResolvedValueOnce(1).mockResolvedValueOnce(0)
    mocks.createOrganization.mockResolvedValue({ id: "new-company", slug: "new-slug" })
    const create = () => POST(command({ action: "create", name: "Minha empresa" }), context())
    expect(await (await create()).json()).toMatchObject({ code: "COMPANY_PRO_REQUIRED" })
    expect(await (await create()).json()).toMatchObject({ code: "COMPANY_LIMIT" })
    expect(mocks.createOrganization).not.toHaveBeenCalled()
    expect((await create()).status).toBe(201)
    expect(mocks.updateUser).toHaveBeenCalledWith({ where: { id: "actor" }, data: { activeCompanyId: "new-company" } })
  })

  it("deixa só o proprietário trocar a empresa ativa", async () => {
    mocks.findMembership.mockResolvedValueOnce({ role: "ADMIN" }).mockResolvedValue({ role: "OWNER" })
    mocks.findOwnerPlan.mockResolvedValue({ ...ownerPlan, activeCompanyId: "another-company" })
    const activate = () => POST(command({ action: "activate" }), context("test"))
    expect((await activate()).status).toBe(403)
    expect(mocks.updateUser).not.toHaveBeenCalled()
    expect((await activate()).status).toBe(200)
    expect(mocks.updateUser).toHaveBeenCalledWith({ where: { id: "actor" }, data: { activeCompanyId: "company" } })
  })

  it("mantém vagas reservadas e não deixa criar convites excedentes", async () => {
    mocks.findMembership.mockResolvedValue({ role: "OWNER" })
    mocks.countMembers.mockResolvedValue(8)
    mocks.countInvites.mockResolvedValue(1)
    mocks.aggregateLinks.mockResolvedValue({ _sum: { remainingUses: 1 } })
    expect((await POST(command({ action: "createLink", uses: 1 }), context("test"))).status).toBe(409)
    expect(mocks.createLink).not.toHaveBeenCalled()
  })

  it("não consome convites durante a pausa e permite revogá-los", async () => {
    mocks.findOwnerPlan.mockResolvedValue({ ...ownerPlan, subscription: null })
    mocks.findLink.mockResolvedValue({ id: "link", remainingUses: 1 })
    const response = await POST(command({ action: "accept", token: "b".repeat(64) }), context("test"))
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ code: "COMPANY_PRO_REQUIRED" })
    expect(mocks.createMember).not.toHaveBeenCalled()
    expect(mocks.updateLink).not.toHaveBeenCalled()
    mocks.findMembership.mockResolvedValue({ role: "OWNER" })
    expect((await POST(command({ action: "revokeLink", id: "link" }), context("test"))).status).toBe(200)
    expect(mocks.revokeLink).toHaveBeenCalled()
  })

  it("bloqueia importação e reutilização em uma empresa em consulta", async () => {
    mocks.scope.mockResolvedValue({ organizationId: "company", role: "MEMBER" })
    mocks.findOwnerPlan.mockResolvedValue({ ...ownerPlan, activeCompanyId: "another-company" })
    const actor = { id: "actor", name: "Pessoa" }
    await expect(importWork(actor, { company: "test", entity: "client", action: "import", key: "ticket", rows: [{ name: "Novo" }] })).rejects.toMatchObject({ code: "COMPANY_SLOT_INACTIVE" })
    await expect(reuseWork(actor, { company: "test", entity: "project", action: "applyTemplate", source: "template", name: "Novo", structure: false })).rejects.toMatchObject({ code: "COMPANY_SLOT_INACTIVE" })
  })

  it("avisa sobre a transferência e preserva a empresa do novo titular mesmo sem Pro", async () => {
    mocks.findMembership.mockImplementation(async ({ where }) => ({ userId: where.organizationId_userId.userId, role: where.organizationId_userId.userId === "actor" ? "OWNER" : "MEMBER" }))
    mocks.findOwnerPlan.mockResolvedValue({ activeCompanyId: null, subscription: null })
    const preview = await POST(command({ action: "previewTransfer", userId: "recipient" }), context("test"))
    expect(await preview.json()).toMatchObject({ activates: false, reason: "owner_pro_required" })
    expect(mocks.updateOrganization).not.toHaveBeenCalled()
    const transfer = await POST(command({ action: "transfer", userId: "recipient", expectedActive: false }), context("test"))
    expect(transfer.status).toBe(200)
    expect(mocks.updateOrganization).toHaveBeenCalledWith({ where: { id: "company" }, data: { ownerId: "recipient" } })
    expect(mocks.clearSlot).toHaveBeenCalledWith({ where: { id: "actor", activeCompanyId: "company" }, data: { activeCompanyId: null } })
    expect(mocks.updateUser).toHaveBeenCalledWith({ where: { id: "recipient" }, data: { activeCompanyId: "company" } })
  })

  it("restringe a consulta de histórico com a mesma política do projeto", async () => {
    mocks.findMembership.mockResolvedValue({ role: "MEMBER" })
    mocks.findRecord.mockResolvedValue(null)
    const response = await GET(new NextRequest("http://localhost/api/companies/test/history/record"), context("test", "history", "record"))
    expect(response.status).toBe(404)
    const live = { deletedAt: null, NOT: { parent: { is: { deletedAt: { not: null } } } } }
    const projectScope = {
      ...live, organizationId: "company", type: "PROJECT",
      OR: [{ visibility: "INTERNAL" }, { projectMembers: { some: { userId: "actor" } } }],
    }
    expect(mocks.findRecord).toHaveBeenCalledWith({
      where: { AND: [{ ...live, organizationId: "company", OR: [{ type: "CLIENT" }, projectScope, { project: { is: projectScope } }] }, { id: "record" }] },
      select: { id: true },
    })
  })

  it("filtra a fila pelas atribuições da sessão e por projetos acessíveis", async () => {
    mocks.findMembership.mockResolvedValue({ role: "MEMBER" })
    mocks.listRecords.mockResolvedValue([{ id: "task", name: "Tarefa", assigneeId: "other", dueDate: null, project: { id: "project", name: "Projeto", projectMembers: [{ role: "PARTICIPANT" }] } }])
    const response = await GET(new NextRequest("http://localhost/api/companies/test/queue?bucket=undated"), context("test", "queue"))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ items: [{ id: "task", responsibility: "COLLABORATOR" }] })
    expect(mocks.listRecords).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        organizationId: "company", dueDate: null, deletedAt: null,
        OR: [{ assigneeId: "actor" }, { collaborators: { some: { userId: "actor" } } }],
        project: { is: expect.objectContaining({ deletedAt: null, completedAt: null, OR: [{ visibility: "INTERNAL" }, { projectMembers: { some: { userId: "actor" } } }] }) },
      }),
    }))
  })
})
