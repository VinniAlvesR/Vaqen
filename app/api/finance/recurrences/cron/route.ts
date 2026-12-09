import { NextRequest, NextResponse } from "next/server"
import { isAuthorizedCron } from "@/lib/cron-auth"
import { materializeRecurrence } from "@/lib/finance-core"
import { getSaoPauloMonthRange } from "@/lib/finance"
import { prisma } from "@/lib/prisma"

export async function GET(request: NextRequest) { return run(request) }
export async function POST(request: NextRequest) { return run(request) }
async function run(request: NextRequest) {
  if (!isAuthorizedCron(request)) return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Rotina não autorizada" } }, { status: 401 })
  const rules = await prisma.expenseRecurrence.findMany({ where: { active: true }, select: { id: true }, take: 2000 })
  let generated = 0
  for (const rule of rules) generated += await materializeRecurrence(prisma, rule.id, getSaoPauloMonthRange().key, 4)
  return NextResponse.json({ rules: rules.length, generated })
}
