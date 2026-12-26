import { act, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { HostStatus } from "../../../../electron/src/HostStatus"
import { HostStatusBanner } from "./HostStatusBanner"

vi.mock("../../helpers/platform", () => ({
  isRunningInElectron: () => true,
}))

const originalElectronAPI = Object.getOwnPropertyDescriptor(
  window,
  "electronAPI",
)

const installElectronAPI = (initialStatus: HostStatus) => {
  let listener: ((status: HostStatus) => void) | undefined
  const getHostStatus = vi.fn(async () => initialStatus)
  const onHostStatus = vi.fn((callback: (status: HostStatus) => void) => {
    listener = callback
    return () => {}
  })
  Object.defineProperty(window, "electronAPI", {
    configurable: true,
    value: {
      getHostStatus,
      onHostStatus,
    },
  })
  return {
    getHostStatus,
    onHostStatus,
    emit: (status: HostStatus) => listener?.(status),
  }
}

afterEach(() => {
  if (originalElectronAPI) {
    Object.defineProperty(window, "electronAPI", originalElectronAPI)
  } else {
    Reflect.deleteProperty(window, "electronAPI")
  }
})

describe("HostStatusBanner", () => {
  it("shows the startup failure explanation", async () => {
    installElectronAPI({
      state: "failed",
      message: "Host Core 启动失败",
      detail: "Host Core 文件缺失",
    })

    render(<HostStatusBanner />)

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("Host Core 启动失败")
    expect(alert).toHaveTextContent("Host Core 文件缺失")
  })

  it("shows an unexpected termination reported after mount", async () => {
    const api = installElectronAPI({
      state: "ready",
      message: "Host Core 已就绪",
    })

    render(<HostStatusBanner />)
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()

    act(() => {
      api.emit({
        state: "failed",
        message: "Host Core 已意外停止",
        detail: "Host Core 已退出（退出码 1）",
      })
    })

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Host Core 已意外停止",
    )
  })
})
