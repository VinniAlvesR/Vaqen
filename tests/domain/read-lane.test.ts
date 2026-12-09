import { describe, expect, it, vi } from "vitest"
import { createInFlightReads, createReadLane } from "@/lib/read-lane"

describe("leituras de navegação", () => {
  it("cancela a leitura anterior e impede novas leituras de uma tela desmontada", () => {
    const lane = createReadLane()
    const first = lane.start()
    const second = lane.start()
    expect(first.aborted).toBe(true)
    expect(second.aborted).toBe(false)
    lane.dispose()
    expect(second.aborted).toBe(true)
    expect(lane.start().aborted).toBe(true)
    lane.activate()
    expect(lane.start().aborted).toBe(false)
  })

  it("divide apenas a requisição em andamento e não guarda respostas", async () => {
    const read = createInFlightReads<string>()
    const first = new AbortController()
    const second = new AbortController()
    let finish!: (value: string) => void
    const load = vi.fn(() => new Promise<string>((resolve) => { finish = resolve }))
    const reading = read("same-user:companies", load, first.signal)
    const other = read("same-user:companies", load, second.signal)
    const canceled = expect(reading).rejects.toHaveProperty("name", "AbortError")
    await Promise.resolve()
    first.abort()
    await canceled
    finish("shared")
    await expect(other).resolves.toBe("shared")
    expect(load).toHaveBeenCalledTimes(1)
    await expect(read("same-user:companies", async () => "fresh", second.signal)).resolves.toBe("fresh")
  })

  it("não divide leituras entre contas nem mantém a chamada sem interessados", async () => {
    const read = createInFlightReads<string>()
    const controller = new AbortController()
    let sharedSignal: AbortSignal | undefined
    const loader = vi.fn(async (signal: AbortSignal) => {
      sharedSignal = signal
      return new Promise<string>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }))
    })
    const first = read("account-one", loader, controller.signal)
    const other = read("account-two", async () => "second user", new AbortController().signal)
    const canceled = expect(first).rejects.toHaveProperty("name", "AbortError")
    await expect(other).resolves.toBe("second user")
    expect(sharedSignal?.aborted).toBe(false)
    controller.abort()
    await canceled
    expect(sharedSignal?.aborted).toBe(true)
    await expect(read("account-one", async () => "retry", new AbortController().signal)).resolves.toBe("retry")
  })
})
