import { createInFlightReads } from "@/lib/read-lane"
import type { CompanyAccess, CompanyCreateBlocked } from "@/types/company-plan"

type Company = { slug: string; name: string; role: "OWNER" | "ADMIN" | "MEMBER"; access: CompanyAccess }
type CompanyList = { companies: Company[]; canCreate: boolean; createBlocked: CompanyCreateBlocked }
const read = createInFlightReads<CompanyList>()

export function readCompanyList(userId: string, signal: AbortSignal) {
  return read(userId, async (sharedSignal) => {
    const response = await fetch("/api/companies", { signal: sharedSignal, cache: "no-store" })
    const data = await response.json()
    if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : data.error?.message ?? "Não foi possível carregar os espaços.")
    return data
  }, signal)
}
