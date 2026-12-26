import { beforeEach, describe, expect, it, vi } from "vitest"
import { runProjectCommand } from "@/lib/company-project-writes"

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  query: vi.fn(),
  ownerPlan: vi.fn(),
  record: vi.fn(),
  membership: vi.fn(),
  findMembers: vi.fn(),
  taskCollaborators: vi.fn(),
  createCollaborators: vi.fn(),
  deleteCollaborators: vi.fn(),
  updateRecords: vi.fn(),
  audit: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }))

const actor = { id: "actor", name: "Pessoa que edita" }
const scope = { organizationId: "company", projectId: "project" }
const project = { id: scope.projectId, type: "PROJECT", parentId: null, visibility: "RESTRICTED", archivedAt: null }
const task = { id: "task", type: "TASK", projectId: scope.projectId, parentId: scope.projectId, assigneeId: null, version: 3, archivedAt: null, completedAt: null }
const tx = {
  $queryRaw: mocks.query,
  organizationRecord: { findUnique: mocks.record, updateMany: mocks.updateRecords },
  organizationProjectMember: { findUnique: mocks.membership, findMany: mocks.findMembers },
  organizationTaskCollaborator: { findMany: mocks.taskCollaborators, createMany: mocks.createCollaborators, deleteMany: mocks.deleteCollaborators },
  organizationEvent: { create: mocks.audit },
  user: { findUnique: mocks.ownerPlan, findMany: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map((id) => ({ id, name: id })) },
}

function setupCommand(users = [actor.id], visibility: "INTERNAL" | "RESTRICTED" = "RESTRICTED") {
  mocks.query
    .mockResolvedValueOnce([{ id: scope.organizationId, ownerId: "company-owner" }])
    .mockResolvedValueOnce(users.map((userId) => ({ userId, role: "MEMBER" })))
    .mockResolvedValueOnce([{ id: "company-owner" }])
    .mockResolvedValueOnce([{ ...project, visibility }])
}

describe("escritas em projetos empresariais", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.transaction.mockImplementation(async (run) => run(tx))
    mocks.ownerPlan.mockResolvedValue({ activeCompanyId: scope.organizationId, subscription: { plan: "PRO", status: "ACTIVE", stripeSubscriptionId: "sub-test" } })
    mocks.record.mockImplementation(async ({ where }) => where.organizationId_id.id === project.id ? project : task)
    mocks.membership.mockResolvedValue({ role: "PARTICIPANT" })
    mocks.taskCollaborators.mockResolvedValue([])
    mocks.updateRecords.mockResolvedValue({ count: 1 })
  })

  it("bloqueia escrita se o proprietário perder o Pro, mesmo para membros autorizados", async () => {
    setupCommand()
    mocks.ownerPlan.mockResolvedValue({ activeCompanyId: scope.organizationId, subscription: null })
    await expect(runProjectCommand("company-slug", actor, {
      action: "comment", id: task.id, message: "Atualização da tarefa",
    })).rejects.toMatchObject({ status: 403, code: "COMPANY_PRO_REQUIRED" })
    expect(mocks.ownerPlan).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "company-owner" } }))
    expect(mocks.audit).not.toHaveBeenCalled()
  })

  it("oculta projeto restrito de membro sem acesso", async () => {
    setupCommand()
    mocks.membership.mockResolvedValue(null)
    await expect(runProjectCommand("company-slug", actor, {
      action: "edit", id: task.id, version: task.version, changes: { name: "Revisão" },
    })).rejects.toMatchObject({ status: 404 })
    expect(mocks.updateRecords).not.toHaveBeenCalled()
  })

  it("impede membro fora do projeto interno de comentar", async () => {
    setupCommand([actor.id], "INTERNAL")
    mocks.membership.mockResolvedValue(null)
    await expect(runProjectCommand("company-slug", actor, {
      action: "comment", id: task.id, message: "Comentário de pessoa não participante",
    })).rejects.toMatchObject({ status: 403 })
    expect(mocks.audit).not.toHaveBeenCalled()
  })

  it("rejeita edição antiga antes de mudar a atribuição", async () => {
    setupCommand()
    await expect(runProjectCommand("company-slug", actor, {
      action: "edit", id: task.id, version: task.version - 1, changes: { collaboratorIds: [] },
    })).rejects.toMatchObject({ status: 409, code: "VERSION_CONFLICT" })
    expect(mocks.taskCollaborators).not.toHaveBeenCalled()
    expect(mocks.updateRecords).not.toHaveBeenCalled()
  })

  it("não atribui tarefa a um membro da empresa fora do projeto", async () => {
    setupCommand([actor.id, "company-only"])
    mocks.findMembers.mockResolvedValue([])
    await expect(runProjectCommand("company-slug", actor, {
      action: "edit", id: task.id, version: task.version, changes: { assigneeId: "company-only" },
    })).rejects.toMatchObject({ status: 400 })
    expect(mocks.updateRecords).not.toHaveBeenCalled()
  })

  it("salva um responsável e colaboradores distintos", async () => {
    setupCommand([actor.id, "lead", "designer", "reviewer"])
    mocks.findMembers.mockResolvedValue([{ userId: "lead" }, { userId: "designer" }, { userId: "reviewer" }])
    await expect(runProjectCommand("company-slug", actor, {
      action: "edit", id: task.id, version: task.version,
      changes: { assigneeId: "lead", collaboratorIds: ["designer", "reviewer", "lead", "designer"] },
    })).resolves.toEqual({ id: task.id })
    expect(mocks.createCollaborators).toHaveBeenCalledWith({
      data: ["designer", "reviewer"].map((userId) => ({ organizationId: scope.organizationId, taskId: task.id, userId })),
    })
    expect(mocks.updateRecords).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId: scope.organizationId, id: task.id, version: task.version },
      data: expect.objectContaining({ assigneeId: "lead", version: { increment: 1 } }),
    }))
    expect(mocks.audit).toHaveBeenCalledWith({ data: {
      organizationId: scope.organizationId, recordId: task.id, authorId: actor.id, authorName: actor.name,
      kind: "Alterou as atribuições", message: "Responsável: lead. Colaboradores: designer, reviewer.",
    } })
  })

  it("limpa somente pessoas inativas ao reabrir tarefa", async () => {
    setupCommand()
    mocks.record.mockImplementation(async ({ where }) => where.organizationId_id.id === project.id
      ? project : { ...task, completedAt: new Date(), assigneeId: "former-lead" })
    mocks.taskCollaborators.mockResolvedValue([{ userId: "former-member" }, { userId: "remaining-member" }])
    mocks.findMembers.mockResolvedValue([{ userId: "remaining-member" }])
    await runProjectCommand("company-slug", actor, {
      action: "edit", id: task.id, version: task.version, changes: { completed: false },
    })
    expect(mocks.deleteCollaborators).toHaveBeenCalledWith({
      where: { organizationId: scope.organizationId, taskId: task.id, userId: { in: ["former-member"] } },
    })
    expect(mocks.updateRecords).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ assigneeId: null, completedAt: null }),
    }))
  })
})
