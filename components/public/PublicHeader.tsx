"use client"

import Image from "next/image"
import Link from "next/link"
import { Menu, X } from "lucide-react"
import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"
import { track } from "@vercel/analytics"

const navigation = [
  { href: "/#produto", label: "Produto" },
  { href: "/#como-funciona", label: "Como funciona" },
  { href: "/#planos", label: "Planos" },
  { href: "/#duvidas", label: "Dúvidas" },
]

const mobileNavigation = [
  { href: "/", label: "Início" },
  { href: "/pricing", label: "Planos" },
  { href: "/help", label: "Ajuda" },
  { href: "/about", label: "Sobre" },
]

export default function PublicHeader() {
  const pathname = usePathname()
  const [menuOpen, setMenuOpen] = useState(false)
  const showLogin = pathname !== "/auth/login"
  const showSignup = pathname !== "/auth/signup"
  const hideMobileMenu = pathname === "/auth/signup" || pathname === "/privacy" || pathname === "/terms"

  useEffect(() => {
    if (!menuOpen) return
    const close = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(false)
    window.addEventListener("keydown", close)
    return () => window.removeEventListener("keydown", close)
  }, [menuOpen])

  return (
    <header className="sticky top-0 z-50 border-b border-[var(--public-border)] bg-[rgb(8_10_18/0.9)] backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-5 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex shrink-0 items-center gap-2.5 font-semibold tracking-tight text-[var(--public-text)]" aria-label="Vaqen, página inicial">
          <Image src="/vaqen-brand.png" alt="" width={34} height={34} priority className="rounded-xl" />
          <span>Vaqen</span>
        </Link>
        <nav className="ml-auto hidden items-center gap-6 text-sm font-medium text-[var(--public-text-muted)] lg:flex" aria-label="Navegação principal">
          {navigation.map((item) => <Link key={item.href} href={item.href} className="transition hover:text-[var(--public-brand-detail)]">{item.label}</Link>)}
        </nav>
        <div className="ml-auto hidden items-center gap-2 lg:flex">
          {showLogin ? <Link href="/auth/login" onClick={() => track("public_login_click", { location: "header" })} className="public-btn-secondary">Entrar</Link> : null}
          {showSignup ? <Link href="/auth/signup" onClick={() => track("public_signup_click", { location: "header" })} className="public-btn-primary">Criar conta grátis</Link> : null}
        </div>
        <button type="button" onClick={() => setMenuOpen((open) => !open)} className={`ml-auto h-11 w-11 items-center justify-center rounded-xl border border-[var(--public-control-border)] bg-[var(--public-surface)] text-[var(--public-text)] lg:hidden ${hideMobileMenu ? "hidden md:flex" : "flex"}`} aria-expanded={menuOpen} aria-controls="public-mobile-menu" aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}>
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      {menuOpen ? (
        <nav id="public-mobile-menu" className={`vq-mobile-public-menu border-t border-[var(--public-border)] bg-[var(--public-surface)] px-4 py-4 lg:hidden ${hideMobileMenu ? "hidden md:block" : ""}`} aria-label="Navegação mobile">
          <div className="mx-auto max-w-7xl space-y-1">
            {mobileNavigation.map((item) => <Link key={item.href} href={item.href} onClick={() => setMenuOpen(false)} className="block rounded-xl px-3 py-3 text-sm font-semibold text-[var(--public-text-muted)] transition hover:bg-[var(--public-brand-soft)] hover:text-[var(--public-text)] md:hidden">{item.label}</Link>)}
            {navigation.map((item) => <Link key={item.href} href={item.href} onClick={() => setMenuOpen(false)} className="hidden rounded-xl px-3 py-3 text-sm font-semibold text-[var(--public-text-muted)] transition hover:bg-[var(--public-brand-soft)] hover:text-[var(--public-text)] md:block">{item.label}</Link>)}
            <div className="grid gap-2 border-t border-[var(--public-border)] pt-3 sm:grid-cols-2">
              {showLogin ? <Link href="/auth/login" onClick={() => { setMenuOpen(false); track("public_login_click", { location: "mobile_header" }) }} className="public-btn-secondary w-full">Entrar</Link> : null}
              {showSignup ? <Link href="/auth/signup" onClick={() => { setMenuOpen(false); track("public_signup_click", { location: "mobile_header" }) }} className="public-btn-primary w-full">Criar conta grátis</Link> : null}
            </div>
          </div>
        </nav>
      ) : null}
    </header>
  )
}
