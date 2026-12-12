import { NextRequest } from "next/server"
import { expect, it, vi } from "vitest"
import { GET } from "@/app/api/today/route"

const taskId = "cm12345678901234567890"
const projectId = "st_0123456789abcdef0123456789abcdef"

vi.mock("@/lib/prisma", () => ({ prisma: {
  user: { findUnique: async () => ({ name: "Conta de teste", preferences: { timezone: "America/Sao_Paulo" } }) },
  task: { findMany: async () => [{
    id: taskId, title: "Revisar a entrega", status: "Pendente", priority: "Média",
    dueDate: new Date("2026-12-08T13:00:00Z"), updatedAt: new Date("2026-12-08T10:00:00Z"),
    projectId, project: { name: "Novo site" },
  }] },
  project: { findMany: async () => [{ id: projectId, name: "Novo site", dueDate: new Date("2026-12-08T14:00:00Z"), client: null }] },
  dailyPlan: { findUnique: async () => null, findFirst: async () => null },
} }))
vi.mock("@/services/auth", () => ({ getUserIdFromRequest: async () => "account-owner" }))
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: async () => null }))
vi.mock("@/lib/daily-plan", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/daily-plan")>(),
  dateKey: () => "2026-12-08",
  calculateStreak: async () => 0,
}))

it("abre tarefas e projetos da agenda no detalhe correspondente em Trabalho", async () => {
  const response = await GET(new NextRequest("https://example.test/api/today"))
  expect(response.status).toBe(200)
  const { agenda } = await response.json()
  expect(agenda).toMatchObject([
    { type: "task", id: taskId, href: `/work?entity=task&id=${taskId}` },
    { type: "project", id: projectId, href: `/work?entity=project&id=${projectId}` },
  ])
})
