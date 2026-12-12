export type WorkspaceEntity = "client" | "project" | "task"

export type WorkspaceTask = {
  id: string
  title: string
  description: string | null
  status: string
  priority: string
  dueDate: string | null
  completedAt: string | null
  createdAt: string
  updatedAt: string
  position: number
  projectId: string | null
  projectName: string | null
  clientId: string | null
  clientName: string | null
}

export type WorkspaceResponse = {
  unassignedProjects: WorkspaceResponse["tree"][number]["projects"]
  access: { pro: boolean }
  tree: Array<{
    id: string
    name: string
    archivedAt: string | null
    position: number
    openTasks: number
    projects: Array<{
      id: string
      name: string
      archivedAt: string | null
      completedAt: string | null
      position: number
      openTasks: number
    }>
  }>
  tasks: WorkspaceTask[]
  pageInfo: { nextCursor: string | null; hasMore: boolean }
  counts: { activeClients: number; activeProjects: number; openTasks: number; overdueTasks: number }
}
