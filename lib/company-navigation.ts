export const companySections = [
  { segment: "overview", label: "Visão geral", icon: "dashboard" },
  { segment: "clients", label: "Clientes", icon: "clients" },
  { segment: "projects", label: "Projetos", icon: "projects" },
  { segment: "queue", label: "Minha fila", icon: "tasks" },
  { segment: "trash", label: "Lixeira", icon: "trash" },
  { segment: "team", label: "Equipe", icon: "user" },
  { segment: "settings", label: "Configurações", icon: "settings" },
] as const

export function companySlugFromPath(path: string) {
  const [, slug, section] = path.match(/^\/companies\/([^/]+)\/([^/]+)(?:\/|$)/) ?? []
  return section === "work" || section === "support" || companySections.some(({ segment }) => segment === section) ? slug : undefined
}
