import type {
  PlayerTimelineListener,
  PlayerTimelineUpdate,
} from "@signal-app/player"

/**
 * Audio zones are scheduled on the same AudioContext timebase as the player.
 * No HTMLAudioElement time is read or corrected during playback.
 */
export type AudioZonePlaybackSpec = {
  id: string
  blob: Blob
  startTick: number
  endTick: number
  offsetSec: number
  lengthSec: number
  /** Playback speed for this clip (higher = shorter timeline duration). */
  speed?: number
  /** Full duration of the underlying source file (not the trimmed zone). */
  sourceDurationSec?: number
  /** Original file name, used to infer a MIME type for streaming URLs. */
  sourceName?: string
}

export type AudioZoneMixInfo = {
  gain: number
  audible: boolean
}

export interface AudioZoneEngineOptions {
  context: AudioContext
  getZones: () => AudioZonePlaybackSpec[]
  getMix: () => Record<string, AudioZoneMixInfo>
  getVolumes: () => { audioVol: number; masterVol: number }
  getSecondsAtTick: (tick: number) => number
  onDecodeError?: (zoneId: string, error: unknown) => void
  /**
   * Reports the duration the media element initially exposes in its
   * metadata. Used to repair estimates that were inflated by browsers'
   * dynamic VBR duration heuristics.
   */
  onInitialDuration?: (zoneId: string, durationSec: number) => void
  /** Injectable HTML audio element factory, mainly for tests. */
  createStreamElement?: () => HTMLAudioElement | null
}

type CachedBuffer = {
  buffer: AudioBuffer
  bytes: number
  lastUsed: number
}

type LiveSource = {
  zoneId: string
  blob: Blob
  node: AudioBufferSourceNode
  speed: number
}

type StreamSource = {
  zoneId: string
  blob: Blob
  element: HTMLAudioElement
  url: string
  pendingSeekSec: number | null
  lastPlayAttempt: number
  errorReported: boolean
  volumeScale: number
  fadeTimer: number | null
  metadataReported: boolean
}

type ZoneSnapshot = {
  blob: Blob
  startTick: number
  endTick: number
  offsetSec: number
  lengthSec: number
  speed?: number
  sourceDurationSec?: number
  sourceName?: string
}

// Decoded PCM is much larger than the compressed files. Keep a bounded cache
// and release it when tabs/zones disappear or when not currently needed.
const MAX_DECODED_BYTES = 256 * 1024 * 1024
const DECODE_RETRY_MS = 4000
const STREAM_MIN_DURATION_SEC = 10 * 60
const STREAM_MIN_BLOB_BYTES = 64 * 1024 * 1024
const STREAM_DRIFT_SEC = 0.18
const STREAM_FADE_MS = 30

const zoneSpeed = (zone: Pick<AudioZonePlaybackSpec, "speed">) =>
  zone.speed !== undefined && Number.isFinite(zone.speed) && zone.speed > 0
    ? zone.speed
    : 1

const audioMimeTypeFromName = (name: string | undefined): string | null => {
  if (!name) return null
  const lower = name.toLowerCase()
  if (lower.endsWith(".mp3")) return "audio/mpeg"
  if (lower.endsWith(".wav")) return "audio/wav"
  if (lower.endsWith(".flac")) return "audio/flac"
  if (lower.endsWith(".ogg") || lower.endsWith(".oga")) return "audio/ogg"
  if (lower.endsWith(".m4a") || lower.endsWith(".aac")) return "audio/mp4"
  if (lower.endsWith(".opus")) return "audio/ogg; codecs=opus"
  if (lower.endsWith(".webm")) return "audio/webm"
  return null
}

export const shouldStreamAudioZone = (
  zone: Pick<AudioZonePlaybackSpec, "blob" | "lengthSec" | "sourceDurationSec">,
): boolean =>
  (zone.sourceDurationSec ?? zone.lengthSec) >= STREAM_MIN_DURATION_SEC ||
  zone.blob.size >= STREAM_MIN_BLOB_BYTES

