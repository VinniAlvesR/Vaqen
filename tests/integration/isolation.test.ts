import { afterAll, beforeAll, describe, expect, it } from "vitest"

const enabled = process.env.RUN_INTEGRATION_TESTS === "true"
let prisma: Awaited<typeof import("@/lib/prisma")>["prisma"]
const emails = [
  `isolation-a-${Date.now()}@example.test`,
  `isolation-b-${Date.now()}@example.test`,
  `limits-${Date.now()}@example.test`,
  `cascade-${Date.now()}@example.test`,
]

describe.skipIf(!enabled)("isolamento entre usuários no Postgres", () => {
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma
  })

  afterAll(async () => {
    if (prisma) await prisma.user.deleteMany({ where: { email: { in: emails } } })
  })

  it("não retorna registros de outro proprietário", async () => {
    const [a, b] = await Promise.all(emails.slice(0, 2).map((email) => prisma.user.create({ data: { email, name: email } })))
    await prisma.client.create({ data: { userId: a.id, name: "Somente A" } })
    expect(await prisma.client.count({ where: { userId: b.id } })).toBe(0)
  })

  it("importa, cria por modelo e restaura acima das antigas cotas", async () => {
    const user = await prisma.user.create({ data: { email: emails[2], name: "Conta gratuita" } })
    await prisma.client.createMany({ data: Array.from({ length: 10 }, (_, index) => ({ userId: user.id, name: "Cliente " + index })) })
    const deleted = await prisma.client.create({ data: { userId: user.id, name: "Restaurar", deletedAt: new Date() } })
    await prisma.planUsage.create({ data: { userId: user.id, resource: "client", periodKey: "2026-12-05", createdCount: 3 } })
    const { importWork } = await import("@/lib/work-transfer")
    const { createStarterProject } = await import("@/lib/starter-project")
    const { restoreTrashItems } = await import("@/lib/trash")
    expect(await importWork(user, { entity: "client", action: "import", key: "1c4241f0-3802-41c5-ac98-203fb0c5fb53", rows: [{ name: "Importado" }] })).toEqual({ created: 1 })
    await createStarterProject(user.id, { model: "client-delivery", name: "Entrega", tasks: ["Confirmar"], key: "1c4241f0-3802-41c5-ac98-203fb0c5fb54" })
    await restoreTrashItems(user.id, [{ type: "client", id: deleted.id }])
    expect(await prisma.client.count({ where: { userId: user.id, deletedAt: null } })).toBe(12)
    expect(await prisma.planUsage.findMany({ where: { userId: user.id }, select: { createdCount: true } })).toEqual([{ createdCount: 3 }])
  })

  it("remove dependências sem deixar registros órfãos", async () => {
    const user = await prisma.user.create({ data: { email: emails[3], name: "Cascade" } })
    const client = await prisma.client.create({ data: { userId: user.id, name: "Cliente" } })
    const project = await prisma.project.create({ data: { userId: user.id, clientId: client.id, name: "Projeto" } })
    const task = await prisma.task.create({ data: { userId: user.id, projectId: project.id, title: "Tarefa" } })
    await Promise.all([
      prisma.checklistItem.create({ data: { taskId: task.id, text: "Item" } }),
      prisma.subtask.create({ data: { taskId: task.id, title: "Subtarefa" } }),
      prisma.taskComment.create({ data: { taskId: task.id, userId: user.id, content: "Comentário" } }),
    ])

    await prisma.client.delete({ where: { id: client.id } })

    const [projects, tasks, checklist, subtasks, comments] = await Promise.all([
      prisma.project.count({ where: { id: project.id } }),
      prisma.task.count({ where: { id: task.id } }),
      prisma.checklistItem.count({ where: { taskId: task.id } }),
      prisma.subtask.count({ where: { taskId: task.id } }),
      prisma.taskComment.count({ where: { taskId: task.id } }),
    ])
    expect({ projects, tasks, checklist, subtasks, comments }).toEqual({
      projects: 0,
      tasks: 0,
      checklist: 0,
      subtasks: 0,
      comments: 0,
    })
  })

  it("isola despesas e histórico de cobrança por usuário", async () => {
    const [owner, outsider] = await Promise.all([
      prisma.user.create({ data: { email: `finance-owner-${Date.now()}@example.test`, name: "Finance Owner" } }),
      prisma.user.create({ data: { email: `finance-outsider-${Date.now()}@example.test`, name: "Finance Outsider" } }),
    ])
    emails.push(owner.email, outsider.email)
    const project = await prisma.project.create({ data: { userId: owner.id, name: "Projeto financeiro" } })
    const payment = await prisma.projectPayment.create({ data: { userId: owner.id, projectId: project.id, description: "Parcela", amountCents: 100000, dueDate: new Date() } })
    await Promise.all([
      prisma.expense.create({ data: { userId: owner.id, projectId: project.id, description: "Custo", amountCents: 25000, dueDate: new Date() } }),
      prisma.collectionContact.create({ data: { userId: owner.id, paymentId: payment.id, channel: "EMAIL", message: "Mensagem" } }),
    ])
    expect(await prisma.expense.count({ where: { userId: outsider.id } })).toBe(0)
    expect(await prisma.collectionContact.count({ where: { userId: outsider.id } })).toBe(0)
  })

  it("impede ocorrências recorrentes duplicadas no mesmo mês", async () => {
    const user = await prisma.user.create({ data: { email: `finance-recurring-${Date.now()}@example.test`, name: "Recurring" } })
    emails.push(user.email)
    const rule = await prisma.expenseRecurrence.create({ data: { userId: user.id, description: "Software", amountCents: 9900, dayOfMonth: 10, startsOn: new Date() } })
    await prisma.expense.create({ data: { userId: user.id, recurrenceId: rule.id, periodKey: "2026-09", description: "Software", amountCents: 9900, dueDate: new Date() } })
    await expect(prisma.expense.create({ data: { userId: user.id, recurrenceId: rule.id, periodKey: "2026-09", description: "Software", amountCents: 9900, dueDate: new Date() } })).rejects.toBeTruthy()
  })
})
