"use client"

import Link, { useLinkStatus } from "next/link"
import { useRouter } from "next/navigation"
import type { ComponentProps } from "react"

const shellFirst = new Set(["/today", "/work"])
type Props = Omit<ComponentProps<typeof Link>, "href" | "prefetch"> & { href: string }

function connectionAllowsPrefetch() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  return !connection?.saveData && !["2g", "slow-2g"].includes(connection?.effectiveType ?? "")
}

function LinkProgress() {
  const { pending } = useLinkStatus()
  return pending ? (
    <span role="status" data-vq-navigation-pending className="pointer-events-none fixed inset-x-0 top-0 z-[80] h-0.5 bg-[var(--brand)]">
      <span className="sr-only">Abrindo página…</span>
    </span>
  ) : null
}

export default function NavigationLink({ href, children, onFocus, onPointerEnter, ...props }: Props) {
  const router = useRouter()
  const primary = shellFirst.has(href)
  function warmOnIntent() {
    if (!primary && !props["aria-current"] && connectionAllowsPrefetch()) router.prefetch(href)
  }
  return (
    <Link {...props} href={href} prefetch={primary ? undefined : false}
      onFocus={(event) => { onFocus?.(event); warmOnIntent() }}
      onPointerEnter={(event) => { onPointerEnter?.(event); if (event.pointerType === "mouse") warmOnIntent() }}>
      {children}<LinkProgress />
    </Link>
  )
}