export class AudioZoneEngine implements PlayerTimelineListener {
  // Key decoded PCM by blob identity so trimmed/split zones sharing one file
  // reference the same AudioBuffer instead of decoding copies.
  private buffers = new Map<Blob, CachedBuffer>()
  private decoding = new Set<Blob>()
  private decodeQueue: Blob[] = []
  private decodeRunning = false
  private failures = new Map<Blob, number>()
  private fallbackStreamBlobs = new Set<Blob>()
  private streamingBlobs = new Set<Blob>()
  private streamElements = new Map<string, StreamSource>()
  private gains = new Map<string, GainNode>()
  private liveSources = new Set<LiveSource>()
  private zoneSnapshot = new Map<string, ZoneSnapshot>()
  private totalBytes = 0
  private cacheClock = 0
  private disposed = false
  private playing = false
  private firstUpdate = false
  private resyncPending = false
  private streamResyncPending = false
  private playbackRate = 1
  private baseTempo: number | null = null

  constructor(private readonly options: AudioZoneEngineOptions) {
    this.options.context.addEventListener("statechange", this.onStateChange)
  }

  /** Called whenever the active tab's zone definitions change. */
  syncZones() {
    if (this.disposed) {
      return
    }
    const zones = this.options.getZones()
    const nextSnapshot = new Map<string, ZoneSnapshot>()
    let changed = zones.length !== this.zoneSnapshot.size
    let streamAnchorChanged = false

    for (const zone of zones) {
      const next: ZoneSnapshot = {
        blob: zone.blob,
        startTick: zone.startTick,
        endTick: zone.endTick,
        offsetSec: zone.offsetSec,
        lengthSec: zone.lengthSec,
        ...(zone.speed !== undefined ? { speed: zone.speed } : {}),
        ...(zone.sourceDurationSec !== undefined
          ? { sourceDurationSec: zone.sourceDurationSec }
          : {}),
        ...(zone.sourceName !== undefined
          ? { sourceName: zone.sourceName }
          : {}),
      }
      nextSnapshot.set(zone.id, next)
      const previous = this.zoneSnapshot.get(zone.id)
      const anchorChanged =
        previous === undefined ||
        previous.blob !== next.blob ||
        previous.startTick !== next.startTick ||
        previous.offsetSec !== next.offsetSec ||
        (previous !== undefined && zoneSpeed(previous) !== zoneSpeed(zone))
      if (anchorChanged) streamAnchorChanged = true
      if (
        anchorChanged ||
        previous?.endTick !== next.endTick ||
        previous?.lengthSec !== next.lengthSec ||
        previous?.sourceDurationSec !== next.sourceDurationSec ||
        previous?.sourceName !== next.sourceName
      ) {
        changed = true
      }
    }
    this.zoneSnapshot = nextSnapshot

    const activeIds = new Set(zones.map((z) => z.id))
    const zoneById = new Map(zones.map((zone) => [zone.id, zone]))
    const streamingBlobs = new Set<Blob>()
    for (const zone of zones) {
      if (
        shouldStreamAudioZone(zone) ||
        this.fallbackStreamBlobs.has(zone.blob)
      ) {
        streamingBlobs.add(zone.blob)
      }
    }
    this.streamingBlobs = streamingBlobs

    // Stop and release everything belonging to zones that no longer exist.
    for (const live of [...this.liveSources]) {
      if (!activeIds.has(live.zoneId) || streamingBlobs.has(live.blob)) {
        this.stopLiveSource(live)
      }
    }
    for (const [id, gain] of [...this.gains]) {
      const zone = zoneById.get(id)
      if (zone === undefined || streamingBlobs.has(zone.blob)) {
        try {
          gain.disconnect()
        } catch {
          // already disconnected
        }
        this.gains.delete(id)
      }
    }
    for (const [id, stream] of [...this.streamElements]) {
      const zone = zoneById.get(id)
      if (
        zone === undefined ||
        !streamingBlobs.has(zone.blob) ||
        zone.blob !== stream.blob
      ) {
        this.disposeStream(id, stream)
      }
    }
    const activeBlobs = new Set(zones.map((z) => z.blob))
    for (const blob of [...this.buffers.keys()]) {
      if (!activeBlobs.has(blob) || streamingBlobs.has(blob)) {
        this.deleteCachedBuffer(blob)
      }
    }
    for (const blob of [...this.failures.keys()]) {
      if (!activeBlobs.has(blob) || streamingBlobs.has(blob)) {
        this.failures.delete(blob)
      }
    }

    if (changed && this.playing) {
      this.resyncPending = true
    }
    if (streamAnchorChanged && this.playing) {
      this.streamResyncPending = true
    }

    for (const zone of zones) {
      if (streamingBlobs.has(zone.blob)) {
        this.ensureStream(zone)
      } else {
        this.ensureBuffer(zone)
      }
    }
  }

