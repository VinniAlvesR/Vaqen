import { PrismaNeon } from "@prisma/adapter-neon"
import { PrismaPg } from "@prisma/adapter-pg"
import { isCompaniesLab } from "@/lib/companies-mode"
import { PrismaClient } from "@/generated/prisma/client"
import { getServerEnv } from "@/lib/env"

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }

function createPrismaClient() {
  const { DATABASE_URL: connectionString } = getServerEnv()
  const lab = isCompaniesLab()
  if (process.env.VAQEN_LOCAL_SANDBOX === "companies" && !lab && process.env.NODE_ENV === "development") {
    throw new Error("Laboratório de Empresas inválido. Use pnpm dev:companies.")
  }
  const adapter = lab ? new PrismaPg({ connectionString }) : new PrismaNeon({ connectionString })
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
