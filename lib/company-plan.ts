import { Prisma, type OrganizationRole } from "@/generated/prisma/client"
import { hasProAccess } from "@/lib/plan-rules"
import type { CompanyAccess, CompanyCreateBlocked } from "@/types/company-plan"

export const COMPANY_PRO_MEMBER_LIMIT = 10

export const companyOwnerPlanSelect = { activeCompanyId: true, subscription: { select: {
  plan: true, status: true, trialEndsAt: true, stripeSubscriptionId: true, currentPeriodEnd: true, cancelAtPeriodEnd: true,
} } } satisfies Prisma.UserSelect

type OwnerPlan = Prisma.UserGetPayload<{ select: typeof companyOwnerPlanSelect }>
type Tx = Prisma.TransactionClient

export class CompanyPlanError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) { super(message) }
}

export function ownerHasCompanyPro(owner: OwnerPlan | null, now = new Date()) {
  return Boolean(owner?.subscription && hasProAccess(owner.subscription, now))
}

export function companyAccess(companyId: string, owner: OwnerPlan | null, role: OrganizationRole, now = new Date()): CompanyAccess {
  if (!ownerHasCompanyPro(owner, now)) return { mode: "read-only", reason: "owner_pro_required", canActivate: false }
  if (owner?.activeCompanyId !== companyId) return { mode: "read-only", reason: "slot_inactive", canActivate: role === "OWNER" }
  return { mode: "active", reason: null, canActivate: false }
}

export function companyCreateBlocked(verified: boolean, owner: OwnerPlan | null, ownedCount: number, now = new Date()): CompanyCreateBlocked {
  if (!verified) return "email_unverified"
  if (!ownerHasCompanyPro(owner, now)) return "pro_required"
  return ownedCount > 0 ? "company_limit" : null
}

export function companySeatLimit(configured: number) { return Math.min(configured, COMPANY_PRO_MEMBER_LIMIT) }

export function requireActiveCompany(access: CompanyAccess) {
  if (access.mode === "active") return
  if (access.reason === "slot_inactive") throw new CompanyPlanError("Esta empresa está em consulta. O proprietário pode ativá-la em Empresas.", 403, "COMPANY_SLOT_INACTIVE")
  throw new CompanyPlanError("Esta empresa está em consulta até o proprietário ter um Pro ativo.", 403, "COMPANY_PRO_REQUIRED")
}

export function getCompanyOwnerPlan(tx: Tx, ownerId: string) {
  return tx.user.findUnique({ where: { id: ownerId }, select: companyOwnerPlanSelect })
}

// Acquire the organization lock before these locks when an existing company is involved.
export async function lockCompanyOwners(tx: Tx, ownerIds: string[]) {
  await tx.$queryRaw`SELECT id FROM "user" WHERE id IN (${Prisma.join([...new Set(ownerIds)].sort())}) ORDER BY id FOR NO KEY UPDATE`
}

export async function lockCompanyForEdits(tx: Tx, by: { slug: string } | { id: string }) {
  const where = "slug" in by ? Prisma.sql`slug = ${by.slug}` : Prisma.sql`id = ${by.id}`
  const [company] = await tx.$queryRaw<Array<{ id: string; ownerId: string }>>`SELECT id, "ownerId" FROM "Organization" WHERE ${where} AND "deletedAt" IS NULL FOR SHARE`
  return company
}

export async function requireCompanyEdits(tx: Tx, company: { id: string; ownerId: string }, role: OrganizationRole) {
  await tx.$queryRaw`SELECT id FROM "user" WHERE id = ${company.ownerId} FOR SHARE`
  requireActiveCompany(companyAccess(company.id, await getCompanyOwnerPlan(tx, company.ownerId), role))
}

export function transferCompanyAccess(owner: OwnerPlan | null, now = new Date()) {
  if (!ownerHasCompanyPro(owner, now)) return { activates: false, reason: "owner_pro_required" as const }
  if (owner?.activeCompanyId) return { activates: false, reason: "slot_inactive" as const }
  return { activates: true, reason: null }
}
