export type DhfProjectFileInfo = {
  name: string
  project: string
  path: string
  mtime: number
  size: number
}

/**
 * Build the name -> file lookup used when restoring a workspace session.
 *
 * A project folder's own .dhf is authoritative. A manually saved copy at the
 * projects root (`<name>.dhf`) can have the same name, but must never shadow
 * the project file and cause the older state to be restored.
 */
export const indexDhfProjectFilesByName = (
  projects: readonly DhfProjectFileInfo[],
): Map<string, DhfProjectFileInfo> => {
  const byName = new Map<string, DhfProjectFileInfo>()
  for (const candidate of projects) {
    const current = byName.get(candidate.name)
    if (!current) {
      byName.set(candidate.name, candidate)
      continue
    }
    const currentIsProjectFile = current.project.length > 0
    const candidateIsProjectFile = candidate.project.length > 0
    if (currentIsProjectFile && !candidateIsProjectFile) {
      continue
    }
    if (!currentIsProjectFile && candidateIsProjectFile) {
      byName.set(candidate.name, candidate)
      continue
    }
    if (candidate.mtime > current.mtime) {
      byName.set(candidate.name, candidate)
    }
  }
  return byName
}

const FILE_MTIME_TOLERANCE_MS = 2000

/**
 * Match a .dhf chosen through a browser file input to the host's authoritative
 * project-folder file. Root-level manual saves deliberately do not match: they
 * are separate copies and must not overwrite a real project on autosave.
 */
export const findDhfProjectFileForSelection = (
  selected: Pick<File, "name" | "size" | "lastModified">,
  projects: readonly DhfProjectFileInfo[],
): DhfProjectFileInfo | null => {
  const selectedName = selected.name.replace(/\.dhf$/i, "").toLowerCase()
  return (
    projects.find((project) => {
      if (project.project.length === 0) {
        return false
      }
      if (project.name.toLowerCase() !== selectedName) {
        return false
      }
      if (project.size !== selected.size) {
        return false
      }
      return (
        Math.abs(project.mtime * 1000 - selected.lastModified) <=
        FILE_MTIME_TOLERANCE_MS
      )
    }) ?? null
  )
}
