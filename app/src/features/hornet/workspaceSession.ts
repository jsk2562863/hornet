// Workspace session = which projects are open in this browser tab, and which
// one is active. It is intentionally separate from project data: project
// contents remain in the Host-owned .dhf files, while this small snapshot is
// kept in sessionStorage so that it survives reloads and tab restores but does
// not leak into a different browser tab or into a project file.
const WORKSPACE_SESSION_KEY = "hornet.workspaceSession"
const WORKSPACE_SESSION_VERSION = 1

export type WorkspaceProjectRef = {
  name: string
}

export type WorkspaceSession = {
  version: 1
  savedAt: number
  activeProject: string | null
  projects: WorkspaceProjectRef[]
}

const getStorage = (): Storage | null => {
  try {
    if (typeof window === "undefined") return null
    return window.sessionStorage
  } catch {
    return null
  }
}

export const readWorkspaceSession = (): WorkspaceSession | null => {
  const storage = getStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(WORKSPACE_SESSION_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as Partial<WorkspaceSession> | null
    if (
      !data ||
      data.version !== WORKSPACE_SESSION_VERSION ||
      !Array.isArray(data.projects)
    ) {
      return null
    }
    const seen = new Set<string>()
    const projects: WorkspaceProjectRef[] = []
    for (const item of data.projects) {
      const name = typeof item?.name === "string" ? item.name.trim() : ""
      if (!name || seen.has(name)) continue
      seen.add(name)
      projects.push({ name })
    }
    if (projects.length === 0) return null
    const activeProject =
      typeof data.activeProject === "string" &&
      projects.some((project) => project.name === data.activeProject)
        ? data.activeProject
        : projects[0].name
    return {
      version: WORKSPACE_SESSION_VERSION,
      savedAt: typeof data.savedAt === "number" ? data.savedAt : 0,
      activeProject,
      projects,
    }
  } catch {
    return null
  }
}

export const writeWorkspaceSession = (
  tabs: readonly { name: string }[],
  activeProjectName: string | null,
): void => {
  const storage = getStorage()
  if (!storage) return
  try {
    const seen = new Set<string>()
    const projects: WorkspaceProjectRef[] = []
    for (const tab of tabs) {
      const name = tab.name.trim()
      if (!name || seen.has(name)) continue
      seen.add(name)
      projects.push({ name })
    }
    if (projects.length === 0) {
      storage.removeItem(WORKSPACE_SESSION_KEY)
      return
    }
    const activeProject =
      activeProjectName && projects.some((p) => p.name === activeProjectName)
        ? activeProjectName
        : projects[0].name
    const session: WorkspaceSession = {
      version: WORKSPACE_SESSION_VERSION,
      savedAt: Date.now(),
      activeProject,
      projects,
    }
    storage.setItem(WORKSPACE_SESSION_KEY, JSON.stringify(session))
  } catch {
    // Storage can be unavailable (private mode/quota). Session recovery is
    // best-effort and must never interrupt editing or project persistence.
  }
}
