type SecurityEvent =
  | { event: "company_access_changed"; operation: "role" | "remove" | "transfer" | "project_membership" }
  | { event: "company_request_failed" }
  | { event: "session_revoked" }
  | { event: "login_failed"; kind: "credentials" | "throttled" | "service" }

let lastThrottleLog = 0

// Keep a fixed set of log fields; never forward request metadata or error objects.
export function logSecurityEvent(entry: SecurityEvent) {
  if (process.env.NODE_ENV !== "production") return
  const event = entry.event
  if (event === "company_access_changed") console.info("security_event", { event, operation: entry.operation })
  else if (event === "session_revoked") console.info("security_event", { event })
  else if (event === "login_failed") {
    if (entry.kind === "throttled") {
      const at = Date.now()
      if (at - lastThrottleLog < 60_000) return
      lastThrottleLog = at
    }
    console.warn("security_event", { event, kind: entry.kind })
  }
  else console.error("security_event", { event })
}
