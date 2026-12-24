import { afterEach, describe, expect, it, vi } from "vitest"
import { SaveCoordinator, type SaveProjectSnapshot } from "./saveCoordinator"

const deferred = () => {
  let resolve!: () => void
  const promise = new Promise<void>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const snapshot = (
  projectId: string,
  revision: number,
  createBlob: () => Promise<Blob> = async () => new Blob(["x"]),
): SaveProjectSnapshot => ({
  projectId,
  projectName: projectId,
  revision,
  createBlob,
})

const nextTurn = async () => {
  await vi.advanceTimersByTimeAsync(0)
  await Promise.resolve()
}

describe("SaveCoordinator", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("keeps queued work for every project instead of overwriting it", async () => {
    vi.useFakeTimers()
    const gates: Record<string, ReturnType<typeof deferred>> = {
      a: deferred(),
      b: deferred(),
    }
    const order: string[] = []
    const coordinator = new SaveCoordinator(async (name) => {
      order.push(name)
      await gates[name].promise
    })

    coordinator.enqueue(snapshot("a", coordinator.markDirty("a")))
    coordinator.enqueue(snapshot("b", coordinator.markDirty("b")))
    await nextTurn()
    expect(order).toEqual(["a"])

    gates["a"].resolve()
    await nextTurn()
    expect(order).toEqual(["a", "b"])

    gates["b"].resolve()
    await nextTurn()
    expect(coordinator.getSnapshot().projects["a"].savedRevision).toBe(1)
    expect(coordinator.getSnapshot().projects["b"].savedRevision).toBe(1)
  })

  it("tracks revisions and confirms dirty until the latest one is saved", async () => {
    vi.useFakeTimers()
    const gates: Array<ReturnType<typeof deferred>> = [deferred(), deferred()]
    let calls = 0
    const coordinator = new SaveCoordinator(
      async () => {
        await gates[calls++].promise
      },
      { now: () => 100 },
    )

    const rev1 = coordinator.markDirty("p")
    coordinator.enqueue(snapshot("p", rev1))
    await nextTurn()
    expect(coordinator.getSnapshot().projects["p"].saving).toBe(true)

    const rev2 = coordinator.markDirty("p")
    coordinator.enqueue(snapshot("p", rev2))
    gates[0].resolve()
    await nextTurn()
    expect(coordinator.getSnapshot().projects["p"].dirty).toBe(true)

    gates[1].resolve()
    await nextTurn()
    const status = coordinator.getSnapshot().projects["p"]
    expect(status.dirty).toBe(false)
    expect(status.savedRevision).toBe(rev2)
    expect(status.savedAt).toBe(100)
  })

  it("retries a failed save with backoff and only records success after confirmation", async () => {
    vi.useFakeTimers()
    let attempts = 0
    const error = Object.assign(new Error("host unavailable"), {
      retryable: true,
    })
    const coordinator = new SaveCoordinator(
      async () => {
        attempts += 1
        if (attempts === 1) throw error
      },
      { retryBaseMs: 1000, retryMaxMs: 1000 },
    )

    coordinator.enqueue(snapshot("p", coordinator.markDirty("p")))
    await nextTurn()
    expect(attempts).toBe(1)
    expect(coordinator.getSnapshot().projects["p"].savedAt).toBeNull()
    expect(coordinator.getSnapshot().projects["p"].dirty).toBe(true)
    expect(coordinator.getSnapshot().projects["p"].retrying).toBe(true)
    expect(coordinator.getSnapshot().projects["p"].error).toBe("host unavailable")

    await vi.advanceTimersByTimeAsync(1000)
    expect(attempts).toBe(2)
    expect(coordinator.getSnapshot().projects["p"].dirty).toBe(false)
    expect(coordinator.getSnapshot().projects["p"].error).toBeNull()
  })

  it("pauses saves for lifecycle operations and resumes without losing work", async () => {
    vi.useFakeTimers()
    let calls = 0
    const coordinator = new SaveCoordinator(async () => {
      calls += 1
    })

    coordinator.pauseProject("p")
    coordinator.enqueue(snapshot("p", coordinator.markDirty("p")))
    await nextTurn()
    expect(calls).toBe(0)

    coordinator.resumeProject("p")
    await nextTurn()
    expect(calls).toBe(1)
  })

  it("resolves waiters only after Host confirmation", async () => {
    vi.useFakeTimers()
    const gate = deferred()
    const coordinator = new SaveCoordinator(async () => {
      await gate.promise
    })
    const revision = coordinator.markDirty("p")
    coordinator.enqueue(snapshot("p", revision))
    const waited = coordinator.waitForRevision("p", revision)
    await nextTurn()
    gate.resolve()
    await expect(waited).resolves.toBe(true)
  })

  it("lets a paused project become idle without retrying its failed in-flight save", async () => {
    vi.useFakeTimers()
    const gate = deferred()
    let calls = 0
    const coordinator = new SaveCoordinator(
      async () => {
        calls += 1
        await gate.promise
        throw Object.assign(new Error("offline"), { retryable: true })
      },
      { retryBaseMs: 1000, retryMaxMs: 1000 },
    )
    coordinator.enqueue(snapshot("p", coordinator.markDirty("p")))
    await nextTurn()
    expect(calls).toBe(1)

    coordinator.pauseProject("p")
    coordinator.cancelPending("p")
    const idle = coordinator.waitUntilIdle("p", 5000)
    gate.resolve()
    await nextTurn()
    await expect(idle).resolves.toBe(true)
    await vi.advanceTimersByTimeAsync(1500)
    expect(calls).toBe(1)
    expect(coordinator.getSnapshot().projects["p"].saving).toBe(false)
  })
})
