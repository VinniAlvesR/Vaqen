"use client"

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { companySlugFromPath } from "@/lib/company-navigation"
import Link from "next/link"
import NavigationLink from "@/components/NavigationLink"
import { Building2, Check, ChevronsUpDown, Settings2, UserRound } from "lucide-react"
import { MobileSheet, useMobileViewport } from "@/components/MobileSheet"
import { rememberMobilePanelTrigger } from "@/lib/mobile-panel-history"
import { useReadLane } from "@/hooks/useReadLane"
import { readCompanyList } from "@/lib/company-list-client"

function useCompanies(enabled: boolean, userId?: string) {
  const [result, setResult] = useState<{ userId: string; companies: Array<{ slug: string; name: string }> }>()
  const read = useReadLane(enabled ? userId : "")
  useEffect(() => {
    if (!enabled || !userId) return
    const load = () => {
      const signal = read.start()
      void readCompanyList(userId, signal)
        .then((data) => { if (!signal.aborted) setResult({ userId, companies: data.companies }) })
        .catch(() => undefined)
    }
    load()
    window.addEventListener("vaqen:companies-changed", load)
    return () => {
      read.cancel()
      window.removeEventListener("vaqen:companies-changed", load)
    }
  }, [enabled, read, userId])
  return result && result.userId === userId ? result.companies : []
}

export function SidebarWorkspaces({ collapsed, onExpand, userId }: { collapsed: boolean; onExpand: () => void; userId?: string }) {
  const pathname = usePathname()
  const slug = companySlugFromPath(pathname)
  const mobile = useMobileViewport()
  const companies = useCompanies(!mobile, userId)
  const managing = pathname === "/companies" || pathname === "/companies/"
  const current = companies.find((company) => company.slug === slug)
  const activeName = managing ? "Gerenciar espaços" : slug ? current?.name ?? "Empresa atual" : "Pessoal"

  if (collapsed) {
    const Icon = managing ? Settings2 : slug ? Building2 : UserRound
    return (
      <button type="button" onClick={onExpand} className="vq-btn-secondary flex min-h-10 items-center justify-center"
        title={`Espaços de trabalho: ${activeName}`} aria-label={`Mostrar espaços de trabalho. Atual: ${activeName}`} aria-expanded={false}>
        <Icon size={18} aria-hidden="true" />
      </button>
    )
  }

  const companyItems = slug && !current
    ? [{ slug, name: "Empresa atual" }, ...companies]
    : companies

  return (
    <section aria-label="Espaços de trabalho" className="mb-1 min-w-0 shrink-0 space-y-1 border-b border-[var(--border)] pb-3">
      <p className="px-2 py-1 text-xs font-semibold text-[var(--muted)]">Espaços de trabalho</p>
      <WorkspaceLink href="/work" active={!slug && !managing} icon={UserRound}>Pessoal</WorkspaceLink>
      {companyItems.length > 0 && (
        <ul className="max-h-[min(10rem,25dvh)] space-y-1 overflow-y-auto">
          {companyItems.map((company) => (
            <li key={company.slug}>
              <WorkspaceLink href={`/companies/${company.slug}/overview`} active={company.slug === slug} icon={Building2}>
                {company.name}
              </WorkspaceLink>
            </li>
          ))}
        </ul>
      )}
      <NavigationLink href="/companies" aria-current={managing ? "page" : undefined}
        className="flex min-h-9 items-center gap-2 rounded-lg border-t border-[var(--border)] px-2 text-xs font-medium text-[var(--muted)] hover:bg-[var(--background)] hover:text-[var(--foreground)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current">
        <Settings2 size={16} className="shrink-0" aria-hidden="true" />
        Gerenciar espaços
      </NavigationLink>
    </section>
  )
}

function WorkspaceLink({ href, active, icon: Icon, children }: {
  href: string
  active: boolean
  icon: typeof Building2
  children: string
}) {
  return (
    <NavigationLink href={href} title={children} aria-current={active ? "location" : undefined}
      onClick={active ? (event) => event.preventDefault() : undefined}
      className={`flex min-h-9 min-w-0 items-center gap-2 rounded-lg px-2 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current ${active ? "bg-[var(--background)] font-semibold text-[var(--foreground)]" : "text-[var(--muted)] hover:bg-[var(--background)] hover:text-[var(--foreground)]"}`}>
      <Icon size={16} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {active && <Check size={15} className="shrink-0" aria-hidden="true" />}
    </NavigationLink>
  )
}

export default function CompanySwitcher({ userId }: { userId?: string }) {
  const pathname = usePathname()
  const mobile = useMobileViewport()
  const companies = useCompanies(mobile, userId)
  const [open, setOpen] = useState(false)
  const slug = companySlugFromPath(pathname)
  const current = companies.find((company) => company.slug === slug)
  const activeName = slug ? current?.name ?? "Empresa atual" : pathname === "/companies" ? "Empresas" : "Pessoal"
  const Icon = slug ? Building2 : UserRound
  function workspace(href: string, label: string, active: boolean, icon: typeof UserRound) {
    const RowIcon = icon
    return <Link key={href} href={href} className="vq-mobile-menu-row" aria-current={active ? "location" : undefined} onClick={(event) => {
      if (active) event.preventDefault()
      setOpen(false)
    }}>
      <RowIcon size={18} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 break-words">{label}</span>
      {active && <Check size={18} aria-hidden="true" />}
    </Link>
  }
  return <>
    <button type="button" className="vq-mobile-workspace-trigger" aria-label={`Trocar espaço de trabalho: ${activeName}`} aria-expanded={open && mobile} onClick={(event) => { rememberMobilePanelTrigger(event.currentTarget); setOpen(true) }}>
      <Icon size={16} aria-hidden="true" className="shrink-0 text-[var(--brand)]" />
      <span className="min-w-0 flex-1 truncate text-left">{activeName}</span>
      <ChevronsUpDown size={14} aria-hidden="true" className="shrink-0" />
    </button>
    {mobile && <MobileSheet title="Trocar espaço de trabalho" open={open} close={() => setOpen(false)} touchDismiss>
      {workspace("/work", "Pessoal", !slug && pathname !== "/companies", UserRound)}
      {companies.map((company) => workspace(`/companies/${company.slug}/overview`, company.name, company.slug === slug, Building2))}
      <Link href="/companies" className="vq-mobile-menu-row mt-2 border-t border-[var(--border)]" onClick={() => setOpen(false)}>
        <Settings2 size={18} aria-hidden="true" /> Gerenciar espaços
      </Link>
    </MobileSheet>}
  </>
}
