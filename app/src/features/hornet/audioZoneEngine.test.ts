import type { PlayerTimelineUpdate } from "@signal-app/player"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  AudioZoneEngine,
  shouldStreamAudioZone,
  type AudioZoneEngineOptions,
  type AudioZonePlaybackSpec,
} from "./audioZoneEngine"

class FakeAudioParam {
  value = 1
  targets: number[] = []
  cancelScheduledValues = vi.fn()
  setTargetAtTime(value: number) {
    this.value = value
    this.targets.push(value)
  }
}

class FakeGainNode {
  gain = new FakeAudioParam()
  connect = vi.fn()
  disconnect = vi.fn()
}

class FakeBufferSource {
  buffer: AudioBuffer | null = null
  playbackRate = new FakeAudioParam()
  onended: (() => void) | null = null
  start = vi.fn()
  stop = vi.fn()
  connect = vi.fn()
  disconnect = vi.fn()
}

class FakeAudioContext {
  currentTime = 0
  state = "running"
  destination = {}
  sources: FakeBufferSource[] = []
  gains: FakeGainNode[] = []
  resume = vi.fn(async () => {})
  addEventListener = vi.fn()
  removeEventListener = vi.fn()
  decodeAudioData = vi.fn(async () => fakeAudioBuffer())
  createGain() {
    const gain = new FakeGainNode()
    this.gains.push(gain)
    return gain
  }
  createBufferSource() {
    const source = new FakeBufferSource()
    this.sources.push(source)
    return source
  }
}

class FakeStreamElement {
  preload = ""
  playbackRate = 1
  volume = 1
  private _currentTime = 0
  currentTimeSets = 0
  readyState = 0
  paused = true
  ended = false
  src = ""
  duration = 6477
  onloadedmetadata: (() => void) | null = null
  onerror: (() => void) | null = null
  play = vi.fn(async () => {
    this.paused = false
  })
  pause = vi.fn(() => {
    this.paused = true
  })
  load = vi.fn()
  removeAttribute = vi.fn()
  get currentTime() {
    return this._currentTime
  }
  set currentTime(value: number) {
    this.currentTimeSets += 1
    this._currentTime = value
  }
}

const fakeAudioBuffer = () =>
  ({
    duration: 10,
    length: 480000,
    numberOfChannels: 2,
  }) as AudioBuffer

