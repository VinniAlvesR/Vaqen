"use client"

import { mobileNavigation } from "@/lib/mobile-navigation"
import CompanySwitcher, { SidebarWorkspaces } from "@/components/CompanySwitcher"
import MobileHeader from "@/components/MobileHeader"
import VaqenLogo from "@/components/VaqenLogo"
import { companySections, companySlugFromPath } from "@/lib/company-navigation"
import { supportHref, supportReturnHref, type SupportTopic } from "@/lib/support-navigation"

import Link from "next/link"
import NavigationLink from "@/components/NavigationLink"
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react"
import { InstallVaqen } from "@/components/MobilePwa"
import { usePathname, useRouter } from "next/navigation"
import { useAuth } from "@/hooks/useAuth"
import { afterMobilePanelClose, beginMobilePanel, rememberMobilePanelTrigger } from "@/lib/mobile-panel-history"
import { useMobilePanelGestures } from "@/hooks/useMobilePanelGestures"

const expandedWidth = 280
const collapsedWidth = 72

type Theme = "light" | "dark"
type IconName =
  | "dashboard"
  | "today"
  | "clients"
  | "projects"
  | "tasks"
  | "reports"
  | "finance"
  | "trash"
  | "settings"
  | "logout"
  | "user"
  | "billing"
  | "theme"
  | "help"
  | "info"
  | "menu"
  | "close"
  | "work"

const appLinks: Array<{ href: string; label: string; icon: IconName }> = [
  { href: "/today", label: "Hoje", icon: "today" },
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/work", label: "Trabalho", icon: "work" },
  { href: "/reports", label: "Relatórios", icon: "reports" },
  { href: "/finance", label: "Financeiro", icon: "finance" },
  { href: "/trash", label: "Lixeira", icon: "trash" },
]

const fullPageRoutes = ["/", "/terms", "/privacy", "/help", "/about", "/pricing"]

type MobilePanel = "more" | "settings" | "help" | "company" | "finance"
const mobileTitles: Record<MobilePanel, string> = {
  more: "Mais", settings: "Configurações", help: "Ajuda", company: "Empresa", finance: "Abrir Financeiro pessoal",
}

const supportLinks: Array<{ topic: SupportTopic; label: string; icon: IconName }> = [
  { topic: "help", label: "Central de ajuda", icon: "help" },
  { topic: "about", label: "Sobre", icon: "info" },
  { topic: "terms", label: "Termos de Uso", icon: "billing" },
  { topic: "privacy", label: "Política de Privacidade", icon: "user" },
]

