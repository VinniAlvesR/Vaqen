import { createHash, randomBytes } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { changeCompanyTrash, readCompanyTrash, trashCommand } from "@/lib/company-trash"
import { hasRecentAuthentication } from "@/lib/recent-auth"
import { getTrashExpirationDate, getTrashRetentionCutoff } from "@/lib/trash-retention"
import { requireUser } from "@/services/auth"
import { getServerEnv } from "@/lib/env"
import { enforceAccountRateLimit } from "@/lib/rate-limit"
import type { Prisma } from "@/generated/prisma/client"
import { canManageCompany, canRemoveCompanyMember } from "@/lib/company-permissions"
import { logSecurityEvent } from "@/lib/security-events"
import { companiesDisabledResponse, companiesEnabled } from "@/lib/companies-mode"
import { companyReadQuery, readCompanyDirectory, readCompanyHistory, readCompanyOverview, readCompanyPeople, readCompanyProject, readCompanyQueue, readCompanyRecord } from "@/lib/company-project-reads"
import { CompanyError, clearCompanyProjectAccess, isProjectCommand, projectCommands, runProjectCommand } from "@/lib/company-project-writes"
import { CompanyPlanError, companyAccess, companyCreateBlocked, companyOwnerPlanSelect, companySeatLimit, getCompanyOwnerPlan, lockCompanyOwners, ownerHasCompanyPro, requireCompanyEdits, transferCompanyAccess } from "@/lib/company-plan"

export const dynamic = "force-dynamic"

type Context = { params: Promise<{ path?: string[] }> }
const label = z.string().trim().min(1).max(120)
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), name: label }).strict(),
  z.object({ action: z.literal("activate") }).strict(),
  z.object({ action: z.literal("rename"), name: label }).strict(),
  z.object({ action: z.literal("lookup"), email: z.string().trim().pipe(z.email().max(254)) }).strict(),
  z.object({ action: z.literal("inviteUser"), userId: label }).strict(),
  z.object({ action: z.literal("createLink"), uses: z.number().int().min(1).max(10000) }).strict(),
  z.object({ action: z.literal("regenerateLink"), id: label }).strict(),
  z.object({ action: z.literal("revokeLink"), id: label }).strict(),
  z.object({ action: z.literal("acceptDirect"), id: label }).strict(),
  z.object({ action: z.literal("declineDirect"), id: label }).strict(),
  z.object({ action: z.literal("previewLink"), token: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  z.object({ action: z.literal("accept"), token: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  z.object({ action: z.literal("revoke"), id: z.string().max(100) }).strict(),
  z.object({ action: z.literal("remove"), userId: z.string().max(100) }).strict(),
  z.object({ action: z.literal("transfer"), userId: z.string().max(100), expectedActive: z.boolean().optional() }).strict(),
  z.object({ action: z.literal("previewTransfer"), userId: z.string().max(100) }).strict(),
  z.object({ action: z.literal("role"), userId: z.string().max(100), role: z.enum(["ADMIN", "MEMBER"]) }).strict(),
  trashCommand,
  z.object({ action: z.literal("deleteCompany"), confirmation: z.string().min(1).max(120) }).strict(),
  z.object({ action: z.literal("restoreCompany"), deletedAt: z.iso.datetime() }).strict(),
  ...projectCommands,
])

function reject(message: string, status = 400): never { throw new CompanyError(message, status) }
function privateJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } })
}
function safeError(error: unknown) {
  if (error instanceof CompanyError || error instanceof CompanyPlanError) return privateJson({ error: error.message, code: error.code }, error.status)
  logSecurityEvent({ event: "company_request_failed" })
  return privateJson({ error: "Não foi possível concluir a operação da empresa." }, 503)
}
function hash(token: string) { return createHash("sha256").update(token).digest("hex") }

async function membership(tx: Prisma.TransactionClient, organizationId: string, userId: string) {
  return tx.organizationMember.findUnique({ where: { organizationId_userId: { organizationId, userId } } })
}

