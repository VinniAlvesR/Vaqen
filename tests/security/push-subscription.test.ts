import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"
import { DELETE, POST } from "@/app/api/notifications/subscription/route"
import { isSupportedPushEndpoint } from "@/lib/push-subscription"
import { sendPushToUser } from "@/lib/web-push"

const mocks = vi.hoisted(() => ({ user: vi.fn(), tx: vi.fn(), create: vi.fn(), update: vi.fn(), find: vi.fn(), check: vi.fn(), remove: vi.fn(), send: vi.fn() }))
vi.mock("@/services/auth", () => ({ getUserIdFromRequest: mocks.user }))
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: vi.fn() }))
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.tx, pushSubscription: { findMany: mocks.find, findFirst: mocks.check, deleteMany: mocks.remove } } }))
vi.mock("@/lib/env", () => ({ getServerEnv: () => ({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: "test", VAPID_PRIVATE_KEY: "test", VAPID_SUBJECT: "mailto:fixture@example.test" }) }))
vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification: mocks.send } }))

const endpoint = "https://fcm.googleapis.com/fixture"
const foreignEndpoint = "https://notifications.example.test/fixture"
const keys = { p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url"), auth: Buffer.alloc(16, 2).toString("base64url") }
function request(body: string, method = "POST") {
  return new NextRequest("https://vaqen.example.test/api/notifications/subscription", { method, body })
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.user.mockResolvedValue("account-a")
  mocks.tx.mockImplementation(async (callback) => callback({ pushSubscription: { createMany: mocks.create, updateMany: mocks.update } }))
})

it("aceita apenas os provedores reconhecidos sobre HTTPS", () => {
  for (const host of ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", "fixture.notify.windows.com"]) {
    expect(isSupportedPushEndpoint(`https://${host}/fixture`)).toBe(true)
  }
  expect(isSupportedPushEndpoint(foreignEndpoint)).toBe(false)
  expect(isSupportedPushEndpoint(endpoint.replace("https:", "http:"))).toBe(false)
})

it("não persiste inscrição inválida ou sem sessão", async () => {
  expect((await POST(request(JSON.stringify({ endpoint: foreignEndpoint, keys })))).status).toBe(400)
  expect((await POST(request(JSON.stringify({ endpoint, keys: { ...keys, auth: "invalid" } })))).status).toBe(400)
  expect((await POST(request("texto inválido"))).status).toBe(400)
  mocks.user.mockResolvedValue(null)
  expect((await POST(request(JSON.stringify({ endpoint, keys })))).status).toBe(401)
  expect(mocks.tx).not.toHaveBeenCalled()
})

it("inscreve e atualiza apenas para a conta atual, sem transferir a inscrição existente", async () => {
  const body = JSON.stringify({ endpoint, keys })
  mocks.create.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 })
  mocks.update.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 })
  expect((await POST(request(body))).status).toBe(200)
  const conflict = await POST(request(body))
  expect(conflict.status).toBe(409)
  expect(conflict.headers.get("cache-control")).toBe("private, no-store")
  expect(await conflict.json()).toMatchObject({ error: { code: "PUSH_SUBSCRIPTION_CONFLICT" } })
  expect((await POST(request(body))).status).toBe(200)
  expect(mocks.update).toHaveBeenCalledWith({ where: { userId: "account-a", endpoint }, data: { ...keys, userAgent: undefined } })
  expect((await DELETE(request(JSON.stringify({ endpoint: foreignEndpoint }), "DELETE"))).status).toBe(200)
  expect(mocks.remove).toHaveBeenCalledWith({ where: { userId: "account-a", endpoint: foreignEndpoint } })
})

it("revalida inscrições antigas antes de chamar o provedor", async () => {
  mocks.find.mockResolvedValue([{ endpoint, ...keys }, { endpoint: foreignEndpoint, ...keys }])
  await sendPushToUser("account-a", { title: "Aviso", body: "Conteúdo de teste" })
  expect(mocks.send).toHaveBeenCalledTimes(1)
  expect(mocks.send).toHaveBeenCalledWith({ endpoint, keys }, expect.any(String), { timeout: 5000 })
})

it("consulta somente o estado da inscrição na conta atual sem retornar seu endereço", async () => {
  mocks.check.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "test-id" })
  const input = JSON.stringify({ action: "status", endpoint })
  expect(await (await POST(request(input))).json()).toEqual({ active: false })
  expect(await (await POST(request(input))).json()).toEqual({ active: true })
  expect(mocks.check).toHaveBeenCalledWith({ where: { userId: "account-a", endpoint }, select: { id: true } })
  expect(mocks.tx).not.toHaveBeenCalled()
})

it("o service worker abre só páginas internas do Vaqen", async () => {
  const listeners = new Map<string, (event: unknown) => void>()
  const openWindow = vi.fn()
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    URL,
    self: { location: { origin: "https://vaqen.example.test" }, addEventListener: (name: string, handler: (event: unknown) => void) => listeners.set(name, handler) },
    clients: { matchAll: async () => [], openWindow },
  })
  async function open(url: string) {
    let promise: Promise<unknown> | undefined
    listeners.get("notificationclick")!({ notification: { close: vi.fn(), data: { url } }, waitUntil: (pending: Promise<unknown>) => { promise = pending } })
    await promise
  }
  await open("/work?entity=task")
  await open("https://destino.example.test/help")
  expect(openWindow.mock.calls).toEqual([["/work?entity=task"], ["/today"]])
})
