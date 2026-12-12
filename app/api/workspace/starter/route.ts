import { NextRequest, NextResponse } from "next/server"
import { apiError, unauthorized, validationError } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { starterInput, starterModels } from "@/lib/starter-models"
import { createStarterProject, getStarterState, StarterError } from "@/lib/starter-project"
import { requireUser } from "@/services/auth"

const headers = { "Cache-Control": "private, no-store" }

export async function GET(request: NextRequest) {
  const user = await requireUser(request)
  if (!user) return unauthorized()
  try {
    return NextResponse.json({ ...await getStarterState(user.id), templates: starterModels }, { headers })
  } catch (cause) {
    return apiError(cause, "Não foi possível consultar os modelos agora.")
  }
}

export async function POST(request: NextRequest) {
  const user = await requireUser(request)
  if (!user) return unauthorized()
  const limited = await enforceRateLimit(request, "write", `starter:${user.id}`)
  if (limited) return limited
  const input = starterInput.safeParse(await request.json().catch(() => null))
  if (!input.success) return validationError("Confira o nome do projeto e informe de uma a três tarefas.")
  try {
    return NextResponse.json(await createStarterProject(user.id, input.data), { headers })
  } catch (cause) {
    if (cause instanceof StarterError) return NextResponse.json({
      error: { code: cause.code, message: cause.message },
    }, { status: 409, headers })
    return apiError(cause, "Não foi possível criar o projeto. Seus dados continuam na revisão; tente novamente.")
  }
}
