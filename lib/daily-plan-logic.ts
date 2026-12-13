export function dateKey(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
}

export function localDay(key: string, timeZone: string) {
  const hour = timeZone === "America/Manaus" ? "04" : "03"
  const start = new Date(`${key}T${hour}:00:00.000Z`)
  const end = new Date(start)
  end.setUTCDate(end.getUTCDate() + 1)
  return { start, end }
}

export function scoreTask(task: { dueDate: Date | null; priority: string; status: string; updatedAt: Date }, todayStart: Date, rollover = false) {
  const overdueDays = task.dueDate && task.dueDate < todayStart ? Math.max(1, Math.floor((todayStart.getTime() - task.dueDate.getTime()) / 86_400_000)) : 0
  const daysUntilDue = task.dueDate ? Math.max(0, Math.ceil((task.dueDate.getTime() - todayStart.getTime()) / 86_400_000)) : 30
  const priority = task.priority === "Urgente" ? 45 : task.priority === "Alta" ? 28 : task.priority === "Média" || task.priority === "Media" ? 12 : 4
  return (rollover ? 120 : 0) + priority + (overdueDays ? 60 + overdueDays * 18 : Math.max(0, 35 - daysUntilDue * 5)) + (task.status === "Em andamento" ? 8 : 0)
}
