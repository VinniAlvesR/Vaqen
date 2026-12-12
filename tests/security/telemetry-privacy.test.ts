import { expect, it } from "vitest"
import { minimizeTelemetry } from "@/lib/telemetry-privacy"

it("mantém tipo e stack sem enviar detalhes da requisição ou textos do usuário", () => {
  const marker = "do-not-send-test-data"
  const event = minimizeTelemetry({
    request: { url: `https://vaqen.example.test/auth?search=${marker}`, cookies: { privateCookie: marker }, data: marker },
    user: { email: marker }, extra: { content: marker }, tags: { details: marker }, breadcrumbs: [{ message: marker }],
    exception: { values: [{ type: "Error", value: marker, stacktrace: { frames: [{ filename: "route.ts", lineno: 42 }] } }] },
  })
  expect(JSON.stringify(event)).not.toContain(marker)
  expect(event.exception?.values?.[0]).toEqual({ type: "Error", stacktrace: { frames: [{ filename: "route.ts", lineno: 42 }] } })
})

it("não envia a URL nem dados associados a spans de desempenho", () => {
  const marker = "private-route-parameter"
  const event = minimizeTelemetry({
    transaction: `/workspace/${marker}`,
    spans: [{ span_id: "1", trace_id: "2", start_timestamp: 5, timestamp: 7, description: marker, data: { body: marker } }],
    contexts: { trace: { span_id: "1", trace_id: "2", data: { request: marker } } },
  })
  expect(JSON.stringify(event)).not.toContain(marker)
  expect(event.spans?.[0]).toMatchObject({ start_timestamp: 5, timestamp: 7, data: {} })
})
