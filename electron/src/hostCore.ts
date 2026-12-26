import { type ChildProcessWithoutNullStreams, spawn } from "child_process"
import { randomBytes } from "crypto"
import http from "http"
import { createServer } from "net"
import type { HostStatus } from "./HostStatus"

export const HOST_CORE_SERVICE = "hornet-host-core"
export const HOST_CORE_API_VERSION = "1"
export const REQUIRED_HOST_CORE_CAPABILITIES = [
  "project.list",
  "project.read",
  "project.save",
  "project.rename",
  "project.delete",
  "project.materials.list",
  "material.save",
  "material.delete",
  "material.read",
  "inbox.list",
  "inbox.import",
  "inbox.open",
] as const

const DEFAULT_STARTUP_TIMEOUT_MS = 15000
const MAX_PORT_ATTEMPTS = 3
const HEALTH_POLL_INTERVAL_MS = 150
const HEALTH_REQUEST_TIMEOUT_MS = 1000
const MAX_CAPTURE_LINES = 20

export type HostDirectories = {
  projectsDir: string
  inboxDir: string
  materialsDir: string
  logDir: string
}

export type HostCoreManagerOptions = HostDirectories & {
  executablePath: string
  startupTimeoutMs?: number
  maxPortAttempts?: number
  onStatus?: (status: HostStatus) => void
  findPort?: () => Promise<number>
}

export type HostBridgeConnection = {
  port: number
  token: string
}

type HealthOk = {
  kind: "ready"
  hostVersion: string
  apiVersion: string
  capabilities: string[]
}

type HealthResult =
  | HealthOk
  | { kind: "incompatible"; detail: string }
  | { kind: "unavailable" }

type AttemptResult =
  | { kind: "ready" }
  | { kind: "portConflict"; status: HostStatus }
  | { kind: "failed"; status: HostStatus }
  | { kind: "incompatible"; status: HostStatus }
  | { kind: "stopped"; status: HostStatus }

const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null

const tailText = (lines: readonly string[], fallback: string): string => {
  const text = lines.filter(Boolean).slice(-4).join("\n").trim()
  return text.length > 0 ? text.slice(-1200) : fallback
}

const formatExit = (
  code: number | null,
  signal: NodeJS.Signals | null,
): string => {
  if (signal) {
    return `Host Core 被信号 ${signal} 终止`
  }
  if (code === 0) {
    return "Host Core 已退出（退出码 0）"
  }
  return `Host Core 已退出（退出码 ${code ?? "未知"}）`
}

export const findFreeLoopbackPort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      if (!address || typeof address === "string") {
        server.close()
        reject(new Error("could not allocate a loopback port"))
        return
      }
      const port = address.port
      server.close((error) => {
        if (error) {
          reject(error)
        } else {
          resolve(port)
        }
      })
    })
  })

const classifyHealth = (value: unknown): HealthResult => {
  if (!isRecord(value)) {
    return {
      kind: "incompatible",
      detail: "Host Core 健康检查响应不是有效的 JSON 对象",
    }
  }
  if (value.service !== HOST_CORE_SERVICE) {
    return {
      kind: "incompatible",
      detail: `需要 ${HOST_CORE_SERVICE}，实际服务为 ${String(value.service ?? "未知")}`,
    }
  }
  if (value.api_version !== HOST_CORE_API_VERSION) {
    return {
      kind: "incompatible",
      detail: `需要 API 版本 ${HOST_CORE_API_VERSION}，实际为 ${String(value.api_version ?? "未知")}`,
    }
  }
  if (value.ok !== true) {
    return { kind: "incompatible", detail: "Host Core 报告自身状态不正常" }
  }
  if (value.auth_required !== true || value.loopback_only !== true) {
    return {
      kind: "incompatible",
      detail: "Host Core 未声明认证要求或仅限 loopback 绑定",
    }
  }
  if (!Array.isArray(value.capabilities)) {
    return { kind: "incompatible", detail: "Host Core 未提供能力列表" }
  }
  const capabilities = value.capabilities.filter(
    (capability): capability is string => typeof capability === "string",
  )
  const missing = REQUIRED_HOST_CORE_CAPABILITIES.filter(
    (capability) => !capabilities.includes(capability),
  )
  if (missing.length > 0) {
    return {
      kind: "incompatible",
      detail: `Host Core 缺少能力：${missing.join(", ")}`,
    }
  }
  return {
    kind: "ready",
    hostVersion:
      typeof value.host_version === "string" ? value.host_version : "未知",
    apiVersion: HOST_CORE_API_VERSION,
    capabilities,
  }
}

