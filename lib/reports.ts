import { prisma } from "@/lib/prisma"
import { isMissingFinanceMigrationError, normalizePaymentStatus } from "@/lib/finance"
import type { ReportAudience, ReportResponse, ReportType } from "@/types/reports"

const TIME_ZONE = "America/Sao_Paulo"

export type ReportRequest = {
  report: ReportType
  preset: "current-month" | "previous-month" | "quarter" | "custom"
  from?: string
  to?: string
  clientId?: string
  projectId?: string
  status?: string
  audience: ReportAudience
  compare: boolean
}

type Period = { start: Date; end: Date; from: string; to: string }

export async function buildReport(userId: string, userName: string, input: ReportRequest, pro: boolean): Promise<ReportResponse> {
  const period = resolvePeriod(input)
  const comparison = input.compare && pro ? previousPeriod(period) : null
  const generatedAt = new Date().toISOString()
  const filters = await resolveFilters(userId, input)
  const common = { access: { pro, preview: !pro }, generatedAt, generatedBy: userName, period, comparison, filters }

  let report: ReportResponse
  if (input.report === "projects") report = await projectReport(userId, input, common)
  else if (input.report === "productivity") report = await productivityReport(userId, input, common)
  else if (input.report === "finance") report = await financeReport(userId, input, common)
  else report = await clientReport(userId, input, common)

  if (!pro) {
    report.rows = report.rows.slice(0, 3)
    report.summary = report.summary.slice(0, 2)
    report.meta.comparisonPeriod = null
  }
  return report
}

type Common = {
  access: { pro: boolean; preview: boolean }
  generatedAt: string
  generatedBy: string
  period: Period
  comparison: Period | null
  filters: Array<{ label: string; value: string }>
}

async function clientReport(userId: string, input: ReportRequest, common: Common): Promise<ReportResponse> {
  const clients = await prisma.client.findMany({
    where: { userId, deletedAt: null, ...(input.clientId ? { id: input.clientId } : {}) },
    include: { projects: { where: { deletedAt: null }, include: { tasks: { where: { deletedAt: null } } } } },
    orderBy: { updatedAt: "desc" },
  })
  const rows = clients.map((client) => {
    const tasks = client.projects.flatMap((project) => project.tasks)
    const completed = tasks.filter((task) => task.completedAt).length
    const lastMovement = [client.updatedAt, ...client.projects.map((project) => project.updatedAt), ...tasks.map((task) => task.updatedAt)].sort((a, b) => b.getTime() - a.getTime())[0]
    return {
      client: client.name,
      company: client.company ?? "",
      status: client.archivedAt ? "Arquivado" : "Ativo",
      projects: client.projects.length,
      tasks: tasks.length,
      completion: tasks.length ? Math.round((completed / tasks.length) * 100) : 0,
      contracted: client.projects.reduce((sum, project) => sum + (project.projectValueCents ?? 0), 0),
      lastActivity: dateKey(lastMovement),
    }
  })
  const currentCreated = clients.filter((client) => inPeriod(client.createdAt, common.period)).length
  const previousCreated = common.comparison ? await prisma.client.count({ where: { userId, deletedAt: null, createdAt: { gte: common.comparison.start, lt: common.comparison.end } } }) : undefined
  return response(common, input, "Carteira de clientes", [
    metric("Clientes na carteira", clients.length),
    comparativeMetric("Novos no período", currentCreated, previousCreated),
    metric("Projetos vinculados", rows.reduce((sum, row) => sum + row.projects, 0)),
    metric("Valor contratado", money(rows.reduce((sum, row) => sum + row.contracted, 0))),
  ], [
    column("client", "Cliente"), column("company", "Empresa"), column("status", "Situação"), column("projects", "Projetos", "number"),
    column("tasks", "Tarefas", "number"), column("completion", "Conclusão", "percentage"), column("contracted", "Valor contratado", "currency"), column("lastActivity", "Última movimentação", "date"),
  ], rows)
}

