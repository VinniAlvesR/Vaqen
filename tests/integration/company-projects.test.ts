import { randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { companyReadQuery, readCompanyDirectory, readCompanyHistory, readCompanyOverview, readCompanyProject, readCompanyQueue, readCompanyRecord } from "@/lib/company-project-reads"
import type { Prisma } from "@/generated/prisma/client"

const enabled = process.env.RUN_COMPANY_INTEGRATION_TESTS === "true"
const stamp = randomUUID()
let prisma: typeof import("@/lib/prisma")["prisma"]
let companyId = ""
let restrictedId = ""
let internalId = ""
let taskId = ""
let phaseId = ""
let ownerId = ""
let memberId = ""
let participantId = ""

function read<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>) {
  return prisma.$transaction(operation, { isolationLevel: "RepeatableRead" })
}

describe.skipIf(!enabled)("projetos empresariais no Postgres", () => {
  beforeAll(async () => {
    prisma = (await import("@/lib/prisma")).prisma
    const users = await prisma.user.createManyAndReturn({
      data: Array.from({ length: 51 }, (_, index) => ({ email: `company-${stamp}-${index}@example.test`, name: `Pessoa ${index}` })),
    })
    const owner = users.find((user) => user.name === "Pessoa 0")!
    const member = users.find((user) => user.name === "Pessoa 1")!
    const participant = users.find((user) => user.name === "Pessoa 2")!
    ownerId = owner.id
    memberId = member.id
    participantId = participant.id
    const company = await prisma.organization.create({ data: { name: "Empresa de teste", slug: stamp, ownerId, memberLimit: 55 } })
    companyId = company.id
    await prisma.organizationMember.createMany({
      data: users.map(({ id }) => ({ organizationId: companyId, userId: id, role: id === ownerId ? "OWNER" : "MEMBER" })),
    })

    const client = await prisma.organizationRecord.create({ data: { organizationId: companyId, type: "CLIENT", name: "Cliente da empresa" } })
    const restricted = await prisma.organizationRecord.create({
      data: { organizationId: companyId, parentId: client.id, type: "PROJECT", visibility: "RESTRICTED", name: "Projeto restrito" },
    })
    restrictedId = restricted.id
    const internal = await prisma.organizationRecord.create({
      data: { organizationId: companyId, type: "PROJECT", visibility: "INTERNAL", name: "Projeto interno" },
    })
    internalId = internal.id
    await prisma.organizationProjectMember.createMany({
      data: users.filter(({ id }) => id !== memberId).map(({ id }) => ({
        organizationId: companyId, projectId: restrictedId, userId: id, role: id === ownerId ? "LEAD" : "PARTICIPANT",
      })),
    })
    const phase = await prisma.organizationProjectPhase.create({
      data: { organizationId: companyId, projectId: restrictedId, name: "Produção", position: 1 },
    })
    phaseId = phase.id
    for (let offset = 0; offset < 5000; offset += 500) {
      await prisma.organizationRecord.createMany({
        data: Array.from({ length: 500 }, (_, index) => ({
          id: `${stamp}-task-${String(index + offset).padStart(4, "0")}`,
          organizationId: companyId, parentId: restrictedId, projectId: restrictedId, type: "TASK", name: `Tarefa ${index + offset}`,
          phaseId: (index + offset) % 2 === 0 ? phaseId : null,
        })),
      })
    }
    taskId = `${stamp}-task-0000`
    await prisma.organizationTaskCollaborator.create({ data: { organizationId: companyId, taskId, userId: participantId } })
    await prisma.organizationEvent.create({ data: { organizationId: companyId, recordId: taskId, authorName: owner.name, authorId: ownerId, kind: "Comentou", message: "Conteúdo restrito" } })
  }, 120_000)

  afterAll(async () => {
    if (!prisma) return
    if (companyId) await prisma.organization.deleteMany({ where: { id: companyId } })
    await prisma.user.deleteMany({ where: { email: { startsWith: `company-${stamp}-` } } })
  })

  it("oculta projeto, tarefas e histórico para membros fora de uma equipe restrita", async () => {
    const scope = { organizationId: companyId, userId: memberId, role: "MEMBER" } as const
    const query = companyReadQuery.parse({ q: "Projeto" })
    const directory = await read((tx) => readCompanyDirectory(tx, scope, query))
    expect(directory?.records.map(({ id }) => id)).toEqual([internalId])
    expect(await read((tx) => readCompanyProject(tx, scope, restrictedId, query))).toBeNull()
    expect(await read((tx) => readCompanyRecord(tx, scope, taskId, query))).toBeNull()
    expect(await read((tx) => readCompanyHistory(tx, scope, taskId, query))).toBeNull()
    expect(await read((tx) => readCompanyProject(tx, scope, internalId, query))).toMatchObject({ canEdit: false, canManage: false })
  })

  it("pagina 5 mil tarefas e 50 participantes e aplica filtros no servidor", async () => {
    const scope = { organizationId: companyId, userId: participantId, role: "MEMBER" } as const
    const query = companyReadQuery.parse({ tab: "tasks", phaseId })
    const first = await read((tx) => readCompanyProject(tx, scope, restrictedId, query))
    expect(first?.records).toHaveLength(30)
    expect(first?.nextCursor).toBeTruthy()
    const second = await read((tx) => readCompanyProject(tx, scope, restrictedId, { ...query, cursor: first!.nextCursor! }))
    expect(second?.records.every((record) => !first?.records.some(({ id }) => id === record.id))).toBe(true)
    const assigned = await read((tx) => readCompanyProject(tx, scope, restrictedId, { ...query, person: "me" }))
    expect(assigned?.records.map(({ id }) => id)).toEqual([taskId])
    const overview = await read((tx) => readCompanyProject(tx, scope, restrictedId, companyReadQuery.parse({})))
    expect(overview).toMatchObject({ summary: { total: 5000, completed: 0 } })
    const team = await read((tx) => readCompanyProject(tx, scope, restrictedId, companyReadQuery.parse({ tab: "team" })))
    expect(team?.members).toHaveLength(30)
    const remaining = await read((tx) => readCompanyProject(tx, scope, restrictedId, companyReadQuery.parse({ tab: "team", cursor: team!.nextCursor! })))
    expect(remaining?.members).toHaveLength(20)
  })

  it("restringe métricas e fila e inclui participação como colaborador", async () => {
    const outsider = { organizationId: companyId, userId: memberId, role: "MEMBER" } as const
    const participant = { ...outsider, userId: participantId }
    const query = companyReadQuery.parse({ bucket: "undated" })
    expect(await read((tx) => readCompanyOverview(tx, outsider))).toMatchObject({ activeProjects: 1, unassigned: 0 })
    expect(await read((tx) => readCompanyOverview(tx, participant))).toMatchObject({ activeProjects: 2, unassigned: 5000 })
    expect(await read((tx) => readCompanyQueue(tx, outsider, query))).toMatchObject({ items: [] })
    expect(await read((tx) => readCompanyQueue(tx, participant, query))).toMatchObject({
      items: [{ id: taskId, responsibility: "COLLABORATOR", project: { id: restrictedId } }],
    })
  })
})
