// Saves are queued per project, but only one ZIP build/transfer may be in
// flight at a time. A project can consequently have an in-flight revision and
// a newer pending revision without either one being lost. The Host confirms a
// save by responding successfully; only then does savedRevision advance.
export type SaveProjectStatus = {
  dirty: boolean
  saving: boolean
  retrying: boolean
  savedAt: number | null
  error: string | null
  revision: number
  savedRevision: number
}

export type SaveProjectSnapshot = {
  projectId: string
  projectName: string
  revision: number
  createBlob: () => Promise<Blob>
}

export type SaveTransport = (projectName: string, blob: Blob) => Promise<void>

type PendingJob = SaveProjectSnapshot & {
  queuedAt: number
  attempts: number
  notBefore: number
}

type Waiter =
  | {
      kind: "revision"
      revision: number
      resolve: (saved: boolean) => void
      timer: ReturnType<typeof setTimeout>
    }
  | {
      kind: "idle"
      resolve: (idle: boolean) => void
      timer: ReturnType<typeof setTimeout>
    }

type ProjectRuntime = {
  projectId: string
  revision: number
  savedRevision: number
  savedAt: number | null
  pending: PendingJob | null
  paused: boolean
  error: string | null
  waiters: Set<Waiter>
}

export type SaveCoordinatorOptions = {
  retryBaseMs?: number
  retryMaxMs?: number
  now?: () => number
}

const defaultRetryBaseMs = 1000
const defaultRetryMaxMs = 30000

export class SaveCoordinator {
  private runtimes = new Map<string, ProjectRuntime>()
  private listeners = new Set<() => void>()
  private inFlight: { projectId: string; revision: number } | null = null
  private drainTimer: ReturnType<typeof setTimeout> | null = null
  private draining = false
  private snapshotVersion = 0
  private snapshot = {
    version: this.snapshotVersion,
    projects: {} as Record<string, SaveProjectStatus>,
  }

  private readonly retryBaseMs: number
  private readonly retryMaxMs: number
  private readonly now: () => number