async function projectReport(userId: string, input: ReportRequest, common: Common): Promise<ReportResponse> {
  const projects = await prisma.project.findMany({
    where: {
      userId,
      deletedAt: null,
      ...(input.clientId ? { clientId: input.clientId } : {}),
      ...(input.projectId ? { id: input.projectId } : {}),
      ...(input.status ? input.status === "archived" ? { archivedAt: { not: null } } : input.status === "completed" ? { completedAt: { not: null } } : { status: input.status } : {}),
    },
    include: { client: { select: { name: true } }, tasks: { where: { deletedAt: null } } },
    orderBy: { updatedAt: "desc" },
  })
  const internal = input.audience === "internal"
  const rows = projects.map((project) => {
    const completed = project.tasks.filter((task) => task.completedAt).length
    const base = {
      project: project.name,
      client: project.client?.name ?? "Sem cliente",
      status: project.completedAt ? "Concluído" : project.archivedAt ? "Arquivado" : project.status,
      priority: project.priority,
      progress: project.tasks.length ? Math.round((completed / project.tasks.length) * 100) : 0,
      completedTasks: completed,
      pendingTasks: project.tasks.length - completed,
      dueDate: project.dueDate ? dateKey(project.dueDate) : null,
    }
    return internal ? { ...base, value: project.projectValueCents ?? 0, commercialStatus: project.commercialStatus ?? "", internalNotes: project.internalNotes ?? "" } : base
  })
  const completed = projects.filter((project) => project.completedAt && inPeriod(project.completedAt, common.period)).length
  const previousCompleted = common.comparison ? await prisma.project.count({ where: { userId, deletedAt: null, completedAt: { gte: common.comparison.start, lt: common.comparison.end } } }) : undefined
  const columns = [
    column("project", "Projeto"), column("client", "Cliente"), column("status", "Situação"), column("priority", "Prioridade"),
    column("progress", "Progresso", "percentage"), column("completedTasks", "Concluídas", "number"), column("pendingTasks", "Pendentes", "number"), column("dueDate", "Prazo", "date"),
    ...(internal ? [column("value", "Valor", "currency"), column("commercialStatus", "Status comercial"), column("internalNotes", "Observações internas")] : []),
  ]
  return response(common, input, input.audience === "client" ? "Acompanhamento de projetos" : "Andamento de projetos", [
    metric("Projetos", projects.length), comparativeMetric("Entregues no período", completed, previousCompleted),
    metric("Progresso médio", `${projects.length ? Math.round(rows.reduce((sum, row) => sum + Number(row.progress), 0) / projects.length) : 0}%`),
    metric("Próximos do prazo", projects.filter((project) => project.dueDate && !project.completedAt && project.dueDate < common.period.end).length),
  ], columns, rows)
}

async function productivityReport(userId: string, input: ReportRequest, common: Common): Promise<ReportResponse> {
  const tasks = await prisma.task.findMany({
    where: {
      userId, deletedAt: null,
      ...(input.projectId ? { projectId: input.projectId } : {}),
      ...(input.clientId ? { project: { clientId: input.clientId } } : {}),
      ...(input.status ? { status: input.status } : {}),
      OR: [{ createdAt: { gte: common.period.start, lt: common.period.end } }, { completedAt: { gte: common.period.start, lt: common.period.end } }],
    },
    include: { project: { select: { name: true, client: { select: { name: true } } } } },
    orderBy: { updatedAt: "desc" },
  })
  const created = tasks.filter((task) => inPeriod(task.createdAt, common.period)).length
  const completedTasks = tasks.filter((task) => task.completedAt && inPeriod(task.completedAt, common.period))
  const onTime = completedTasks.filter((task) => task.dueDate && task.completedAt && task.completedAt <= task.dueDate).length
  const overdue = tasks.filter((task) => !task.completedAt && task.dueDate && task.dueDate < new Date()).length
  const previous = common.comparison ? await taskPeriodCounts(userId, common.comparison) : null
  const rows = tasks.map((task) => ({
    task: task.title, project: task.project?.name ?? "Sem projeto", client: task.project?.client?.name ?? "", priority: task.priority,
    status: task.completedAt ? "Concluída" : task.status, createdAt: dateKey(task.createdAt), dueDate: task.dueDate ? dateKey(task.dueDate) : null, completedAt: task.completedAt ? dateKey(task.completedAt) : null,
  }))
  return response(common, input, "Produtividade", [
    comparativeMetric("Tarefas criadas", created, previous?.created), comparativeMetric("Tarefas concluídas", completedTasks.length, previous?.completed),
    metric("Entregas no prazo", `${completedTasks.length ? Math.round((onTime / completedTasks.filter((task) => task.dueDate).length || 1) * 100) : 0}%`), metric("Atrasadas", overdue),
  ], [
    column("task", "Tarefa"), column("project", "Projeto"), column("client", "Cliente"), column("priority", "Prioridade"), column("status", "Situação"),
    column("createdAt", "Criada em", "date"), column("dueDate", "Prazo", "date"), column("completedAt", "Concluída em", "date"),
  ], rows)
}

