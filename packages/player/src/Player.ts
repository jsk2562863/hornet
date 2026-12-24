import { type Observable, ObservableValue } from "@signal-app/observable"
import range from "lodash/range.js"
import throttle from "lodash/throttle.js"
import { type AnyEvent, MIDIControlEvents } from "midifile-ts"
import { EventScheduler, type EventSchedulerSource } from "./EventScheduler.js"
import { controllerMidiEvent, gsResetMidiEvent } from "./MidiEventFactory.js"
import type { PlayerEvent } from "./PlayerEvent.js"
import type { SendableEvent, SynthOutput } from "./SynthOutput.js"
import type { DistributiveOmit } from "./types.js"

export interface LoopSetting {
  begin: number
  end: number
  enabled: boolean
}

/** A monotonic clock in seconds, normally the shared AudioContext. */
export interface PlayerClock {
  readonly currentTime: number
}

export interface PlayerTimelineUpdate {
  timestamp: number
  timebase: number
  bpm: number
  playbackRate: number
  loop: LoopSetting | null
  windowStartTick: number
  windowEndTick: number
  nowTick: number
  currentTick: number
  jump: { fromTick: number; toTick: number } | null
  shouldStop: boolean
}

export interface PlayerTimelineListener {
  onPlay?(tick: number): void
  onTimeline?(update: PlayerTimelineUpdate): void
  onStop?(): void
}

const TIMER_INTERVAL = 50
const LOOK_AHEAD_TIME = 50
export const DEFAULT_TEMPO = 120

export type IEventSource = EventSchedulerSource<PlayerEvent>

export class Player {
  private scheduler: EventScheduler<PlayerEvent> | null = null
  private interval: number | null = null
  /** stop() 是被调用方主动请求的停止（暂停/停止/重置） */
  private _stopRequested = false
  /** 最近一次停止是否由播放到终点自然触发 */
  private _stoppedAtEnd = false

  private readonly _currentTempo = new ObservableValue(DEFAULT_TEMPO)
  private readonly _currentTick = new ObservableValue(0)
  private readonly _isPlaying = new ObservableValue(false)
  private readonly _loop = new ObservableValue<LoopSetting | null>(null)

  disableSeek: boolean = false

  readonly onPositionChanged: Observable
  readonly onIsPlayingChanged: Observable
  readonly onLoopChanged: Observable

  constructor(
    private readonly output: SynthOutput,
    private readonly eventSource: IEventSource,
    private readonly clock?: PlayerClock,
  ) {
    this.onPositionChanged = this._currentTick.onChanged
    this.onIsPlayingChanged = this._isPlaying.onChanged
    this.onLoopChanged = this._loop.onChanged
  }

  /** 播放终点覆盖（用于音频比 MIDI 长的工程） */
  private _endTick: number | null = null

  private timelineListener: PlayerTimelineListener | null = null

  setTimelineListener(listener: PlayerTimelineListener | null): () => void {
    this.timelineListener = listener
    return () => {
      if (this.timelineListener === listener) {
        this.timelineListener = null
      }
    }
  }

  setEndTick = (tick: number | null) => {
    this._endTick = tick
  }

  private effectiveEndOfSong() {
    return Math.max(this.eventSource.endOfSong, this._endTick ?? 0)
  }

  private wrapEventSource() {
    const src = this.eventSource
    const self = this
    return new Proxy(src as object, {
      get(target, prop) {
        if (prop === "endOfSong") {
          return self.effectiveEndOfSong()
        }
        const value = Reflect.get(target, prop, target)
        return typeof value === "function" ? value.bind(target) : value
      },
    }) as typeof src
  }

  play = () => {
    if (this.isPlaying) {
      console.warn("called play() while playing. aborted.")
      return
    }

    this._stopRequested = false
    this._stoppedAtEnd = false
    this.scheduler = new EventScheduler<PlayerEvent>(
      this.wrapEventSource(),
      () => this.allNotesOffEvents(),
      () => this.allSoundsOffEvents(),
      this._currentTick.value,
      TIMER_INTERVAL + LOOK_AHEAD_TIME,
    )
    this._isPlaying.set(true)
    this.output.activate()
    this.interval = window.setInterval(() => this._onTimer(), TIMER_INTERVAL)
    this.output.activate()
    this.timelineListener?.onPlay?.(this._currentTick.value)
  }

  set position(tick: number) {
    if (!Number.isInteger(tick)) {
      console.warn("Player.tick should be an integer", tick)
    }
    if (this.disableSeek) {
      return
    }
    tick = Math.min(Math.max(Math.floor(tick), 0), this.effectiveEndOfSong())
    this.scheduler?.scheduleSeek(tick)
    this._currentTick.set(tick)
  }

  get position() {
    return this._currentTick.value
  }

  get isPlaying() {
    return this._isPlaying.value
  }

  /** 最近一次停止是否因播放到终点自然发生（区别于手动暂停/停止） */
  get stoppedAtEnd() {
    return this._stoppedAtEnd
  }

  get loop(): LoopSetting | null {
    return this._loop.value
  }

  set loop(value: LoopSetting | null) {
    this._loop.set(value)
  }

  get numberOfChannels() {
    return 16
  }

  allSoundsOffChannel = (ch: number) => {
    this.scheduler?.enqueueEvents([
      {
        ...controllerMidiEvent(0, ch, MIDIControlEvents.ALL_SOUNDS_OFF, 0),
        trackId: null,
      },
    ])
  }

  allSoundsOff = () => {
    for (const ch of range(0, this.numberOfChannels)) {
      this.allSoundsOffChannel(ch)
    }
  }