const makeUpdate = (
  partial: Partial<PlayerTimelineUpdate> = {},
): PlayerTimelineUpdate => ({
  timestamp: 0,
  timebase: 480,
  bpm: 120,
  playbackRate: 1,
  loop: null,
  windowStartTick: 0,
  windowEndTick: 960,
  nowTick: 0,
  currentTick: 0,
  jump: null,
  shouldStop: false,
  ...partial,
})

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe("AudioZoneEngine", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("starts an already-active zone at the tick offset", async () => {
    const context = new FakeAudioContext()
    const blob = new Blob([new Uint8Array([1, 2, 3])])
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "a",
        blob,
        startTick: 0,
        endTick: 1920,
        offsetSec: 1.5,
        lengthSec: 6,
      },
    ]
    const engine = makeEngine(context, zones)

    engine.onPlay(480)
    await flush()
    engine.onTimeline(
      makeUpdate({
        nowTick: 480,
        windowStartTick: 480,
        windowEndTick: 960,
      }),
    )

    const source = context.sources[0]
    expect(source).toBeDefined()
    expect(source.start).toHaveBeenCalledTimes(1)
    expect(source.start.mock.calls[0]?.slice(0, 3)).toEqual([0, 2, 5.5])
    expect(source.playbackRate.value).toBe(1)
    engine.dispose()
  })

  it("schedules a future zone start on the same tick-to-time mapping as the player", async () => {
    const context = new FakeAudioContext()
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "a",
        blob: new Blob([new Uint8Array([4, 5, 6])]),
        startTick: 480,
        endTick: 1920,
        offsetSec: 0,
        lengthSec: 10,
      },
    ]
    const engine = makeEngine(context, zones)

    engine.onPlay(0)
    await flush()
    engine.onTimeline(
      makeUpdate({
        bpm: 240,
        playbackRate: 2,
        windowStartTick: 0,
        windowEndTick: 960,
      }),
    )

    expect(context.sources[0]?.start.mock.calls[0]?.slice(0, 3)).toEqual([
      0.25, 0, 10,
    ])
    expect(context.sources[0]?.playbackRate.value).toBe(2)
    engine.dispose()
  })

  it("restarts audio at a loop jump and stops the previous source", async () => {
    const context = new FakeAudioContext()
    context.currentTime = 0.005
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "a",
        blob: new Blob([new Uint8Array([7, 8, 9])]),
        startTick: 0,
        endTick: 1920,
        offsetSec: 0,
        lengthSec: 10,
      },
    ]
    const engine = makeEngine(context, zones)

    engine.onPlay(0)
    await flush()
    engine.onTimeline(makeUpdate({ windowStartTick: 0, windowEndTick: 96 }))
    expect(context.sources).toHaveLength(1)

    // The player's look-ahead crosses a loop end at tick 100.
    engine.onTimeline(
      makeUpdate({
        timestamp: 100,
        windowStartTick: 96,
        windowEndTick: 92,
        nowTick: 96,
        currentTick: -4,
        jump: { fromTick: 100, toTick: 0 },
      }),
    )

    const jumpWhen = context.currentTime + (4 / 480) * 0.5
    expect(context.sources[0]?.stop).toHaveBeenCalledWith(jumpWhen)
    expect(context.sources[1]?.start.mock.calls[0]?.slice(0, 3)).toEqual([
      jumpWhen,
      0,
      10,
    ])
    engine.dispose()
  })

  it("decodes one shared blob only once and applies mute through its gain", async () => {
    const context = new FakeAudioContext()
    const blob = new Blob([new Uint8Array([10, 11, 12])])
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "a",
        blob,
        startTick: 0,
        endTick: 1920,
        offsetSec: 0,
        lengthSec: 10,
      },
      {
        id: "b",
        blob,
        startTick: 0,
        endTick: 1920,
        offsetSec: 0,
        lengthSec: 10,
      },
    ]
    const engine = makeEngine(context, zones, {
      a: { gain: 1, audible: false },
      b: { gain: 1, audible: true },
    })

    engine.syncZones()
    await flush()

    expect(context.decodeAudioData).toHaveBeenCalledTimes(1)
    expect(context.gains).toHaveLength(0)

    engine.onPlay(0)
    engine.onTimeline(makeUpdate({ windowStartTick: 0, windowEndTick: 960 }))
    expect(context.sources).toHaveLength(2)
    const gainA = context.gains[0]?.gain.targets
    const gainB = context.gains[1]?.gain.targets
    expect(gainA?.[gainA.length - 1]).toBe(0)
    expect(gainB?.[gainB.length - 1]).toBeCloseTo(0.6)
    engine.dispose()
  })

  it("streams long audio instead of decoding its full PCM", async () => {
    const context = new FakeAudioContext()
    const element = new FakeStreamElement()
    const createStreamElement = vi.fn(() => element as unknown as HTMLAudioElement)
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:long-audio")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "long",
        blob: new Blob([new Uint8Array([1, 2, 3])]),
        startTick: 0,
        endTick: 1920,
        offsetSec: 0,
        lengthSec: 600,
        sourceDurationSec: 6476.928,
      },
    ]
    const engine = makeEngine(context, zones, {}, { createStreamElement })

    engine.syncZones()
    await flush()
    expect(context.decodeAudioData).not.toHaveBeenCalled()
    expect(createStreamElement).toHaveBeenCalledTimes(1)
    expect(element.src).toBe("blob:long-audio")

    engine.onPlay(0)
    expect(element.play).toHaveBeenCalledTimes(1)
    expect(element.volume).toBeCloseTo(0.6)
    element.readyState = 1
    element.onloadedmetadata?.()
    engine.onTimeline(
      makeUpdate({
        nowTick: 480,
        currentTick: 480,
        windowStartTick: 480,
        windowEndTick: 960,
      }),
    )
    expect(element.pause).not.toHaveBeenCalled()
    expect(element.play).toHaveBeenCalledTimes(1)
    expect(element.paused).toBe(false)
    expect(element.currentTime).toBeCloseTo(0.5, 6)
    engine.dispose()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:long-audio")
  })

  it("does not pause or restart a playing stream on tempo/rate/context changes", async () => {
    const context = new FakeAudioContext()
    const element = new FakeStreamElement()
    const createStreamElement = vi.fn(() => element as unknown as HTMLAudioElement)
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:long-audio-2")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "long",
        blob: new Blob([new Uint8Array([1, 2, 3])]),
        startTick: 0,
        endTick: 1920,
        offsetSec: 0,
        lengthSec: 600,
        sourceDurationSec: 6476.928,
      },
    ]
    const engine = makeEngine(context, zones, {}, { createStreamElement })

    engine.syncZones()
    await flush()
    engine.onPlay(0)
    element.readyState = 1
    element.onloadedmetadata?.()
    const playCalls = element.play.mock.calls.length

    engine.onTimeline(
      makeUpdate({
        nowTick: 480,
        currentTick: 480,
        windowStartTick: 480,
        windowEndTick: 960,
      }),
    )
    expect(element.currentTime).toBeCloseTo(0.5, 6)

    engine.onTimeline(
      makeUpdate({
        bpm: 240,
        nowTick: 480,
        currentTick: 480,
        windowStartTick: 480,
        windowEndTick: 960,
      }),
    )
    engine.onTimeline(
      makeUpdate({
        bpm: 240,
        playbackRate: 2,
        nowTick: 480,
        currentTick: 480,
        windowStartTick: 480,
        windowEndTick: 960,
      }),
    )
    expect(element.playbackRate).toBe(2)

    ;(engine as unknown as { onStateChange: () => void }).onStateChange()
    engine.onTimeline(
      makeUpdate({
        bpm: 240,
        playbackRate: 2,
        nowTick: 480,
        currentTick: 480,
        windowStartTick: 480,
        windowEndTick: 960,
      }),
    )

    expect(element.pause).not.toHaveBeenCalled()
    expect(element.play).toHaveBeenCalledTimes(playCalls)
    expect(element.paused).toBe(false)
    expect(element.currentTime).toBeCloseTo(0.5, 6)
    engine.dispose()
  })

  it("resumes an already aligned stream without issuing a seek", async () => {
    const context = new FakeAudioContext()
    const element = new FakeStreamElement()
    const createStreamElement = vi.fn(() => element as unknown as HTMLAudioElement)
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:long-audio-3")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "long",
        blob: new Blob([new Uint8Array([1, 2, 3])]),
        startTick: 0,
        endTick: 1920,
        offsetSec: 0,
        lengthSec: 600,
        sourceDurationSec: 6476.928,
      },
    ]
    const engine = makeEngine(context, zones, {}, { createStreamElement })

    engine.syncZones()
    await flush()
    element.readyState = 4
    element.currentTime = 0.5
    const seeksBeforePlay = element.currentTimeSets

    engine.onPlay(480)

    expect(element.currentTimeSets).toBe(seeksBeforePlay)
    expect(element.currentTime).toBe(0.5)
    expect(element.play).toHaveBeenCalledTimes(1)
    expect(element.paused).toBe(false)
    engine.dispose()
  })

  it("prepares a paused stream before playback starts", async () => {
    const context = new FakeAudioContext()
    const element = new FakeStreamElement()
    const createStreamElement = vi.fn(() => element as unknown as HTMLAudioElement)
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:long-audio-4")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "long",
        blob: new Blob([new Uint8Array([1, 2, 3])]),
        startTick: 0,
        endTick: 1920,
        offsetSec: 0,
        lengthSec: 600,
        sourceDurationSec: 6476.928,
      },
    ]
    const engine = makeEngine(context, zones, {}, { createStreamElement })

    engine.syncZones()
    await flush()
    element.readyState = 4
    engine.prepareStreams(480)

    expect(element.currentTime).toBeCloseTo(0.5, 6)
    expect(element.currentTimeSets).toBe(1)
    expect(element.play).not.toHaveBeenCalled()

    engine.onPlay(480)
    expect(element.currentTimeSets).toBe(1)
    expect(element.play).toHaveBeenCalledTimes(1)
    engine.dispose()
  })

  it("applies per-zone speed to buffer scheduling and source rate", async () => {
    const context = new FakeAudioContext()
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "fast",
        blob: new Blob([new Uint8Array([1, 2, 3])]),
        startTick: 0,
        endTick: 1920,
        offsetSec: 1,
        lengthSec: 3,
        speed: 2,
      },
    ]
    const engine = makeEngine(context, zones)

    engine.onPlay(480)
    await flush()
    engine.onTimeline(
      makeUpdate({
        nowTick: 480,
        windowStartTick: 480,
        windowEndTick: 960,
      }),
    )

    const source = context.sources[0]
    expect(source).toBeDefined()
    expect(source.start.mock.calls[0]?.slice(0, 3)).toEqual([0, 2, 5])
    expect(source.playbackRate.value).toBe(2)
    engine.dispose()
  })

  it("applies per-zone speed to streaming elements", async () => {
    const context = new FakeAudioContext()
    const element = new FakeStreamElement()
    const createStreamElement = vi.fn(() => element as unknown as HTMLAudioElement)
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fast-stream")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "long-fast",
        blob: new Blob([new Uint8Array([1, 2, 3])]),
        startTick: 0,
        endTick: 1920,
        offsetSec: 0,
        lengthSec: 600,
        speed: 1.5,
        sourceDurationSec: 6476.928,
      },
    ]
    const engine = makeEngine(context, zones, {}, { createStreamElement })

    engine.syncZones()
    await flush()
    expect(element.playbackRate).toBe(1.5)
    engine.dispose()
  })

  it("reports the initial media metadata duration once", async () => {
    const context = new FakeAudioContext()
    const element = new FakeStreamElement()
    element.duration = 6476.928
    const createStreamElement = vi.fn(
      () => element as unknown as HTMLAudioElement,
    )
    const onInitialDuration = vi.fn()
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:initial-duration")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "long",
        blob: new Blob([new Uint8Array([1, 2, 3])]),
        startTick: 0,
        endTick: 576000,
        offsetSec: 0,
        lengthSec: 600,
        sourceDurationSec: 6476.928,
      },
    ]
    const engine = makeEngine(
      context,
      zones,
      {},
      { createStreamElement, onInitialDuration },
    )

    engine.syncZones()
    await flush()
    element.onloadedmetadata?.()
    expect(onInitialDuration).toHaveBeenCalledWith("long", 6476.928)
    element.onloadedmetadata?.()
    expect(onInitialDuration).toHaveBeenCalledTimes(1)
    engine.dispose()
  })

  it("falls back to streaming when decoding fails", async () => {
    const context = new FakeAudioContext()
    context.decodeAudioData.mockRejectedValueOnce(new Error("too much PCM"))
    const element = new FakeStreamElement()
    const createStreamElement = vi.fn(() => element as unknown as HTMLAudioElement)
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fallback")
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const zones: AudioZonePlaybackSpec[] = [
      {
        id: "short",
        blob: new Blob([new Uint8Array([4, 5, 6])]),
        startTick: 0,
        endTick: 1920,
        offsetSec: 0,
        lengthSec: 10,
      },
    ]
    const engine = makeEngine(context, zones, {}, { createStreamElement })

    engine.syncZones()
    await flush()
    await flush()
    expect(context.decodeAudioData).toHaveBeenCalledTimes(1)
    expect(createStreamElement).toHaveBeenCalledTimes(1)
    expect(element.src).toBe("blob:fallback")
    engine.dispose()
  })

  it("uses streaming for long source files and oversized blobs", () => {
    expect(
      shouldStreamAudioZone({
        blob: new Blob([new Uint8Array([1])]),
        lengthSec: 185,
        sourceDurationSec: 185,
      }),
    ).toBe(false)
    expect(
      shouldStreamAudioZone({
        blob: new Blob([new Uint8Array([1])]),
        lengthSec: 600,
        sourceDurationSec: 6476,
      }),
    ).toBe(true)
    expect(
      shouldStreamAudioZone({
        blob: { size: 64 * 1024 * 1024 } as Blob,
        lengthSec: 60,
      }),
    ).toBe(true)
  })
})

function makeEngine(
  context: FakeAudioContext,
  zones: AudioZonePlaybackSpec[],
  mix: Record<string, { gain: number; audible: boolean }> = {},
  extra: Partial<AudioZoneEngineOptions> = {},
) {
  const options: AudioZoneEngineOptions = {
    context: context as unknown as AudioContext,
    getZones: () => zones,
    getMix: () => mix,
    getVolumes: () => ({ audioVol: 0.6, masterVol: 1 }),
    getSecondsAtTick: (tick) => (tick / 480) * 0.5,
    ...extra,
  }
  return new AudioZoneEngine(options)
}
