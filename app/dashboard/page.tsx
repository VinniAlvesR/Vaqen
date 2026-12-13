import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { hasProAccess } from "@/lib/plans"
import { currentMonthKey, getDashboardMetrics } from "@/lib/dashboard-metrics"
import DashboardClient from "@/components/dashboard/DashboardClient"

export default async function DashboardPage() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) redirect("/auth/login")
  const [subscription, preferences] = await Promise.all([
    prisma.subscription.findUnique({ where: { userId: session.user.id } }),
    prisma.userPreference.findUnique({ where: { userId: session.user.id }, select: { weekStart: true } }),
  ])
  const proAccess = Boolean(subscription && hasProAccess(subscription))
  const initialData = await getDashboardMetrics(session.user.id, currentMonthKey(), { proAccess })
  return <DashboardClient initialData={initialData} weekStart={preferences?.weekStart === "monday" ? "monday" : "sunday"} />
}
