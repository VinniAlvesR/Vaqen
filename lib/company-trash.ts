import { z } from "zod"
import type { Prisma, OrganizationRecordType } from "@/generated/prisma/client"
import { canManageCompany } from "@/lib/company-permissions"
import { CompanyError } from "@/lib/company-project-writes"
import type { ReadScope } from "@/lib/company-project-reads"
import { getTrashExpirationDate, getTrashDaysRemaining, getTrashRetentionCutoff, TRASH_RETENTION_DAYS } from "@/lib/trash-retention"

type Tx = Prisma.TransactionClient
const kinds = { client: "CLIENT", project: "PROJECT", task: "TASK", subtask: "SUBTASK", checklist: "CHECKLIST" } as const
const ref = z.object({ id: z.string().min(1).max(100), version: z.number().int().nonnegative() }).strict()
export const trashCommand = z.object({
  action: z.literal("trash"), operation: z.enum(["move", "restore", "delete"]),
  items: z.array(ref).min(1).max(100), preview: z.boolean().optional(),
  impact: z.number().int().nonnegative().optional(), confirmation: z.literal("EXCLUIR").optional(),
}).strict()

const filters = z.object({
  q: z.string().trim().max(120).default(""), entity: z.enum(["all", "client", "project", "task", "subtask", "checklist"]).default("all"),
  sort: z.enum(["expires-asc", "deleted-desc", "name-asc"]).default("expires-asc"),
  page: z.coerce.number().int().min(1).max(100000).default(1), limit: z.coerce.number().int().min(1).max(50).default(12),
})

function managed(scope: ReadScope): Prisma.OrganizationRecordWhereInput {
  const { organizationId, userId } = scope
  if (canManageCompany(scope.role)) return { organizationId }
  const lead = { projectMembers: { some: { organizationId, userId, role: "LEAD" as const } } }
  return { organizationId, OR: [{ type: "PROJECT", ...lead }, { project: { is: { organizationId, ...lead } } }] }
}

const fields = { id: true, name: true, version: true, type: true, completedAt: true, deletedAt: true, archivedAt: true, projectId: true } as const
const select = { ...fields, parent: { select: { ...fields, parent: { select: { ...fields, parent: { select: fields } } } } } } as const
type Row = Prisma.OrganizationRecordGetPayload<{ select: typeof select }>
function parents(row: Row) {
  return [row.parent, row.parent?.parent, row.parent?.parent?.parent].filter(item => item != null)
}

export async function readCompanyTrash(tx: Tx, scope: ReadScope, params: URLSearchParams) {
  const parsed = filters.safeParse(Object.fromEntries(params))
  if (!parsed.success) throw new CompanyError("Filtros inválidos.", 400)
  const { q, entity, page, sort, limit } = parsed.data
  const now = new Date()
  const deletedAt = { gt: getTrashRetentionCutoff(now) }
  const base = { ...managed(scope), deletedAt }
  const name = { contains: q, mode: "insensitive" as const }
  const where: Prisma.OrganizationRecordWhereInput = {
    AND: [base, ...(q ? [{ OR: [{ name }, { parent: { is: { name } } }, { project: { is: { name } } },
      { project: { is: { parent: { is: { name } } } } }] }] : [])],
    type: entity === "all" ? undefined : kinds[entity],
  }
  const [rows, groups, soon] = await Promise.all([
    tx.organizationRecord.findMany({ where, select, skip: (page - 1) * limit, take: limit + 1,
      orderBy: [sort === "name-asc" ? { name: "asc" } : { deletedAt: sort === "deleted-desc" ? "desc" : "asc" }, { id: "asc" }] }),
    tx.organizationRecord.groupBy({ by: ["type"], where: base, _count: { _all: true } }),
    tx.organizationRecord.count({ where: { ...base, deletedAt: { ...deletedAt, lte: new Date(deletedAt.gt.getTime() + 7 * 86400000) } } }),
  ])
  const count = (kind: OrganizationRecordType) => groups.find(group => group.type === kind)?._count._all ?? 0
  return {
    counts: { total: groups.reduce((sum, group) => sum + group._count._all, 0), clients: count("CLIENT"), projects: count("PROJECT"),
      tasks: count("TASK"), subtasks: count("SUBTASK"), checklists: count("CHECKLIST"), expiringSoon: soon },
    page, hasMore: rows.length > limit, retentionDays: TRASH_RETENTION_DAYS,
    items: rows.slice(0, limit).map(item => ({
      id: item.id, version: item.version, type: item.type.toLowerCase(), name: item.name, parentName: item.parent?.name ?? null,
      deletedAt: item.deletedAt, expiresAt: getTrashExpirationDate(item.deletedAt!), daysRemaining: getTrashDaysRemaining(item.deletedAt!, now),
      restoreImpact: parents(item).filter(parent => parent.deletedAt).map(parent => ({ id: parent.id, type: parent.type.toLowerCase(), name: parent.name })),
    })),
  }
}

