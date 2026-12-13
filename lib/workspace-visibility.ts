import type { Prisma } from "@/generated/prisma/client"

export function projectVisibility(userId: string, lifecycle: string): Prisma.ProjectWhereInput {
  const visible = { userId, deletedAt: null, OR: [{ clientId: null }, { client: { is: { userId, deletedAt: null } } }] }
  if (lifecycle === "all") return visible
  if (lifecycle === "archived") return {
    ...visible,
    AND: [{ OR: [{ archivedAt: { not: null } }, { client: { is: { archivedAt: { not: null } } } }] }],
  }
  return {
    ...visible, archivedAt: null, completedAt: lifecycle === "completed" ? { not: null } : null,
    NOT: { client: { is: { archivedAt: { not: null } } } },
  }
}

export function taskVisibility(userId: string, lifecycle: string, clientId?: string): Prisma.TaskWhereInput {
  const project = { is: { ...projectVisibility(userId, lifecycle), ...(clientId ? { clientId } : {}) } }
  return clientId || lifecycle === "archived" || lifecycle === "completed"
    ? { project }
    : { OR: [{ projectId: null }, { project }] }
}