export default function Navbar({ companiesEnabled }: { companiesEnabled: boolean }) {
  const { user, isAuthenticated, loading: authLoading, logout } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const companySlug = companiesEnabled ? companySlugFromPath(pathname) : undefined
  const companyLinks = companySlug ? companySections.map(({ segment, label, icon }) => ({
    href: `/companies/${companySlug}/${segment}`, label, icon,
  })) : null
  const mobileNav = mobileNavigation(!companiesEnabled && pathname.startsWith("/companies") ? "/today" : pathname)
  const [accountOpen, setAccountOpen] = useState(false)
  const [mobilePanel, setMobilePanel] = useState<MobilePanel | null>(null)
  const mobileOpen = mobilePanel !== null
  const touchMenu = mobileOpen && mobilePanel !== "finance"
  const mobileTitle = useRef<HTMLHeadingElement>(null)
  const mobileDialog = useRef<HTMLDialogElement>(null)
  const mobileHistory = useRef<ReturnType<typeof beginMobilePanel> | null>(null)
  const lastSubmenu = useRef<Exclude<MobilePanel, "more" | "finance">>("settings")
  const submenuInHistory = useRef(false)
  const dismissMobileMenu = useCallback(() => {
    if (mobileHistory.current) mobileHistory.current.close()
    else setMobilePanel(null)
  }, [])
  const [avatarImage, setAvatarImage] = useState<string | null | undefined>(undefined)
  const [theme, setTheme] = useState<Theme>(() => {
    if (typeof window === "undefined") return "light"
    return window.localStorage.getItem("vaqen:theme") === "dark" ? "dark" : "light"
  })
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window === "undefined") return false
    return window.localStorage.getItem("vaqen:sidebar-collapsed") === "true"
  })

  useEffect(() => {
    const syncTheme = () => setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light")
    window.addEventListener("vaqen:theme-changed", syncTheme)
    return () => window.removeEventListener("vaqen:theme-changed", syncTheme)
  }, [])

  useEffect(() => {
    if (!isAuthenticated) {
      document.documentElement.style.removeProperty("--sidebar-width")
      return
    }

    document.documentElement.style.setProperty("--sidebar-width", `${collapsed ? collapsedWidth : expandedWidth}px`)
    window.localStorage.setItem("vaqen:sidebar-collapsed", String(collapsed))
  }, [authLoading, collapsed, isAuthenticated])

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark")
    document.documentElement.style.colorScheme = theme
    window.localStorage.setItem("vaqen:theme", theme)
  }, [theme])

  useEffect(() => {
    if (!mobileOpen) return
    const dialog = mobileDialog.current
    const media = window.matchMedia("(max-width: 767px)")
    if (!media.matches || !dialog) return
    let live = true
    let own: ReturnType<typeof beginMobilePanel> | null = null
    const show = () => {
      if (!live) return
      if (touchMenu) own = beginMobilePanel((depth) => {
        if (live) setMobilePanel(depth === 0 ? null : depth === 1 ? "more" : lastSubmenu.current)
      })
      mobileHistory.current = own
      if (!dialog.open) dialog.showModal()
      mobileTitle.current?.focus({ preventScroll: true })
    }
    if (touchMenu) queueMicrotask(show)
    else show()
    const closeOnResize = () => { if (!media.matches) dismissMobileMenu() }
    media.addEventListener("change", closeOnResize)
    return () => {
      live = false
      mobileHistory.current = null
      own?.close()
      media.removeEventListener("change", closeOnResize)
      if (dialog.open) dialog.close()
    }
  }, [dismissMobileMenu, mobileOpen, touchMenu])
  useMobilePanelGestures(mobileDialog, touchMenu, dismissMobileMenu)

  useEffect(() => { if (mobilePanel) mobileTitle.current?.focus() }, [mobilePanel])


  useEffect(() => {
    function handleAvatarUpdated(event: Event) {
      const detail = (event as CustomEvent<{ image?: string | null }>).detail
      setAvatarImage(detail?.image ?? null)
    }

    window.addEventListener("vaqen:avatar-updated", handleAvatarUpdated)
    return () => window.removeEventListener("vaqen:avatar-updated", handleAvatarUpdated)
  }, [])

  async function handleLogout() {
    await logout()
    setMobilePanel(null)
    router.push("/")
  }

  function openMobileSubmenu(panel: Exclude<MobilePanel, "more" | "finance">) {
    lastSubmenu.current = panel
    submenuInHistory.current = mobileHistory.current?.push() ?? false
    setMobilePanel(panel)
  }

  function backMobileMenu() {
    if (mobilePanel && mobilePanel !== "more" && mobilePanel !== "finance" && !submenuInHistory.current) setMobilePanel("more")
    else if (mobileHistory.current) mobileHistory.current.back()
    else setMobilePanel((panel) => panel && panel !== "more" && panel !== "finance" ? "more" : null)
  }

  function mobileNavigate(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (new URL(href, window.location.href).href === window.location.href) { dismissMobileMenu(); return }
    afterMobilePanelClose(() => router.push(href))
  }

  function openSupport(event: MouseEvent<HTMLAnchorElement>, topic: SupportTopic, mobile = false) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const { pathname: currentPath, search, hash } = window.location
    const base = supportHref(topic, companySlug)
    const readingSupport = currentPath.startsWith(base.slice(0, base.lastIndexOf("/") + 1))
    const source = readingSupport ? new URLSearchParams(search).get("from") ?? undefined : currentPath + search + hash
    if (mobile) {
      if (currentPath === base) { event.preventDefault(); dismissMobileMenu() }
      else mobileNavigate(event, supportHref(topic, companySlug, supportReturnHref(source, companySlug)))
      return
    }
    event.preventDefault()
    if (currentPath !== base) {
      router.push(supportHref(topic, companySlug, supportReturnHref(source, companySlug)))
    }
    setAccountOpen(false)
    setMobilePanel(null)
  }

  if (fullPageRoutes.includes(pathname) || pathname.startsWith("/auth")) return null
  if (authLoading) return null

  if (!isAuthenticated) return null

  const userImage = avatarImage !== undefined ? avatarImage : (user as { image?: string | null } | null)?.image ?? null

  return (
    <>
      <MobileHeader>
        <Link href={companySlug ? `/companies/${companySlug}/overview` : "/today"} className="vq-mobile-wordmark shrink-0">
          <VaqenLogo width={76} />
        </Link>
        {companiesEnabled && <div className="ml-auto min-w-0 max-w-64 flex-1"><CompanySwitcher userId={user?.id} /></div>}
      </MobileHeader>

      {mobilePanel && (
        <dialog ref={mobileDialog} className={`vq-mobile-menu md:hidden ${mobilePanel === "finance" ? "vq-mobile-finance-confirm" : ""}`} aria-labelledby="mobile-menu-title"
          data-vq-touch-panel={touchMenu || undefined}
          onCancel={(event) => {
            if (!touchMenu) return
            event.preventDefault()
            backMobileMenu()
          }} onClose={() => { if (!touchMenu) setMobilePanel(null) }}>
          {touchMenu && <div className="vq-mobile-panel-handle" data-vq-panel-drag aria-hidden="true" />}
          <header className="vq-mobile-menu-heading" data-vq-panel-drag={touchMenu || undefined}>
            {mobilePanel !== "more" && mobilePanel !== "finance" && <button type="button" className="vq-mobile-icon-button" aria-label="Voltar para Mais" onClick={backMobileMenu}><ChevronIcon direction="left" /></button>}
            <h2 ref={mobileTitle} tabIndex={-1} id="mobile-menu-title" className="min-w-0 flex-1 text-lg font-semibold">{mobileTitles[mobilePanel]}</h2>
            <button type="button" className="vq-mobile-icon-button" aria-label="Fechar menu" onClick={dismissMobileMenu}><Icon name="close" /></button>
          </header>
          <div className="vq-mobile-menu-body">
            {mobilePanel === "more" && <>
              <Link href="/settings?tab=account" onClick={(event) => mobileNavigate(event, "/settings?tab=account")} className="vq-mobile-menu-row vq-mobile-profile-row">
                <Avatar name={user?.name ?? "Usuário"} image={userImage} />
                <span className="min-w-0 flex-1"><span className="block">Perfil</span><span className="vq-muted block truncate text-xs">{user?.name ?? "Conta Vaqen"}</span></span>
                <span aria-hidden="true"><ChevronIcon direction="right" /></span>
              </Link>
              <MobileSheetLink href="/reports" icon="reports" active={false} onNavigate={mobileNavigate}>Relatórios</MobileSheetLink>
              <MobileMenuButton icon="settings" onClick={() => openMobileSubmenu("settings")}>Configurações</MobileMenuButton>
              {mobileNav.company && <MobileMenuButton icon="projects" onClick={() => openMobileSubmenu("company")}>Empresa</MobileMenuButton>}
              <MobileMenuButton icon="help" onClick={() => openMobileSubmenu("help")}>Ajuda</MobileMenuButton>
              <MobileSheetLink href={mobileNav.company ? mobileNav.company + "/trash" : "/trash"} icon="trash" active={false} onNavigate={mobileNavigate}>Lixeira</MobileSheetLink>
            </>}
            {mobilePanel === "settings" && <>
              <MobileSheetLink href="/settings" icon="settings" active={false} onNavigate={mobileNavigate}>Configurações da conta</MobileSheetLink>
              <MobileSheetLink href="/settings?tab=general" icon="theme" active={false} onNavigate={mobileNavigate}>Aparência e tema</MobileSheetLink>
              <MobileSheetLink href="/settings?tab=billing" icon="billing" active={false} onNavigate={mobileNavigate}>Plano e cobrança</MobileSheetLink>
              <InstallVaqen />
              <button type="button" onClick={() => afterMobilePanelClose(() => { void handleLogout() })} className="vq-mobile-menu-row text-[var(--danger)]"><Icon name="logout" /> Sair</button>
            </>}
            {mobilePanel === "company" && mobileNav.company && <>
              <MobileSheetLink href={`${mobileNav.company}/team`} icon="user" active={false} onNavigate={mobileNavigate}>Equipe</MobileSheetLink>
              <MobileSheetLink href={`${mobileNav.company}/settings`} icon="settings" active={false} onNavigate={mobileNavigate}>Configurações da empresa</MobileSheetLink>
            </>}
            {mobilePanel === "help" && supportLinks.map(({ topic, label, icon }) => {
              const href = supportHref(topic, companySlug)
              return <MobileSheetLink key={topic} href={href} icon={icon} active={pathname === href} onNavigate={(event) => openSupport(event, topic, true)}>{label}</MobileSheetLink>
            })}
            {mobilePanel === "finance" && <>
              <p className="vq-muted text-sm">O Financeiro pertence ao seu espaço pessoal. Ao continuar, você sairá da visão da empresa.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className="vq-btn-secondary" onClick={() => setMobilePanel(null)}>Cancelar</button>
                <Link href="/finance" className="vq-btn-primary" onClick={() => setMobilePanel(null)}>Abrir Financeiro pessoal</Link>
              </div>
            </>}
          </div>
        </dialog>
      )}

      <nav aria-label="Navegação principal" className="vq-mobile-bottom md:hidden">
        <div className="vq-mobile-bottom-grid mx-auto grid max-w-md grid-cols-5">
          {mobileNav.tabs.map((link) => (
            <MobileBottomItem key={link.icon} href={link.href} icon={link.icon}
              active={(!mobilePanel || mobilePanel === "finance") && mobileNav.current === link.icon}
              action={link.icon === "finance" && mobileNav.company ? () => setMobilePanel("finance") : undefined}>
              {link.label}
            </MobileBottomItem>
          ))}
          <MobileBottomItem icon="menu" active={mobilePanel ? mobilePanel !== "finance" : mobileNav.current === "more"}
            label="Abrir mais opções" expanded={mobileOpen && mobilePanel !== "finance"} action={(event) => { rememberMobilePanelTrigger(event.currentTarget); setMobilePanel("more") }}>Mais</MobileBottomItem>
        </div>
      </nav>

      <aside className="vaqen-desktop-sidebar fixed inset-y-0 left-0 z-50 hidden max-h-dvh border-r border-[var(--border)] bg-[var(--surface)] transition-[width] duration-200 md:block md:w-[var(--sidebar-width,280px)]">
        <div className="flex h-full min-h-0 flex-col overflow-hidden">
          {!collapsed ? (
            <header className="flex shrink-0 items-center justify-between gap-3 px-4 py-3">
              <Link href="/today" className="min-w-0">
                <div className="min-w-0">
                  <VaqenLogo width={95} />
                  <p className="vq-muted hidden truncate text-xs md:mt-0.5 md:block">Gestão de trabalho</p>
                </div>
              </Link>
              <SidebarButton label="Fechar sidebar" onClick={() => setCollapsed(true)} collapsed={false} icon={<ChevronIcon direction="left" />} />
            </header>
          ) : null}

          <nav className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 py-3">
            {collapsed ? (
              <SidebarButton label="Abrir sidebar" onClick={() => setCollapsed(false)} collapsed icon={<ChevronIcon direction="right" />} />
            ) : null}

            {companiesEnabled && <SidebarWorkspaces collapsed={collapsed} onExpand={() => setCollapsed(false)} userId={user?.id} />}
            {(companyLinks ?? appLinks).map((link) => (
              <SidebarLink key={link.href} href={link.href} icon={link.icon} active={isActive(pathname, link.href)} collapsed={collapsed}>
                {link.label}
              </SidebarLink>
            ))}
          </nav>

          <footer className="shrink-0 p-3">
            {accountOpen ? (
              <AccountCard
                name={user?.name ?? "Usuário"}
                email={user?.email ?? ""}
                image={userImage}
                theme={theme}
                onToggleTheme={() => setTheme((current) => current === "dark" ? "light" : "dark")}
                onLogout={handleLogout}
                onNavigate={() => setAccountOpen(false)}
                companySlug={companySlug}
                onSupport={openSupport}
              />
            ) : null}

            <button
              type="button"
              onClick={() => setAccountOpen((current) => !current)}
              className={`flex min-w-0 items-center gap-3 rounded-2xl p-2 text-left transition hover:bg-slate-100 ${collapsed ? "justify-center" : "w-full"}`}
              aria-label="Abrir menu da conta"
              title="Conta"
            >
              <Avatar name={user?.name ?? "Usuário"} image={userImage} />
              {!collapsed ? (
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-950">{user?.name ?? "Usuário"}</p>
                  <p className="truncate text-xs text-slate-500">Conta ativa</p>
                </div>
              ) : null}
            </button>
          </footer>
        </div>
      </aside>
    </>
  )
}

