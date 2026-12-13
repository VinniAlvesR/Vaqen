export type QuickCreateEntity = "client" | "project" | "task"

export type QuickCreateContext = {
  entity: QuickCreateEntity
  parentId?: string
  origin?: "today" | "work"
}

export const QUICK_CREATE_EVENT = "vaqen:quick-create"
export const WORK_CONTEXT_CREATE_EVENT = "vaqen:work-context-create"

const operationalRoots = ["/today", "/work"]

export function canUseQuickCreate(pathname: string) {
  return operationalRoots.some((root) => pathname === root || pathname.startsWith(`${root}/`))
}

export function getQuickCreateContext(pathname: string): QuickCreateContext {
  const segments = pathname.split("/").filter(Boolean)
  const [root, id] = segments

  if (root === "clients") {
    return id ? { entity: "project", parentId: id } : { entity: "client" }
  }

  if (root === "projects") {
    return id ? { entity: "task", parentId: id } : { entity: "project" }
  }

  return { entity: "task", origin: pathname.startsWith("/work") ? "work" : "today" }
}

export function openQuickCreate(pathname: string, context?: QuickCreateContext) {
  window.dispatchEvent(new CustomEvent<QuickCreateContext>(QUICK_CREATE_EVENT, {
    detail: context ? { ...context, origin: context.origin ?? (pathname.startsWith("/work") ? "work" : "today") } : getQuickCreateContext(pathname),
  }))
}
