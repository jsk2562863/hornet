import { beforeEach, describe, expect, it } from "vitest"
import {
  readWorkspaceSession,
  writeWorkspaceSession,
} from "./workspaceSession"

describe("workspace session", () => {
  beforeEach(() => {
    window.sessionStorage.clear()
  })

  it("roundtrips open projects and the active project", () => {
    writeWorkspaceSession(
      [{ name: "甲" }, { name: "乙" }, { name: "丙" }],
      "乙",
    )
    expect(readWorkspaceSession()).toMatchObject({
      activeProject: "乙",
      projects: [{ name: "甲" }, { name: "乙" }, { name: "丙" }],
    })
  })

  it("falls back to the first project when the active name is invalid", () => {
    writeWorkspaceSession([{ name: "甲" }, { name: "乙" }], "不存在")
    expect(readWorkspaceSession()?.activeProject).toBe("甲")
  })

  it("clears the snapshot when no projects remain", () => {
    writeWorkspaceSession([{ name: "甲" }], "甲")
    writeWorkspaceSession([], null)
    expect(readWorkspaceSession()).toBeNull()
    expect(window.sessionStorage.getItem("hornet.workspaceSession")).toBeNull()
  })

  it("ignores malformed and unsupported snapshots", () => {
    window.sessionStorage.setItem("hornet.workspaceSession", "{bad")
    expect(readWorkspaceSession()).toBeNull()
    window.sessionStorage.setItem(
      "hornet.workspaceSession",
      JSON.stringify({ version: 99, projects: [{ name: "甲" }] }),
    )
    expect(readWorkspaceSession()).toBeNull()
  })
})