const requestHealth = (
  port: number,
  token: string,
  hostPid: number | undefined,
): Promise<HealthResult> =>
  new Promise((resolve) => {
    let settled = false
    const finish = (result: HealthResult) => {
      if (settled) {
        return
      }
      settled = true
      resolve(result)
    }

    const request = http.request(
      {
        host: "127.0.0.1",
        port,
        path: "/health",
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        timeout: HEALTH_REQUEST_TIMEOUT_MS,
      },
      (response) => {
        const chunks: Buffer[] = []
        let bytes = 0
        response.on("data", (chunk: Buffer) => {
          bytes += chunk.length
          if (bytes <= 1024 * 1024) {
            chunks.push(chunk)
          }
        })
        response.on("end", () => {
          if (response.statusCode !== 200) {
            finish({ kind: "unavailable" })
            return
          }
          try {
            const data: unknown = JSON.parse(
              Buffer.concat(chunks).toString("utf8"),
            )
            if (
              isRecord(data) &&
              typeof data.pid === "number" &&
              hostPid !== undefined &&
              data.pid !== hostPid
            ) {
              finish({ kind: "unavailable" })
              return
            }
            finish(classifyHealth(data))
          } catch {
            finish({ kind: "unavailable" })
          }
        })
      },
    )
    request.on("timeout", () => {
      request.destroy()
      finish({ kind: "unavailable" })
    })
    request.on("error", () => finish({ kind: "unavailable" }))
    request.end()
  })

export class HostCoreManager {
  private readonly executablePath: string
  private readonly directories: HostDirectories
  private readonly startupTimeoutMs: number
  private readonly maxPortAttempts: number
  private readonly findPort: () => Promise<number>
  private readonly onStatus?: (status: HostStatus) => void

  private status: HostStatus = {
    state: "starting",
    message: "Host Core 尚未启动",
  }
  private child: ChildProcessWithoutNullStreams | null = null
  private port: number | null = null
  private token = ""
  private startPromise: Promise<HostStatus> | null = null
  private stopping = false
  private stdoutTail: string[] = []
  private stderrTail: string[] = []

  constructor(options: HostCoreManagerOptions) {
    this.executablePath = options.executablePath
    this.directories = {
      projectsDir: options.projectsDir,
      inboxDir: options.inboxDir,
      materialsDir: options.materialsDir,
      logDir: options.logDir,
    }
    this.startupTimeoutMs =
      options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS
    this.maxPortAttempts = options.maxPortAttempts ?? MAX_PORT_ATTEMPTS
    this.findPort = options.findPort ?? findFreeLoopbackPort
    this.onStatus = options.onStatus
  }

  getStatus(): HostStatus {
    return this.status
  }

  getBridgeConnection(): HostBridgeConnection | null {
    if (
      this.stopping ||
      this.status.state !== "ready" ||
      this.child === null ||
      this.port === null ||
      !this.token
    ) {
      return null
    }
    return { port: this.port, token: this.token }
  }

  start(): Promise<HostStatus> {
    if (this.status.state === "ready") {
      return Promise.resolve(this.status)
    }
    if (this.startPromise) {
      return this.startPromise
    }

    this.stopping = false
    this.startPromise = this.startInternal().finally(() => {
      this.startPromise = null
    })
    return this.startPromise
  }

