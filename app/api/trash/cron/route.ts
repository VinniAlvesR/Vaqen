import { NextRequest, NextResponse } from "next/server"
import { isAuthorizedCron } from "@/lib/cron-auth"
import { purgeExpiredTrashForAllUsers, TRASH_RETENTION_DAYS } from "@/lib/trash-retention"

export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Rotina não autorizada." } }, { status: 401 })
  }

  const result = await purgeExpiredTrashForAllUsers()
  return NextResponse.json({ retentionDays: TRASH_RETENTION_DAYS, ...result })
}