  refreshMix() {
    for (const [id, gain] of this.gains) {
      this.applyGain(id, gain)
    }
    for (const stream of this.streamElements.values()) {
      this.applyStreamVolume(stream)
    }
  }

  private supportsStreamFade(element: HTMLAudioElement) {
    return (
      typeof window !== "undefined" &&
      typeof window.setInterval === "function" &&
      typeof HTMLMediaElement !== "undefined" &&
      element instanceof HTMLMediaElement
    )
  }

  private applyStreamVolume(stream: StreamSource) {
    const volume = Math.max(
      0,
      Math.min(1, this.gainValue(stream.zoneId) * stream.volumeScale),
    )
    if (stream.element.volume !== volume) {
      stream.element.volume = volume
    }
  }

  private cancelStreamFade(stream: StreamSource, reset = true) {
    if (stream.fadeTimer !== null) {
      clearInterval(stream.fadeTimer)
      stream.fadeTimer = null
    }
    if (reset) {
      stream.volumeScale = 1
      this.applyStreamVolume(stream)
    }
  }

  private fadeInStream(stream: StreamSource) {
    if (!this.playing || stream.element.paused) {
      return
    }
    this.cancelStreamFade(stream, false)
    if (!this.supportsStreamFade(stream.element)) {
      this.cancelStreamFade(stream, true)
      return
    }
    const startedAt = performance.now()
    const startScale = stream.volumeScale
    stream.fadeTimer = window.setInterval(() => {
      if (!this.playing || stream.element.paused) {
        this.cancelStreamFade(stream, true)
        return
      }
      const progress = Math.min(
        1,
        (performance.now() - startedAt) / STREAM_FADE_MS,
      )
      stream.volumeScale = startScale + (1 - startScale) * progress
      this.applyStreamVolume(stream)
      if (progress >= 1) {
        this.cancelStreamFade(stream, true)
      }
    }, 4)
  }

  private fadeOutAndPauseStream(stream: StreamSource) {
    const element = stream.element
    if (element.paused) {
      this.cancelStreamFade(stream, true)
      return
    }
    if (!this.supportsStreamFade(element)) {
      this.cancelStreamFade(stream, true)
      try {
        element.pause()
      } catch {
        // ignore
      }
      return
    }
    this.cancelStreamFade(stream, false)
    const startedAt = performance.now()
    const startScale = stream.volumeScale
    stream.fadeTimer = window.setInterval(() => {
      const progress = Math.min(
        1,
        (performance.now() - startedAt) / STREAM_FADE_MS,
      )
      stream.volumeScale = startScale * (1 - progress)
      this.applyStreamVolume(stream)
      if (progress >= 1) {
        this.cancelStreamFade(stream, false)
        try {
          element.pause()
        } catch {
          // ignore
        }
        stream.volumeScale = 1
        this.applyStreamVolume(stream)
      }
    }, 4)
  }

  onPlay(_tick: number) {
    if (this.disposed) {
      return
    }
    this.stopAll(undefined)
    this.playing = true
    this.firstUpdate = true
    this.resyncPending = false
    // Do not force a seek here. If the element is still aligned with the
    // paused transport, keeping its current position avoids a start/resume
    // click; a real seek is detected by the normal drift check below.
    this.streamResyncPending = false
    void this.options.context.resume().catch((err) => {
      console.warn("audio zone context resume:", err)
    })
    this.syncZones()
    this.syncStreamingZones(this.options.getZones(), _tick)
  }

