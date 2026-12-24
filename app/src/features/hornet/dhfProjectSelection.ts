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
    if (currentIsProjectFile && !candidateIsProjectFile) continue
    if (!currentIsProjectFile && candidateIsProjectFile) {
      byName.set(candidate.name, candidate)
      continue
    }
    if (candidate.mtime > current.mtime) byName.set(candidate.name, candidate)
  }
  return byName
}
