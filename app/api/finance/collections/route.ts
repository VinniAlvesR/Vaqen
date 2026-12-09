import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { apiError, notFound, unauthorized } from "@/lib/api"
import { parseFinanceDate } from "@/lib/finance-core"
import { proFeatureRequired, requireFinanceAccess } from "@/lib/finance"
import { prisma } from "@/lib/prisma"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getUserIdFromRequest } from "@/services/auth"

const inputSchema = z.object({ paymentId: z.string().cuid(), channel: z.enum(["WHATSAPP", "EMAIL", "OTHER"]), message: z.string().trim().min(1).max(3000), notes: z.string().trim().max(1000).nullable().optional(), nextActionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() })
export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request); if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId); if (limited) return limited
  if (!await requireFinanceAccess(userId)) return proFeatureRequired()
  try {
    const input = inputSchema.parse(await request.json())
    const payment = await prisma.projectPayment.findFirst({ where: { id: input.paymentId, userId, project: { deletedAt: null } }, select: { id: true } })
    if (!payment) return notFound("Recebimento não encontrado")
    const contact = await prisma.collectionContact.create({ data: { userId, paymentId: payment.id, channel: input.channel, message: input.message, notes: input.notes || null, nextActionAt: input.nextActionDate ? parseFinanceDate(input.nextActionDate) : null } })
    return NextResponse.json(contact, { status: 201 })
  } catch (cause) { return apiError(cause, "Não foi possível registrar o contato") }
}