  onTimeline(update: PlayerTimelineUpdate) {
    if (this.disposed || !this.playing) {
      return
    }
    if (update.shouldStop) {
      // The Player calls onStop immediately after this update. Let onStop fade
      // streaming audio out instead of cutting it here.
      return
    }

    const zones = this.options.getZones()
    const rateChanged = update.playbackRate !== this.playbackRate
    this.playbackRate = update.playbackRate > 0 ? update.playbackRate : 1
    const baseTempo =
      this.playbackRate > 0 ? update.bpm / this.playbackRate : update.bpm
    if (
      this.baseTempo !== null &&
      Math.abs(this.baseTempo - baseTempo) > 1e-6
    ) {
      // A tempo change changes tick<->seconds mapping mid-stream. Re-anchor
      // Web Audio buffer sources on the next window; streaming elements run
      // on their own clock and must keep playing without a seek.
      this.resyncPending = true
    }
    this.baseTempo = baseTempo
    if (rateChanged) {
      for (const live of this.liveSources) {
        live.node.playbackRate.value = this.playbackRate * live.speed
      }
    }

    const fullReschedule = this.firstUpdate || this.resyncPending
    if (fullReschedule) {
      // Only the Web Audio buffer sources need rescheduling. A streaming
      // <audio> element is already running on its own clock; pausing and
      // seeking it here makes an audible gap/pop at startup and tempo changes.
      this.stopLiveSources()
      this.firstUpdate = false
      this.resyncPending = false
    }

    const jump = update.jump
    if (jump !== null) {
      this.streamResyncPending = true
    }
    const nowWhen = this.options.context.currentTime
    const preEndTick = jump ? jump.fromTick : update.windowEndTick
    const rangeStart = fullReschedule ? update.nowTick : update.windowStartTick

    if (fullReschedule) {
      this.scheduleActiveZones(zones, update.nowTick, nowWhen)
    }
    this.scheduleZoneStarts(
      zones,
      rangeStart,
      preEndTick,
      update.nowTick,
      update,
    )
    this.syncStreamingZones(zones, update.currentTick)

    if (jump === null) {
      return
    }

    const jumpWhen =
      nowWhen +
      Math.max(
        0,
        this.ticksToSeconds(
          jump.fromTick - update.nowTick,
          update.bpm,
          update.timebase,
        ),
      )
    this.stopAll(jumpWhen)

    this.scheduleActiveZones(zones, jump.toTick, jumpWhen)
    this.scheduleZoneStarts(
      zones,
      jump.toTick,
      update.windowEndTick,
      update.currentTick,
      update,
    )
  }

  onStop() {
    this.playing = false
    this.firstUpdate = false
    this.resyncPending = false
    this.streamResyncPending = false
    this.baseTempo = null
    this.stopLiveSources()
    for (const stream of this.streamElements.values()) {
      this.fadeOutAndPauseStream(stream)
    }
  }

  /**
   * Position streaming elements for a paused transport without starting
   * playback. Doing this before the user presses play avoids an audible seek
   * at the start of the next playback run.
   */
  prepareStreams(tick: number) {
    if (this.disposed || this.playing) {
      return
    }
    const zones = this.options.getZones()
    const zoneById = new Map(zones.map((zone) => [zone.id, zone]))
    for (const [id, stream] of this.streamElements) {
      if (stream.fadeTimer !== null) {
        continue
      }
      const zone = zoneById.get(id)
      if (zone === undefined) {
        continue
      }
      const element = stream.element
      if (!element.paused) {
        element.pause()
      }
      const active = zone.startTick <= tick && tick < zone.endTick
      const consumed = active ? this.consumedSeconds(zone, tick) : -1
      if (!active || consumed < 0 || consumed >= zone.lengthSec) {
        continue
      }
      const speed = zoneSpeed(zone)
      const expectedSec = zone.offsetSec + consumed * speed
      if (element.readyState >= 1) {
        if (Math.abs(element.currentTime - expectedSec) > 0.02) {
          try {
            element.currentTime = Math.max(0, expectedSec)
            stream.pendingSeekSec = null
          } catch {
            stream.pendingSeekSec = expectedSec
          }
        } else {
          stream.pendingSeekSec = null
        }
      } else {
        stream.pendingSeekSec = expectedSec
      }
    }
  }

