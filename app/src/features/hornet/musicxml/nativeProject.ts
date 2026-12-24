import {
  createTimingFromLegacy,
  type ProjectTiming,
  type TempoPoint,
} from "../timing"
import type {
  NativeNoteObservation,
  NativePedalEventObservation,
  NativeProjectObservation,
  NativeTrackObservation,
} from "./types"

const GM_FAMILIES = [
  "钢琴",
  "色彩打击",
  "风琴",
  "吉他",
  "贝斯",
  "弦乐",
  "合奏",
  "铜管",
  "簧管",
  "笛管",
  "合成主音",
  "合成铺底",
  "合成效果",
  "民族乐器",
  "打击乐",
  "音效",
]

const SUSTAIN_CONTROLLER = 64
const DEFAULT_TIMEBASE = 480
const DEFAULT_TIMING_GRID_DIV = 4

/**
 * Minimal structural shape of the native project state needed by the
 * exporter. GlobalView's ProjectTab satisfies it; direct .dhf readers can
 * build the same shape after reconstructing the native Song.
 */
export type NativeProjectInput = {
  name: string
  song?: {
    timebase?: number
    endOfSong?: number
    tracks?: any[]
  } | null
  midiClips?: Record<string, any[]> | null
  timing?: ProjectTiming | null
  groups?: string[][] | null
  timingGridDiv?: number
}

const cleanName = (raw: string | undefined, index: number, program: number) => {
  const family = GM_FAMILIES[Math.floor(program / 8)] ?? "乐器"
  const name = (raw ?? "").trim()
  const broken =
    /[\uFFFD\u00C0-\u00FF]{2,}/.test(name) ||
    /[^\x20-\x7E\u4E00-\u9FFF]/.test(name)
  return !name || broken ? `${family} · 轨 ${index + 1}` : name
}

const clampNoteNumber = (value: unknown) => {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.max(0, Math.min(127, Math.round(number)))
}

const clampVelocity = (value: unknown) => {
  const number = Number(value)
  if (!Number.isFinite(number)) return 100
  return Math.max(1, Math.min(127, Math.round(number)))
}

const positiveTicks = (value: unknown) => {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return 1
  return Math.max(1, Math.round(number))
}

const nonNegativeTicks = (value: unknown) => {
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0) return 0
  return Math.round(number)
}

const tempoPointsOfSong = (song: NativeProjectInput["song"]): TempoPoint[] => {
  const conductor = ((song?.tracks ?? []) as any[]).find(
    (track) => track?.isConductorTrack,
  )
  const events = ((conductor?.getEvents?.() ?? []) as any[])
    .filter((event) => event?.subtype === "setTempo")
    .map((event) => ({
      tick: nonNegativeTicks(event.tick),
      us: Number(event.microsecondsPerBeat),
    }))
    .filter(
      (point) =>
        Number.isFinite(point.us) && point.us > 0,
    )
    .sort((first, second) => first.tick - second.tick)
  return events
}

const timeSignaturesOfSong = (
  song: NativeProjectInput["song"],
): { tick: number; numerator: number; denominator: number }[] => {
  const conductor = ((song?.tracks ?? []) as any[]).find(
    (track) => track?.isConductorTrack,
  )
  return ((conductor?.getEvents?.() ?? []) as any[])
    .filter((event) => event?.subtype === "timeSignature")
    .map((event) => ({
      tick: nonNegativeTicks(event.tick),
      numerator: Math.max(1, Math.floor(Number(event.numerator) || 4)),
      denominator: Math.max(1, Math.floor(Number(event.denominator) || 4)),
    }))
    .sort((first, second) => first.tick - second.tick)
}

const notesFromClips = (
  clips: any[] | undefined,
): NativeNoteObservation[] | null => {
  if (!Array.isArray(clips) || clips.length === 0) return null
  const notes: NativeNoteObservation[] = []
  for (const clip of clips) {
    if (!clip || !Array.isArray(clip.notes)) continue
    const base = nonNegativeTicks(clip.startTick)
    for (const note of clip.notes) {
      if (!note) continue
      notes.push({
        tick: nonNegativeTicks(base + nonNegativeTicks(note.tick)),
        duration: positiveTicks(note.duration),
        noteNumber: clampNoteNumber(note.noteNumber),
        velocity: clampVelocity(note.velocity),
        staccato: note.staccato === true,
        sourceIndex: 0,
      })
    }
  }
  return notes.sort(compareNotes)
}