async function financeReport(userId: string, input: ReportRequest, common: Common): Promise<ReportResponse> {
  try {
    const [payments, expenses] = await Promise.all([
      prisma.projectPayment.findMany({ where: { userId, project: { deletedAt: null, ...(input.clientId ? { clientId: input.clientId } : {}) }, ...(input.projectId ? { projectId: input.projectId } : {}), OR: [{ dueDate: { gte: common.period.start, lt: common.period.end } }, { paidAt: { gte: common.period.start, lt: common.period.end } }] }, include: { project: { select: { name: true, client: { select: { name: true } } } } }, orderBy: { dueDate: "asc" } }),
      prisma.expense.findMany({ where: { userId, ...(input.projectId ? { projectId: input.projectId } : {}), ...(input.clientId ? { project: { clientId: input.clientId } } : {}), OR: [{ dueDate: { gte: common.period.start, lt: common.period.end } }, { paidAt: { gte: common.period.start, lt: common.period.end } }] }, include: { project: { select: { name: true, client: { select: { name: true } } } } }, orderBy: { dueDate: "asc" } }),
    ])
    const received = payments.filter((item) => item.paidAt && inPeriod(item.paidAt, common.period)).reduce((sum, item) => sum + item.amountCents, 0)
    const pending = payments.filter((item) => ["PENDING", "OVERDUE"].includes(normalizePaymentStatus(item))).reduce((sum, item) => sum + item.amountCents, 0)
    const overdue = payments.filter((item) => normalizePaymentStatus(item) === "OVERDUE").reduce((sum, item) => sum + item.amountCents, 0)
    const paidExpenses = expenses.filter((item) => item.paidAt && inPeriod(item.paidAt, common.period)).reduce((sum, item) => sum + item.amountCents, 0)
    const previous = common.comparison ? await financePeriodTotals(userId, input, common.comparison) : null
    const rows = [
      ...payments.map((item) => ({ movement: "Recebimento", description: item.description, client: item.project.client?.name ?? "", project: item.project.name, status: paymentLabel(normalizePaymentStatus(item)), amount: item.amountCents, dueDate: dateKey(item.dueDate), paidAt: item.paidAt ? dateKey(item.paidAt) : null })),
      ...expenses.map((item) => ({ movement: "Despesa", description: item.description, client: item.project?.client?.name ?? "", project: item.project?.name ?? "Negócio", status: item.paidAt || item.status === "PAID" ? "Paga" : item.status === "CANCELED" ? "Cancelada" : item.dueDate < new Date() ? "Atrasada" : "Pendente", amount: -item.amountCents, dueDate: dateKey(item.dueDate), paidAt: item.paidAt ? dateKey(item.paidAt) : null })),
    ].sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))
    return response(common, input, "Financeiro", [
      comparativeMetric("Recebido", received, previous?.received, money),
      metric("A receber", money(pending)),
      metric("Em atraso", money(overdue)),
      comparativeMetric("Resultado realizado", received - paidExpenses, previous?.result, money),
    ], [
      column("movement", "Movimento"), column("description", "Descrição"), column("client", "Cliente"), column("project", "Projeto"), column("status", "Situação"), column("amount", "Valor", "currency"), column("dueDate", "Vencimento", "date"), column("paidAt", "Realizado em", "date"),
    ], rows)
  } catch (cause) {
    if (!isMissingFinanceMigrationError(cause)) throw cause
    return { ...response(common, input, "Financeiro", [], [], []), notice: "Os dados financeiros ainda não estão disponíveis neste ambiente." }
  }
}

function response(common: Common, input: ReportRequest, title: string, summary: ReportResponse["summary"], columns: ReportResponse["columns"], rows: ReportResponse["rows"]): ReportResponse {
  return {
    access: common.access,
    meta: {
      type: input.report, title, audience: input.audience,
      period: { from: common.period.from, to: common.period.to },
      comparisonPeriod: common.comparison ? { from: common.comparison.from, to: common.comparison.to } : null,
      generatedAt: common.generatedAt, generatedBy: common.generatedBy, filters: common.filters,
    },
    summary, columns, rows,
  }
}

