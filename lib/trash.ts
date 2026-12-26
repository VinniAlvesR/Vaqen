import type { Prisma } from "@/generated/prisma/client"
import { prisma } from "@/lib/prisma"
import { getTrashRetentionCutoff } from "@/lib/trash-retention"

export type TrashEntity = "client" | "project" | "task"
export type TrashReference = { id: string; type: TrashEntity }
type TrashTx = typeof prisma | Prisma.TransactionClient
type ClientRestore = { id: string; name: string; archivedAt: Date | null; selected: boolean }
type ProjectRestore = { id: string; name: string; archivedAt: Date | null; selected: boolean }
type TaskRestore = { id: string; title: string }

export class TrashOperationError extends Error {
  constructor(readonly code: "NOT_FOUND" | "EXPIRED" | "DUPLICATE", message: string) { super(message) }
}

export async function restoreTrashItems(userId: string, references: TrashReference[]) {
  assertUniqueReferences(references)
  return prisma.$transaction(async (tx) => {
    const clients = new Map<string, ClientRestore>()
    const projects = new Map<string, ProjectRestore>()
    const tasks = new Map<string, TaskRestore>()

    const addClient = (record: ClientRestore) => clients.set(record.id, { ...record, selected: record.selected || clients.get(record.id)?.selected === true })
    const addProject = (record: ProjectRestore) => projects.set(record.id, { ...record, selected: record.selected || projects.get(record.id)?.selected === true })

    for (const reference of references) {
      if (reference.type === "client") {
        const record = await tx.client.findFirst({ where: { id: reference.id, userId, deletedAt: { not: null } }, select: { id: true, name: true, archivedAt: true, deletedAt: true } })
        assertAvailable(record)
        addClient({ id: record.id, name: record.name, archivedAt: record.archivedAt, selected: true })
      } else if (reference.type === "project") {
        const record = await tx.project.findFirst({ where: { id: reference.id, userId, deletedAt: { not: null } }, select: { id: true, name: true, archivedAt: true, deletedAt: true, client: { select: { id: true, name: true, archivedAt: true, deletedAt: true } } } })
        assertAvailable(record)
        addProject({ id: record.id, name: record.name, archivedAt: record.archivedAt, selected: true })
        if (record.client?.deletedAt) addClient({ id: record.client.id, name: record.client.name, archivedAt: record.client.archivedAt, selected: false })
      } else {
        const record = await tx.task.findFirst({ where: { id: reference.id, userId, deletedAt: { not: null } }, select: { id: true, title: true, deletedAt: true, project: { select: { id: true, name: true, archivedAt: true, deletedAt: true, client: { select: { id: true, name: true, archivedAt: true, deletedAt: true } } } } } })
        assertAvailable(record)
        tasks.set(record.id, { id: record.id, title: record.title })
        if (record.project?.deletedAt) addProject({ id: record.project.id, name: record.project.name, archivedAt: record.project.archivedAt, selected: false })
        if (record.project?.client?.deletedAt) addClient({ id: record.project.client.id, name: record.project.client.name, archivedAt: record.project.client.archivedAt, selected: false })
      }
    }

    for (const client of clients.values()) { await tx.client.update({ where: { id: client.id }, data: { deletedAt: null } }) }
    for (const project of projects.values()) { await tx.project.update({ where: { id: project.id }, data: { deletedAt: null } }) }
    for (const task of tasks.values()) { await tx.task.update({ where: { id: task.id }, data: { deletedAt: null } }) }

    return {
      restored: references.length,
      parentsRestored: [...clients.values()].filter((item) => !item.selected).length + [...projects.values()].filter((item) => !item.selected).length,
      restoredToArchive: [...clients.values()].some((item) => Boolean(item.archivedAt)) || [...projects.values()].some((item) => Boolean(item.archivedAt)),
    }
  })
}

export async function permanentlyDeleteTrashItems(userId: string, references: TrashReference[]) {
  assertUniqueReferences(references)
  return prisma.$transaction(async (tx) => {
    for (const reference of references) await validateReference(userId, reference, tx)
    const taskIds = references.filter((item) => item.type === "task").map((item) => item.id)
    const projectIds = references.filter((item) => item.type === "project").map((item) => item.id)
    const clientIds = references.filter((item) => item.type === "client").map((item) => item.id)
    if (taskIds.length) await tx.task.deleteMany({ where: { userId, id: { in: taskIds }, deletedAt: { not: null } } })
    if (projectIds.length) await tx.project.deleteMany({ where: { userId, id: { in: projectIds }, deletedAt: { not: null } } })
    if (clientIds.length) await tx.client.deleteMany({ where: { userId, id: { in: clientIds }, deletedAt: { not: null } } })
    return { deleted: references.length }
  })
}

async function validateReference(userId: string, reference: TrashReference, tx: TrashTx) {
  const where = { id: reference.id, userId, deletedAt: { not: null } }
  if (reference.type === "client") return assertAvailable(await tx.client.findFirst({ where, select: { deletedAt: true } }))
  if (reference.type === "project") return assertAvailable(await tx.project.findFirst({ where, select: { deletedAt: true } }))
  return assertAvailable(await tx.task.findFirst({ where, select: { deletedAt: true } }))
}

function assertAvailable<T extends { deletedAt: Date | null }>(record: T | null): asserts record is T {
  if (!record) throw new TrashOperationError("NOT_FOUND", "Um dos itens não está mais disponível na lixeira.")
  if (!record.deletedAt || record.deletedAt < getTrashRetentionCutoff()) throw new TrashOperationError("EXPIRED", "Um dos itens já ultrapassou o período de retenção.")
}

function assertUniqueReferences(references: TrashReference[]) {
  const keys = references.map((item) => `${item.type}:${item.id}`)
  if (new Set(keys).size !== keys.length) throw new TrashOperationError("DUPLICATE", "A seleção contém itens duplicados.")
}