export async function GET(request: NextRequest, context: Context) {
  try {
    const user = await requireUser(request)
    if (!user) reject("Entre na sua conta.", 401)
    if (!companiesEnabled()) return companiesDisabledResponse()
    const [slug, section, id, extra] = (await context.params).path ?? []
    if (slug === "received" && !section && !id && !extra) {
      const invites = await prisma.organizationInvite.findMany({
        where: { targetUserId: user.id, organization: { deletedAt: null }, expiresAt: { gt: new Date() } },
        select: { id: true, expiresAt: true, organization: { select: { id: true, slug: true, name: true, owner: { select: companyOwnerPlanSelect } } } },
        orderBy: { expiresAt: "asc" },
      })
      return privateJson({ invites: invites.map(({ organization, ...invite }) => ({
        ...invite, slug: organization.slug, name: organization.name,
        canAccept: companyAccess(organization.id, organization.owner, "MEMBER").mode === "active",
      })) })
    }
    if (slug === "deleted" && !section) {
      const companies = await prisma.organization.findMany({
        where: { ownerId: user.id, deletedAt: { gt: getTrashRetentionCutoff() } },
        select: { slug: true, name: true, deletedAt: true }, orderBy: { deletedAt: "desc" },
      })
      return privateJson({ companies: companies.map(item => ({ ...item, expiresAt: getTrashExpirationDate(item.deletedAt!) })) })
    }
    if (!slug) {
      const [memberships, ownerPlan, ownedCount] = await Promise.all([
        prisma.organizationMember.findMany({
          where: { userId: user.id, organization: { deletedAt: null } }, select: { role: true, organization: { select: { id: true, slug: true, name: true, owner: { select: companyOwnerPlanSelect } } } },
          orderBy: { organization: { name: "asc" } },
        }),
        getCompanyOwnerPlan(prisma, user.id),
        prisma.organization.count({ where: { ownerId: user.id, deletedAt: null } }),
      ])
      const createBlocked = companyCreateBlocked(user.emailVerified, ownerPlan, ownedCount)
      const companies = memberships.map(({ organization, role }) => ({
        slug: organization.slug, name: organization.name, role, access: companyAccess(organization.id, organization.owner, role),
      }))
      return privateJson({ companies, canCreate: createBlocked === null, createBlocked })
    }
    const result = await prisma.$transaction(async (tx) => {
      const organization = await tx.organization.findFirst({ where: { slug, deletedAt: null, members: { some: { userId: user.id } } }, include: { owner: { select: companyOwnerPlanSelect } } })
      if (!organization) reject("Empresa não encontrada.", 404)
      const organizationId = organization.id
      const member = await membership(tx, organizationId, user.id)
      if (!member) reject("Empresa não encontrada.", 404)
      if (extra) reject("Página não encontrada.", 404)
      const query = companyReadQuery.safeParse(Object.fromEntries(request.nextUrl.searchParams))
      if (!query.success) reject("Confira os filtros informados.")
      const scope = { organizationId, role: member.role, userId: user.id }
      const access = companyAccess(organizationId, organization.owner, member.role)
      const active = access.mode === "active"
      const memberLimit = companySeatLimit(organization.memberLimit)
      const common = { organization: { name: organization.name, memberLimit }, role: member.role, userId: user.id, access }
      if (section === "trash" && !id) {
        if (!active) throw new CompanyError("A lixeira está indisponível no modo de consulta.", 403)
        return { ...common, ...await readCompanyTrash(tx, scope, request.nextUrl.searchParams) }
      }
      if (section === "people" && !id) return readCompanyPeople(tx, scope, query.data)
      if (section === "history" && id) {
        const history = await readCompanyHistory(tx, scope, id, query.data)
        if (!history) reject("Registro não encontrado.", 404)
        return history
      }
      if (section === "records" && id) {
        const record = await readCompanyRecord(tx, scope, id, query.data)
        if (!record) reject("Registro não encontrado.", 404)
        return { ...record, canEdit: active && record.canEdit, canManage: active && record.canManage,
          children: record.children.map(child => ({ ...child, canManage: active && "canManage" in child && child.canManage })) }
      }
      if (section === "projects" && id) {
        const project = await readCompanyProject(tx, scope, id, query.data)
        if (!project) reject("Projeto não encontrado.", 404)
        return { ...common, ...project, canEdit: active && project.canEdit, canManage: active && project.canManage, canRevokeProjectAccess: project.canManage }
      }
      if (section === "invites" && !id) {
        if (!canManageCompany(member.role)) reject("Somente administradores podem gerenciar convites.", 403)
        const now = new Date()
        const [direct, links, available] = await Promise.all([
          tx.organizationInvite.findMany({ where: { organizationId, expiresAt: { gt: now } }, select: { id: true, email: true, expiresAt: true, target: { select: { name: true } } } }),
          tx.organizationInviteLink.findMany({ where: { organizationId, expiresAt: { gt: now }, remainingUses: { gt: 0 } }, select: { id: true, expiresAt: true, remainingUses: true } }),
          availableSeats(tx, organizationId, memberLimit, now),
        ])
        return { direct: direct.map(({ target, ...invite }) => ({ ...invite, targetName: target?.name })), links, available, access }
      }
      if (section === "overview" && !id) return { ...common, ...await readCompanyOverview(tx, scope) }
      if (section === "queue" && !id) {
        const queue = await readCompanyQueue(tx, scope, query.data)
        return { ...common, ...queue, items: queue.items.map(item => ({ ...item, canEdit: active && item.canEdit, canManage: active && item.canManage })) }
      }
      if ((section === "team" || section === "settings") && !id) {
        const [people, totalMembers] = await Promise.all([
          section === "team" || member.role === "OWNER" ? readCompanyPeople(tx, scope, query.data) : { members: [], nextCursor: null },
          tx.organizationMember.count({ where: { organizationId } }),
        ])
        const reserved = section === "settings" && canManageCompany(member.role)
          ? await reservedSeats(tx, organizationId, new Date()) : null
        return { ...common, ...people, totalMembers, reserved }
      }
      if ((section === "work" || section === "clients" || section === "projects") && !id) {
        const directory = await readCompanyDirectory(tx, scope, query.data, section)
        if (!directory) reject("Cliente não encontrado.", 404)
        return { ...common, ...directory, records: directory.records.map(item => ({ ...item, canManage: active && item.canManage })), members: [] }
      }
      reject("Página não encontrada.", 404)
    }, { isolationLevel: "RepeatableRead" })
    return privateJson(result)
  } catch (error) { return safeError(error) }
}

