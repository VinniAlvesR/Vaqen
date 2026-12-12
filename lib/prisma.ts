import { PrismaNeon } from "@prisma/adapter-neon"
import { PrismaClient } from "@/generated/prisma/client"
import { getServerEnv } from "@/lib/env"

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }

function createPrismaClient() {
  const adapter = new PrismaNeon({
    connectionString: getServerEnv().DATABASE_URL,
  })
  return new PrismaClient({ adapter })
}

function isStaleClient(client: PrismaClient | undefined) {
  if (!client) return true
  const maybeClient = client as PrismaClient & {
    checklistTemplate?: unknown
    projectTemplate?: unknown
    recurringTask?: unknown
    notification?: unknown
    organization?: unknown
    organizationProjectMember?: unknown
    organizationInviteLink?: unknown
    _runtimeDataModel?: {
      models?: Record<string, { fields?: Array<{ name?: string }> }>
    }
  }
  const modelHasField = (model: string, field: string) =>
    maybeClient._runtimeDataModel?.models?.[model]?.fields?.some((item) => item.name === field) === true

  return (
    !maybeClient.checklistTemplate ||
    !maybeClient.projectTemplate ||
    !maybeClient.recurringTask ||
    !maybeClient.notification ||
    !maybeClient.organization ||
    !maybeClient.organizationProjectMember ||
    !maybeClient.organizationInviteLink ||
    !modelHasField("Organization", "deletedAt") ||
    !modelHasField("OrganizationRecord", "deletedAt") ||
    !modelHasField("User", "activeCompanyId") ||
    !modelHasField("Client", "position") ||
    !modelHasField("Project", "position") ||
    !modelHasField("Task", "position") ||
    !modelHasField("WorkspaceView", "isDefault")
  )
}

export const prisma = isStaleClient(globalForPrisma.prisma) ? createPrismaClient() : globalForPrisma.prisma!

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma
}
