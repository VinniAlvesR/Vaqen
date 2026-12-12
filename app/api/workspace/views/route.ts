import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { Prisma } from "@/generated/prisma/client"
import { prisma } from "@/lib/prisma"
import { forbidden, unauthorized, validationError } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { hasProAccess } from "@/lib/plans"
import { getUserIdFromRequest } from "@/services/auth"

const createSchema = z.object({ name: z.string().trim().min(1).max(60), mode: z.enum(["list", "board"]), filters: z.record(z.string(), z.unknown()), isDefault: z.boolean().default(false) })

async function requirePro(userId: string) {
  const subscription = await prisma.subscription.findUnique({ where: { userId } })
  return Boolean(subscription && hasProAccess(subscription))
}

export async function GET(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  if (!(await requirePro(userId))) return forbidden("Visualizações salvas estão disponíveis no plano Pro")
  return NextResponse.json(await prisma.workspaceView.findMany({ where: { userId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] }))
}

export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId); if (limited) return limited
  if (!(await requirePro(userId))) return forbidden("Visualizações salvas estão disponíveis no plano Pro")
  const parsed = createSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return validationError("Visualização inválida")
  const position = await prisma.workspaceView.count({ where: { userId } })
  const view = await prisma.$transaction(async (tx) => {
    if (parsed.data.isDefault) await tx.workspaceView.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } })
    return tx.workspaceView.create({ data: { userId, name: parsed.data.name, mode: parsed.data.mode, filters: parsed.data.filters as Prisma.InputJsonValue, position, isDefault: parsed.data.isDefault } })
  })
  return NextResponse.json(view, { status: 201 })
}
