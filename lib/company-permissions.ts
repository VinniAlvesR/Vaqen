import type { OrganizationRole } from "@/generated/prisma/client"

export function canManageCompany(role: OrganizationRole) {
  return role === "OWNER" || role === "ADMIN"
}

export function canRemoveCompanyMember(actor: OrganizationRole, target: OrganizationRole, isSelf: boolean) {
  if (target === "OWNER") return false
  return isSelf || actor === "OWNER" || (actor === "ADMIN" && target === "MEMBER")
}
