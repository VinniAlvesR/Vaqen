"use client"

import { usePathname } from "next/navigation"
import { CompanyActionHost } from "@/components/CompanyActions"
import { companySlugFromPath } from "@/lib/company-navigation"

export default function CompaniesLayout({ children }: { children: React.ReactNode }) {
  const slug = companySlugFromPath(usePathname())
  if (!slug) return children
  return <CompanyActionHost key={slug} slug={slug}>{children}</CompanyActionHost>
}