  dispose() {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.playing = false
    this.stopAll(undefined)
    this.options.context.removeEventListener("statechange", this.onStateChange)
    for (const gain of this.gains.values()) {
      try {
        gain.disconnect()
      } catch {
        // already disconnected
      }
    }
    this.gains.clear()
    this.buffers.clear()
    this.decoding.clear()
    this.decodeQueue = []
    this.failures.clear()
    this.fallbackStreamBlobs.clear()
    this.streamingBlobs.clear()
    for (const [id, stream] of [...this.streamElements]) {
      this.disposeStream(id, stream)
    }
    this.zoneSnapshot.clear()
    this.totalBytes = 0
  }

  private onStateChange = () => {
    if (this.disposed || !this.playing) {
      return
    }
    if (this.options.context.state === "running") {
      // If playback was interrupted, re-align the Web Audio buffers on the
      // next timeline tick. Streaming elements stay uninterrupted.
      this.resyncPending = true
    }
  }

  private get context() {
    return this.options.context
  }

  private ticksToSeconds(ticks: number, bpm: number, timebase: number) {
    if (!(bpm > 0) || !(timebase > 0)) {
      return 0
    }
    return (ticks / timebase) * (60 / bpm)
  }

  private ensureBuffer(zone: AudioZonePlaybackSpec): AudioBuffer | null {
    if (this.streamingBlobs.has(zone.blob)) {
      return null
    }
    const cached = this.buffers.get(zone.blob)
    if (cached !== undefined) {
      cached.lastUsed = ++this.cacheClock
      return cached.buffer
    }

    const failedAt = this.failures.get(zone.blob)
    if (failedAt !== undefined && Date.now() - failedAt < DECODE_RETRY_MS) {
      return null
    }

    this.startDecode(zone)
    return null
  }

  private canCreateStreamElement() {
    return (
      this.options.createStreamElement !== undefined ||
      typeof Audio !== "undefined"
    )
  }

  private createStreamElement(): HTMLAudioElement | null {
    try {
      if (this.options.createStreamElement !== undefined) {
        return this.options.createStreamElement()
      }
      return typeof Audio !== "undefined" ? new Audio() : null
    } catch {
      return null
    }
  }

  private ensureStream(zone: AudioZonePlaybackSpec): StreamSource | null {
    const existing = this.streamElements.get(zone.id)
    if (existing !== undefined && existing.blob === zone.blob) {
      existing.element.playbackRate = this.playbackRate * zoneSpeed(zone)
      this.applyStreamVolume(existing)
      return existing
    }
    if (existing !== undefined) {
      this.disposeStream(zone.id, existing)
    }
    const element = this.createStreamElement()
    if (element === null) {
      return null
    }
    let url: string
    try {
      const mimeType =
        zone.blob.type || audioMimeTypeFromName(zone.sourceName)
      const sourceBlob =
        mimeType && !zone.blob.type
          ? new Blob([zone.blob], { type: mimeType })
          : zone.blob
      url = URL.createObjectURL(sourceBlob)
    } catch (error) {
      this.options.onDecodeError?.(zone.id, error)
      return null
    }
    const stream: StreamSource = {
      zoneId: zone.id,
      blob: zone.blob,
      element,
      url,
      pendingSeekSec: null,
      lastPlayAttempt: 0,
      errorReported: false,
      volumeScale: 1,
      fadeTimer: null,
      metadataReported: false,
    }
    element.preload = "auto"
    element.playbackRate = this.playbackRate * zoneSpeed(zone)
    this.applyStreamVolume(stream)
    element.onloadedmetadata = () => {
      if (!stream.metadataReported) {
        stream.metadataReported = true
        if (Number.isFinite(element.duration) && element.duration > 0) {
          this.options.onInitialDuration?.(zone.id, element.duration)
        }
      }
      if (stream.pendingSeekSec === null) {
        return
      }
      try {
        element.currentTime = Math.max(0, stream.pendingSeekSec)
        stream.pendingSeekSec = null
      } catch {
        // The next timeline tick will retry once metadata is available.
      }
    }
    element.onerror = () => {
      if (stream.errorReported) {
        return
      }
      stream.errorReported = true
      this.options.onDecodeError?.(
        stream.zoneId,
        new Error("audio stream playback failed"),
      )
    }
    element.src = url
    element.load()
    if (
      typeof document !== "undefined" &&
      document.body !== null &&
      typeof HTMLMediaElement !== "undefined" &&
      element instanceof HTMLMediaElement
    ) {
      element.style.display = "none"
      element.setAttribute("data-audio-zone-stream", zone.id)
      document.body.appendChild(element)
    }
    this.streamElements.set(zone.id, stream)
    if (this.playing) {
      this.streamResyncPending = true
    }
    return stream
  }

