import { z } from "zod"

export const starterModelIds = ["client-delivery", "internal-project", "weekly-organization"] as const

export const starterModels = [
  { id: "client-delivery", name: "Entrega para cliente", tasks: ["Confirmar o pedido", "Preparar a entrega", "Enviar para revisão"] },
  { id: "internal-project", name: "Projeto interno", tasks: ["Definir o resultado", "Preparar a primeira versão", "Revisar o próximo passo"] },
  { id: "weekly-organization", name: "Organização da semana", tasks: ["Revisar pendências", "Escolher prioridades", "Preparar a próxima entrega"] },
] as const satisfies ReadonlyArray<{ id: typeof starterModelIds[number]; name: string; tasks: readonly string[] }>

export const starterInput = z.object({
  model: z.enum(starterModelIds),
  name: z.string().trim().min(1).max(200),
  tasks: z.array(z.string().trim().min(1).max(240)).min(1).max(3),
  clientId: z.string().trim().min(1).max(100).nullable().optional(),
  key: z.uuid(),
}).strict()

export type StarterInput = z.infer<typeof starterInput>
export type StarterResult = { projectId: string; taskIds: string[] }
