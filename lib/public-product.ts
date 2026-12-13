export const PUBLIC_PRODUCT = {
  pro: {
    priceLabel: "R$ 39,90",
    trialDays: 30,
  },
} as const

export const AUTOMATION_PRO_FEATURE = "Automatize tarefas recorrentes e reaproveite seus checklists."

export const PUBLIC_FREE_FEATURES = [
  "Comece com modelos editáveis de projeto e tarefas.",
  "Importe e exporte clientes, projetos e tarefas em CSV.",
  "Planeje o dia em Hoje e acompanhe prazos no calendário.",
  "Organize clientes, projetos e tarefas sem limite de registros.",
] as const

export const PUBLIC_PRO_FEATURES = [
  "Salve visualizações e volte aos seus filtros favoritos.",
  "Mova tarefas no Quadro e atualize várias de uma vez.",
  "Compare meses, exporte relatórios e acompanhe o financeiro.",
  AUTOMATION_PRO_FEATURE,
] as const
