import { companySlugFromPath } from "./company-navigation"

export function mobileNavigation(pathname: string) {
  const slug = companySlugFromPath(pathname)
  const company = slug ? `/companies/${slug}` : null
  const tabs = [
    { icon: "today", label: "Hoje", href: company ? `${company}/queue` : "/today" },
    { icon: "work", label: "Trabalho", href: company ? `${company}/work` : "/work" },
    { icon: "dashboard", label: "Dashboard", href: company ? `${company}/overview` : "/dashboard" },
    { icon: "finance", label: "Financeiro", href: "/finance" },
  ] as const
  const matches = (href: string) => pathname === href || pathname.startsWith(`${href}/`)
  const current = tabs.find(({ href }) => matches(href))?.icon
    ?? (company && (matches(`${company}/clients`) || matches(`${company}/projects`)) ? "work" : "more")
  return { tabs, current, company }
}
