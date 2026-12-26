import type { FC } from "react"
import { useEffect, useState } from "react"
import type { HostStatus } from "../../../../electron/src/HostStatus"
import { isRunningInElectron } from "../../helpers/platform"

const visibleStates = new Set<HostStatus["state"]>([
  "failed",
  "incompatible",
  "stopped",
])

export const HostStatusBanner: FC = () => {
  const [status, setStatus] = useState<HostStatus | null>(null)

  useEffect(() => {
    if (!isRunningInElectron()) {
      return
    }
    let active = true
    void window.electronAPI
      .getHostStatus()
      .then((next) => {
        if (active) {
          setStatus(next)
        }
      })
      .catch(() => {
        // Polling/event messages below still surface lifecycle failures.
      })
    const unsubscribe = window.electronAPI.onHostStatus((next) => {
      if (active) {
        setStatus(next)
      }
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  if (!status || !visibleStates.has(status.state)) {
    return null
  }

  const accent = status.state === "incompatible" ? "#e0b56a" : "#e08a8a"
  return (
    <div
      role="alert"
      aria-live="assertive"
      style={{
        position: "fixed",
        right: 16,
        bottom: 16,
        zIndex: 3000,
        width: 460,
        maxWidth: "calc(100vw - 32px)",
        boxSizing: "border-box",
        padding: "12px 14px",
        borderRadius: 8,
        border: `1px solid ${accent}88`,
        background: "rgba(18, 26, 38, 0.97)",
        color: "#d9e4f5",
        boxShadow: "0 8px 28px rgba(0, 0, 0, 0.35)",
        fontSize: 12,
        lineHeight: 1.55,
      }}
    >
      <div style={{ color: accent, fontWeight: 600, marginBottom: 3 }}>
        {status.message}
      </div>
      {status.detail && (
        <div style={{ color: "#aebdd2", wordBreak: "break-word" }}>
          {status.detail}
        </div>
      )}
      <div style={{ color: "#7f8a9d", marginTop: 5 }}>
        项目文件操作可能暂时不可用。请检查 Host Core 或重启 Hornet。
      </div>
    </div>
  )
}
