import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getUserIdFromRequest } from "@/services/auth"
import { unauthorized } from "@/lib/api"
import { defaultPreferences, preferencePatch } from "@/lib/account-settings"

export async function GET(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  return NextResponse.json(await prisma.userPreference.findUnique({ where: { userId } }) ?? defaultPreferences, { headers: { "Cache-Control": "private, no-store" } })
}

export async function PATCH(request: NextRequest) {
  const userId = await getUserIdFromRequest(request)
  if (!userId) return unauthorized()
  const parsed = preferencePatch.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Preferências inválidas" } }, { status: 400 })
  const preferences = await prisma.userPreference.upsert({
    where: { userId },
    update: parsed.data,
    create: { userId, ...parsed.data },
  })
  return NextResponse.json(preferences)
}
