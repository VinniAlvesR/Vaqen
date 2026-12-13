import { beforeEach, describe, expect, it, vi } from "vitest"
import { starterInput, starterModels } from "@/lib/starter-models"
import { createStarterProject, getStarterState } from "@/lib/starter-project"

const db = vi.hoisted(() => {
  const tx = {
    client: { findFirst: vi.fn() },
    project: { findFirst: vi.fn(), aggregate: vi.fn(), create: vi.fn() },
    task: { findFirst: vi.fn(), createMany: vi.fn() },
    workImportReceipt: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
  }
  return { tx, transaction: vi.fn() }
})

vi.mock("@/lib/prisma", () => ({ prisma: { ...db.tx, $transaction: db.transaction } }))

const draft = starterInput.parse({
  model: "client-delivery", name: "Entrega de abril", tasks: ["Confirmar", "Revisar"],
  key: "1c4241f0-3802-41c5-ac98-203fb0c5fb53",
})

beforeEach(() => {
  vi.resetAllMocks()
  db.transaction.mockImplementation((callback) => callback(db.tx))
  db.tx.project.aggregate.mockResolvedValue({ _max: { position: 2000 } })
})

describe("modelos iniciais", () => {
  it("valida os modelos, exige de uma a três tarefas e não aceita usuário no payload", () => {
    for (const model of starterModels) expect(starterInput.safeParse({
      ...draft, model: model.id, name: model.name, tasks: model.tasks,
    }).success).toBe(true)
    for (const invalid of [{ tasks: [] }, { tasks: ["1", "2", "3", "4"] }, { tasks: [" "] }, { userId: "other" }, { model: "unknown" }]) {
      expect(starterInput.safeParse({ ...draft, ...invalid }).success).toBe(false)
    }
  })

  it("não trata registros arquivados ou excluídos como um primeiro acesso", async () => {
    expect((await getStarterState("owner")).eligible).toBe(true)
    db.tx.project.findFirst.mockResolvedValue({ id: "archived-or-deleted" })
    expect((await getStarterState("owner")).eligible).toBe(false)
    expect(db.tx.project.findFirst).toHaveBeenCalledWith({ where: { userId: "owner" }, select: { id: true } })
  })

  it("cria o conjunto em uma transação e devolve o mesmo resultado no reenvio", async () => {
    const result = await createStarterProject("owner", draft)
    expect(db.transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }))
    expect(db.tx.project.create).toHaveBeenCalledWith({ data: expect.objectContaining({ id: result.projectId, userId: "owner", clientId: null, position: 3000 }) })
    expect(db.tx.task.createMany).toHaveBeenCalledWith({ data: draft.tasks.map((title, index) => ({
      id: result.taskIds[index], userId: "owner", title, position: (index + 1) * 1000, projectId: result.projectId,
    })) })
    db.tx.workImportReceipt.findUnique.mockResolvedValue(db.tx.workImportReceipt.create.mock.calls[0][0].data)
    expect(await createStarterProject("owner", draft)).toEqual(result)
    expect(db.tx.project.create).toHaveBeenCalledTimes(1)
    await expect(createStarterProject("owner", { ...draft, name: "Alterado" })).rejects.toMatchObject({ code: "STARTER_REQUEST_CHANGED" })
  })

  it("não cria projeto parcial quando o cliente não pertence à conta", async () => {
    await expect(createStarterProject("owner", { ...draft, clientId: "other" })).rejects.toMatchObject({ code: "STARTER_CLIENT_UNAVAILABLE" })
    expect(db.tx.client.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "owner", id: "other", deletedAt: null, archivedAt: null } }))
    expect(db.tx.project.create).not.toHaveBeenCalled()
    expect(db.tx.workImportReceipt.create).not.toHaveBeenCalled()
  })

  it("propaga falhas no meio da transação sem registrar o lote como concluído", async () => {
    db.tx.task.createMany.mockRejectedValue(new Error("falha de escrita"))
    await expect(createStarterProject("owner", draft)).rejects.toThrow("falha de escrita")
    expect(db.tx.workImportReceipt.create).not.toHaveBeenCalled()
  })
})
