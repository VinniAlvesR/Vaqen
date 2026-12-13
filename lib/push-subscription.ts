import { z } from "zod"

const exactHosts = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "push.services.mozilla.com",
])
const delegatedDomains = ["notify.windows.com", "push.apple.com"]

export function canonicalPushEndpoint(value: string) {
  if (!value || value.length > 2048 || /[\\\u0000-\u0020\u007f]/.test(value)) return null
  try {
    const url = new URL(value)
    const allowed = url.protocol === "https:" && !url.username && !url.password && !url.port && !url.hash
      && url.pathname !== "/" && (exactHosts.has(url.hostname) || delegatedDomains.some((domain) => url.hostname.endsWith(`.${domain}`)))
    return allowed ? url.href : null
  } catch { return null }
}

export const isSupportedPushEndpoint = (endpoint: string) => Boolean(canonicalPushEndpoint(endpoint))

function pushKey(bytes: number) {
  return z.string().regex(/^[A-Za-z0-9_-]+$/).length(Math.ceil(bytes * 8 / 6)).refine((value) => {
    const decoded = Buffer.from(value, "base64url")
    return decoded.length === bytes && decoded.toString("base64url") === value && (bytes !== 65 || decoded[0] === 4)
  })
}

export const pushSubscriptionInput = z.object({
  endpoint: z.string().transform((value) => canonicalPushEndpoint(value)).pipe(z.string()),
  keys: z.object({ p256dh: pushKey(65), auth: pushKey(16) }),
})
