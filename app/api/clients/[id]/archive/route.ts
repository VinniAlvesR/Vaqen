import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getUserIdFromRequest } from "@/services/auth"
import { logActivity } from "@/services/activity"
import { unauthorized } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId)
  if (limited) return limited
  const id = (await params).id
  const { archived } = await request.json()
  if (typeof archived !== "boolean") return NextResponse.json({ error: "Estado inválido" }, { status: 400 })
  const archivedAt = archived ? new Date() : null
  const client = await prisma.$transaction(async (tx) => {
    const owned = await tx.client.findFirst({ where: { id, userId, deletedAt: null } })
    if (!owned) return null
    await tx.client.update({ where: { id }, data: { archivedAt } })
    return owned
  })
  if (!client) return NextResponse.json({ error: "Cliente não encontrado" }, { status: 404 })
  await logActivity(userId, "client", id, archived ? "archived" : "unarchived", `Cliente ${client.name} ${archived ? "arquivado" : "desarquivado"}`)
  return NextResponse.json({ success: true, archivedAt })
}