function resolvePeriod(input: ReportRequest): Period {
  const today = saoPauloDateKey()
  const [year, month] = today.split("-").map(Number)
  if (input.preset === "custom" && input.from && input.to) return periodFromKeys(input.from, input.to)
  if (input.preset === "previous-month") {
    const date = new Date(Date.UTC(year, month - 2, 15))
    return monthPeriod(date.getUTCFullYear(), date.getUTCMonth() + 1)
  }
  if (input.preset === "quarter") {
    const quarterStart = Math.floor((month - 1) / 3) * 3 + 1
    return periodFromKeys(`${year}-${String(quarterStart).padStart(2, "0")}-01`, today)
  }
  return monthPeriod(year, month)
}

function monthPeriod(year: number, month: number) {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return periodFromKeys(`${year}-${String(month).padStart(2, "0")}-01`, `${year}-${String(month).padStart(2, "0")}-${String(last).padStart(2, "0")}`)
}

function periodFromKeys(from: string, to: string): Period {
  return { start: new Date(`${from}T03:00:00.000Z`), end: new Date(new Date(`${to}T03:00:00.000Z`).getTime() + 86_400_000), from, to }
}

function previousPeriod(period: Period): Period {
  const duration = period.end.getTime() - period.start.getTime()
  const end = period.start
  const start = new Date(end.getTime() - duration)
  return { start, end, from: dateKey(start), to: dateKey(new Date(end.getTime() - 86_400_000)) }
}

async function resolveFilters(userId: string, input: ReportRequest) {
  const filters: Array<{ label: string; value: string }> = []
  if (input.clientId) {
    const client = await prisma.client.findFirst({ where: { id: input.clientId, userId, deletedAt: null }, select: { name: true } })
    if (client) filters.push({ label: "Cliente", value: client.name })
  }
  if (input.projectId) {
    const project = await prisma.project.findFirst({ where: { id: input.projectId, userId, deletedAt: null }, select: { name: true } })
    if (project) filters.push({ label: "Projeto", value: project.name })
  }
  if (input.status) filters.push({ label: "Situação", value: input.status })
  return filters
}

async function taskPeriodCounts(userId: string, period: Period) {
  const [created, completed] = await Promise.all([
    prisma.task.count({ where: { userId, deletedAt: null, createdAt: { gte: period.start, lt: period.end } } }),
    prisma.task.count({ where: { userId, deletedAt: null, completedAt: { gte: period.start, lt: period.end } } }),
  ])
  return { created, completed }
}

function column(key: string, label: string, type: ReportResponse["columns"][number]["type"] = "text") { return { key, label, type } }
function metric(label: string, value: string | number) { return { label, value } }
function comparativeMetric(label: string, value: number, previousValue?: number, formatter?: (value: number) => string) { return { label, value: formatter ? formatter(value) : value, ...(previousValue === undefined ? {} : { previousValue: formatter ? formatter(previousValue) : previousValue, change: previousValue ? ((value - previousValue) / Math.abs(previousValue)) * 100 : value ? null : 0 }) } }
function money(cents: number) { return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100) }
function inPeriod(value: Date, period: Period) { return value >= period.start && value < period.end }
function dateKey(value: Date) { return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(value) }
function saoPauloDateKey() { return dateKey(new Date()) }
function paymentLabel(status: string) { return status === "PAID" ? "Pago" : status === "OVERDUE" ? "Atrasado" : status === "CANCELED" ? "Cancelado" : "Pendente" }

async function financePeriodTotals(userId: string, input: ReportRequest, period: Period) {
  const [payments, expenses] = await Promise.all([
    prisma.projectPayment.findMany({ where: { userId, project: { deletedAt: null, ...(input.clientId ? { clientId: input.clientId } : {}) }, ...(input.projectId ? { projectId: input.projectId } : {}), paidAt: { gte: period.start, lt: period.end } }, select: { amountCents: true } }),
    prisma.expense.findMany({ where: { userId, ...(input.projectId ? { projectId: input.projectId } : {}), ...(input.clientId ? { project: { clientId: input.clientId } } : {}), paidAt: { gte: period.start, lt: period.end } }, select: { amountCents: true } }),
  ])
  const received = payments.reduce((sum, item) => sum + item.amountCents, 0)
  const spent = expenses.reduce((sum, item) => sum + item.amountCents, 0)
  return { received, result: received - spent }
}