export async function POST(request: NextRequest, context: Context) {
  try {
    const user = await requireUser(request)
    if (!user) reject("Entre na sua conta.", 401)
    if (!companiesEnabled()) return companiesDisabledResponse()
    const [slug, extra] = (await context.params).path ?? []
    if (extra) reject("Página não encontrada.", 404)
    const parsed = command.safeParse(await request.json().catch(() => null))
    if (!parsed.success) reject("Confira os dados informados.")
    const input = parsed.data
    if (input.action === "lookup") {
      const limited = await enforceAccountRateLimit("company-lookup", user.id, "lookup")
      if (limited) return limited
    }
    if (input.action === "create") {
      if (slug) reject("Use a página Empresas para criar uma empresa.")
      if (!user.emailVerified) reject("Verifique seu e-mail antes de criar uma empresa.", 403)
      const company = await prisma.$transaction(async (tx) => {
        await lockCompanyOwners(tx, [user.id])
        const [plan, ownedCount] = await Promise.all([getCompanyOwnerPlan(tx, user.id), tx.organization.count({ where: { ownerId: user.id, deletedAt: null } })])
        const blocked = companyCreateBlocked(user.emailVerified, plan, ownedCount)
        if (blocked === "pro_required") throw new CompanyPlanError("Assine o Pro para criar uma empresa.", 403, "COMPANY_PRO_REQUIRED")
        if (blocked === "company_limit") throw new CompanyPlanError("O Pro inclui uma empresa ativa. Você já possui uma empresa.", 409, "COMPANY_LIMIT")
        const organization = await tx.organization.create({
          data: { name: input.name, slug: randomBytes(12).toString("hex"), ownerId: user.id, members: { create: { userId: user.id, role: "OWNER" } } },
          select: { id: true, slug: true },
        })
        await tx.user.update({ where: { id: user.id }, data: { activeCompanyId: organization.id } })
        return { slug: organization.slug }
      })
      return privateJson(company, 201)
    }
    if (!slug) reject("Empresa não encontrada.", 404)
    if (input.action === "deleteCompany") {
      const limited = await enforceAccountRateLimit("account-delete", user.id, "company-delete")
      if (limited) return limited
      const { auth } = await import("@/lib/auth")
      const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true } })
      if (session?.user.id !== user.id || !hasRecentAuthentication(session.session.createdAt)) {
        throw new CompanyError("Entre novamente na sua conta para confirmar a exclusão da empresa.", 403, "RECENT_AUTH_REQUIRED")
      }
    }
    if (isProjectCommand(input)) {
      const result = await runProjectCommand(slug, user, input)
      if (input.action === "projectMember") logSecurityEvent({ event: "company_access_changed", operation: "project_membership" })
      return privateJson({ success: true, ...result })
    }
    const result = await prisma.$transaction(async (tx) => {
      const [organization] = await tx.$queryRaw<Array<{ id: string; name: string; memberLimit: number; ownerId: string; deletedAt: Date | null }>>`
        SELECT id, name, "memberLimit", "ownerId", "deletedAt" FROM "Organization" WHERE slug = ${slug} FOR NO KEY UPDATE
      `
      if (!organization) reject("Empresa não encontrada.", 404)
      const organizationId = organization.id
      const memberLimit = companySeatLimit(organization.memberLimit)
      const now = new Date()
      if (input.action === "restoreCompany") {
        if (organization.ownerId !== user.id || !organization.deletedAt) reject("Empresa não encontrada.", 404)
        if (organization.deletedAt <= getTrashRetentionCutoff(now) || organization.deletedAt.toISOString() !== input.deletedAt) {
          reject("O prazo de recuperação expirou ou a empresa foi alterada.", 409)
        }
        await lockCompanyOwners(tx, [user.id])
        const plan = await getCompanyOwnerPlan(tx, user.id)
        await tx.organization.update({ where: { id: organizationId }, data: { deletedAt: null, deletedById: null } })
        if (!plan?.activeCompanyId) await tx.user.update({ where: { id: user.id }, data: { activeCompanyId: organizationId } })
        return { slug }
      }
      if (organization.deletedAt) reject("Empresa não encontrada.", 404)
      if (input.action === "acceptDirect" || input.action === "declineDirect") {
        const invite = await tx.organizationInvite.findFirst({ where: { organizationId, id: input.id, targetUserId: user.id, expiresAt: { gt: now } } })
        if (!invite) reject("Convite inválido ou expirado.", 404)
        if (input.action === "acceptDirect") {
          if (!user.emailVerified) reject("Verifique seu e-mail antes de aceitar.", 403)
          if (!await membership(tx, organizationId, user.id)) {
            await requireCompanyEdits(tx, organization, "MEMBER")
            await admitMember(tx, organizationId, memberLimit, user.id)
          }
          await clearDirectInvites(tx, organizationId, user)
        } else await tx.organizationInvite.delete({ where: { id: invite.id } })
        return
      }
      if (input.action === "accept" || input.action === "previewLink") {
        const tokenHash = hash(input.token)
        const legacy = await tx.organizationInvite.findFirst({ where: { organizationId, targetUserId: null, tokenHash, expiresAt: { gt: now } } })
        if (legacy && legacy.email.toLowerCase() !== user.email.toLowerCase()) reject("Convite destinado a outro e-mail.", 403)
        const link = legacy ? null : await tx.organizationInviteLink.findFirst({ where: { organizationId, tokenHash, expiresAt: { gt: now } } })
        if (!legacy && !link) reject("Convite inválido ou expirado.", 403)
        const alreadyMember = Boolean(await membership(tx, organizationId, user.id))
        if (link && !alreadyMember && link.remainingUses < 1) reject("Este link não tem usos restantes.", 409)
        if (input.action === "previewLink") return {
          name: organization.name, alreadyMember,
          canAccept: alreadyMember || companyAccess(organizationId, await getCompanyOwnerPlan(tx, organization.ownerId), "MEMBER").mode === "active",
        }
        if (!user.emailVerified) reject("Verifique seu e-mail antes de aceitar.", 403)
        if (!alreadyMember) {
          await requireCompanyEdits(tx, organization, "MEMBER")
          await admitMember(tx, organizationId, memberLimit, user.id)
          if (link) await tx.organizationInviteLink.update({ where: { id: link.id }, data: { remainingUses: { decrement: 1 } } })
        }
        if (legacy) await tx.organizationInvite.delete({ where: { id: legacy.id } })
        await clearDirectInvites(tx, organizationId, user)
        return
      }
      const actor = await membership(tx, organizationId, user.id)
      if (!actor) reject("Empresa não encontrada.", 404)
      const owner = actor.role === "OWNER"
      const manager = canManageCompany(actor.role)
      if (["rename", "lookup", "inviteUser", "createLink", "regenerateLink", "role"].includes(input.action)) {
        await requireCompanyEdits(tx, organization, actor.role)
      }
      switch (input.action) {
        case "trash":
          await requireCompanyEdits(tx, organization, actor.role)
          return changeCompanyTrash(tx, { organizationId, role: actor.role, userId: user.id }, user.name, input)
        case "deleteCompany": {
          if (!owner || organization.ownerId !== user.id) reject("Somente o proprietário pode excluir a empresa.", 403)
          if (input.confirmation !== organization.name) reject("Digite o nome exato da empresa.")
          await lockCompanyOwners(tx, [user.id])
          await requireCompanyEdits(tx, organization, actor.role)
          await tx.organization.update({ where: { id: organizationId }, data: { deletedAt: now, deletedById: user.id } })
          await tx.user.updateMany({ where: { id: user.id, activeCompanyId: organizationId }, data: { activeCompanyId: null } })
          await tx.organizationInvite.deleteMany({ where: { organizationId } })
          await tx.organizationInviteLink.deleteMany({ where: { organizationId } })
          return { deletedAt: now }
        }
        case "activate":
          if (!owner) reject("Somente o proprietário pode ativar a empresa.", 403)
          await lockCompanyOwners(tx, [user.id])
          if (!ownerHasCompanyPro(await getCompanyOwnerPlan(tx, user.id))) throw new CompanyPlanError("Ative o Pro para voltar a editar na empresa.", 403, "COMPANY_PRO_REQUIRED")
          await tx.user.update({ where: { id: user.id }, data: { activeCompanyId: organizationId } })
          return
        case "rename":
          if (!owner) reject("Somente o proprietário pode renomear a empresa.", 403)
          await tx.organization.update({ where: { id: organizationId }, data: { name: input.name } })
          return
        case "lookup": {
          if (!manager) reject("Você não pode convidar membros.", 403)
          const user = await tx.user.findFirst({
            where: { email: { equals: input.email.toLowerCase(), mode: "insensitive" }, emailVerified: true },
            select: { id: true, name: true },
          })
          return { user }
        }
        case "inviteUser": {
          if (!manager) reject("Você não pode convidar membros.", 403)
          const target = await tx.user.findUnique({ where: { id: input.userId }, select: { id: true, email: true, emailVerified: true } })
          if (!target?.emailVerified) reject("Conta verificada não encontrada.", 404)
          if (await membership(tx, organizationId, target.id)) reject("Essa pessoa já faz parte da empresa.", 409)
          const email = target.email.toLowerCase()
          const recipient = { OR: [{ targetUserId: target.id }, { email: { equals: email, mode: "insensitive" as const } }] }
          if (await tx.organizationInvite.findFirst({ where: { organizationId, ...recipient, expiresAt: { gt: now } } })) reject("Já existe um convite pendente para essa pessoa.", 409)
          if (await availableSeats(tx, organizationId, memberLimit, now) < 1) reject("Todas as vagas estão ocupadas ou reservadas.", 409)
          await tx.organizationInvite.deleteMany({ where: { organizationId, ...recipient, expiresAt: { lte: now } } })
          await tx.organizationInvite.create({ data: { organizationId, email, targetUserId: target.id, tokenHash: hash(randomBytes(32).toString("hex")), expiresAt: expires(now) } })
          return
        }
        case "createLink":
        case "regenerateLink": {
          if (!manager) reject("Você não pode gerenciar links.", 403)
          const token = randomBytes(32).toString("hex")
          const tokenHash = hash(token)
          if (input.action === "createLink") {
            if (input.uses > await availableSeats(tx, organizationId, memberLimit, now)) reject("O número de usos supera as vagas disponíveis.", 409)
            await tx.organizationInviteLink.create({ data: { organizationId, tokenHash, remainingUses: input.uses, expiresAt: expires(now) } })
          } else {
            const changed = await tx.organizationInviteLink.updateMany({ where: { id: input.id, organizationId, expiresAt: { gt: now }, remainingUses: { gt: 0 } }, data: { tokenHash } })
            if (!changed.count) reject("Link inválido ou expirado.", 404)
          }
          const url = new URL(`/companies/${slug}/invite`, getServerEnv().BETTER_AUTH_URL)
          url.hash = token
          return { url: url.toString() }
        }
        case "revokeLink":
          if (!manager) reject("Você não pode gerenciar links.", 403)
          await tx.organizationInviteLink.deleteMany({ where: { organizationId, id: input.id } })
          return
        case "revoke":
          if (!manager) reject("Você não pode revogar convites.", 403)
          await tx.organizationInvite.deleteMany({ where: { organizationId, id: input.id } })
          return
        case "remove":
        case "role":
        case "previewTransfer":
        case "transfer": {
          const target = await membership(tx, organizationId, input.userId)
          if (!target) reject("Membro não encontrado.", 404)
          if (target.role === "OWNER") reject("Transfira a propriedade antes de sair.", 409)
          const where = { organizationId_userId: { organizationId, userId: target.userId } }
          if (input.action === "transfer" || input.action === "previewTransfer") {
            if (!owner) reject("Somente o proprietário pode transferir a empresa.", 403)
            if (input.action === "previewTransfer") return transferCompanyAccess(await getCompanyOwnerPlan(tx, target.userId))
            await lockCompanyOwners(tx, [user.id, target.userId])
            const targetPlan = await getCompanyOwnerPlan(tx, target.userId)
            const destination = transferCompanyAccess(targetPlan)
            if (input.expectedActive !== undefined && input.expectedActive !== destination.activates) reject("A situação do novo proprietário mudou. Confira novamente antes de confirmar.", 409)
            await tx.organizationMember.update({ where: { organizationId_userId: { organizationId, userId: user.id } }, data: { role: "ADMIN" } })
            await tx.organizationMember.update({ where, data: { role: "OWNER" } })
            await tx.organization.update({ where: { id: organizationId }, data: { ownerId: target.userId } })
            await tx.user.updateMany({ where: { id: user.id, activeCompanyId: organizationId }, data: { activeCompanyId: null } })
            if (!targetPlan?.activeCompanyId) await tx.user.update({ where: { id: target.userId }, data: { activeCompanyId: organizationId } })
            return destination
          } else if (input.action === "role") {
            if (!owner) reject("Somente o proprietário pode alterar papéis.", 403)
            await tx.organizationMember.update({ where, data: { role: input.role } })
          } else {
            if (!canRemoveCompanyMember(actor.role, target.role, target.userId === user.id)) reject("Você não pode remover esse membro.", 403)
            await clearCompanyProjectAccess(tx, organizationId, target.userId)
            await tx.organizationMember.delete({ where })
          }
          return
        }
      }
    })
    if (input.action === "role" || input.action === "remove" || input.action === "transfer") {
      logSecurityEvent({ event: "company_access_changed", operation: input.action })
    }
    return privateJson({ success: true, ...result })
  } catch (error) { return safeError(error) }
}

