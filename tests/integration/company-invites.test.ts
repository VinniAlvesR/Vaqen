import { createHash, randomBytes, randomUUID } from "node:crypto"
import { NextRequest } from "next/server"
import { expect, it, vi } from "vitest"

const sessions = vi.hoisted(() => new Map<string, { id: string; name: string; email: string; emailVerified: boolean }>())
vi.mock("@/lib/companies-mode", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/companies-mode")>(), companiesEnabled: () => true,
}))
vi.mock("@/services/auth", () => ({
  requireUser: (request: NextRequest) => sessions.get(request.headers.get("x-test-session") ?? "") ?? null,
}))

it.skipIf(process.env.RUN_COMPANY_INTEGRATION_TESTS !== "true")("serializa duas contas disputando o último uso do convite", async () => {
  const { prisma } = await import("@/lib/prisma")
  const { POST } = await import("@/app/api/companies/[[...path]]/route")
  const slug = randomUUID()
  let organizationId: string | undefined
  try {
    const people = await prisma.user.createManyAndReturn({
      data: ["Titular", "Ana", "Bruno"].map((name) => ({ name, email: `invite-${slug}-${name.toLowerCase()}@example.test`, emailVerified: true })),
    })
    const owner = people.find((person) => person.name === "Titular")!
    const company = await prisma.organization.create({
      data: { name: "Empresa de teste", slug, ownerId: owner.id, memberLimit: 2, members: { create: { userId: owner.id, role: "OWNER" } } },
    })
    organizationId = company.id
    await prisma.user.update({ where: { id: owner.id }, data: { activeCompanyId: company.id } })
    await prisma.subscription.create({ data: {
      userId: owner.id, plan: "PRO", status: "ACTIVE", stripeSubscriptionId: `sub-test-${slug}`, trialEndsAt: new Date(),
    } })
    const token = randomBytes(32).toString("hex")
    const link = await prisma.organizationInviteLink.create({
      data: { organizationId, tokenHash: createHash("sha256").update(token).digest("hex"), remainingUses: 1, expiresAt: new Date(Date.now() + 60000) },
    })
    const responses = await Promise.all(people.filter((person) => person.id !== owner.id).map((person) => {
      sessions.set(person.id, person)
      return POST(new NextRequest(`http://localhost/api/companies/${slug}`, {
        method: "POST", headers: { "x-test-session": person.id }, body: JSON.stringify({ action: "accept", token }),
      }), { params: Promise.resolve({ path: [slug] }) })
    }))
    expect(responses.map((result) => result.status).sort()).toEqual([200, 409])
    expect(await prisma.organizationMember.count({ where: { organizationId } })).toBe(2)
    expect(await prisma.organizationInviteLink.findUnique({ where: { id: link.id } })).toMatchObject({ remainingUses: 0 })
  } finally {
    sessions.clear()
    if (organizationId) await prisma.organization.delete({ where: { id: organizationId } })
    await prisma.user.deleteMany({ where: { email: { startsWith: `invite-${slug}-` } } })
  }
})

it.skipIf(process.env.RUN_COMPANY_INTEGRATION_TESTS !== "true")("não cria duas empresas concorrentes para o mesmo proprietário Pro", async () => {
  const { prisma } = await import("@/lib/prisma")
  const { POST } = await import("@/app/api/companies/[[...path]]/route")
  const stamp = randomUUID()
  const owner = await prisma.user.create({ data: { name: "Titular", email: `owner-${stamp}@example.test`, emailVerified: true } })
  try {
    sessions.set(owner.id, owner)
    await prisma.subscription.create({ data: {
      userId: owner.id, plan: "PRO", status: "ACTIVE", stripeSubscriptionId: `sub-${stamp}`, trialEndsAt: new Date(),
    } })
    const responses = await Promise.all(["Primeira", "Segunda"].map((name) => POST(new NextRequest("http://localhost/api/companies", {
      method: "POST", headers: { "x-test-session": owner.id }, body: JSON.stringify({ action: "create", name }),
    }), { params: Promise.resolve({ path: [] }) })))
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409])
    const owned = await prisma.organization.findMany({ where: { ownerId: owner.id } })
    expect(owned).toHaveLength(1)
    expect(await prisma.user.findUnique({ where: { id: owner.id } })).toMatchObject({ activeCompanyId: owned[0].id })
  } finally {
    sessions.delete(owner.id)
    await prisma.organization.deleteMany({ where: { ownerId: owner.id } })
    await prisma.user.delete({ where: { id: owner.id } })
  }
})