  async stop(): Promise<void> {
    this.stopping = true
    const startPromise = this.startPromise
    const child = this.child
    if (child) {
      await this.terminateChild(child)
    }
    if (startPromise) {
      try {
        await startPromise
      } catch {
        // The startup attempt owns its error reporting; stop only waits for it.
      }
    }
    this.child = null
    this.port = null
    this.token = ""
    if (this.status.state !== "stopped") {
      this.setStatus({ state: "stopped", message: "Host Core 已停止" })
    }
    this.stopping = false
  }

  /** Last-resort synchronous cleanup for process exit handlers. */
  killNow(): void {
    const child = this.child
    if (!child) {
      return
    }
    try {
      child.kill()
    } catch {
      // The process may already have exited.
    }
  }

  private setStatus(status: HostStatus): void {
    this.status = status
    try {
      this.onStatus?.(status)
    } catch {
      // A status observer must not be able to break Host lifecycle handling.
    }
  }

  private async startInternal(): Promise<HostStatus> {
    this.setStatus({ state: "starting", message: "正在启动 Host Core…" })
    const attempts = Math.max(1, this.maxPortAttempts)

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      if (this.stopping) {
        const stopped: HostStatus = {
          state: "stopped",
          message: "Host Core 已停止",
        }
        this.setStatus(stopped)
        return stopped
      }
      if (attempt > 1) {
        this.setStatus({
          state: "starting",
          message: "正在启动 Host Core…",
          detail: `正在重试端口分配（${attempt}/${attempts}）`,
        })
      }

      const result = await this.startAttempt()
      if (result.kind === "ready" || result.kind === "incompatible") {
        return this.status
      }
      if (result.kind === "stopped") {
        return this.status
      }
      if (
        result.kind === "portConflict" &&
        attempt < attempts &&
        !this.stopping
      ) {
        continue
      }
      return result.status
    }

