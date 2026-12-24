import { afterEach, describe, expect, it, vi } from "vitest"
import { Player } from "./Player"

describe("Player audio clock", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("schedules events and advances ticks from the supplied audio clock", () => {
    vi.useFakeTimers()
    const windowStub = { setInterval: globalThis.setInterval }
    vi.stubGlobal("window", windowStub)

    const clock = { currentTime: 0 }
    const events = [
      {
        tick: 0,
        type: "channel" as const,
        subtype: "noteOn" as const,
        channel: 0,
        noteNumber: 60,
        velocity: 100,
        trackId: null,
      },
      {
        tick: 96,
        type: "channel" as const,
        subtype: "noteOff" as const,
        channel: 0,
        noteNumber: 60,
        velocity: 0,
        trackId: null,
      },
    ]
    const eventSource = {
      timebase: 480,
      endOfSong: 100000,
      getEvents: (startTick: number, endTick: number) =>
        events.filter((e) => e.tick >= startTick && e.tick < endTick),
      getCurrentStateEvents: () => [],
    }
    const output = {
      activate: vi.fn(),
      sendEvent: vi.fn(),
    }
    const onTimeline = vi.fn()

    const player = new Player(output, eventSource, clock)
    player.setTimelineListener({ onTimeline })
    player.play()

    clock.currentTime = 0.05
    vi.advanceTimersByTime(50)
    expect(output.sendEvent).toHaveBeenCalled()
    for (const call of output.sendEvent.mock.calls) {
      expect(call[2]).toBe(50)
    }
    expect(onTimeline).toHaveBeenCalledTimes(1)
    expect(onTimeline.mock.calls[0]?.[0]).toMatchObject({
      timestamp: 50,
      nowTick: 0,
      currentTick: 0,
      windowStartTick: 0,
      jump: null,
    })

    output.sendEvent.mockClear()
    clock.currentTime = 0.25
    vi.advanceTimersByTime(50)
    expect(output.sendEvent).toHaveBeenCalled()
    for (const call of output.sendEvent.mock.calls) {
      expect(call[2]).toBe(250)
    }
    const second = onTimeline.mock.calls[onTimeline.mock.calls.length - 1]?.[0]
    expect(second).toMatchObject({
      timestamp: 250,
      nowTick: 192,
      windowStartTick: 96,
      jump: null,
    })

    player.stop()
    vi.advanceTimersByTime(100)
  })

  it("distinguishes natural end of playback from a requested stop", () => {
    vi.useFakeTimers()
    const windowStub = { setInterval: globalThis.setInterval }
    vi.stubGlobal("window", windowStub)

    const clock = { currentTime: 0 }
    const eventSource = {
      timebase: 480,
      endOfSong: 480,
      getEvents: () => [],
      getCurrentStateEvents: () => [],
    }
    const output = {
      activate: vi.fn(),
      sendEvent: vi.fn(),
    }
    const player = new Player(output, eventSource, clock)

    player.play()
    for (let i = 0; i < 20 && player.isPlaying; i += 1) {
      clock.currentTime += 0.05
      vi.advanceTimersByTime(50)
    }
    expect(player.isPlaying).toBe(false)
    expect(player.stoppedAtEnd).toBe(true)

    player.reset()
    clock.currentTime = 0
    player.play()
    clock.currentTime = 0.05
    vi.advanceTimersByTime(50)
    player.stop()
    clock.currentTime = 0.1
    vi.advanceTimersByTime(50)
    expect(player.isPlaying).toBe(false)
    expect(player.stoppedAtEnd).toBe(false)
  })
})
