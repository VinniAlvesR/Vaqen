import { z } from "zod"

export const landingPages = ["today", "work", "dashboard"] as const
export const weekStarts = ["sunday", "monday"] as const
export const accountTimezones = ["America/Sao_Paulo", "America/Manaus", "America/Recife"] as const
export type LandingPage = typeof landingPages[number]
export type WeekStart = typeof weekStarts[number]

export const defaultPreferences = { locale: "pt-BR", timezone: "America/Sao_Paulo", landingPage: "today", weekStart: "sunday" } as const
export const companyNameInput = z.string().trim().max(120, "Use até 120 caracteres para o nome da empresa.")
  .nullable().transform((value) => value || null)

export const preferencePatch = z.object({
  locale: z.literal("pt-BR").optional(), timezone: z.enum(accountTimezones).optional(),
  landingPage: z.enum(landingPages).optional(), weekStart: z.enum(weekStarts).optional(),
}).strict()

const internalRoots = ["/today", "/work", "/dashboard", "/settings", "/reports", "/finance", "/trash", "/companies", "/support"]

export function safeLoginDestination(value: string | null | undefined) {
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u0020\u007f]/.test(value)) return null
  try {
    const url = new URL(value, "https://vaqen.invalid")
    if (/%2f/i.test(url.pathname)) return null
    const path = decodeURIComponent(url.pathname)
    if (url.origin !== "https://vaqen.invalid" || /[%\\\u0000-\u0020\u007f]/.test(path)) return null
    return path === "/billing/success" || internalRoots.some((root) => path === root || path.startsWith(`${root}/`))
      ? url.pathname + url.search + url.hash : null
  } catch { return null }
}

export function postLoginPath(value?: string | null) {
  const callback = safeLoginDestination(value)
  return callback ? `/auth/continue?${new URLSearchParams({ callbackURL: callback })}` : "/auth/continue"
}

export function dashboardWeekdays(weekStart: WeekStart) {
  const days = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"]
  return weekStart === "monday" ? [...days.slice(1), days[0]] : days
}

export function calendarDays(key: string, weekStart: WeekStart) {
  const [year, month] = key.split("-").map(Number)
  const start = new Date(Date.UTC(year, month - 1, 1))
  const firstDay = weekStart === "monday" ? 1 : 0
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay() - firstDay + 7) % 7)
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start)
    date.setUTCDate(date.getUTCDate() + index)
    return { key: date.toISOString().slice(0, 10), number: date.getUTCDate(), current: date.getUTCMonth() === month - 1 }
  })
}
