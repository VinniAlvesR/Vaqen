"use client"

import { useCallback, useEffect } from "react"
import { usePathname } from "next/navigation"
import { useAuth } from "@/hooks/useAuth"
import { safeLoginDestination } from "@/lib/account-settings"
import { deviceNotificationKey } from "@/lib/device-notifications"

type NotificationItem = {
  id: string
  title: string
  message: string
  actionUrl?: string | null
  readAt?: string | null
}

const hiddenRoutes = ["/", "/terms", "/privacy", "/pricing", "/settings", "/help", "/about"]
const seenKey = "vaqen:device-notifications-seen"

export default function NotificationCenter() {
  const { user, loading } = useAuth()
  const userId = user?.id
  const pathname = usePathname()
  const shouldHide = loading || !userId || pathname.startsWith("/auth") || hiddenRoutes.includes(pathname)

  const fetchNotifications = useCallback(async (signal: AbortSignal) => {
    if (shouldHide || !userId || typeof window === "undefined" || !("Notification" in window)) return
    if (window.localStorage.getItem(deviceNotificationKey(userId)) !== "true" || Notification.permission !== "granted") return

    try {
      const response = await fetch("/api/notifications?unread=true", { cache: "no-store", signal })
      if (!response.ok) return
      const data = await response.json()
      const items: NotificationItem[] = Array.isArray(data.items) ? data.items : []
      const seen = readSeenIds(userId)

      for (const item of items) {
        if (signal.aborted) return
        if (seen.has(item.id)) continue
        seen.add(item.id)
        const notification = new Notification(item.title, { body: item.message, tag: item.id, icon: "/vaqen-brand.png" })
        notification.onclick = () => {
          window.focus()
          const destination = safeLoginDestination(item.actionUrl)
          if (destination) window.location.assign(destination)
        }
        await fetch("/api/notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: item.id, action: "mark_read" }),
          signal,
        }).catch(() => null)
      }

      if (!signal.aborted) writeSeenIds(userId, seen)
    } catch {
      // Notificações não devem bloquear a interface principal.
    }
  }, [shouldHide, userId])

  useEffect(() => {
    const controller = new AbortController()
    const refresh = () => void fetchNotifications(controller.signal)
    refresh()
    const interval = window.setInterval(refresh, 60_000)
    window.addEventListener("vaqen:data-changed", refresh)
    window.addEventListener("vaqen:notification-settings-changed", refresh)
    return () => {
      controller.abort()
      window.clearInterval(interval)
      window.removeEventListener("vaqen:data-changed", refresh)
      window.removeEventListener("vaqen:notification-settings-changed", refresh)
    }
  }, [fetchNotifications])

  return null
}

function readSeenIds(userId: string) {
  try {
    const value = window.localStorage.getItem(`${seenKey}:${userId}`)
    const parsed = value ? JSON.parse(value) : []
    return new Set<string>(Array.isArray(parsed) ? parsed.slice(-100) : [])
  } catch {
    return new Set<string>()
  }
}

function writeSeenIds(userId: string, ids: Set<string>) {
  window.localStorage.setItem(`${seenKey}:${userId}`, JSON.stringify(Array.from(ids).slice(-100)))
}