  private disposeStream(zoneId: string, stream: StreamSource) {
    this.cancelStreamFade(stream, true)
    try {
      stream.element.pause()
    } catch {
      // ignore
    }
    stream.element.onloadedmetadata = null
    stream.element.onerror = null
    try {
      stream.element.removeAttribute("src")
      stream.element.load()
    } catch {
      // ignore
    }
    if (stream.element.isConnected) {
      stream.element.remove()
    }
    try {
      URL.revokeObjectURL(stream.url)
    } catch {
      // ignore
    }
    this.streamElements.delete(zoneId)
  }

  private syncStreamingZones(
    zones: AudioZonePlaybackSpec[],
    currentTick: number,
  ) {
    if (this.disposed || !this.playing) {
      return
    }
    const zoneById = new Map(zones.map((zone) => [zone.id, zone]))
    for (const [id, stream] of this.streamElements) {
      const zone = zoneById.get(id)
      if (zone === undefined) {
        continue
      }
      const element = stream.element
      const active =
        zone.startTick <= currentTick && currentTick < zone.endTick
      if (!active) {
        if (!element.paused) {
          element.pause()
        }
        continue
      }
      const consumed = this.consumedSeconds(zone, currentTick)
      if (consumed < 0 || consumed >= zone.lengthSec) {
        if (!element.paused) {
          element.pause()
        }
        continue
      }
      const speed = zoneSpeed(zone)
      const expectedSec = zone.offsetSec + consumed * speed
      const elementRate = this.playbackRate * speed
      if (element.playbackRate !== elementRate) {
        element.playbackRate = elementRate
      }
      this.applyStreamVolume(stream)

      const resync =
        this.streamResyncPending ||
        Math.abs(element.currentTime - expectedSec) > STREAM_DRIFT_SEC
      if (resync) {
        if (element.readyState >= 1) {
          try {
            element.currentTime = Math.max(0, expectedSec)
            stream.pendingSeekSec = null
          } catch {
            stream.pendingSeekSec = expectedSec
          }
        } else {
          stream.pendingSeekSec = expectedSec
        }
      }

      if (element.paused && !element.ended) {
        const now = Date.now()
        if (now - stream.lastPlayAttempt > 400) {
          stream.lastPlayAttempt = now
          if (this.supportsStreamFade(element)) {
            this.cancelStreamFade(stream, false)
            stream.volumeScale = 0
            this.applyStreamVolume(stream)
          }
          const playPromise = element.play()
          if (this.supportsStreamFade(element)) {
            void playPromise
              .then(() => this.fadeInStream(stream))
              .catch(() => {
                // A later timeline tick will retry once buffering completes.
              })
          } else {
            void playPromise.catch(() => {
              // A later timeline tick will retry once buffering completes.
            })
          }
        }
      }
    }
    this.streamResyncPending = false
  }

  private startDecode(zone: AudioZonePlaybackSpec) {
    if (this.decoding.has(zone.blob)) {
      return
    }
    if (this.decodeQueue.includes(zone.blob)) {
      return
    }
    this.decodeQueue.push(zone.blob)
    void this.runDecodeQueue()
  }