function MobileBottomItem({ href, icon, active, action, label, expanded, children }: {
  href?: string
  icon: IconName
  active: boolean
  action?: (event: MouseEvent<HTMLButtonElement>) => void
  label?: string
  expanded?: boolean
  children: React.ReactNode
}) {
  const content = <>
    <span className="vq-mobile-tab-icon" aria-hidden="true"><Icon name={icon} /></span>
    <span>{children}</span>
  </>
  const className = "vq-mobile-tab"
  if (action) return <button type="button" onClick={action} className={className} aria-label={label}
    aria-expanded={expanded} aria-haspopup="dialog" aria-current={active ? "page" : undefined}>{content}</button>
  return <NavigationLink href={href ?? "/today"} className={className} aria-current={active ? "page" : undefined}>{content}</NavigationLink>
}

function MobileSheetLink({ href, icon, active, onNavigate, children }: {
  href: string
  icon: IconName
  active: boolean
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>, href: string) => void
  children: React.ReactNode
}) {
  return (
    <NavigationLink href={href} onClick={(event) => onNavigate?.(event, href)} aria-current={active ? "page" : undefined} className="vq-mobile-menu-row">
      <Icon name={icon} />
      <span className="min-w-0">{children}</span>
      <span className="ml-auto" aria-hidden="true"><ChevronIcon direction="right" /></span>
    </NavigationLink>
  )
}