// Organization lock is held by the caller. Mark only the selected roots:
// separately trashed children keep their original deadline and restoration state.
export async function changeCompanyTrash(tx: Tx, scope: ReadScope, authorName: string, input: z.infer<typeof trashCommand>) {
  const { organizationId, userId } = scope
  const { items, operation } = input
  const ids = items.map(item => item.id)
  if (new Set(ids).size !== ids.length) throw new CompanyError("Há itens repetidos.", 400)
  const now = new Date()
  const cutoff = getTrashRetentionCutoff(now)
  const rows = await tx.organizationRecord.findMany({ where: { ...managed(scope), id: { in: ids } }, select })
  if (rows.length !== items.length) throw new CompanyError("Registro não encontrado ou sem permissão.", 404)
  const affected = new Map(rows.map(row => [row.id, row as Pick<Row, keyof typeof fields>]))
  for (const row of rows) {
    if (row.version !== items.find(item => item.id === row.id)?.version || Boolean(row.deletedAt) !== (operation !== "move")) {
      throw new CompanyError("O registro mudou. Atualize a lista e tente de novo.", 409, "VERSION_CONFLICT")
    }
    if (operation === "move" && parents(row).some(parent => parent.archivedAt || (parent.type === "PROJECT" && parent.completedAt))) {
      throw new CompanyError("Restaure ou reabra o registro superior antes de excluir este item.", 409)
    }
    for (const ancestor of [row, ...parents(row)]) {
      if (!ancestor.deletedAt) continue
      if (ancestor.deletedAt <= cutoff) throw new CompanyError("O prazo de recuperação terminou.", 409, "EXPIRED")
      if (operation === "move") throw new CompanyError("O registro superior já está na lixeira.", 409)
      if (operation === "restore") {
        if (ancestor.type === "CLIENT" && !canManageCompany(scope.role)) throw new CompanyError("Peça à administração para restaurar o cliente.", 403)
        affected.set(ancestor.id, ancestor)
      }
    }
  }
  if (operation !== "restore") {
    const totals = await tx.organizationRecord.groupBy({
      by: ["type"], _count: { _all: true },
      where: { organizationId, id: { notIn: ids }, OR: [
        { parentId: { in: ids } }, { projectId: { in: ids } }, { project: { is: { parentId: { in: ids } } } },
      ] },
    })
    const impact = totals.reduce((sum, row) => sum + row._count._all, 0)
    if (input.preview) return { impact, projects: totals.find(row => row.type === "PROJECT")?._count._all ?? 0,
      tasks: totals.find(row => row.type === "TASK")?._count._all ?? 0 }
    if (input.impact !== impact) throw new CompanyError("O número de itens mudou. Confira o impacto novamente.", 409)
    if (operation === "delete") {
      if (input.confirmation !== "EXCLUIR") throw new CompanyError("Confirme a exclusão definitiva.", 400)
      await tx.organizationRecord.deleteMany({ where: { organizationId, id: { in: ids }, deletedAt: { gt: cutoff } } })
      return { deleted: rows.length }
    }
  }
  if (input.preview) throw new CompanyError("Operação inválida.", 400)
  const restoring = operation === "restore"
  const targets = [...affected.values()]
  const updated = await tx.organizationRecord.updateMany({
    where: { organizationId, id: { in: targets.map(item => item.id) }, deletedAt: restoring ? { gt: cutoff } : null },
    data: { deletedAt: restoring ? null : now, deletedById: restoring ? null : userId, version: { increment: 1 } },
  })
  if (updated.count !== targets.length) throw new CompanyError("O registro mudou. Atualize a lista.", 409)
  await tx.organizationEvent.createMany({ data: targets.map(item => ({
    organizationId, recordId: item.id, authorId: userId, authorName, kind: restoring ? "Restaurou da lixeira" : "Moveu para a lixeira",
  })) })
  return { changed: targets.length, restoredToArchive: rows.some(row => [row, ...parents(row)].some(item => item.archivedAt)) }
}
