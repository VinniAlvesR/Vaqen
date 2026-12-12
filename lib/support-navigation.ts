export const supportTopics = ["help", "about", "terms", "privacy"] as const
export type SupportTopic = (typeof supportTopics)[number]

export function isSupportTopic(value: string): value is SupportTopic {
  return supportTopics.some((topic) => topic === value)
}

export function supportHref(topic: SupportTopic, slug?: string, origin?: string) {
  const path = slug ? `/companies/${encodeURIComponent(slug)}/support/${topic}` : `/support/${topic}`
  return origin ? `${path}?${new URLSearchParams({ from: origin })}` : path
}

export function supportReturnHref(origin: string | undefined, slug?: string) {
  const company = slug ? `/companies/${encodeURIComponent(slug)}` : undefined
  const fallback = company ? `${company}/overview` : "/today"
  if (!origin?.startsWith("/") || origin.startsWith("//") || /[\\\u0000-\u0020]/.test(origin) || origin.length > 4096) return fallback
  const url = new URL(origin, "https://vaqen.invalid")
  if (url.origin !== "https://vaqen.invalid") return fallback
  const path = url.pathname
  if (/%(?:25|2f|5c|00)/i.test(path)) return fallback
  if (company) {
    if (!path.startsWith(`${company}/`) || !/^(overview|work|clients|projects|queue|team|settings)(\/|$)/.test(path.slice(company.length + 1))) return fallback
  } else if (!/^\/(today|dashboard|work|finance|reports|trash|settings|companies)\/?$/.test(path)) {
    return fallback
  }
  return path + url.search + url.hash
}