function MobileMenuButton({ icon, onClick, children }: { icon: IconName; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className="vq-mobile-menu-row" onClick={onClick}>
    <Icon name={icon} />
    <span className="flex-1">{children}</span>
    <span aria-hidden="true"><ChevronIcon direction="right" /></span>
  </button>
}

function AccountCard({ name, email, image, theme, onToggleTheme, onLogout, onNavigate, companySlug, onSupport }: {
  name: string
  email: string
  image?: string | null
  theme: Theme
  onToggleTheme: () => void
  onLogout: () => void
  onNavigate: () => void
  companySlug?: string
  onSupport: (event: MouseEvent<HTMLAnchorElement>, topic: SupportTopic) => void
}) {
  return (
    <div className="fixed bottom-20 left-3 z-[70] w-64 overflow-visible rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface-raised)] p-2 shadow-[var(--shadow-md)]">
      <div className="flex items-center gap-3 rounded-[var(--radius-md)] bg-[var(--surface-subtle)] p-3">
        <Avatar name={name} image={image} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[var(--foreground)]">{name}</p>
          <p className="vq-muted truncate text-xs">{email || "Conta Vaqen"}</p>
        </div>
      </div>

      <div className="mt-2 space-y-1 border-t border-[var(--border)] pt-2">
        <AccountLink href="/settings?tab=account" icon="user" onClick={onNavigate}>Perfil</AccountLink>
        <AccountLink href="/settings?tab=general" icon="settings" onClick={onNavigate}>Configurações</AccountLink>
        <AccountLink href="/settings?tab=billing" icon="billing" onClick={onNavigate}>Plano e cobrança</AccountLink>
        <HelpSubmenu companySlug={companySlug} onSupport={onSupport} />
        <button
          type="button"
          onClick={onToggleTheme}
          className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[var(--muted-strong)] transition hover:bg-[var(--surface-subtle)] hover:text-[var(--foreground)]"
        >
          <span className="flex items-center gap-3">
            <Icon name="theme" />
            Modo escuro
          </span>
          <span className={`flex h-6 w-11 items-center rounded-full p-1 transition ${theme === "dark" ? "bg-indigo-600" : "bg-slate-300"}`}>
            <span className={`h-4 w-4 rounded-full bg-white transition ${theme === "dark" ? "translate-x-5" : ""}`} />
          </span>
        </button>
      </div>

      <div className="mt-2 border-t border-[var(--border)] pt-2">
        <button
          type="button"
          onClick={onLogout}
          className="vq-btn-danger w-full justify-start"
        >
          <Icon name="logout" />
          Sair
        </button>
      </div>
    </div>
  )
}


function HelpSubmenu({ companySlug, onSupport }: {
  companySlug?: string
  onSupport: (event: MouseEvent<HTMLAnchorElement>, topic: SupportTopic) => void
}) {
  return (
    <div className="group/help relative">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[var(--muted-strong)] transition hover:bg-[var(--surface-subtle)] hover:text-[var(--foreground)]"
      >
        <span className="flex items-center gap-3">
          <Icon name="help" />
          Ajuda
        </span>
        <svg className="h-4 w-4 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 18l6-6-6-6" />
        </svg>
      </button>

      <div className="invisible absolute bottom-0 left-full z-[90] ml-2 w-56 translate-x-1 opacity-0 transition group-hover/help:visible group-hover/help:translate-x-0 group-hover/help:opacity-100 group-focus-within/help:visible group-focus-within/help:translate-x-0 group-focus-within/help:opacity-100">
        <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-raised)] p-2 shadow-[var(--shadow-md)]">
          {supportLinks.map(({ topic, icon, label }) => (
            <AccountLink key={topic} href={supportHref(topic, companySlug)} icon={icon} onClick={(event) => onSupport(event, topic)}>
              {label}
            </AccountLink>
          ))}
        </div>
      </div>
    </div>
  )
}
function AccountLink({ href, icon, onClick, children }: {
  href: string
  icon: IconName
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void
  children: React.ReactNode
}) {
  return (
    <Link href={href} onClick={onClick} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-[var(--muted-strong)] transition hover:bg-[var(--surface-subtle)] hover:text-[var(--foreground)]">
      <Icon name={icon} />
      {children}
    </Link>
  )
}

