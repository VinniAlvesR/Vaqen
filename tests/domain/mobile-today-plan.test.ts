import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { PATCH } from "@/app/api/today/plan/route"

const mock = vi.hoisted(() => ({
  transaction: vi.fn(), preference: vi.fn(), user: vi.fn(),
  plan: { upsert: vi.fn() }, items: { findMany: vi.fn(), update: vi.fn(), deleteMany: vi.fn(), create: vi.fn() },
  tasks: { findMany: vi.fn() },
}))
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mock.transaction, userPreference: { findUnique: mock.preference } } }))
vi.mock("@/services/auth", () => ({ getUserIdFromRequest: mock.user }))
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: () => null }))
vi.mock("@/lib/daily-plan", () => ({ dateKey: () => "2026-12-04", refreshPlanCompletion: vi.fn() }))

const completedId = "cm12345678901234567890"
const starterId = "st_0123456789abcdef0123456789abcdef"

function request(taskIds: string[]) {
  return new NextRequest("https://example.test/api/today/plan", { method: "PATCH", body: JSON.stringify({ taskIds }) })
}

beforeEach(() => {
  vi.resetAllMocks()
  mock.user.mockResolvedValue("account-owner")
  mock.plan.upsert.mockResolvedValue({ id: "day" })
  mock.items.findMany.mockResolvedValue([{ id: "commitment", taskId: completedId, completedAt: new Date() }])
  mock.tasks.findMany.mockResolvedValue([{ id: starterId, title: "Tarefa de modelo" }])
  mock.transaction.mockImplementation((action) => action({ dailyPlan: mock.plan, dailyPlanItem: mock.items, task: mock.tasks }))
})

describe("integração de modelos com o plano", () => {
  it("preserva o compromisso concluído e valida apenas os itens pendentes da conta", async () => {
    expect((await PATCH(request([completedId, starterId]))).status).toBe(200)
    expect(mock.tasks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: { in: [starterId] }, userId: "account-owner", deletedAt: null, completedAt: null }),
    }))
    expect(mock.items.update).toHaveBeenCalledWith({ where: { id: "commitment" }, data: { position: 0 } })
    expect(mock.items.create).toHaveBeenCalledTimes(1)
  })
  it("não remove um item concluído nem inclui uma tarefa indisponível", async () => {
    expect((await PATCH(request([starterId]))).status).toBe(400)
    mock.tasks.findMany.mockResolvedValue([])
    expect((await PATCH(request([completedId, starterId]))).status).toBe(400)
    expect(mock.items.deleteMany).not.toHaveBeenCalled()
  })
  it("bloqueia chamadas sem sessão", async () => {
    mock.user.mockResolvedValue(null)
    expect((await PATCH(request([starterId]))).status).toBe(401)
    expect(mock.transaction).not.toHaveBeenCalled()
  })
})