  private async runDecodeQueue() {
    if (this.decodeRunning || this.disposed) {
      return
    }
    this.decodeRunning = true
    try {
      while (!this.disposed && this.decodeQueue.length > 0) {
        const blob = this.decodeQueue.shift()
        if (blob === undefined) {
          break
        }
        const activeZone = this.options.getZones().find((z) => z.blob === blob)
        if (activeZone === undefined) {
          continue
        }
        if (this.streamingBlobs.has(blob)) {
          continue
        }
        if (this.buffers.has(blob)) {
          continue
        }

        this.decoding.add(blob)
        try {
          const data = await blob.arrayBuffer()
          const buffer = await this.context.decodeAudioData(data)
          if (this.disposed) {
            return
          }
          const stillUsed = this.options.getZones().some((z) => z.blob === blob)
          if (!stillUsed) {
            continue
          }
          this.failures.delete(blob)
          this.storeBuffer(blob, buffer)
          if (this.playing) {
            // A late decode must not leave the zone silent or half-scheduled.
            this.resyncPending = true
          }
        } catch (error) {
          if (!this.disposed) {
            if (this.canCreateStreamElement()) {
              // Large or unsupported files should still be playable without
              // materializing an enormous decoded PCM buffer.
              this.fallbackStreamBlobs.add(blob)
              this.failures.delete(blob)
              this.syncZones()
            } else {
              this.failures.set(blob, Date.now())
              if (activeZone.blob === blob) {
                this.options.onDecodeError?.(activeZone.id, error)
              }
            }
          }
        } finally {
          this.decoding.delete(blob)
        }
      }
    } finally {
      this.decodeRunning = false
      if (!this.disposed && this.decodeQueue.length > 0) {
        void this.runDecodeQueue()
      }
    }
  }

  private storeBuffer(blob: Blob, buffer: AudioBuffer) {
    if (this.buffers.has(blob)) {
      this.deleteCachedBuffer(blob)
    }
    const bytes =
      buffer.length *
      Math.max(1, buffer.numberOfChannels) *
      Float32Array.BYTES_PER_ELEMENT
    this.buffers.set(blob, {
      buffer,
      bytes,
      lastUsed: ++this.cacheClock,
    })
    this.totalBytes += bytes
    this.evictCache(blob)
  }

  private evictCache(protectedBlob?: Blob) {
    if (this.totalBytes <= MAX_DECODED_BYTES) {
      return
    }
    const inUse = new Set<Blob>()
    for (const live of this.liveSources) {
      inUse.add(live.blob)
    }

    while (this.totalBytes > MAX_DECODED_BYTES) {
      let oldest: Blob | null = null
      let oldestUsed = Infinity
      for (const [blob, cached] of this.buffers) {
        if (blob === protectedBlob || inUse.has(blob)) {
          continue
        }
        if (cached.lastUsed < oldestUsed) {
          oldestUsed = cached.lastUsed
          oldest = blob
        }
      }
      if (oldest === null) {
        break
      }
      this.deleteCachedBuffer(oldest)
    }
  }

  private deleteCachedBuffer(blob: Blob) {
    const cached = this.buffers.get(blob)
    if (cached === undefined) {
      return
    }
    this.totalBytes -= cached.bytes
    this.buffers.delete(blob)
  }

  private scheduleActiveZones(
    zones: AudioZonePlaybackSpec[],
    tick: number,
    when: number,
  ) {
    for (const zone of zones) {
      if (!(zone.startTick < tick && tick < zone.endTick)) {
        continue
      }
      const consumed = this.consumedSeconds(zone, tick)
      if (consumed < 0 || consumed >= zone.lengthSec) {
        continue
      }
      const buffer = this.ensureBuffer(zone)
      if (buffer === null) {
        continue
      }
      this.scheduleSource(
        zone,
        buffer,
        when,
        zone.offsetSec + consumed * zoneSpeed(zone),
        (zone.lengthSec - consumed) * zoneSpeed(zone),
      )
    }
  }

