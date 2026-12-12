"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import { track } from "@vercel/analytics"

export default function PublicTrackedLink({ href, event, location = "hero", className, children }: {
  href: string
  event: "public_signup_click" | "public_pricing_click" | "public_login_click"
  location?: string
  className?: string
  children: ReactNode
}) {
  return <Link href={href} onClick={() => track(event, { location })} className={className}>{children}</Link>
}
