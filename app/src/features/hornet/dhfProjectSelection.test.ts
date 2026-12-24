import { describe, expect, it } from "vitest"
import {
  indexDhfProjectFilesByName,
  type DhfProjectFileInfo,
} from "./dhfProjectSelection"

const file = (
  overrides: Partial<DhfProjectFileInfo> & Pick<DhfProjectFileInfo, "name" | "project">,
): DhfProjectFileInfo => ({
  path: `C:\\Music\\${overrides.name}`,
  mtime: 0,
  size: 0,
  ...overrides,
})

describe("indexDhfProjectFilesByName", () => {
  it("prefers a project folder file over an older root-level manual save", () => {
    const project = file({
      name: "Example Song",
      project: "Example Song",
      path: "C:\\Music\\Example Song\\Example Song.dhf",
      mtime: 100,
    })
    const rootCopy = file({
      name: "Example Song",
      project: "",
      path: "C:\\Music\\Example Song.dhf",
      mtime: 200,
    })
    // Host returns newest first, so the root copy is the later Map entry.
    const selected = indexDhfProjectFilesByName([project, rootCopy])
    expect(selected.get("Example Song")?.path).toBe(project.path)
  })

  it("prefers the project folder file regardless of list order", () => {
    const project = file({
      name: "Example Project",
      project: "Example Project",
      path: "C:\\Music\\Example Project\\Example Project.dhf",
      mtime: 100,
    })
    const rootCopy = file({
      name: "Example Project",
      project: "",
      path: "C:\\Music\\Example Project.dhf",
      mtime: 200,
    })
    expect(
      indexDhfProjectFilesByName([rootCopy, project]).get("Example Project")
        ?.path,
    ).toBe(project.path)
  })

  it("keeps a root-level file when it is the only copy", () => {
    const rootCopy = file({
      name: "Manual Save",
      project: "",
      path: "C:\\Music\\Manual Save.dhf",
    })
    expect(indexDhfProjectFilesByName([rootCopy]).get("Manual Save")?.path).toBe(
      rootCopy.path,
    )
  })

  it("uses the newest entry when two files have the same kind and name", () => {
    const older = file({
      name: "Example Project",
      project: "Example Project",
      path: "C:\\Music\\Example Project\\old.dhf",
      mtime: 100,
    })
    const newer = file({
      name: "Example Project",
      project: "Example Project",
      path: "C:\\Music\\Example Project\\new.dhf",
      mtime: 200,
    })
    expect(
      indexDhfProjectFilesByName([older, newer]).get("Example Project")?.path,
    ).toBe(newer.path)
  })
})
