import { hasRecentAuthentication, recentAuthenticationMs } from "@/lib/recent-auth"

export const emailChangeCallback = "/settings?tab=account&emailChange=checked"
export const emailChangeFreshnessMs = recentAuthenticationMs

// These unverified claims only opt into stricter checks. Better Auth still verifies
// the signature, expiration and database ownership before changing any address.
export function readEmailChangeClaims(token: string | null) {
  if (!token) return null
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"))
    if (!payload || typeof payload.updateTo !== "string" || !payload.updateTo) return null
    return { email: typeof payload.email === "string" ? payload.email : null, type: payload.requestType }
  } catch { return null }
}

export function isFreshEmailChangeSession(createdAt: Date | string, now = Date.now()) {
  return hasRecentAuthentication(createdAt, now)
}