  constructor(
    private readonly transport: SaveTransport,
    options: SaveCoordinatorOptions = {},
  ) {
    this.retryBaseMs = options.retryBaseMs ?? defaultRetryBaseMs
    this.retryMaxMs = options.retryMaxMs ?? defaultRetryMaxMs
    this.now = options.now ?? (() => Date.now())
    this.snapshot = this.buildSnapshot()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = () => this.snapshot

  /** Register a project loaded from disk as clean, with its last-known save time. */
  registerProject(projectId: string, savedAt: number | null = null): void {
    const existing = this.runtimes.get(projectId)
    if (existing) {
      if (savedAt != null && existing.revision === existing.savedRevision) {
        existing.savedAt = savedAt
        this.emit()
      }
      return
    }
    this.runtimes.set(projectId, this.createRuntime(projectId, savedAt))
    this.emit()
  }

  /** Mark a new in-memory revision. Returns the revision to attach to a snapshot. */
  markDirty(projectId: string): number {
    const rt = this.ensureRuntime(projectId)
    rt.revision += 1
    this.emit()
    return rt.revision
  }

  enqueue(snapshot: SaveProjectSnapshot): void {
    const rt = this.ensureRuntime(snapshot.projectId)
    if (rt.pending && rt.pending.revision >= snapshot.revision) return
    if (rt.savedRevision >= snapshot.revision && rt.revision <= snapshot.revision) {
      return
    }
    rt.pending = {
      ...snapshot,
      queuedAt: this.now(),
      attempts: 0,
      notBefore: 0,
    }
    this.emit()
    this.scheduleDrain(0)
  }

  pauseProject(projectId: string): void {
    const rt = this.ensureRuntime(projectId)
    if (!rt.paused) {
      rt.paused = true
      this.emit()
    }
  }

  resumeProject(projectId: string): void {
    const rt = this.runtimes.get(projectId)
    if (!rt || !rt.paused) return
    rt.paused = false
    this.emit()
    this.scheduleDrain(0)
  }

  /** Drop queued work. An already-running transfer is left to finish. */
  cancelPending(projectId: string): void {
    const rt = this.runtimes.get(projectId)
    if (!rt || !rt.pending) return
    rt.pending = null
    this.failRevisionWaiters(rt)
    this.settleIdleWaiters(rt)
    this.emit()
  }

  waitForRevision(
    projectId: string,
    revision: number,
    timeoutMs = 10000,
  ): Promise<boolean> {
    const rt = this.runtimes.get(projectId)
    if (!rt) return Promise.resolve(true)
    if (rt.savedRevision >= revision) return Promise.resolve(true)
    return new Promise((resolve) => {
      const waiter: Waiter = {
        kind: "revision",
        revision,
        resolve,
        timer: setTimeout(() => {
          rt.waiters.delete(waiter)
          resolve(false)
        }, timeoutMs),
      }
      rt.waiters.add(waiter)
    })
  }

  waitUntilIdle(projectId: string, timeoutMs = 10000): Promise<boolean> {
    const rt = this.runtimes.get(projectId)
    if (!rt) return Promise.resolve(true)
    if (this.isIdle(rt)) return Promise.resolve(true)
    return new Promise((resolve) => {
      const waiter: Waiter = {
        kind: "idle",
        resolve,
        timer: setTimeout(() => {
          rt.waiters.delete(waiter)
          resolve(false)
        }, timeoutMs),
      }
      rt.waiters.add(waiter)
    })
  }

  forgetProject(projectId: string): void {
    const rt = this.runtimes.get(projectId)
    if (!rt) return
    for (const waiter of [...rt.waiters]) {
      clearTimeout(waiter.timer)
      waiter.resolve(false)
    }
    this.runtimes.delete(projectId)
    this.emit()
  }

  private createRuntime(projectId: string, savedAt: number | null): ProjectRuntime {
    return {
      projectId,
      revision: 0,
      savedRevision: 0,
      savedAt,
      pending: null,
      paused: false,
      error: null,
      waiters: new Set(),
    }
  }

  private ensureRuntime(projectId: string): ProjectRuntime {
    let rt = this.runtimes.get(projectId)
    if (!rt) {
      rt = this.createRuntime(projectId, null)
      this.runtimes.set(projectId, rt)
    }
    return rt
  }

  private buildSnapshot() {
    const projects: Record<string, SaveProjectStatus> = {}
    for (const [projectId, rt] of this.runtimes) {
      projects[projectId] = {
        dirty: rt.revision > rt.savedRevision,
        saving: rt.pending !== null || this.inFlight?.projectId === projectId,
        retrying: rt.pending !== null && rt.pending.attempts > 0,
        savedAt: rt.savedAt,
        error: rt.error,
        revision: rt.revision,
        savedRevision: rt.savedRevision,
      }
    }
    return {
      version: ++this.snapshotVersion,
      projects,
    }
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot()
    for (const listener of this.listeners) listener()
  }

  private scheduleDrain(delayMs: number): void {
    if (this.drainTimer !== null) {
      clearTimeout(this.drainTimer)
      this.drainTimer = null
    }
    this.drainTimer = setTimeout(() => {
      this.drainTimer = null
      void this.drain()
    }, Math.max(0, delayMs))
  }

  private nextJob(): { job: PendingJob | null; nextAt: number | null } {
    const now = this.now()
    let job: PendingJob | null = null
    let nextAt: number | null = null
    for (const rt of this.runtimes.values()) {
      if (!rt.pending || rt.paused) continue
      if (rt.pending.notBefore <= now) {
        if (!job || rt.pending.queuedAt < job.queuedAt) job = rt.pending
      } else if (nextAt === null || rt.pending.notBefore < nextAt) {
        nextAt = rt.pending.notBefore
      }
    }
    return { job, nextAt }
  }

  private async drain(): Promise<void> {
    if (this.draining) return
    this.draining = true
    try {
      for (;;) {
        const { job, nextAt } = this.nextJob()
        if (!job) {
          if (nextAt !== null) this.scheduleDrain(nextAt - this.now())
          return
        }
        const rt = this.ensureRuntime(job.projectId)
        rt.pending = null
        this.inFlight = { projectId: job.projectId, revision: job.revision }
        this.emit()
        let error: unknown = null
        try {
          const blob = await job.createBlob()
          await this.transport(job.projectName, blob)
        } catch (err) {
          error = err
        }
        this.inFlight = null
        if (error) {
          this.handleFailure(rt, job, error)
        } else {
          this.handleSuccess(rt, job)
        }
        this.emit()
      }
    } finally {
      this.draining = false
    }
  }

  private handleSuccess(rt: ProjectRuntime, job: PendingJob): void {
    rt.savedRevision = Math.max(rt.savedRevision, job.revision)
    rt.savedAt = this.now()
    rt.error = null
    this.settleWaiters(rt)
  }

  private handleFailure(rt: ProjectRuntime, job: PendingJob, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error)
    const retryable =
      typeof (error as { retryable?: unknown } | null)?.retryable === "boolean"
        ? Boolean((error as { retryable: boolean }).retryable)
        : true
    const hasNewerPending =
      rt.pending !== null && rt.pending.revision > job.revision
    rt.error = message
    if (rt.paused) {
      if (!hasNewerPending) {
        rt.pending = null
        this.failRevisionWaiters(rt)
        this.settleIdleWaiters(rt)
      }
      return
    }
    if (retryable && !hasNewerPending) {
      job.attempts += 1
      job.notBefore =
        this.now() + Math.min(this.retryMaxMs, this.retryBaseMs * 2 ** (job.attempts - 1))
      rt.pending = job
      return
    }
    if (!hasNewerPending) {
      rt.pending = null
      this.failRevisionWaiters(rt)
      this.settleIdleWaiters(rt)
    }
  }

  private isIdle(rt: ProjectRuntime): boolean {
    return !rt.pending && this.inFlight?.projectId !== rt.projectId
  }

  private settleWaiters(rt: ProjectRuntime): void {
    for (const waiter of [...rt.waiters]) {
      if (waiter.kind === "revision") {
        if (rt.savedRevision >= waiter.revision) {
          clearTimeout(waiter.timer)
          rt.waiters.delete(waiter)
          waiter.resolve(true)
        }
      } else if (this.isIdle(rt)) {
        clearTimeout(waiter.timer)
        rt.waiters.delete(waiter)
        waiter.resolve(true)
      }
    }
  }

  private settleIdleWaiters(rt: ProjectRuntime): void {
    if (!this.isIdle(rt)) return
    for (const waiter of [...rt.waiters]) {
      if (waiter.kind !== "idle") continue
      clearTimeout(waiter.timer)
      rt.waiters.delete(waiter)
      waiter.resolve(true)
    }
  }

  private failRevisionWaiters(rt: ProjectRuntime): void {
    for (const waiter of [...rt.waiters]) {
      if (waiter.kind !== "revision") continue
      if (rt.savedRevision >= waiter.revision) continue
      clearTimeout(waiter.timer)
      rt.waiters.delete(waiter)
      waiter.resolve(false)
    }
  }
}