    const fallback: HostStatus = {
      state: "failed",
      message: "Host Core 启动失败",
      detail: "未能为 Host Core 分配可用的本地端口",
    }
    this.setStatus(fallback)
    return fallback
  }

  private async startAttempt(): Promise<AttemptResult> {
    let port: number
    try {
      port = await this.findPort()
    } catch (error) {
      const status: HostStatus = {
        state: "failed",
        message: "Host Core 启动失败",
        detail: error instanceof Error ? error.message : String(error),
      }
      this.setStatus(status)
      return { kind: "failed", status }
    }

    const token = randomBytes(32).toString("hex")
    const args = [
      "--projects-dir",
      this.directories.projectsDir,
      "--inbox-dir",
      this.directories.inboxDir,
      "--materials-dir",
      this.directories.materialsDir,
      "--log-dir",
      this.directories.logDir,
      "--port",
      String(port),
    ]
    const env = this.buildChildEnvironment(token)
    let child: ChildProcessWithoutNullStreams
    try {
      child = spawn(this.executablePath, args, {
        env,
        windowsHide: true,
      })
    } catch (error) {
      const status: HostStatus = {
        state: "failed",
        message: "Host Core 启动失败",
        detail: error instanceof Error ? error.message : String(error),
      }
      this.setStatus(status)
      return { kind: "failed", status }
    }

    this.child = child
    this.port = port
    this.token = token
    this.stdoutTail = []
    this.stderrTail = []

    const attemptState: {
      closed: { code: number | null; signal: NodeJS.Signals | null } | null
      spawnError: Error | null
    } = {
      closed: null,
      spawnError: null,
    }
    let stdoutRemainder = ""
    let stderrRemainder = ""

    child.stdout.on("data", (chunk: Buffer) => {
      const captured = this.captureLines(
        stdoutRemainder + chunk.toString("utf8"),
        this.stdoutTail,
      )
      stdoutRemainder = captured.remainder
    })
    child.stderr.on("data", (chunk: Buffer) => {
      const captured = this.captureLines(
        stderrRemainder + chunk.toString("utf8"),
        this.stderrTail,
      )
      stderrRemainder = captured.remainder
    })
    child.once("error", (error) => {
      attemptState.spawnError = error
    })
    child.once("close", (code, signal) => {
      attemptState.closed = { code, signal }
      if (
        this.child === child &&
        this.status.state === "ready" &&
        !this.stopping
      ) {
        this.child = null
        this.port = null
        this.token = ""
        this.setStatus({
          state: "failed",
          message: "Host Core 已意外停止",
          detail: formatExit(code, signal),
        })
      }
    })

    const deadline = Date.now() + this.startupTimeoutMs
    while (Date.now() < deadline) {
      if (this.stopping) {
        await this.terminateChild(child)
        const status: HostStatus = {
          state: "stopped",
          message: "Host Core 已停止",
        }
        this.setStatus(status)
        return { kind: "stopped", status }
      }
      if (attemptState.spawnError) {
        const error = attemptState.spawnError
        await this.terminateChild(child)
        const status: HostStatus = {
          state: "failed",
          message: "Host Core 启动失败",
          detail: `无法启动 Host Core：${error.message}`,
        }
        this.setStatus(status)
        return { kind: "failed", status }
      }
      if (attemptState.closed) {
        const exited = attemptState.closed
        await this.terminateChild(child)
        const detailText = this.stderrTail.join("\n")
        const portConflict =
          /WinError 10013|WinError 10048|EADDRINUSE|address already in use/i.test(
            detailText,
          )
        const status: HostStatus = {
          state: "failed",
          message: "Host Core 启动失败",
          detail: tailText(
            this.stderrTail,
            formatExit(exited.code, exited.signal),
          ),
        }
        if (portConflict) {
          this.setStatus({
            state: "starting",
            message: "正在启动 Host Core…",
            detail: "本地端口不可用，准备重试",
          })
          return { kind: "portConflict", status }
        }
        this.setStatus(status)
        return { kind: "failed", status }
      }

      const health = await requestHealth(port, token, child.pid)
      if (health.kind === "ready") {
        if (attemptState.spawnError || attemptState.closed || this.stopping) {
          continue
        }
        this.setStatus({
          state: "ready",
          message: "Host Core 已就绪",
          hostVersion: health.hostVersion,
          apiVersion: health.apiVersion,
          capabilities: health.capabilities,
        })
        return { kind: "ready" }
      }
      if (health.kind === "incompatible") {
        await this.terminateChild(child)
        const status: HostStatus = {
          state: "incompatible",
          message: "Host Core 不兼容",
          detail: health.detail,
        }
        this.setStatus(status)
        return { kind: "incompatible", status }
      }
      await delay(HEALTH_POLL_INTERVAL_MS)
    }

    await this.terminateChild(child)
    const status: HostStatus = {
      state: "failed",
      message: "Host Core 启动超时",
      detail: `Host Core 未在 ${Math.round(this.startupTimeoutMs / 1000)} 秒内通过健康检查`,
    }
    this.setStatus(status)
    return { kind: "failed", status }
  }

  private buildChildEnvironment(token: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {}
    for (const [key, value] of Object.entries(process.env)) {
      if (!key.startsWith("HORNET_HOST_")) {
        env[key] = value
      }
    }
    env.HORNET_HOST_TOKEN = token
    return env
  }

  private captureLines(text: string, target: string[]): { remainder: string } {
    const lines = text.split(/\r?\n/)
    const remainder = lines.pop() ?? ""
    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line) {
        continue
      }
      const redacted = this.token
        ? line.split(this.token).join("[redacted]")
        : line
      target.push(redacted)
      if (target.length > MAX_CAPTURE_LINES) {
        target.shift()
      }
    }
    return { remainder: remainder.slice(-4096) }
  }

  private async terminateChild(
    child: ChildProcessWithoutNullStreams,
  ): Promise<void> {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = new Promise<void>((resolve) => {
        child.once("close", () => resolve())
      })
      try {
        child.kill()
      } catch {
        // The child may have exited between the check and the kill.
      }
      const forceTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL")
        } catch {
          // Ignore a process that has already exited.
        }
      }, 5000)
      await Promise.race([closed, delay(6000)])
      clearTimeout(forceTimer)
    }
    if (this.child === child) {
      this.child = null
      this.port = null
      this.token = ""
    }
  }
}
