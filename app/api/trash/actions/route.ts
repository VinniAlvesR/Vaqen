import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { apiError, unauthorized, validationError } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { permanentlyDeleteTrashItems, restoreTrashItems, TrashOperationError } from "@/lib/trash"
import { purgeExpiredTrash } from "@/lib/trash-retention"
import { getUserIdFromRequest } from "@/services/auth"

const bodySchema = z.object({
  action: z.enum(["restore", "delete"]),
  items: z.array(z.object({ id: z.string().cuid(), type: z.enum(["client", "project", "task"]) })).min(1).max(100),
}).refine((value) => new Set(value.items.map((item) => `${item.type}:${item.id}`)).size === value.items.length, "Itens duplicados")

export async function POST(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const limited = await enforceRateLimit(request, "write", userId)
  if (limited) return limited
  const parsed = bodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return validationError("Seleção da lixeira inválida.")
  await purgeExpiredTrash(userId)

  try {
    const result = parsed.data.action === "restore"
      ? await restoreTrashItems(userId, parsed.data.items)
      : await permanentlyDeleteTrashItems(userId, parsed.data.items)
    return NextResponse.json({ success: true, ...result })
  } catch (cause) {
    if (cause instanceof TrashOperationError) {
      return NextResponse.json({ error: { code: cause.code, message: cause.message } }, { status: cause.code === "DUPLICATE" ? 400 : 409 })
    }
    return apiError(cause, parsed.data.action === "restore" ? "Não foi possível restaurar os itens." : "Não foi possível excluir os itens.")
  }
}
