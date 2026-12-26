import { timingSafeEqual } from "node:crypto"
import { getServerEnv } from "@/lib/env"

export function isAuthorizedCron(request: Request) {
  const secret = getServerEnv().CRON_SECRET
  if (!secret) return false
  const expected = Buffer.from(`Bearer ${secret}`)
  const received = Buffer.from(request.headers.get("authorization") ?? "")
  return expected.length === received.length && timingSafeEqual(expected, received)
}
