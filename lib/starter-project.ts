import { createHash } from "node:crypto"
import { prisma } from "@/lib/prisma"
import { type StarterInput, type StarterResult } from "@/lib/starter-models"

const digest = (value: string) => createHash("sha256").update(value).digest("hex")

export class StarterError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
  }
}

export async function getStarterState(userId: string) {
  const where = { userId }
  const select = { id: true }
  const [client, project, task, started] = await Promise.all([
    prisma.client.findFirst({ where, select }),
    prisma.project.findFirst({ where, select }),
    prisma.task.findFirst({ where, select }),
    prisma.workImportReceipt.findFirst({ where: { userId, key: { startsWith: "starter:" } }, select: { key: true } }),
  ])
  return { eligible: !(client || project || task || started), browserKey: digest(`starter-tip:${userId}`).slice(0, 24), capacity: { project: null, task: null } }
}

export async function createStarterProject(userId: string, input: StarterInput): Promise<StarterResult> {
  const receiptKey = `starter:${input.key}`
  const fingerprint = digest(JSON.stringify([input.model, input.name, input.tasks, input.clientId ?? null]))
  // Derive the same IDs on retry without adding result columns to the shared receipt table.
  const idFor = (slot: string) => `st_${digest(JSON.stringify([userId, receiptKey, slot])).slice(0, 32)}`
  const result = { projectId: idFor("project"), taskIds: input.tasks.map((_, index) => idFor(`task-${index}`)) }

  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const receipt = await tx.workImportReceipt.findUnique({ where: { userId_key: { userId, key: receiptKey } } })
        if (receipt) {
          if (receipt.fingerprint !== fingerprint) throw new StarterError("STARTER_REQUEST_CHANGED", "Os dados deste envio mudaram. Revise o projeto e tente novamente.")
          return result
        }
        if (input.clientId && !await tx.client.findFirst({
          where: { id: input.clientId, userId, deletedAt: null, archivedAt: null }, select: { id: true },
        })) throw new StarterError("STARTER_CLIENT_UNAVAILABLE", "O cliente selecionado não está disponível. Escolha outro ou deixe sem cliente.")

        const last = await tx.project.aggregate({ where: { userId, clientId: input.clientId ?? null }, _max: { position: true } })
        await tx.project.create({ data: { id: result.projectId, userId, clientId: input.clientId ?? null, name: input.name, position: (last._max.position ?? 0) + 1000 } })
        await tx.task.createMany({ data: input.tasks.map((title, index) => ({
          title, id: result.taskIds[index], userId, projectId: result.projectId, position: (index + 1) * 1000,
        })) })
        await tx.workImportReceipt.create({ data: { userId, key: receiptKey, fingerprint, createdCount: input.tasks.length } })
        return result
      }, { isolationLevel: "Serializable", timeout: 20000 })
    } catch (cause) {
      const code = typeof cause === "object" && cause && "code" in cause ? cause.code : null
      if (attempt >= 2 || (code !== "P2034" && code !== "P2002")) throw cause
    }
  }
}