const notesFromEvents = (events: any[]): NativeNoteObservation[] =>
  events
    .filter(
      (event) =>
        event?.type === "channel" && event?.subtype === "note",
    )
    .map((event) => ({
      tick: nonNegativeTicks(event.tick),
      duration: positiveTicks(event.duration),
      noteNumber: clampNoteNumber(event.noteNumber),
      velocity: clampVelocity(event.velocity),
      staccato: event.staccato === true,
      sourceIndex: 0,
    }))
    .sort(compareNotes)

const compareNotes = (
  first: NativeNoteObservation,
  second: NativeNoteObservation,
) =>
  first.tick - second.tick ||
  first.duration - second.duration ||
  first.noteNumber - second.noteNumber

const extractPedalEvents = (events: any[]): NativePedalEventObservation[] =>
  events
    .filter(
      (event) =>
        event?.type === "channel" &&
        event?.subtype === "controller" &&
        event?.controllerType === SUSTAIN_CONTROLLER &&
        typeof event?.value === "number",
    )
    .map((event, index) => ({
      id:
        typeof event.id === "number" && Number.isFinite(event.id)
          ? event.id
          : index,
      tick: nonNegativeTicks(event.tick),
      value: Math.max(0, Math.min(127, Math.round(event.value))),
    }))
    .sort((first, second) => first.tick - second.tick || first.id - second.id)

/**
 * Read the current project state as plain observations. No object returned by
 * this function shares mutable arrays with the input, and nothing is written
 * back into the project.
 */
export const extractNativeProject = (
  input: NativeProjectInput,
): NativeProjectObservation => {
  const warnings: string[] = []
  const song = input.song
  const timebase =
    Number.isSafeInteger(song?.timebase) && (song?.timebase as number) > 0
      ? (song?.timebase as number)
      : DEFAULT_TIMEBASE
  const rawTracks = ((song?.tracks ?? []) as any[]).filter(
    (track) => !track?.isConductorTrack && typeof track?.channel === "number",
  )

  const tracks: NativeTrackObservation[] = rawTracks.map((track, index) => {
    const events = (track.getEvents?.() ?? []) as any[]
    const programEvent = events.find(
      (event) => event?.subtype === "programChange",
    )
    const program = Math.max(
      0,
      Math.min(127, Math.floor(Number(programEvent?.value) || 0)),
    )
    const rawName = typeof track.name === "string" ? track.name : undefined
    const name = cleanName(rawName, index, program)
    const clips = input.midiClips?.[String(track.id)]
    const clipNotes = notesFromClips(clips)
    const notes = clipNotes ?? notesFromEvents(events)
    if (clipNotes === null && notes.length > 0) {
      warnings.push(
        `轨道「${name}」没有 midiClips，回退使用 Song 音符（无法恢复 staccato 元数据时不会臆造）`,
      )
    }
    notes.forEach((note, noteIndex) => {
      note.sourceIndex = noteIndex
    })
    return {
      id: String(track.id),
      name,
      rawName,
      channel: track.channel as number,
      program,
      notes,
      pedalEvents: extractPedalEvents(events),
      notesFromClips: clipNotes !== null,
    }
  })

  const tempo = tempoPointsOfSong(song)
  let timing = input.timing ?? null
  if (timing !== null && timing.timebase !== timebase) {
    warnings.push(
      `timing.timebase (${timing.timebase}) 与 Song.timebase (${timebase}) 不一致，已从 Song 拍号/速度重建导出时间模型`,
    )
    timing = null
  }
  if (timing === null) {
    if (input.timing) {
      // The mismatch warning above already explains the rebuild.
    } else {
      warnings.push("工程没有 timing，已从 Song 拍号/速度生成一次性导出时间模型")
    }
    const contentEndTick = Math.max(
      timebase * 16,
      Number(song?.endOfSong) || 0,
      ...tracks.flatMap((track) =>
        track.notes.map((note) => note.tick + note.duration),
      ),
      ...tracks.flatMap((track) =>
        track.pedalEvents.map((event) => event.tick),
      ),
    )
    timing = createTimingFromLegacy({
      timebase,
      tempo,
      timeSignatures: timeSignaturesOfSong(song),
      contentEndTick,
      gridDiv: input.timingGridDiv ?? DEFAULT_TIMING_GRID_DIV,
    })
  }

  return {
    name: input.name,
    timebase,
    timing,
    tempo,
    tracks,
    groups: (input.groups ?? [])
      .filter((group): group is string[] => Array.isArray(group))
      .map((group) => group.map((id) => String(id))),
    warnings,
  }
}
