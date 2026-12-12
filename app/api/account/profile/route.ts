import { NextRequest, NextResponse } from "next/server"
import { apiError, unauthorized } from "@/lib/api"
import { prisma } from "@/lib/prisma"
import { requireUser } from "@/services/auth"

export async function GET(request: NextRequest) {
  const user = await requireUser(request)
  if (!user) return unauthorized()
  try {
    const profile = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { companyName: true } })
    return NextResponse.json(profile, { headers: { "Cache-Control": "private, no-store" } })
  } catch (error) {
    return apiError(error, "Não foi possível carregar seu perfil.")
  }
}
