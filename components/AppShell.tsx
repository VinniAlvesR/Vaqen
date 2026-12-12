"use client"

import { usePathname } from "next/navigation"
import PublicShell from "@/components/public/PublicShell"

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const fullPageRoutes = pathname === "/" || pathname.startsWith("/auth") || pathname === "/terms" || pathname === "/privacy" || pathname === "/help" || pathname === "/about" || pathname === "/pricing"

  if (fullPageRoutes) return <PublicShell hideFooter={pathname.startsWith("/auth")} mobileEntry={pathname === "/" || pathname === "/auth/login"}>{children}</PublicShell>

  return (
    <main className="vq-mobile-app min-h-screen bg-[var(--background)] transition-[padding] duration-200 md:pl-[var(--sidebar-width,260px)]">
      {children}
    </main>
  )
}

