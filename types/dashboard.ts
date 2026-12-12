export type ComparativeMetric = {
  value: number
  previousValue: number | null
  difference: number | null
  percentageChange: number | null
}

export type DashboardAccess = {
  pro: boolean
  currentMonthOnly: boolean
  comparisons: boolean
  finance: boolean
}

export type DeliveryFlowItem = { label: string; created: number; completed: number }
export type DeadlineHealthItem = { label: string; value: number }
export type FinanceFlowItem = { label: string; receivedCents: number; pendingCents: number; overdueCents: number }
export type DashboardInsights = { taskBalance: number; tasksWithoutDueDate: number; financeAvailable: boolean }

export type DashboardCalendarEvent = {
  id: string
  date: string
  type: "task" | "project" | "payment"
  title: string
  status: string
  href: string
}

export type DashboardResponse = {
  access: DashboardAccess
  period: { key: string; start: string; end: string; previousKey: string | null }
  kpis: {
    completedDeliveries: ComparativeMetric
    onTimeRate: ComparativeMetric
    receivedCents: ComparativeMetric | null
    receivableCents: (ComparativeMetric & { overdueCents: number }) | null
  }
  calendar: DashboardCalendarEvent[]
  charts: {
    deliveryFlow: DeliveryFlowItem[]
    deadlineHealth: DeadlineHealthItem[]
    financeFlow: FinanceFlowItem[] | null
  }
  insights: DashboardInsights
}