  allSoundsOffExclude = (channel: number) => {
    for (const ch of range(0, this.numberOfChannels)) {
      if (ch !== channel) {
        this.allSoundsOffChannel(ch)
      }
    }
  }

  private allNotesOffEvents(): DistributiveOmit<PlayerEvent, "tick">[] {
    return range(0, this.numberOfChannels).map((ch) => ({
      ...controllerMidiEvent(0, ch, MIDIControlEvents.ALL_NOTES_OFF, 0),
      trackId: null, // do not mute
    }))
  }

  private allSoundsOffEvents(): DistributiveOmit<PlayerEvent, "tick">[] {
    return range(0, this.numberOfChannels).map((ch) => ({
      ...controllerMidiEvent(0, ch, MIDIControlEvents.ALL_SOUNDS_OFF, 0),
      trackId: null, // do not mute
    }))
  }

  private resetControllers() {
    // RP-15 controller reset (it does not do a full reset)
    for (const ch of range(0, this.numberOfChannels)) {
      this.sendEvent(
        controllerMidiEvent(0, ch, MIDIControlEvents.RESET_CONTROLLERS, 0x7f),
      )
    }
    // Full GS reset
    this.sendEvent(
      gsResetMidiEvent(0, [
        0x41, // Roland
        0x10, // Device ID (defaults to 16 on Roland)
        0x42, // GS
        0x12, // Command ID (DT1)
        0x40, // System parameter - Address
        0x00, // Global parameter -  Address
        0x7f, // GS Change - Address
        0x00, // Turn on - Data
        0x41, // Checksum
        0xf7, // End of exclusive
      ]),
    )
  }

  stop = () => {
    this._stopRequested = true
    this.scheduler?.scheduleStop()
    // prevent a pending throttled sync from overwriting a position set right after stop()
    this.syncPosition.cancel()
  }

  private finalizeStop(naturalEnd: boolean) {
    this._stoppedAtEnd = naturalEnd
    this.scheduler = null
    this._isPlaying.set(false)
    this.timelineListener?.onStop?.()

    if (this.interval !== null) {
      clearInterval(this.interval)
      this.interval = null
    }
  }

  reset = () => {
    this.resetControllers()
    this.stop()
    this._currentTick.set(0)
  }

  get currentTempo() {
    return this._currentTempo.value
  }

  set currentTempo(value: number) {
    this._currentTempo.set(value)
  }

  // delayTime: seconds, timestampNow: milliseconds
  sendEvent = (
    event: SendableEvent,
    delayTime: number = 0,
    timestampNow: number = this.nowMs(),
    trackId?: number,
  ) => {
    this.output.sendEvent(event, delayTime, timestampNow, trackId)
  }

  private syncPosition = throttle(() => {
    if (this.scheduler !== null) {
      // 用实际播放位置，不用 look-ahead 终点，否则播放头/外部音频会比 MIDI 提前约 100ms
      this._currentTick.set(this.scheduler.currentTick)
    }
  }, 50)

  private applyPlayerEvent(
    e: DistributiveOmit<AnyEvent, "deltaTime" | "channel">,
  ) {
    if (e.type !== "channel" && "subtype" in e) {
      switch (e.subtype) {
        case "setTempo":
          this._currentTempo.set(60000000 / e.microsecondsPerBeat)
          break
        default:
          break
      }
    }
  }

  /** 播放倍速：0.1–2.0，只影响调度速度，不改工程 tempo */
  playbackRate = 1

  private nowMs() {
    return this.clock !== undefined
      ? this.clock.currentTime * 1000
      : performance.now()
  }

  private _onTimer() {
    if (this.scheduler === null) {
      return
    }

    // Position advances from the audio clock when one is supplied. The
    // soundfont output schedules its events against that same clock.
    const timestamp = this.nowMs()
    const bpm = this._currentTempo.value * (this.playbackRate || 1)

    this.scheduler.loop = this.loop?.enabled ? this.loop : null
    const result = this.scheduler.readNextEvents(bpm, timestamp)
    const { events, shouldStop } = result

    events.forEach(({ event: e, timestamp: time }) => {
      if (
        e.type === "channel" ||
        e.type === "sysEx" ||
        e.type === "dividedSysEx"
      ) {
        const delayTime = (time - timestamp) / 1000
        this.sendEvent(e, delayTime, timestamp, e.trackId ?? undefined)
      } else {
        this.applyPlayerEvent(e)
      }
    })

    this.timelineListener?.onTimeline?.({
      timestamp,
      timebase: this.scheduler.timebase,
      bpm,
      playbackRate: this.playbackRate || 1,
      loop: this.loop,
      windowStartTick: result.windowStartTick,
      windowEndTick: result.windowEndTick,
      nowTick: result.nowTick,
      currentTick: result.currentTick,
      jump: result.jump,
      shouldStop,
    })

    if (shouldStop) {
      const naturalEnd = !this._stopRequested
      this.finalizeStop(naturalEnd)
      this._stopRequested = false
    }

    this.syncPosition()
  }

  // convenience methods

  playOrPause = () => {
    if (this.isPlaying) {
      this.stop()
    } else {
      this.play()
    }
  }

  setLoopBegin = (tick: number) => {
    this.loop = {
      end: Math.max(tick, this.loop?.end ?? tick),
      enabled: this.loop?.enabled ?? false,
      begin: tick,
    }
  }

  setLoopEnd = (tick: number) => {
    this.loop = {
      begin: Math.min(tick, this.loop?.begin ?? tick),
      enabled: this.loop?.enabled ?? false,
      end: tick,
    }
  }

  toggleEnableLoop = () => {
    if (this.loop === null) {
      return
    }
    this.loop = { ...this.loop, enabled: !this.loop.enabled }
  }
}
