export type CompanyAccess = {
  mode: "active" | "read-only"
  reason: "owner_pro_required" | "slot_inactive" | null
  canActivate: boolean
}

export type CompanyCreateBlocked = "email_unverified" | "pro_required" | "company_limit" | null