  private scheduleZoneStarts(
    zones: AudioZonePlaybackSpec[],
    fromTick: number,
    toTick: number,
    referenceTick: number,
    update: PlayerTimelineUpdate,
  ) {
    if (toTick <= fromTick) {
      return
    }
    for (const zone of zones) {
      if (zone.startTick < fromTick || zone.startTick >= toTick) {
        continue
      }
      const buffer = this.ensureBuffer(zone)
      if (buffer === null) {
        continue
      }
      const now = this.context.currentTime
      const delay = Math.max(
        0,
        this.ticksToSeconds(
          zone.startTick - referenceTick,
          update.bpm,
          update.timebase,
        ),
      )
      this.scheduleSource(
        zone,
        buffer,
        now + delay,
        zone.offsetSec,
        zone.lengthSec * zoneSpeed(zone),
      )
    }
  }

  private consumedSeconds(zone: AudioZonePlaybackSpec, tick: number) {
    return (
      this.options.getSecondsAtTick(tick) -
      this.options.getSecondsAtTick(zone.startTick)
    )
  }

  private scheduleSource(
    zone: AudioZonePlaybackSpec,
    buffer: AudioBuffer,
    when: number,
    offsetSec: number,
    durationSec: number,
  ) {
    const offset = Math.max(0, offsetSec)
    if (offset >= buffer.duration) {
      return
    }
    const duration = Math.min(durationSec, buffer.duration - offset)
    if (!(duration > 0)) {
      return
    }
    const gain = this.ensureGain(zone.id)
    const node = this.context.createBufferSource()
    node.buffer = buffer
    const speed = zoneSpeed(zone)
    node.playbackRate.value = this.playbackRate * speed
    node.connect(gain)
    const live: LiveSource = { zoneId: zone.id, blob: zone.blob, node, speed }
    this.liveSources.add(live)
    node.onended = () => {
      this.liveSources.delete(live)
      try {
        node.disconnect()
      } catch {
        // already disconnected
      }
    }
    try {
      node.start(when, offset, duration)
    } catch (error) {
      this.liveSources.delete(live)
      try {
        node.disconnect()
      } catch {
        // ignore
      }
      console.warn("audio zone start:", error)
    }
  }

  private ensureGain(id: string): GainNode {
    let gain = this.gains.get(id)
    if (gain === undefined) {
      gain = this.context.createGain()
      gain.connect(this.context.destination)
      this.gains.set(id, gain)
      gain.gain.value = this.gainValue(id)
    }
    this.applyGain(id, gain)
    return gain
  }

  private gainValue(id: string) {
    const mix = this.options.getMix()[id]
    const volumes = this.options.getVolumes()
    const zoneGain = mix?.gain ?? 1
    const audible = mix?.audible ?? true
    return audible
      ? Math.max(
          0,
          Math.min(1, volumes.audioVol * volumes.masterVol * zoneGain),
        )
      : 0
  }

  private applyGain(id: string, gain: GainNode) {
    const value = this.gainValue(id)
    const now = this.context.currentTime
    gain.gain.cancelScheduledValues(now)
    gain.gain.setTargetAtTime(value, now, 0.01)
  }

  private stopAll(at: number | undefined) {
    const when = at ?? this.context.currentTime
    for (const live of [...this.liveSources]) {
      this.stopLiveSource(live, when)
    }
    this.liveSources.clear()
    if (at === undefined) {
      for (const stream of this.streamElements.values()) {
        this.cancelStreamFade(stream, false)
        if (!stream.element.paused) {
          stream.element.pause()
        }
        stream.volumeScale = 1
        this.applyStreamVolume(stream)
      }
    }
  }

  private stopLiveSources() {
    const when = this.context.currentTime
    for (const live of [...this.liveSources]) {
      this.stopLiveSource(live, when)
    }
    this.liveSources.clear()
  }

  private stopLiveSource(live: LiveSource, when = this.context.currentTime) {
    this.liveSources.delete(live)
    try {
      live.node.stop(when)
    } catch {
      // already stopped/ended
    }
  }
}