function expires(now: Date) {
  return new Date(now.getTime() + 7 * 86400000)
}

async function availableSeats(tx: Prisma.TransactionClient, organizationId: string, limit: number, now: Date) {
  const [members, reserved] = await Promise.all([
    tx.organizationMember.count({ where: { organizationId } }),
    reservedSeats(tx, organizationId, now),
  ])
  return Math.max(0, limit - members - reserved)
}

async function reservedSeats(tx: Prisma.TransactionClient, organizationId: string, now: Date) {
  const [direct, links] = await Promise.all([
    tx.organizationInvite.count({ where: { organizationId, expiresAt: { gt: now } } }),
    tx.organizationInviteLink.aggregate({ where: { organizationId, expiresAt: { gt: now } }, _sum: { remainingUses: true } }),
  ])
  return direct + (links._sum.remainingUses ?? 0)
}

async function admitMember(tx: Prisma.TransactionClient, organizationId: string, limit: number, userId: string) {
  if (await membership(tx, organizationId, userId)) return
  if (await tx.organizationMember.count({ where: { organizationId } }) >= limit) reject("A empresa atingiu o limite de membros.", 409)
  await tx.organizationMember.create({ data: { organizationId, userId } })
}

async function clearDirectInvites(tx: Prisma.TransactionClient, organizationId: string, user: { id: string; email: string }) {
  await tx.organizationInvite.deleteMany({ where: { organizationId, OR: [
    { targetUserId: user.id },
    { targetUserId: null, email: { equals: user.email, mode: "insensitive" } },
  ] } })
}
