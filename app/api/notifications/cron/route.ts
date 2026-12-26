import { NextRequest, NextResponse } from "next/server"
import { isAuthorizedCron } from "@/lib/cron-auth"
import { prisma } from "@/lib/prisma"
import { syncSystemNotifications } from "@/services/notifications"

export const runtime = "nodejs"

export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Rotina não autorizada." } }, { status: 401 })
  }

  const users = await prisma.user.findMany({
    where: { pushSubscriptions: { some: {} } },
    select: { id: true },
    take: 500,
  })

  const results = await Promise.allSettled(users.map((user) => syncSystemNotifications(user.id)))
  const processed = results.filter((result) => result.status === "fulfilled").length
  const failed = results.length - processed

  return NextResponse.json({ users: users.length, processed, failed })
}
