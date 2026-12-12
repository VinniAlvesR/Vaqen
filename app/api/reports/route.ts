import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { apiError, forbidden, unauthorized, validationError } from "@/lib/api"
import { enforceRateLimit } from "@/lib/rate-limit"
import { hasProAccess } from "@/lib/plan-rules"
import { reportFilename, reportToCsv } from "@/lib/report-export"
import { reportToPdf } from "@/lib/report-pdf"
import { buildReport } from "@/lib/reports"
import { requireUser } from "@/services/auth"

export const runtime = "nodejs"

const querySchema = z.object({
  report: z.enum(["clients", "projects", "productivity", "finance"]),
  format: z.enum(["json", "csv", "pdf"]).default("json"),
  preset: z.enum(["current-month", "previous-month", "quarter", "custom"]).default("current-month"),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  clientId: z.string().cuid().optional(),
  projectId: z.string().cuid().optional(),
  status: z.string().trim().max(80).optional(),
  audience: z.enum(["internal", "client"]).default("internal"),
  compare: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
}).superRefine((value, context) => {
  if (value.preset === "custom" && (!value.from || !value.to || value.from > value.to)) context.addIssue({ code: "custom", message: "Informe um período válido." })
})

export async function GET(request: NextRequest) {
  const user = await requireUser(request)
  if (!user) return unauthorized()
  const limited = await enforceRateLimit(request, request.nextUrl.searchParams.get("format") === "json" ? "read-heavy" : "export", user.id)
  if (limited) return limited

  const params = request.nextUrl.searchParams
  const legacyType = params.get("type")
  const parsed = querySchema.safeParse({
    report: params.get("report") ?? (legacyType === "project" ? "projects" : "clients"),
    format: params.get("format") ?? "json",
    preset: params.get("preset") ?? "current-month",
    from: params.get("from") || undefined,
    to: params.get("to") || undefined,
    clientId: params.get("clientId") ?? (legacyType === "client" ? params.get("id") : null) ?? undefined,
    projectId: params.get("projectId") ?? (legacyType === "project" ? params.get("id") : null) ?? undefined,
    status: params.get("status") || undefined,
    audience: params.get("audience") ?? "internal",
    compare: params.get("compare") ?? "true",
  })
  if (!parsed.success) return validationError(parsed.error.issues[0]?.message ?? "Filtros inválidos.")

  try {
    const subscription = await prisma.subscription.findUnique({ where: { userId: user.id } })
    const pro = Boolean(subscription && hasProAccess(subscription))
    if (!pro && parsed.data.format !== "json") return forbidden("Exportações estão disponíveis no plano Pro.")
    const report = await buildReport(user.id, user.name, parsed.data, pro)

    if (parsed.data.format === "csv") return new NextResponse(reportToCsv(report), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${reportFilename(report, "csv")}"`, "Cache-Control": "private, no-store" } })
    if (parsed.data.format === "pdf") {
      const buffer = await reportToPdf(report)
      return new NextResponse(new Uint8Array(buffer), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${reportFilename(report, "pdf")}"`, "Cache-Control": "private, no-store" } })
    }
    return NextResponse.json(report, { headers: { "Cache-Control": "private, no-store" } })
  } catch (cause) {
    return apiError(cause, "Não foi possível gerar o relatório.")
  }
}