function SidebarButton({ label, icon, collapsed, onClick }: {
  label: string
  icon: React.ReactNode
  collapsed: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      className={`flex min-w-0 shrink-0 items-center gap-3 rounded-[var(--radius-sm)] text-sm font-medium text-[var(--muted)] transition hover:bg-[var(--surface-subtle)] hover:text-[var(--foreground)] md:shrink ${
        collapsed ? "px-4 py-3 md:justify-center md:px-0" : "h-10 w-10 justify-center p-0"
      }`}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-subtle)] text-[var(--muted)]">
        {icon}
      </span>
    </button>
  )
}

function SidebarLink({ href, icon, active, collapsed, children }: {
  href: string
  icon: IconName
  active: boolean
  collapsed: boolean
  children: React.ReactNode
}) {
  return (
    <NavigationLink
      href={href}
      aria-current={active ? "page" : undefined}
      title={collapsed ? String(children) : undefined}
      className={`flex min-w-0 shrink-0 items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2.5 text-sm font-medium transition md:shrink ${
        collapsed ? "md:justify-center md:px-0" : ""
      } ${
        active
          ? "bg-[var(--brand-soft)] text-[var(--brand)]"
          : "text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--foreground)]"
      }`}
    >
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${active ? "bg-[var(--surface)] text-[var(--brand)]" : "text-[var(--muted)]"}`}>
        <Icon name={icon} />
      </span>
      <span className={`truncate ${collapsed ? "md:hidden" : ""}`}>{children}</span>
    </NavigationLink>
  )
}

function Avatar({ name, image }: { name: string; image?: string | null }) {
  const initial = name.trim().charAt(0).toUpperCase() || "U"

  return (
    <span className={image ? "relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-cover bg-center" : "relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-indigo-100 text-sm font-bold text-indigo-700"} style={image ? { backgroundImage: `url(${image})` } : undefined}>
      {image ? <span className="sr-only">Foto de perfil</span> : initial}
    </span>
  )
}

function Icon({ name }: { name: IconName }) {
  const common = {
    className: "h-4 w-4",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  }

  switch (name) {
    case "dashboard":
      return <svg {...common}><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /></svg>
    case "today":
      return <svg {...common}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /><path d="M9 16l2 2 4-5" /></svg>
    case "clients":
      return <svg {...common}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
    case "projects":
      return <svg {...common}><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /><path d="M8 13h8" /><path d="M8 16h5" /></svg>
    case "tasks":
      return <svg {...common}><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>
    case "work":
      return <svg {...common}><rect x="3" y="5" width="18" height="15" rx="2" /><path d="M8 5V3h8v2M3 11h18M10 11v2h4v-2" /></svg>
    case "reports":
      return <svg {...common}><path d="M4 19V5" /><path d="M4 19h16" /><path d="M8 16v-5" /><path d="M12 16V8" /><path d="M16 16v-3" /></svg>
    case "finance":
      return <svg {...common}><path d="M12 2v20" /><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7H14a3.5 3.5 0 0 1 0 7H6" /></svg>
    case "trash":
      return <svg {...common}><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /></svg>
    case "settings":
      return <svg {...common}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-.4-1.1 1.7 1.7 0 0 0-1-.6 1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.1-.4 1.7 1.7 0 0 0 .6-1 1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 .4 1.1 1.7 1.7 0 0 0 1 .6 1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.23.37.57.71 1 1 .34.2.72.33 1.1.4H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.1.4 1.7 1.7 0 0 0-.41.2Z" /></svg>
    case "logout":
      return <svg {...common}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5" /><path d="M21 12H9" /></svg>
    case "user":
      return <svg {...common}><path d="M20 21a8 8 0 0 0-16 0" /><circle cx="12" cy="7" r="4" /></svg>
    case "billing":
      return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18" /><path d="M7 15h4" /></svg>
    case "theme":
      return <svg {...common}><path d="M12 3a6 6 0 0 0 9 7.5A9 9 0 1 1 12 3Z" /></svg>
    case "help":
      return <svg {...common}><circle cx="12" cy="12" r="10" /><path d="M9.1 9a3 3 0 1 1 5.8 1c-.8 1.1-1.9 1.5-2.4 2.5" /><path d="M12 17h.01" /></svg>
    case "info":
      return <svg {...common}><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg>
    case "menu":
      return <svg {...common}><path d="M4 6h16M4 12h16M4 18h16" /></svg>
    case "close":
      return <svg {...common}><path d="M18 6 6 18M6 6l12 12" /></svg>
  }
}

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {direction === "left" ? <path d="M15 18l-6-6 6-6" /> : <path d="M9 18l6-6-6-6" />}
    </svg>
  )
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

