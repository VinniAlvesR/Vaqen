import { expect, it, vi } from "vitest"
import { sendAuthEmail } from "@/lib/email"

const sendMail = vi.hoisted(() => vi.fn())
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }))
vi.mock("@/lib/env", () => ({
  getServerEnv: () => ({
    BETTER_AUTH_URL: "https://vaqen.test",
    GMAIL_SMTP_USER: "suporte@vaqen.test",
    GMAIL_SMTP_APP_PASSWORD: "mock",
  }),
}))

it("inclui a marca em degradê no email com URL absoluta e texto alternativo", async () => {
  await sendAuthEmail({
    to: "ana@example.test", subject: "Verificação", heading: "Confirme seu email",
    message: "Finalize o cadastro.", actionLabel: "Confirmar", actionUrl: "https://vaqen.test/confirmar",
  })
  const { html, text } = sendMail.mock.calls[0][0]
  expect(html).toContain('src="https://vaqen.test/vaqen-wordmark-gradient.png"')
  expect(html).toContain('alt="Vaqen"')
  expect(text).toContain("https://vaqen.test/confirmar")
})
