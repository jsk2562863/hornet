import styled from "@emotion/styled"
import {
  Component,
  type CSSProperties,
  type FC,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { usePlayer } from "../../hooks/usePlayer"
import { useSong } from "../../hooks/useSong"
import { useStores } from "../../hooks/useStores"
import { Song, emptySong, noteOffMidiEvent, noteOnMidiEvent, programChangeMidiEvent, songToMidi, volumeMidiEvent, type TrackColor } from "@signal-app/core"
import { songFromArrayBuffer } from "../../actions/file"
import { useSoundFont } from "../soundfont/hooks/useSoundFont"
import localization from "../../localize/localization"
import { clearWorkspace, loadWorkspace, type SavedWorkspace } from "./projectStore"
import {
  AudioZoneEngine,
  type AudioZonePlaybackSpec,
} from "./audioZoneEngine"
import { selectMeasureRange } from "./measureSelection"
import {
  contentTickAtSeconds,
  createTimingFromLegacy,
  deleteMeasureBoundary,
  getBoundaryContentTransform,
  getInsertMeasureContentTransform,
  getMeasureDurationSeconds,
  getMeasureGridInfo,
  getMeasureStartSeconds,
  getMeasureTempoDisplay,
  getProjectDefaultSnapStep,
  getProjectGridDefaults,
  getSegmentSnapStep,
  GRID_DENOMINATORS,
  findAdjacentNoteSnapTick,
  findNearestNoteSnapTick,
  insertMeasureGridOnly,
  insertMeasureWithTime,
  makeRational,
  MAX_GRID_NUMERATOR,
  parseProjectTiming,
  pruneRedundantTimingOverrides,
  rationalToNumber,
  setMeasureGridFraction,
  setMeasureStartSeconds,
  setProjectDefaultGridDenominator,
  setProjectDefaultGridFraction,
  setProjectDefaultSnapStep,
  setSegmentSnapStep,
  snapTickToMeasureLattice,
  transformBoundaryNote,
  transformBoundaryTick,
  type GridDenominator,
  type MeasureAnchor,
  type ProjectTiming,
  type Rational,
  type TempoBeatUnitKind,
} from "./timing"
import {
  SaveCoordinator,
  type SaveProjectSnapshot,
  type SaveProjectStatus,
} from "./saveCoordinator"
import {
  buildPedalEventsForRanges,
  extractPedalIntervals,
  pedalIntervalEventIds,
  SUSTAIN_CONTROLLER_TYPE,
  type PedalInterval,
} from "./pedal"
import {
  readWorkspaceSession,
  writeWorkspaceSession,
} from "./workspaceSession"
import {
  findDhfProjectFileForSelection,
  indexDhfProjectFilesByName,
} from "./dhfProjectSelection"
import { type AssetFile, type AssetNode, type AssetFileEntry, addNode, createFile, findNode, flattenFiles, indentAssets, isSupportedAssetName, moveAssetSiblings, nodesFromFileEntries, nodesFromFileList, normalizeAssets, outdentAssets, removeNode, renameNode } from "./assetTree"
import { exportHornetMusicXml } from "./musicxml"

const PALETTE = [
  "#F2D08A",
  "#6FB3E0",
  "#8FC7F0",
  "#B49BEA",
  "#F0A868",
  "#8FD8B4",
  "#E88C9A",
  "#C7C48B",
  "#5AD1C0",
  "#E06C75",
  "#B6E36B",
]
const trackColorToHex = (color: TrackColor | undefined) =>
  color
    ? `#${[color.red, color.green, color.blue]
        .map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0"))
        .join("")}`
    : undefined
const hexToTrackColor = (hex: string): TrackColor => {
  const value = hex.replace("#", "")
  return {
    red: parseInt(value.slice(0, 2), 16),
    green: parseInt(value.slice(2, 4), 16),
    blue: parseInt(value.slice(4, 6), 16),
    alpha: 255,
  }
}
/**
 * Apply a Track.color event without `Track.setColor`'s update path. The
 * update path reuses a template whose id is 0, which can corrupt event ids
 * when a color event already exists. Our color undo/redo replays colors on
 * every restore, so keep the event id stable and deduplicate old color events.
 */
const applyTrackColor = (track: any, color: TrackColor | null): boolean => {
  if (!track) return false
  const colorEvents = ((track.getEvents?.() ?? []) as any[]).filter(
    (event) =>
      event.type === "channel" &&
      event.subtype === "signal" &&
      event.signalEventType === "trackColor",
  )
  if (!color) {
    if (colorEvents.length === 0) return false
    track.removeEvents(colorEvents.map((event) => event.id))
    return true
  }
  const first = colorEvents[0]
  if (first) {
    const same =
      first.red === color.red &&
      first.green === color.green &&
      first.blue === color.blue &&
      first.alpha === color.alpha
    if (!same) {
      track.updateEvent(first.id, {
        red: color.red,
        green: color.green,
        blue: color.blue,
        alpha: color.alpha,
      })
    }
    if (colorEvents.length > 1) {
      track.removeEvents(colorEvents.slice(1).map((event) => event.id))
      return true
    }
    return !same
  }
  track.setColor(color)
  return true
}
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
const PITCH_NAMES = Array.from(
  { length: 128 },
  (_, note) => `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`,
)
const TEMPO_BEAT_SYMBOL: Record<TempoBeatUnitKind, string> = {
  quarter: "♩",
  half: "𝅗𝅥",
  "dotted-quarter": "♩.",
  "dotted-half": "𝅗𝅥.",
}
const pitchName = (n: number) =>
  n >= 0 && n < PITCH_NAMES.length
    ? PITCH_NAMES[n]
    : `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`
const isTypingControlTarget = (target: EventTarget | null) => {
  const element = target as HTMLElement | null
  if (!element || typeof element.closest !== "function") return false
  if (element.isContentEditable) return true
  return (
    element.closest(
      "input, textarea, select, [contenteditable='true'], [role='textbox'], [role='slider'], [role='spinbutton'], [role='combobox']",
    ) !== null
  )
}
const blurActiveTextControl = () => {
  if (isTypingControlTarget(document.activeElement)) {
    ;(document.activeElement as HTMLElement).blur()
  }
}
const MIDI_EDIT_SHORTCUTS = [
  ["Z", "在编辑位置新建音符"],
  ["←", "选中音符向前移动一格"],
  ["→", "选中音符向后移动一格"],
  ["↓", "选中音符降低半音"],
  ["↑", "选中音符升高半音"],
  ["Shift + ←", "缩短选中音符"],
  ["Shift + →", "加长选中音符"],
  ["Ctrl + 点击", "加选 / 取消单个音符"],
  ["Ctrl + A", "选中全部小节和音符"],
  ["X", "吸附选中音符的选区端点"],
  ["V", "为选中小节生成连续踏板"],
  ["Shift + V", "为每个选中小节生成踏板"],
  ["O", "删除选中小节最右端的小节线"],
  ["踏板 X C T R", "选中踏板区间时：吸附 / 切割 / 合并 / 重复踏板区间"],
  ["踏板 ← →", "移动选中的踏板区间；Shift + ←/→ 放缩区间"],
] as const
const shortcutKeyStyle: CSSProperties = {
  display: "inline-block",
  minWidth: 78,
  padding: "0 5px",
  borderRadius: 4,
  background: "rgba(90,130,200,0.18)",
  border: "1px solid rgba(120,140,175,0.22)",
  color: "#e6efff",
  fontFamily: "'Roboto Mono', monospace",
  fontSize: 10.5,
  lineHeight: "18px",
  textAlign: "center",
  whiteSpace: "nowrap",
}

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

const GM_PROGRAM_NAMES = [
  "Acoustic Grand Piano", "Bright Acoustic Piano", "Electric Grand Piano", "Honky-tonk Piano",
  "Electric Piano 1", "Electric Piano 2", "Harpsichord", "Clavinet",
  "Celesta", "Glockenspiel", "Music Box", "Vibraphone",
  "Marimba", "Xylophone", "Tubular Bells", "Dulcimer",
  "Drawbar Organ", "Percussive Organ", "Rock Organ", "Church Organ",
  "Reed Organ", "Accordion", "Harmonica", "Tango Accordion",
  "Acoustic Guitar (nylon)", "Acoustic Guitar (steel)", "Electric Guitar (jazz)", "Electric Guitar (clean)",
  "Electric Guitar (muted)", "Overdriven Guitar", "Distortion Guitar", "Guitar Harmonics",
  "Acoustic Bass", "Electric Bass (finger)", "Electric Bass (pick)", "Fretless Bass",
  "Slap Bass 1", "Slap Bass 2", "Synth Bass 1", "Synth Bass 2",
  "Violin", "Viola", "Cello", "Contrabass",
  "Tremolo Strings", "Pizzicato Strings", "Orchestral Harp", "Timpani",
  "String Ensemble 1", "String Ensemble 2", "Synth Strings 1", "Synth Strings 2",
  "Choir Aahs", "Voice Oohs", "Synth Choir", "Orchestra Hit",
  "Trumpet", "Trombone", "Tuba", "Muted Trumpet",
  "French Horn", "Brass Section", "Synth Brass 1", "Synth Brass 2",
  "Soprano Sax", "Alto Sax", "Tenor Sax", "Baritone Sax",
  "Oboe", "English Horn", "Bassoon", "Clarinet",
  "Piccolo", "Flute", "Recorder", "Pan Flute",
  "Blown Bottle", "Shakuhachi", "Whistle", "Ocarina",
  "Lead 1 (square)", "Lead 2 (sawtooth)", "Lead 3 (calliope)", "Lead 4 (chiff)",
  "Lead 5 (charang)", "Lead 6 (voice)", "Lead 7 (fifths)", "Lead 8 (bass + lead)",
  "Pad 1 (new age)", "Pad 2 (warm)", "Pad 3 (polysynth)", "Pad 4 (choir)",
  "Pad 5 (bowed)", "Pad 6 (metallic)", "Pad 7 (halo)", "Pad 8 (sweep)",
  "FX 1 (rain)", "FX 2 (soundtrack)", "FX 3 (crystal)", "FX 4 (atmosphere)",
  "FX 5 (brightness)", "FX 6 (goblins)", "FX 7 (echoes)", "FX 8 (sci-fi)",
  "Sitar", "Banjo", "Shamisen", "Koto",
  "Kalimba", "Bagpipe", "Fiddle", "Shanai",
  "Tinkle Bell", "Agogo", "Steel Drums", "Woodblock",
  "Taiko Drum", "Melodic Tom", "Synth Drum", "Reverse Cymbal",
  "Guitar Fret Noise", "Breath Noise", "Seashore", "Bird Tweet",
  "Telephone Ring", "Helicopter", "Applause", "Gunshot",
]
const ZH_GM_NAMES: string[] = GM_PROGRAM_NAMES.map(
  (name) => ((localization as any)["zh-Hans"]?.[name] as string | undefined) ?? name,
)

type Note = {
  tick: number
  duration: number
  noteNumber: number
  color?: string
  velocity?: number
  id?: number
  staccato?: boolean
  trackId?: string
}
type Zone = { id: string; name: string; color: string; notes: Note[]; program: number }
type RowClip = { id: string; startTick: number; endTick: number; trackId: string }
type SelectedClip =
  | { kind: "audio"; zoneId: string }
  | { kind: "midi"; trackId: string; clipId: string }
type TrackRemovalPending =
  | { kind: "midi"; trackIds: string[]; names: string[]; noteCount: number }
  | { kind: "audio"; audioZoneId: string; name: string }
const audioClipKey = (zoneId: string) => `a:${zoneId}`
const midiClipKey = (trackId: string, clipId: string) => `m:${trackId}:${clipId}`
const noteSelectionKey = (trackId: string, id: number) => `${trackId}:${id}`
const selectedClipKey = (clip: SelectedClip) =>
  clip.kind === "audio"
    ? audioClipKey(clip.zoneId)
    : midiClipKey(clip.trackId, clip.clipId)
type ClipClipboardItem = {
  relativeStart: number
  audioZone?: AudioZoneEntry
  midiClip?: MidiClip
}
type ClipClipboardGroup = {
  kind: "audio" | "midi"
  sourceTrackId: string
  sourceTrackName: string
  items: ClipClipboardItem[]
}
type ClipClipboard = { groups: ClipClipboardGroup[] }
type Row = Zone & {
  top: number
  height: number
  cy: number
  amp: number
  lo: number
  hi: number
  audioPeaks?: Float32Array
  audioDuration?: number
  audioStartTick?: number
  audioOffsetSec?: number
  audioLengthSec?: number
  audioPlaybackRate?: number
  audioSegments?: AudioZoneEntry[]
  audioClips?: AudioZoneEntry[]
  clips?: RowClip[]
  /** Longest note in this row, used to find active/visible notes without scanning all of them. */
  noteMaxDuration: number
}
type Bar = {
  tick: number
  label: number
  measure: number
  startSec: number
  durationSec: number
  snapStepSec: number
  /** All interior positions of the active snap grid for the measure. */
  snapTicks: number[]
  /** Number of snap intervals in the measure (may be fractional for a/b). */
  snapStepCount: number
}
type LocalLayout = {
  lo: number
  hi: number
  rowH: number
  yTop: number
  noteH: number
  focusLo: number
  focusHi: number
  areaTop: number
  areaBottom: number
}

type AudioZoneEntry = {
  id: string
  name: string
  blob: Blob
  peaks: Float32Array
  /** 源音频完整时长（秒） */
  duration: number
  /** 在时间轴上的起始位置（tick）；旧工程从 audioOffset 迁移而来 */
  startTick?: number
  /** 从源音频的哪一秒开始显示（非破坏性裁剪） */
  offsetSec?: number
  /** 显示/播放的时长（秒）；默认 = duration */
  lengthSec?: number
  /** 播放速度倍率；1 = 原速。lengthSec 始终是时间轴上的时长。 */
  playbackRate?: number
  /** 音频轨道 id / 名称；未写入时每个音频区各自一轨 */
  audioTrackId?: string
  audioTrackName?: string
  /** 合并后的复合片段，内部保留各段源位置/速度。 */
  segments?: AudioZoneEntry[]
  /** 合并前的原始音频区，用于「拆分轨道」完全还原 */
  parts?: AudioZoneEntry[]
}
type MidiClipNote = {
  tick: number
  duration: number
  noteNumber: number
  velocity: number
  staccato?: boolean
}
/** MIDI 片段容器：notes.tick 相对于片段起点 */
type MidiClip = {
  id: string
  startTick: number
  lengthTick: number
  notes: MidiClipNote[]
}
type MidiClipMap = Record<string, MidiClip[]>
/** 混音通道状态：gain 内部线性增益（0–1，1 = 0 dB） */
type MixerChannelState = { mute?: boolean; solo?: boolean; gain?: number }
type MixerState = {
  /** 真实 MIDI track id → 状态 */
  tracks?: Record<string, MixerChannelState>
  /** 音频区 id → 状态 */
  zones?: Record<string, MixerChannelState>
}
type LocalNoteData = {
  tick: number
  duration: number
  noteNumber: number
  velocity: number
  staccato?: boolean
}
type LocalNoteClipboard = { tabId: string; anchorTick: number; notes: LocalNoteData[] }
type TimelineAudioClip = {
  name: string
  blob: Blob
  peaks: Float32Array
  duration: number
  /** 相对于复制选区起点的 tick */
  startTick: number
  offsetSec: number
  lengthSec: number
}
type TimelineMidiClip = { startTick: number; lengthTick: number; notes: MidiClipNote[] }
type TimelineMidiTrackClip = { trackId: string; clips: TimelineMidiClip[] }
type TimelineClipboard = {
  tabId: string
  fromTick: number
  toTick: number
  audio: TimelineAudioClip[]
  midi: TimelineMidiTrackClip[]
}
type TimelineClipSnapshot = {
  audioZones: AudioZoneEntry[]
  midiClips: MidiClipMap
  selection: { a: number; b: number } | null
  clipSelection?: SelectedClip[]
  timingAnchors: MeasureAnchor[]
  /** CC64 events per real track id, for undo/redo of pedal lane edits. */
  cc64?: Record<string, PedalEventSnapshot[]>
  /** Full timing for operations (such as Insert Measure) that change more
   * than anchors. Older boundary drags omit this and restore anchors only. */
  timing?: ProjectTiming
  /** Group layout for structural merge/split/remove undo. */
  groups?: string[][] | null
  /** Track display colors for color-change undo. */
  trackColors?: Record<string, TrackColor | null>
  /** Full serialized Song when an operation changes the track list. */
  song?: unknown
  /** Local view target for structural undo/redo. */
  localZone?: string | null
}
type TimelineHistoryEntry = {
  label: string
  before: TimelineClipSnapshot
  seq: number
}
type TimelineRedoEntry = TimelineHistoryEntry & { after: TimelineClipSnapshot }
type BoundaryDragInfo = {
  origin: "ruler" | "workspace" | "block"
  leftMeasure: number
  rightMeasure: number
  leftStartSec: number
  oldBoundarySec: number
  rightEndSec: number
  minSec: number
  maxSec: number
  moved: boolean
  targetSec: number
  beforeTiming: ProjectTiming
  beforeSnapshot: TimelineClipSnapshot
}
type ClipDragInfo = {
  mode: "move" | "resize-left" | "resize-right"
  startX: number
  startY: number
  lastX: number
  lastY: number
  startTick: number
  primary: SelectedClip
  selection: SelectedClip[]
  rowId: string
  before: TimelineClipSnapshot
  moved: boolean
}
type BoundaryDragHud = {
  leftMeasure: number
  rightMeasure: number
  leftBefore: number
  leftAfter: number
  rightBefore: number
  rightAfter: number
}
type BoundaryHit = {
  rightBar: Bar
  leftMeasure: number
  rightMeasure: number
}
type MidiLocalDrag =
  | {
      kind: "move" | "resize"
      startX: number
      startY: number
      anchorTick: number
      anchorNote: number
      anchorEnd: number
      anchorVelocity: number
      snapMeasure: number
      deltaTick: number
      deltaNote: number
      deltaDur: number
    }
  | { kind: "marquee"; startX: number; startY: number; x: number; y: number; additive: boolean }
  | { kind: "groupMarquee"; startX: number; startY: number; x: number; y: number; additive: boolean }
type PedalDragInfo = {
  interval: PedalInterval
  edge: "start" | "end"
  startX: number
  startTick: number
  endTick: number
  before: TimelineClipSnapshot
  moved: boolean
}
type PedalMarqueeInfo = {
  startX: number
  x: number
  additive: boolean
  fromEmpty: boolean
  fromHeader: boolean
  startSelection: Set<number>
  dragged: boolean
}
type PedalEventSnapshot = { tick: number; value: number }
type StemEntry = { name: string; role: string; path: string; blob: Blob; url: string }
type ProjectTab = {
  id: string
  name: string
  song: any
  audioUrl?: string | null
  midi?: ArrayBuffer | null
  audio?: Blob | null
  audioName?: string
  assets?: AssetNode[]
  audioZones?: AudioZoneEntry[]
  stems?: StemEntry[]
  /** MIDI 片段（按真实轨道 track id 分组） */
  midiClips?: MidiClipMap
  mixer?: MixerState
  /** 独立于 MIDI 内容的小节/拍/局部细分网格 */
  timing?: ProjectTiming
  /** 旧「原音」兼容层遗留：仅在没有片段几何时用于保持旧工程偏移 */
  legacyAudioOffset?: number
}
type DhfState = {
  masterVol: number
  audioVol: number
  midiVol: number
  showNames: boolean
  showWave: boolean
  loop: { enabled: boolean; begin: number | null; end: number | null }
  groups: string[][] | null
  mode: "page" | "follow"
  activeTab: string | null
  /** 2 = 音频区已经带 startTick/offsetSec/lengthSec（audioOffset 已迁移） */
  audioZoneModel?: number
  showVelocityLane?: boolean
  showPedalLane?: boolean
  localZone?: string | null
  scrollTicks?: number
  scrollY?: number
  activeSegmentMeasure?: number
  rate?: number
  playheadTick?: number
  coupleBoundaryMidi?: boolean
}
type DhfProjectInfo = { name: string; project: string; path: string; mtime: number; size: number }

type TempoPoint = { tick: number; us: number }
const AUDIO_ZONE_MODEL = 2
/** Default local subdivision used when a brand-new grid is created. */
const DEFAULT_TIMING_GRID_DIV = 4
const HORNET_PROJECTS_ROOT =
  import.meta.env.VITE_HORNET_PROJECTS_ROOT?.trim() || "projects"
const HORNET_INBOX_DIR =
  import.meta.env.VITE_HORNET_INBOX_DIR?.trim() || ""
const hornetProjectPath = (folder: string) => {
  const root = HORNET_PROJECTS_ROOT.replace(/[\\/]+$/, "")
  const separator = root.includes("\\") ? "\\" : "/"
  return `${root}${separator}${folder}`
}
let clipSeq = 1
let zoneSeq = 1
const newClipId = () => `clip-${Date.now().toString(36)}-${clipSeq++}`
const newAudioZoneId = () => `az-${Date.now().toString(36)}-${zoneSeq++}`

const audioZoneStart = (z: AudioZoneEntry) => z.startTick ?? 0
const audioZoneOffset = (z: AudioZoneEntry) => z.offsetSec ?? 0
const audioZoneLength = (z: AudioZoneEntry) => (z.lengthSec == null ? z.duration : z.lengthSec)
const audioZoneSpeed = (z: AudioZoneEntry) =>
  z.playbackRate !== undefined && Number.isFinite(z.playbackRate) && z.playbackRate > 0
    ? z.playbackRate
    : 1
const audioClipSegments = (z: AudioZoneEntry): AudioZoneEntry[] =>
  z.segments !== undefined
    ? z.segments.flatMap(audioClipSegments)
    : [z]
const audioZoneTrackId = (z: AudioZoneEntry) => z.audioTrackId ?? z.id
const audioZoneTrackName = (z: AudioZoneEntry) => z.audioTrackName ?? z.name

const tempoPointsOfSong = (song: any): TempoPoint[] => {
  const conductor = ((song?.tracks ?? []) as any[]).find((t) => t.isConductorTrack)
  const evs = ((conductor?.getEvents?.() ?? []) as any[])
    .filter((e) => e.subtype === "setTempo")
    .sort((a, b) => a.tick - b.tick)
  return evs.map((e) => ({ tick: e.tick, us: e.microsecondsPerBeat }))
}

const secondsToTickOf = (tempo: TempoPoint[], timebase: number, sec: number) => {
  let acc = 0
  let lastTick = 0
  let us = 500000
  for (const t of tempo) {
    const segSec = ((t.tick - lastTick) / timebase) * (us / 1e6)
    if (acc + segSec >= sec) break
    acc += segSec
    lastTick = t.tick
    us = t.us
  }
  return Math.round(lastTick + ((sec - acc) / (us / 1e6)) * timebase)
}

const secondsAtTickOf = (tempo: TempoPoint[], timebase: number, tick: number) => {
  let sec = 0
  let last = 0
  let us = 500000
  for (const t of tempo) {
    if (t.tick >= tick) break
    sec += ((t.tick - last) / timebase) * (us / 1e6)
    last = t.tick
    us = t.us
  }
  return sec + ((tick - last) / timebase) * (us / 1e6)
}

const measureIndexAtSeconds = (timing: ProjectTiming, sec: number) => {
  const anchors = timing.anchors
  if (anchors.length === 0) return 0
  let low = 0
  let high = anchors.length - 1
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (getMeasureStartSeconds(timing, mid) <= sec) low = mid
    else high = mid - 1
  }
  const last = anchors.length - 1
  if (sec > getMeasureStartSeconds(timing, last)) {
    const span = getMeasureDurationSeconds(timing, last)
    if (span > 0) {
      return (
        last +
        Math.floor((sec - getMeasureStartSeconds(timing, last)) / span)
      )
    }
  }
  return Math.max(0, low)
}

const audioZoneEndTickOf = (z: AudioZoneEntry, tempo: TempoPoint[], timebase: number) =>
  secondsToTickOf(tempo, timebase, secondsAtTickOf(tempo, timebase, audioZoneStart(z)) + audioZoneLength(z))

const timeSignaturesOfSong = (song: any): { tick: number; numerator: number; denominator: number }[] => {
  const conductor = ((song?.tracks ?? []) as any[]).find((t) => t.isConductorTrack)
  const evs = ((conductor?.getEvents?.() ?? []) as any[])
    .filter((e) => e.subtype === "timeSignature")
    .sort((a, b) => a.tick - b.tick)
  return evs.map((e) => ({
    tick: e.tick,
    numerator: e.numerator,
    denominator: e.denominator,
  }))
}

const contentEndTickOfProject = (
  song: any,
  tempo: TempoPoint[],
  timebase: number,
  audioZones: AudioZoneEntry[] | undefined,
) => {
  let end = Math.max(0, Number(song?.endOfSong) || 0)
  for (const z of audioZones ?? []) {
    if (audioZoneLength(z) > 0) end = Math.max(end, audioZoneEndTickOf(z, tempo, timebase))
  }
  return Math.max(end, timebase * 16)
}

/**
 * One-way bootstrap for projects that predate the independent timing model.
 * Once `ProjectTiming` exists it is the project's own grid; this helper is not
 * used to keep it synchronized with later note or tempo edits.
 */
const timingForProject = (
  song: any,
  audioZones: AudioZoneEntry[] | undefined,
  gridDiv: number,
): ProjectTiming => {
  const timebase =
    Number.isSafeInteger(song?.timebase) && song.timebase > 0 ? song.timebase : 480
  const tempo = tempoPointsOfSong(song)
  const timeSignatures = timeSignaturesOfSong(song)
  const contentEndTick = contentEndTickOfProject(song, tempo, timebase, audioZones)
  try {
    return createTimingFromLegacy({
      timebase,
      tempo,
      timeSignatures,
      contentEndTick,
      gridDiv,
    })
  } catch (err) {
    console.warn("create legacy timing:", err)
    try {
      return createTimingFromLegacy({
        timebase: 480,
        tempo,
        timeSignatures: [],
        contentEndTick: 0,
        gridDiv,
      })
    } catch (fallbackErr) {
      console.warn("create fallback timing:", fallbackErr)
      return {
        version: 1,
        timebase: 480,
        meters: [
          {
            startMeasure: 0,
            numerator: 4,
            denominator: 4,
            beatUnit: { numerator: 1, denominator: 4 },
          },
        ],
        anchors: [
          { measure: 0, startSec: 0 },
          { measure: 1, startSec: 2 },
        ],
        local: { regions: [] },
      }
    }
  }
}

/** 旧 .dhf 的全局 audioOffset 迁移成音频区的 startTick（负偏移变成裁掉开头） */
const migrateAudioZoneGeometry = (
  z: AudioZoneEntry,
  audioOffset: number,
  tempo: TempoPoint[],
  timebase: number,
): AudioZoneEntry => {
  const duration = z.duration
  let startTick = 0
  let offsetSec = 0
  let lengthSec = duration
  if (audioOffset > 0) {
    startTick = secondsToTickOf(tempo, timebase, audioOffset)
  } else if (audioOffset < 0) {
    offsetSec = Math.min(-audioOffset, duration)
    lengthSec = Math.max(0, duration - offsetSec)
  }
  return {
    ...z,
    startTick,
    offsetSec,
    lengthSec,
    ...(z.parts ? { parts: z.parts.map((p) => migrateAudioZoneGeometry(p, audioOffset, tempo, timebase)) } : {}),
    ...(z.segments
      ? { segments: z.segments.map((p) => migrateAudioZoneGeometry(p, audioOffset, tempo, timebase)) }
      : {}),
  }
}

const makeDefaultMidiClip = (notes: LocalNoteData[]): MidiClip | null => {
  if (notes.length === 0) return null
  let end = 0
  for (const n of notes) end = Math.max(end, n.tick + n.duration)
  return {
    id: newClipId(),
    startTick: 0,
    lengthTick: Math.max(1, end),
    notes: notes.map((n) => ({
      tick: n.tick,
      duration: Math.max(1, n.duration),
      noteNumber: n.noteNumber,
      velocity: n.velocity ?? 100,
      ...(n.staccato ? { staccato: true } : {}),
    })),
  }
}

/** 在 tick 处切分 MIDI 片段；跨过切点的音符会被切成两段 */
const splitMidiClipsAt = (clips: MidiClip[], tick: number): MidiClip[] => {
  if (!clips.some((c) => tick > c.startTick + 0.5 && tick < c.startTick + c.lengthTick - 0.5)) return clips
  const out: MidiClip[] = []
  for (const c of clips) {
    const cs = c.startTick
    const ce = c.startTick + c.lengthTick
    if (tick <= cs + 0.5 || tick >= ce - 0.5) {
      out.push(c)
      continue
    }
    const leftLen = tick - cs
    const leftNotes: MidiClipNote[] = []
    const rightNotes: MidiClipNote[] = []
    for (const n of c.notes) {
      const absStart = cs + n.tick
      const absEnd = absStart + n.duration
      if (absEnd <= tick) {
        leftNotes.push(n)
      } else if (absStart >= tick) {
        rightNotes.push({ ...n, tick: absStart - tick })
      } else {
        leftNotes.push({ ...n, duration: Math.max(1, tick - absStart) })
        rightNotes.push({ ...n, tick: 0, duration: Math.max(1, absEnd - tick) })
      }
    }
    out.push({ ...c, lengthTick: Math.max(1, leftLen), notes: leftNotes })
    out.push({ id: newClipId(), startTick: tick, lengthTick: Math.max(1, ce - tick), notes: rightNotes })
  }
  return out
}

const clipsInsideRange = (clips: MidiClip[], a: number, b: number) =>
  clips.filter((c) => c.startTick >= a - 0.5 && c.startTick + c.lengthTick <= b + 0.5)

/** 移动选区内的 MIDI 片段；先在选区边界切分，返回实际使用的 delta */
const moveMidiClipsInRange = (clips: MidiClip[], a: number, b: number, deltaRaw: number) => {
  let next = splitMidiClipsAt(splitMidiClipsAt(clips, a), b)
  const moving = clipsInsideRange(next, a, b)
  if (moving.length === 0) return { clips, delta: 0 }
  const minStart = Math.min(...moving.map((c) => c.startTick))
  const delta = Math.round(Math.max(deltaRaw, -minStart))
  if (delta === 0) return { clips, delta: 0 }
  const movingIds = new Set(moving.map((c) => c.id))
  next = next.map((c) => (movingIds.has(c.id) ? { ...c, startTick: Math.max(0, c.startTick + delta) } : c))
  return { clips: next, delta }
}

/** 放缩选区内的 MIDI 片段（时长按比例伸缩，不改音高） */
const scaleMidiClipsInRange = (clips: MidiClip[], a: number, b: number, newEndRaw: number) => {
  let next = splitMidiClipsAt(splitMidiClipsAt(clips, a), b)
  const len = b - a
  if (len <= 0.5) return { clips: next, newEnd: b }
  const newEnd = Math.max(a + 1, Math.round(newEndRaw))
  const factor = (newEnd - a) / len
  if (Math.abs(factor - 1) < 1e-6) return { clips, newEnd }
  const movingIds = new Set(clipsInsideRange(next, a, b).map((c) => c.id))
  if (movingIds.size === 0) return { clips, newEnd }
  next = next.map((c) => {
    if (!movingIds.has(c.id)) return c
    const newStart = Math.round(a + (c.startTick - a) * factor)
    const newLength = Math.max(1, Math.round(c.lengthTick * factor))
    return {
      ...c,
      startTick: Math.max(0, newStart),
      lengthTick: newLength,
      notes: c.notes.map((n) => ({
        ...n,
        tick: Math.max(0, Math.round(n.tick * factor)),
        duration: Math.max(1, Math.round(n.duration * factor)),
      })),
    }
  })
  return { clips: next, newEnd }
}

const scaleMidiClipTo = (
  clip: MidiClip,
  startTick: number,
  lengthTick: number,
): MidiClip => {
  const factor = lengthTick / Math.max(1, clip.lengthTick)
  return {
    ...clip,
    startTick,
    lengthTick: Math.max(1, lengthTick),
    notes: clip.notes.map((n) => ({
      ...n,
      tick: Math.max(0, Math.round(n.tick * factor)),
      duration: Math.max(1, Math.round(n.duration * factor)),
    })),
  }
}

const mergeMidiClipsTo = (clips: MidiClip[]): MidiClip | null => {
  if (clips.length === 0) return null
  const sorted = [...clips].sort((a, b) => a.startTick - b.startTick)
  const startTick = sorted[0].startTick
  const endTick = Math.max(...sorted.map((c) => c.startTick + c.lengthTick))
  const notes: MidiClipNote[] = []
  for (const clip of sorted) {
    for (const note of clip.notes) {
      notes.push({
        ...note,
        tick: Math.max(0, clip.startTick + note.tick - startTick),
      })
    }
  }
  notes.sort((a, b) => a.tick - b.tick)
  return {
    id: newClipId(),
    startTick,
    lengthTick: Math.max(1, endTick - startTick),
    notes,
  }
}

/** 给还没有片段容器的真实轨道补一个默认片段（覆盖整个轨道），并清掉已不存在轨道的旧片段 */
const ensureMidiClipsInTab = (tab: ProjectTab): ProjectTab => {
  const song = tab.song
  const trackList = ((song?.tracks ?? []) as any[]).filter((t) => !t.isConductorTrack)
  const ids = new Set(trackList.map((t) => String(t.id)))
  const prev = tab.midiClips ?? {}
  const next: MidiClipMap = { ...prev }
  let changed = false
  for (const key of Object.keys(next)) {
    if (!ids.has(key)) {
      delete next[key]
      changed = true
    }
  }
  for (const track of trackList) {
    const id = String(track.id)
    if (next[id]) continue
    const notes = ((track.getEvents?.() ?? []) as any[])
      .filter((e) => e.type === "channel" && e.subtype === "note")
      .map((e) => ({
        tick: e.tick,
        duration: e.duration,
        noteNumber: e.noteNumber,
        velocity: e.velocity,
        ...(e.staccato ? { staccato: true } : {}),
      }))
    const clip = makeDefaultMidiClip(notes)
    if (clip) {
      next[id] = [clip]
      changed = true
    }
  }
  return changed ? { ...tab, midiClips: next } : tab
}

const cloneMidiClips = (clips: MidiClip[]): MidiClip[] => JSON.parse(JSON.stringify(clips)) as MidiClip[]

/**
 * 分部视图直接编辑音符事件后，把该轨道音符重新分配进已有片段容器：
 * 音符起点落在哪个片段区间就归哪个片段（重叠时取起点更晚的）；区间外的新音符会合成一个新片段。
 */
const syncClipsFromTrackNotes = (notes: LocalNoteData[], baseClips: MidiClip[] | undefined): MidiClip[] => {
  const clips: MidiClip[] = (baseClips ?? []).map((c) => ({ ...c, notes: [] as MidiClipNote[] }))
  const orphans: LocalNoteData[] = []
  for (const n of notes) {
    let target: MidiClip | undefined
    for (const c of clips) {
      if (n.tick >= c.startTick && n.tick < c.startTick + c.lengthTick) {
        if (!target || c.startTick >= target.startTick) target = c
      }
    }
    if (target) target.notes.push({ ...n, tick: n.tick - target.startTick })
    else orphans.push(n)
  }
  if (orphans.length > 0) {
    orphans.sort((a, b) => a.tick - b.tick)
    const start = Math.max(0, orphans[0].tick)
    let end = start
    for (const n of orphans) end = Math.max(end, n.tick + n.duration)
    clips.push({
      id: newClipId(),
      startTick: start,
      lengthTick: Math.max(1, end - start),
      notes: orphans.map((n) => ({ ...n, tick: n.tick - start })),
    })
  }
  clips.sort((a, b) => a.startTick - b.startTick)
  return clips
}

/**
 * Keep MIDI clip containers aligned after inserting time. A clip crossing the
 * insertion boundary is split, and clips after it shift. Notes are repopulated
 * from the transformed track events by syncClipsFromTrackNotes.
 */
const transformMidiClipsForInsert = (
  clips: MidiClip[],
  cutTick: number,
  tickShift: number,
): MidiClip[] => {
  const out: MidiClip[] = []
  for (const clip of clips) {
    const start = clip.startTick
    const end = start + clip.lengthTick
    if (end <= cutTick) {
      out.push({ ...clip, notes: [] })
    } else if (start >= cutTick) {
      out.push({ ...clip, startTick: start + tickShift, notes: [] })
    } else {
      const leftLength = cutTick - start
      const rightLength = end - cutTick
      if (leftLength > 0) {
        out.push({ ...clip, lengthTick: leftLength, notes: [] })
      }
      if (rightLength > 0) {
        out.push({
          ...clip,
          id: newClipId(),
          startTick: cutTick + tickShift,
          lengthTick: rightLength,
          notes: [],
        })
      }
    }
  }
  return out.sort((first, second) => first.startTick - second.startTick)
}

/** .dhf 里按真实轨道顺序（非 conductor 的第几个）保存片段，重新打开时轨道 id 可能变化 */
const clipsToPersist = (tab: ProjectTab): Record<string, MidiClip[]> | undefined => {
  if (!tab.midiClips) return undefined
  const tracks = ((tab.song?.tracks ?? []) as any[]).filter((t) => !t.isConductorTrack)
  const out: Record<string, MidiClip[]> = {}
  tracks.forEach((t, i) => {
    const clips = tab.midiClips?.[String(t.id)]
    if (clips && clips.length > 0) out[String(i)] = clips
  })
  return out
}

const clipsFromPersist = (raw: any, song: any): MidiClipMap | undefined => {
  if (!raw || typeof raw !== "object") return undefined
  const tracks = ((song?.tracks ?? []) as any[]).filter((t) => !t.isConductorTrack)
  const out: MidiClipMap = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!Array.isArray(value)) continue
    const index = Number(key)
    const track = Number.isInteger(index) ? tracks[index] : undefined
    if (!track) continue
    const clips: MidiClip[] = value
      .filter((c: any) => c && Array.isArray(c.notes))
      .map((c: any) => ({
        id: String(c.id ?? newClipId()),
        startTick: Math.max(0, Math.round(Number(c.startTick) || 0)),
        lengthTick: Math.max(1, Math.round(Number(c.lengthTick) || 1)),
        notes: c.notes.map((n: any) => ({
          tick: Math.max(0, Math.round(Number(n.tick) || 0)),
          duration: Math.max(1, Math.round(Number(n.duration) || 1)),
          noteNumber: Math.max(0, Math.min(127, Math.round(Number(n.noteNumber) || 0))),
          velocity: Math.max(1, Math.min(127, Math.round(Number(n.velocity) || 100))),
          ...(n.staccato === true ? { staccato: true } : {}),
        })),
      }))
    if (clips.length > 0) out[String(track.id)] = clips
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * Rebuild a real track's note events from persisted clip notes. This is also
 * the hydration path for custom note metadata (`staccato`) which ordinary MIDI
 * cannot carry.
 */
const rebuildTrackNoteEventsFromClips = (track: any, clips: MidiClip[]) => {
  const noteEvents = ((track.getEvents?.() ?? []) as any[]).filter(
    (e) => e.type === "channel" && e.subtype === "note",
  )
  if (noteEvents.length > 0) track.removeEvents(noteEvents.map((e) => e.id))
  const added: any[] = []
  for (const c of clips) {
    for (const n of c.notes) {
      added.push({
        type: "channel",
        subtype: "note",
        tick: Math.max(0, Math.round(c.startTick + n.tick)),
        duration: Math.max(1, Math.round(n.duration)),
        noteNumber: n.noteNumber,
        velocity: n.velocity ?? 100,
        ...(n.staccato ? { staccato: true } : {}),
      })
    }
  }
  if (added.length > 0) track.addEvents(added)
}

const mixerToPersist = (tab: ProjectTab): any => {
  if (!tab.mixer) return undefined
  const tracks = ((tab.song?.tracks ?? []) as any[]).filter((t) => !t.isConductorTrack)
  const out: any = { tracks: {}, zones: { ...(tab.mixer.zones ?? {}) } }
  tracks.forEach((t, i) => {
    const st = tab.mixer?.tracks?.[String(t.id)]
    if (st) out.tracks[String(i)] = st
  })
  if (Object.keys(out.tracks).length === 0) delete out.tracks
  if (Object.keys(out.zones).length === 0) delete out.zones
  return Object.keys(out).length > 0 ? out : undefined
}

const mixerFromPersist = (raw: any, song: any): MixerState | undefined => {
  if (!raw || typeof raw !== "object") return undefined
  const tracks = ((song?.tracks ?? []) as any[]).filter((t) => !t.isConductorTrack)
  const out: MixerState = {}
  if (raw.tracks && typeof raw.tracks === "object") {
    const m: Record<string, MixerChannelState> = {}
    for (const [key, value] of Object.entries(raw.tracks)) {
      const index = Number(key)
      const track = Number.isInteger(index) ? tracks[index] : undefined
      if (!track || !value || typeof value !== "object") continue
      const st = value as any
      m[String(track.id)] = {
        ...(st.mute ? { mute: true } : {}),
        ...(st.solo ? { solo: true } : {}),
        ...(typeof st.gain === "number" && Number.isFinite(st.gain) ? { gain: Math.max(0, Math.min(1, st.gain)) } : {}),
      }
    }
    if (Object.keys(m).length > 0) out.tracks = m
  }
  if (raw.zones && typeof raw.zones === "object") {
    const z: Record<string, MixerChannelState> = {}
    for (const [id, value] of Object.entries(raw.zones)) {
      if (!value || typeof value !== "object") continue
      const st = value as any
      z[id] = {
        ...(st.mute ? { mute: true } : {}),
        ...(st.solo ? { solo: true } : {}),
        ...(typeof st.gain === "number" && Number.isFinite(st.gain) ? { gain: Math.max(0, Math.min(1, st.gain)) } : {}),
      }
    }
    if (Object.keys(z).length > 0) out.zones = z
  }
  return out.tracks || out.zones ? out : undefined
}


const flattenAudioZone = (z: AudioZoneEntry): AudioZoneEntry[] =>
  z.parts && z.parts.length > 0 ? z.parts.flatMap(flattenAudioZone) : [z]

/**
 * A note belongs to a selected measure range only when it actually sounds
 * inside that range. A note ending at the left boundary or starting at the
 * right boundary only touches the range and must not be selected.
 */
const noteSoundsInRange = (
  tick: number,
  duration: number,
  range: { a: number; b: number },
) => tick < range.b && tick + duration > range.a

const lowerBoundTick = <T extends { tick: number }>(
  items: readonly T[],
  tick: number,
): number => {
  let lo = 0
  let hi = items.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (items[mid].tick < tick) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** 同级移动：选中项按顺序上移/下移一格（dir: -1 上，1 下） */
const reorderSelectedIds = (ids: string[], selected: Set<string>, dir: -1 | 1): string[] => {
  const list = [...ids]
  const indices = list.map((id, i) => (selected.has(id) ? i : -1)).filter((i) => i >= 0)
  if (dir < 0) {
    for (const i of indices) {
      if (i > 0 && !selected.has(list[i - 1])) [list[i - 1], list[i]] = [list[i], list[i - 1]]
    }
  } else {
    for (const i of [...indices].reverse()) {
      if (i < list.length - 1 && !selected.has(list[i + 1])) [list[i + 1], list[i]] = [list[i], list[i + 1]]
    }
  }
  return list
}

const RULER_H = 34
const PAD_L = 20
const timingFollowLabelStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 4,
  fontSize: 11,
  color: "#aab5c6",
  cursor: "pointer",
  whiteSpace: "nowrap",
}
const timingInlineValueStyle: CSSProperties = {
  color: "#b8c6de",
  fontSize: 12,
  minWidth: 42,
}

const timingPopoverButtonStyle = (
  open: boolean,
  disabled: boolean,
): CSSProperties => ({
  height: 28,
  padding: "0 10px",
  borderRadius: 7,
  border: `1px solid ${open ? "rgba(120,170,255,0.65)" : "rgba(120,140,175,0.18)"}`,
  background: open ? "rgba(111,179,224,0.45)" : "rgba(20,26,38,0.75)",
  color: open ? "#f4f8ff" : "#d3dcea",
  fontSize: 13,
  cursor: disabled ? "not-allowed" : "pointer",
  opacity: disabled ? 0.55 : 1,
  fontFamily: "'Roboto Mono', monospace",
})
const timingPopoverPanelStyle: CSSProperties = {
  position: "absolute",
  top: "calc(100% + 8px)",
  left: 0,
  width: 320,
  padding: 14,
  background: "#121a26",
  border: "1px solid rgba(120,140,175,0.3)",
  borderRadius: 10,
  boxShadow: "0 12px 36px rgba(0,0,0,0.5)",
  zIndex: 300,
}
const timingPopoverNumberBoxStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 4,
  height: 32,
  padding: "0 8px",
  borderRadius: 6,
  border: "1px solid rgba(120,140,175,0.3)",
  background: "rgba(8,11,17,0.6)",
}
const TimingPrecisionPopover: FC<{
  kind: "grid" | "snap"
  denominator: number
  disabled?: boolean
  onChange: (denominator: number) => void
  title: string
}> = ({ kind, denominator, disabled = false, onChange, title }) => {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(String(denominator))
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    setDraft(String(denominator))
  }, [denominator])
  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener("pointerdown", onDown, true)
    window.addEventListener("keydown", onKey, true)
    inputRef.current?.focus()
    inputRef.current?.select()
    return () => {
      window.removeEventListener("pointerdown", onDown, true)
      window.removeEventListener("keydown", onKey, true)
    }
  }, [open])
  const apply = (raw: string) => {
    setDraft(raw)
    const next = Number(raw)
    if (
      Number.isSafeInteger(next) &&
      next >= 1 &&
      next <= 64 &&
      next !== denominator
    ) {
      onChange(next)
    }
  }
  const label = kind === "grid" ? "网格细分" : "吸附分数"
  return (
    <div ref={rootRef} style={{ position: "relative", zIndex: 120 }}>
      <button
        type="button"
        data-timing-precision-trigger={kind}
        aria-label={kind === "grid" ? "当前小节网格精度" : "当前小节吸附精度"}
        aria-expanded={open}
        title={title}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        style={timingPopoverButtonStyle(open, disabled)}
      >
        1/{denominator}
      </button>
      {open && (
        <div role="dialog" aria-label={label} style={timingPopoverPanelStyle}>
          <div style={{ fontSize: 12, color: "#e6efff", marginBottom: 10 }}>
            {label}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={timingPopoverNumberBoxStyle}>
              <span style={{ color: "#8f99ab", fontSize: 12 }}>1/</span>
              <input
                ref={inputRef}
                type="number"
                min={1}
                max={64}
                step={1}
                value={draft}
                data-timing-grid-density={kind === "grid" ? "1" : undefined}
                data-timing-snap-precision={kind === "snap" ? "1" : undefined}
                aria-label={kind === "grid" ? "网格精度分母" : "吸附精度分母"}
                onChange={(e) => apply(e.target.value)}
                onBlur={() => setDraft(String(denominator))}
                style={{
                  width: 56,
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  color: "#e6efff",
                  fontSize: 13,
                  textAlign: "right",
                  colorScheme: "dark",
                }}
              />
            </div>
            <input
              type="range"
              min={1}
              max={64}
              step={1}
              value={denominator}
              aria-label={kind === "grid" ? "网格精度分母滑块" : "吸附精度分母滑块"}
              onChange={(e) => apply(e.target.value)}
              style={{ flex: 1, accentColor: "#6f9be0", cursor: "pointer" }}
            />
          </div>
        </div>
      )}
    </div>
  )
}

const TimingGridFractionPopover: FC<{
  numerator: number
  denominator: GridDenominator
  disabled?: boolean
  onChange: (numerator: number, denominator: GridDenominator) => void
  title: string
}> = ({ numerator, denominator, disabled = false, onChange, title }) => {
  const [open, setOpen] = useState(false)
  const [numeratorDraft, setNumeratorDraft] = useState(String(numerator))
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    setNumeratorDraft(String(numerator))
  }, [numerator])
  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener("pointerdown", onDown, true)
    window.addEventListener("keydown", onKey, true)
    inputRef.current?.focus()
    inputRef.current?.select()
    return () => {
      window.removeEventListener("pointerdown", onDown, true)
      window.removeEventListener("keydown", onKey, true)
    }
  }, [open])
  const applyNumerator = (raw: string) => {
    setNumeratorDraft(raw)
    const next = Number(raw)
    if (
      Number.isSafeInteger(next) &&
      next >= 1 &&
      next <= MAX_GRID_NUMERATOR &&
      next !== numerator
    ) {
      onChange(next, denominator)
    }
  }
  return (
    <div ref={rootRef} style={{ position: "relative", zIndex: 120 }}>
      <button
        type="button"
        data-timing-precision-trigger="grid"
        data-timing-grid-fraction={`${numerator}/${denominator}`}
        aria-label="当前小节网格精度"
        aria-expanded={open}
        title={title}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        style={timingPopoverButtonStyle(open, disabled)}
      >
        {numerator}/{denominator}
      </button>
      {open && (
        <div role="dialog" aria-label="网格细分" style={timingPopoverPanelStyle}>
          <div style={{ fontSize: 12, color: "#e6efff", marginBottom: 10 }}>
            网格细分
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={timingPopoverNumberBoxStyle}>
              <span style={{ color: "#8f99ab", fontSize: 12 }}>分子</span>
              <input
                ref={inputRef}
                type="number"
                min={1}
                max={MAX_GRID_NUMERATOR}
                step={1}
                value={numeratorDraft}
                data-timing-grid-density="1"
                aria-label="网格精度分子"
                onChange={(e) => applyNumerator(e.target.value)}
                onBlur={() => setNumeratorDraft(String(numerator))}
                style={{
                  width: 56,
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  color: "#e6efff",
                  fontSize: 13,
                  textAlign: "right",
                  colorScheme: "dark",
                }}
              />
            </div>
            <input
              type="range"
              min={1}
              max={MAX_GRID_NUMERATOR}
              step={1}
              value={numerator}
              aria-label="网格精度分子滑块"
              onChange={(e) => applyNumerator(e.target.value)}
              style={{ flex: 1, accentColor: "#6f9be0", cursor: "pointer" }}
            />
          </div>
          <div
            style={{
              marginTop: 10,
              marginBottom: 6,
              fontSize: 11,
              color: "#8f99ab",
            }}
          >
            分母（出谱时值）
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            {GRID_DENOMINATORS.map((value) => (
              <button
                key={value}
                type="button"
                data-timing-grid-denominator={value}
                aria-pressed={denominator === value}
                onClick={() => onChange(numerator, value)}
                style={{
                  flex: 1,
                  height: 26,
                  borderRadius: 5,
                  border:
                    denominator === value
                      ? "1px solid rgba(140,185,255,0.8)"
                      : "1px solid rgba(120,140,175,0.25)",
                  background:
                    denominator === value
                      ? "rgba(111,179,224,0.35)"
                      : "rgba(8,11,17,0.6)",
                  color: denominator === value ? "#f4f8ff" : "#c3ccdb",
                  cursor: "pointer",
                  fontSize: 12,
                }}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

const TimingProjectDefaultsPopover: FC<{
  gridDensity: number | null
  gridDenominator: GridDenominator
  snapStep: Rational | null
  activeSnapStep: Rational
  onApply: (defaults: {
    gridDensity: number | null
    gridDenominator: GridDenominator
    snapStep: Rational | null
  }) => void
}> = ({
  gridDensity,
  gridDenominator,
  snapStep,
  activeSnapStep,
  onApply,
}) => {
  const [open, setOpen] = useState(false)
  const [gridNumeratorText, setGridNumeratorText] = useState(
    String(gridDensity ?? 4),
  )
  const [gridDenominatorDraft, setGridDenominatorDraft] =
    useState<GridDenominator>(gridDenominator)
  const [snapFollowsGrid, setSnapFollowsGrid] = useState(snapStep === null)
  const [snapDenominatorText, setSnapDenominatorText] = useState(
    String((snapStep ?? activeSnapStep).denominator),
  )
  const rootRef = useRef<HTMLDivElement>(null)
  const gridEditable = gridDensity !== null
  const gridNumerator = Number(gridNumeratorText)
  const gridNumeratorValid = gridEditable
    ? Number.isSafeInteger(gridNumerator) &&
      gridNumerator >= 1 &&
      gridNumerator <= MAX_GRID_NUMERATOR
    : true
  const snapDenominator = Number(snapDenominatorText)
  const snapDenominatorValid = snapFollowsGrid
    ? true
    : Number.isSafeInteger(snapDenominator) &&
      snapDenominator >= 1 &&
      snapDenominator <= 64
  const canApply = gridNumeratorValid && snapDenominatorValid
  const gridSummary =
    gridDensity === null ? "自定义结构" : `${gridDensity}/${gridDenominator}`
  const snapSummary =
    snapStep === null ? "跟随网格" : `1/${snapStep.denominator}`

  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        setOpen(false)
      }
    }
    window.addEventListener("pointerdown", onDown, true)
    window.addEventListener("keydown", onKey, true)
    return () => {
      window.removeEventListener("pointerdown", onDown, true)
      window.removeEventListener("keydown", onKey, true)
    }
  }, [open])

  const openPanel = () => {
    setGridNumeratorText(String(gridDensity ?? 4))
    setGridDenominatorDraft(gridDenominator)
    setSnapFollowsGrid(snapStep === null)
    setSnapDenominatorText(
      String((snapStep ?? activeSnapStep).denominator),
    )
    setOpen(true)
  }

  const apply = () => {
    if (!canApply) return
    onApply({
      gridDensity: gridDensity === null ? null : gridNumerator,
      gridDenominator: gridDenominatorDraft,
      snapStep: snapFollowsGrid
        ? null
        : makeRational(1, snapDenominator),
    })
    setOpen(false)
  }

  const sliderValue = Number.isSafeInteger(gridNumerator)
    ? Math.min(MAX_GRID_NUMERATOR, Math.max(1, gridNumerator))
    : 1

  return (
    <div ref={rootRef} style={{ position: "relative", zIndex: 120 }}>
      <button
        type="button"
        data-timing-project-defaults="1"
        aria-expanded={open}
        aria-label="项目默认网格和吸附"
        title={`项目默认：网格 ${gridSummary}，吸附 ${snapSummary}。修改后只影响没有单独设置的小节；应用时会清理与默认相同的小节覆盖。`}
        onClick={() => {
          if (open) setOpen(false)
          else openPanel()
        }}
        style={timingPopoverButtonStyle(open, false)}
      >
        项目默认
      </button>
      {open && (
        <div
          role="dialog"
          data-timing-project-defaults-panel="1"
          aria-label="项目默认网格和吸附"
          style={{ ...timingPopoverPanelStyle, width: 380 }}
        >
          <div style={{ fontSize: 12, color: "#e6efff", marginBottom: 8 }}>
            项目默认网格
          </div>
          {gridEditable ? (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={timingPopoverNumberBoxStyle}>
                  <span style={{ color: "#8f99ab", fontSize: 12 }}>分子</span>
                  <input
                    type="number"
                    min={1}
                    max={MAX_GRID_NUMERATOR}
                    step={1}
                    value={gridNumeratorText}
                    data-timing-project-grid-numerator="1"
                    aria-label="项目默认网格分子"
                    onChange={(event) =>
                      setGridNumeratorText(event.target.value)
                    }
                    style={{
                      width: 56,
                      background: "transparent",
                      border: "none",
                      outline: "none",
                      color: "#e6efff",
                      fontSize: 13,
                      textAlign: "right",
                      colorScheme: "dark",
                    }}
                  />
                </div>
                <input
                  type="range"
                  min={1}
                  max={MAX_GRID_NUMERATOR}
                  step={1}
                  value={sliderValue}
                  aria-label="项目默认网格分子滑块"
                  onChange={(event) =>
                    setGridNumeratorText(event.target.value)
                  }
                  style={{ flex: 1, accentColor: "#6f9be0", cursor: "pointer" }}
                />
              </div>
              <div
                style={{
                  marginTop: 10,
                  marginBottom: 6,
                  fontSize: 11,
                  color: "#8f99ab",
                }}
              >
                分母（出谱时值）
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                {GRID_DENOMINATORS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    data-timing-project-grid-denominator={value}
                    aria-pressed={gridDenominatorDraft === value}
                    onClick={() => setGridDenominatorDraft(value)}
                    style={{
                      flex: 1,
                      height: 26,
                      borderRadius: 5,
                      border:
                        gridDenominatorDraft === value
                          ? "1px solid rgba(140,185,255,0.8)"
                          : "1px solid rgba(120,140,175,0.25)",
                      background:
                        gridDenominatorDraft === value
                          ? "rgba(111,179,224,0.35)"
                          : "rgba(8,11,17,0.6)",
                      color:
                        gridDenominatorDraft === value
                          ? "#f4f8ff"
                          : "#c3ccdb",
                      cursor: "pointer",
                      fontSize: 12,
                    }}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div style={{ fontSize: 11, color: "#8f99ab", lineHeight: 1.6 }}>
              当前项目默认网格是自定义结构，不会在本面板中覆盖它；仍可设置吸附默认。
            </div>
          )}
          <div
            style={{
              marginTop: 14,
              paddingTop: 12,
              borderTop: "1px solid rgba(120,140,175,0.18)",
            }}
          >
            <div style={{ fontSize: 12, color: "#e6efff", marginBottom: 8 }}>
              项目默认吸附
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <label style={timingFollowLabelStyle}>
                <input
                  type="checkbox"
                  data-timing-project-snap-follow="1"
                  checked={snapFollowsGrid}
                  onChange={(event) =>
                    setSnapFollowsGrid(event.target.checked)
                  }
                  style={{ accentColor: "#f2d08a", margin: 0 }}
                />
                跟随网格
              </label>
              <div style={timingPopoverNumberBoxStyle}>
                <span style={{ color: "#8f99ab", fontSize: 12 }}>1/</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  step={1}
                  value={snapDenominatorText}
                  disabled={snapFollowsGrid}
                  data-timing-project-snap-denominator="1"
                  aria-label="项目默认吸附分母"
                  onChange={(event) =>
                    setSnapDenominatorText(event.target.value)
                  }
                  style={{
                    width: 56,
                    background: "transparent",
                    border: "none",
                    outline: "none",
                    color: "#e6efff",
                    fontSize: 13,
                    textAlign: "right",
                    colorScheme: "dark",
                    opacity: snapFollowsGrid ? 0.45 : 1,
                  }}
                />
              </div>
            </div>
          </div>
          <div style={{ marginTop: 14, display: "flex", gap: 8 }}>
            <button
              type="button"
              data-timing-project-defaults-apply="1"
              disabled={!canApply}
              onClick={apply}
              style={timingPopoverButtonStyle(false, !canApply)}
            >
              应用并清理相同覆盖
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={timingPopoverButtonStyle(false, false)}
            >
              取消
            </button>
          </div>
          <div
            style={{
              marginTop: 10,
              fontSize: 11,
              color: "#8f99ab",
              lineHeight: 1.5,
            }}
          >
            只影响未单独设置的小节。应用时会移除与默认值相同的小节覆盖；不同的小节覆盖保留。
          </div>
        </div>
      )}
    </div>
  )
}

const MIN_MEASURE_DURATION_SECONDS = 0.01
const PAD_R = 26
const GAP = 8
const BASE_BARS = 8
const MIN_BARS = 0.25
const MAX_BARS = 1024
const MIN_VIEW_SCALE_Y = 0.45
const MAX_VIEW_SCALE_Y = 4
const TRACKPAD_PINCH_SENSITIVITY = 0.009
const TRACKPAD_PAN_SENSITIVITY = 1.7
const TRACKPAD_GESTURE_COOLDOWN_MS = 140
const KEY_W = 58
const TILE_W = 1600
const AUDIO_LANE_H = 68
/** 分部视图底部力度条高度 */
const VELOCITY_LANE_H = 76
/** 分部视图下方独立踏板小窗口高度（不占工作区布局） */
const PEDAL_LANE_H = 64
/** 所有视图栏都是工作区底部的绝对定位浮层，不参与工作区布局。 */
const LANE_PANEL_BOTTOM = 12
const pedalButtonStyle: CSSProperties = {
  height: 22,
  padding: "0 8px",
  borderRadius: 5,
  border: "1px solid rgba(120,170,255,0.35)",
  background: "rgba(20,30,48,0.9)",
  color: "#dbe8ff",
  fontSize: 11,
  cursor: "pointer",
  whiteSpace: "nowrap",
}
const groupMemberBarStyle: CSSProperties = {
  position: "absolute",
  top: RULER_H + 6,
  left: 12,
  zIndex: 10,
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: 5,
  maxWidth: "calc(100% - 24px)",
  padding: "4px 6px",
  borderRadius: 6,
  background: "rgba(8,11,17,0.86)",
  border: "1px solid rgba(120,140,175,0.22)",
  color: "#c7d2e3",
  fontSize: 11,
  boxSizing: "border-box",
}
const groupMemberButtonStyle: CSSProperties = {
  height: 22,
  minWidth: 22,
  padding: "0 5px",
  borderRadius: 5,
  border: "1px solid rgba(120,140,175,0.24)",
  background: "rgba(20,30,48,0.9)",
  color: "#dbe8ff",
  fontSize: 11,
  cursor: "pointer",
  whiteSpace: "nowrap",
}
const groupMemberChipStyle: CSSProperties = {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: 4,
  height: 26,
  padding: "0 4px",
  borderRadius: 5,
  background: "rgba(255,255,255,0.04)",
  border: "1px solid rgba(120,140,175,0.16)",
  boxSizing: "border-box",
}
const groupMemberSwatchStyle: CSSProperties = {
  width: 13,
  height: 13,
  padding: 0,
  borderRadius: 3,
  border: "1px solid rgba(255,255,255,0.35)",
  cursor: "pointer",
}
const groupMemberPaletteStyle: CSSProperties = {
  position: "absolute",
  top: "calc(100% + 5px)",
  left: 0,
  zIndex: 20,
  display: "flex",
  flexWrap: "wrap",
  gap: 4,
  width: 132,
  padding: 5,
  borderRadius: 6,
  background: "rgba(8,11,17,0.98)",
  border: "1px solid rgba(120,140,175,0.28)",
  boxShadow: "0 8px 22px rgba(0,0,0,0.45)",
  boxSizing: "border-box",
}

const Overlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: 900;
  display: flex;
  flex-direction: column;
  background: radial-gradient(120% 90% at 20% 0%, #0d121c 0%, #07090f 55%, #05070b 100%);
  color: #e9edf5;
  font-family: Inter, "Microsoft YaHei", sans-serif;
  user-select: none;
`

const TopBar = styled.div`
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: rgba(10, 14, 22, 0.9);
  border-bottom: 1px solid rgba(120, 140, 175, 0.14);
  position: relative;
  z-index: 20;
`



const Sub = styled.div`
  font-size: 11px;
  color: #8d98ab;
`

const ProjectTabLabel = styled.span<{
  $active: boolean
  $saveState?: "dirty" | "error" | undefined
}>`
  cursor: pointer;
  font-size: 12px;
  white-space: nowrap;
  font-weight: ${(p) => (p.$active ? 600 : 400)};
  color: ${(p) => (p.$active ? "#e6efff" : "#8f99ab")};

  &::after {
    content: ${(p) => (p.$saveState ? '""' : "none")};
    display: ${(p) => (p.$saveState ? "inline-block" : "none")};
    width: 5px;
    height: 5px;
    margin-left: 5px;
    border-radius: 50%;
    vertical-align: middle;
    background: ${(p) => (p.$saveState === "error" ? "#e08a8a" : "#c8a35a")};
  }
`

const Mono = styled.div`
  font-family: "Roboto Mono", monospace;
  font-size: 13px;
  color: #dfe6f2;
`

const Spacer = styled.div`
  flex: 1;
`

const Group = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`

const Divider = styled.div`
  width: 1px;
  height: 18px;
  background: rgba(120, 140, 175, 0.18);
  margin: 0 4px;
`

const MenuRow = styled.div`
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 10px;
  height: 32px;
  background: #0e131c;
  border-bottom: 1px solid rgba(120, 140, 175, 0.10);
  position: relative;
  z-index: 300;
`

const MenuWrap = styled.div`
  position: relative;
`

const MenuLabel = styled.div<{ active?: boolean }>`
  padding: 4px 10px;
  border-radius: 5px;
  font-size: 12px;
  cursor: default;
  color: ${(p) => (p.active ? "#f4f8ff" : "#d3dcea")};
  background: ${(p) => (p.active ? "rgba(90,130,200,0.25)" : "transparent")};
`

const Dropdown = styled.div`
  position: absolute;
  top: 28px;
  left: 0;
  min-width: 210px;
  padding: 6px;
  background: #121a26;
  border: 1px solid rgba(120, 140, 175, 0.18);
  border-radius: 8px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
  z-index: 40;
`

const SubDropdown = styled(Dropdown)`
  top: -6px;
  left: 100%;
  min-width: 230px;
`

const MenuItem = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 12px;
  color: #e6ecf6;
  cursor: pointer;

  &:hover {
    background: rgba(90, 130, 200, 0.18);
    color: #fff;
  }
`

const QuickRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 14px;
  height: 44px;
  background: rgba(10, 14, 22, 0.9);
  border-bottom: 1px solid rgba(120, 140, 175, 0.14);
`

const TimingRow = styled.div`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 14px;
  height: 34px;
  background: rgba(13, 18, 27, 0.94);
  border-bottom: 1px solid rgba(120, 140, 175, 0.10);
  white-space: nowrap;
`

const Btn = styled.button<{ active?: boolean }>`
  height: 28px;
  padding: 0 12px;
  border-radius: 7px;
  border: 1px solid ${(p) => (p.active ? "rgba(120,170,255,0.55)" : "rgba(120,140,175,0.18)")};
  background: ${(p) => (p.active ? "rgba(70,120,200,0.28)" : "rgba(20,26,38,0.75)")};
  color: ${(p) => (p.active ? "#f4f8ff" : "#d3dcea")};
  font-size: 13px;
  cursor: pointer;

  &:hover {
    background: rgba(40, 52, 74, 0.85);
  }
`

const Body = styled.div`
  flex: 1;
  display: flex;
  min-height: 0;
`

const LeftPanel = styled.div`
  width: 264px;
  flex-shrink: 0;
  position: relative;
  border-right: 1px solid rgba(120, 140, 175, 0.12);
  background: rgba(8, 11, 17, 0.6);
  overflow: hidden;
`

const RowBox = styled.div<{ top: number; height: number; active: boolean }>`
  position: absolute;
  left: 0;
  right: 0;
  top: ${(p) => p.top}px;
  height: ${(p) => p.height}px;
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 0 16px;
  cursor: pointer;
  background: ${(p) => (p.active ? "rgba(90,130,200,0.12)" : "transparent")};
  border-left: 2px solid ${(p) => (p.active ? "rgba(120,170,255,0.75)" : "transparent")};

  &:hover {
    background: rgba(255, 255, 255, 0.03);
  }
`

const Dot = styled.div<{ color: string }>`
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1.5px solid ${(p) => p.color};
  flex-shrink: 0;
  position: relative;
  box-shadow: 0 0 12px ${(p) => p.color}44;

  &::after {
    content: "";
    position: absolute;
    inset: 7px;
    border-radius: 50%;
    background: ${(p) => p.color};
    opacity: 0.85;
  }
`

const ZoneName = styled.div`
  font-size: 13px;
  font-weight: 600;
  color: #e9edf5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`

const ZoneMeta = styled.div`
  font-size: 10px;
  color: #5f6a7e;
  margin-top: 3px;
`

const CanvasWrap = styled.div`
  flex: 1;
  min-width: 0;
  position: relative;
  overflow: hidden;
  cursor: crosshair;
`

/** 视图栏统一外壳：绝对定位在工作区底部，绝不改变工作区尺寸/布局。 */
const LocalLanePanel = styled.div<{ bottom: number; height: number }>`
  position: absolute;
  left: 0;
  right: 0;
  bottom: ${(p) => p.bottom}px;
  height: ${(p) => p.height}px;
  z-index: 14;
  display: flex;
  flex-direction: column;
  background: rgba(8, 11, 17, 0.98);
  border-top: 2px solid rgba(188, 218, 255, 0.72);
  box-shadow:
    0 -1px 0 rgba(200, 225, 255, 0.22),
    0 -12px 32px rgba(0, 0, 0, 0.6),
    inset 0 0 0 1px rgba(145, 182, 235, 0.32);
`

const LocalLaneHeader = styled.div`
  height: 22px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 8px;
  border-bottom: 1px solid rgba(120, 140, 175, 0.12);
`

const LocalLaneTitle = styled.span`
  font-size: 10.5px;
  letter-spacing: 0.4px;
  color: rgba(170, 181, 198, 0.85);
`

const LocalLaneCanvas = styled.canvas`
  flex: 1;
  min-height: 0;
  width: 100%;
  display: block;
`

const TrackLayer = styled.div`
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  will-change: transform;
  transform: translate3d(0, 0, 0);
`

const Playhead = styled.div`
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: #f2d08a;
  box-shadow: 0 0 8px rgba(242, 208, 138, 0.4);
  will-change: transform;
  transform: translate3d(0, 0, 0);
  pointer-events: none;
  z-index: 3;
`

const cleanName = (raw: string | undefined, index: number, program: number) => {
  const family = GM_FAMILIES[Math.floor(program / 8)] ?? "乐器"
  const name = (raw ?? "").trim()
  const broken = /[�À-ÿ]{2,}/.test(name) || /[^ -~一-鿿]/.test(name)
  return !name || broken ? `${family} · 轨 ${index + 1}` : name
}

type TreeShared = {
  selectedIds: string[]
  auditionId: string | null
  onSelect: (id: string, ctrl: boolean) => void
  onContext: (ev: MouseEvent, node: AssetNode) => void
}

const AssetTreeView: FC<TreeShared & { nodes: AssetNode[]; depth: number }> = ({
  nodes,
  depth,
  selectedIds,
  auditionId,
  onSelect,
  onContext,
}) => (
  <>
    {nodes.map((n) =>
      n.type === "folder" ? (
        <AssetTreeView
          key={n.id}
          nodes={n.children}
          depth={depth + 1}
          selectedIds={selectedIds}
          auditionId={auditionId}
          onSelect={onSelect}
          onContext={onContext}
        />
      ) : (
        <AssetTreeNode
          key={n.id}
          node={n}
          depth={depth}
          selectedIds={selectedIds}
          auditionId={auditionId}
          onSelect={onSelect}
          onContext={onContext}
        />
      ),
    )}
  </>
)

const AssetTreeNode: FC<TreeShared & { node: AssetFile; depth: number }> = ({
  node,
  depth,
  selectedIds,
  auditionId,
  onSelect,
  onContext,
}) => {
  const [open, setOpen] = useState(true)
  const kids = node.children ?? []
  const selected = selectedIds.includes(node.id)
  const pad = 14 + depth * 14
  return (
    <>
      <div
        onClick={(e) => {
          e.stopPropagation()
          onSelect(node.id, e.ctrlKey || e.metaKey)
        }}
        onContextMenu={(e) => onContext(e, node)}
        style={{
          padding: "3px 14px",
          paddingLeft: pad,
          fontSize: 12,
          color: selected ? "#e6efff" : "#aeb8c8",
          cursor: "pointer",
          display: "flex",
          gap: 7,
          alignItems: "center",
          background: selected ? "rgba(111,179,224,0.18)" : "transparent",
          borderLeft: selected ? "2px solid #6fb3e0" : "2px solid transparent",
        }}
      >
        <span
          onClick={(e) => {
            e.stopPropagation()
            if (kids.length) setOpen((v) => !v)
          }}
          style={{ width: 12, flex: "0 0 12px", color: "#6a7488" }}
        >
          {kids.length ? (open ? "▾" : "▸") : ""}
        </span>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{node.name}</span>
        <span style={{ marginLeft: "auto", fontSize: 10, color: auditionId === node.id ? "#8fd8b4" : "#7b8598" }}>
          {auditionId === node.id ? "试听中" : node.kind === "audio" ? "音频" : "MIDI"}
        </span>
      </div>
      {open && kids.length > 0 && (
        <AssetTreeView
          nodes={kids}
          depth={depth + 1}
          selectedIds={selectedIds}
          auditionId={auditionId}
          onSelect={onSelect}
          onContext={onContext}
        />
      )}
    </>
  )
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

const localLayoutFor = (
  zone: Zone | null | undefined,
  sizeH: number,
  scaleY: number,
  expanded = false,
): LocalLayout | null => {
  if (!zone) return null
  const pitches = zone.notes.map((n) => n.noteNumber)
  const focusLo = pitches.length > 0 ? Math.max(0, Math.min(...pitches) - 1) : 48
  const focusHi = pitches.length > 0 ? Math.min(127, Math.max(...pitches) + 1) : 72
  const areaTop = RULER_H + 10
  const areaBot = Math.max(
    sizeH - 10,
    areaTop + 40,
  )
  const rowHBase = clamp((areaBot - areaTop) / (focusHi - focusLo + 1), 6, 26)
  // Default framing is the original note-range fold. The full 88-key content
  // (and any out-of-range notes) is only exposed once the user pans or zooms
  // vertically.
  const lo = expanded
    ? pitches.length > 0
      ? Math.min(21, ...pitches)
      : 21
    : focusLo
  const hi = expanded
    ? pitches.length > 0
      ? Math.max(108, ...pitches)
      : 108
    : focusHi
  // Once the full range is expanded, never let it shrink smaller than the
  // workspace: the 88-key block (plus any out-of-range notes) must stay at
  // least as tall as the available pitch area.
  const minRowH = expanded
    ? (areaBot - areaTop) / Math.max(1, hi - lo + 1)
    : 4
  const rowH = clamp(rowHBase * scaleY, Math.max(4, minRowH), 64)
  const usedH = rowH * (hi - lo + 1)
  return {
    lo,
    hi,
    rowH,
    yTop: expanded ? areaTop : areaTop + ((areaBot - areaTop) - usedH) / 2,
    noteH: expanded ? Math.max(4, rowH * 0.72) : Math.max(6, rowH * 0.72),
    focusLo,
    focusHi,
    areaTop,
    areaBottom: areaBot,
  }
}

const localDefaultScrollY = (layout: LocalLayout): number => {
  const available = Math.max(1, layout.areaBottom - layout.areaTop)
  const focusRows = layout.focusHi - layout.focusLo + 1
  const centerRow = layout.hi - layout.focusHi + focusRows / 2
  const contentHeight = layout.rowH * (layout.hi - layout.lo + 1)
  return clamp(
    centerRow * layout.rowH - available / 2,
    0,
    Math.max(0, contentHeight - available),
  )
}

const localMinViewScaleY = (
  zone: Zone | null | undefined,
  sizeH: number,
): number => {
  const full = localLayoutFor(zone, sizeH, 1, true)
  if (!full) return MIN_VIEW_SCALE_Y
  const area = Math.max(1, full.areaBottom - full.areaTop)
  const content = full.rowH * (full.hi - full.lo + 1)
  if (content <= 0) return MIN_VIEW_SCALE_Y
  return Math.max(MIN_VIEW_SCALE_Y, Math.min(MAX_VIEW_SCALE_Y, area / content))
}

export class HornetErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  override componentDidCatch(error: Error) {
    console.error("Hornet error:", error)
  }

  override render() {
    if (this.state.error) {
      return (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9999,
            background: "#0b0f16",
            color: "#e9edf5",
            padding: 32,
            fontFamily: "Consolas, monospace",
            overflow: "auto",
          }}
        >
          <h2 style={{ fontSize: 16, marginBottom: 12 }}>Hornet 出错了</h2>
          <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, lineHeight: 1.5 }}>
            {String(this.state.error?.stack || this.state.error)}
          </pre>
          <button
            onClick={() => location.reload()}
            style={{ marginTop: 16, padding: "6px 14px", fontSize: 12 }}
          >
            刷新页面
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

let sharedDecodeCtx: AudioContext | null = null

const getDecodeCtx = () => {
  if (!sharedDecodeCtx) sharedDecodeCtx = new AudioContext()
  return sharedDecodeCtx
}

let crcTable: Uint32Array | null = null
const getCrcTable = () => {
  if (crcTable) return crcTable
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  crcTable = t
  return t
}

const crc32 = (data: Uint8Array) => {
  const table = getCrcTable()
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i += 1) crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

async function makeZip(files: { name: string; data: Blob | Uint8Array }[]): Promise<Blob> {
  const enc = new TextEncoder()
  const parts: BlobPart[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const data = (f.data instanceof Blob ? new Uint8Array(await f.data.arrayBuffer()) : f.data) as Uint8Array<ArrayBuffer>
    const name = enc.encode(f.name)
    const crc = crc32(data)
    const local = new Uint8Array(30 + name.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true)
    lv.setUint16(8, 0, true)
    lv.setUint16(10, 0, true)
    lv.setUint16(12, 0x5021, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, data.length, true)
    lv.setUint32(22, data.length, true)
    lv.setUint16(26, name.length, true)
    lv.setUint16(28, 0, true)
    local.set(name, 30)
    parts.push(local, data)
    const c = new Uint8Array(46 + name.length)
    const cv = new DataView(c.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint16(12, 0, true)
    cv.setUint16(14, 0x5021, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, data.length, true)
    cv.setUint32(24, data.length, true)
    cv.setUint16(28, name.length, true)
    cv.setUint32(42, offset, true)
    c.set(name, 46)
    central.push(c)
    offset += local.length + data.length
  }
  const centralSize = central.reduce((a, b) => a + b.length, 0)
  const end = new Uint8Array(22)
  const ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, files.length, true)
  ev.setUint16(10, files.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  return new Blob([...parts, ...central, end] as BlobPart[], { type: "application/octet-stream" })
}

async function readZip(blob: Blob): Promise<Map<string, Uint8Array>> {
  const buf = new Uint8Array(await blob.arrayBuffer())
  const dv = new DataView(buf.buffer)
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i -= 1) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error("不是有效的 .dhf 文件")
  const count = dv.getUint16(eocd + 10, true)
  let off = dv.getUint32(eocd + 16, true)
  const out = new Map<string, Uint8Array>()
  const dec = new TextDecoder()
  for (let i = 0; i < count; i += 1) {
    if (dv.getUint32(off, true) !== 0x02014b50) throw new Error("zip 目录损坏")
    const method = dv.getUint16(off + 10, true)
    const compSize = dv.getUint32(off + 20, true)
    const nameLen = dv.getUint16(off + 28, true)
    const extraLen = dv.getUint16(off + 30, true)
    const commentLen = dv.getUint16(off + 32, true)
    const localOff = dv.getUint32(off + 42, true)
    const name = dec.decode(buf.subarray(off + 46, off + 46 + nameLen))
    if (method !== 0) throw new Error("暂不支持压缩的 .dhf")
    const lNameLen = dv.getUint16(localOff + 26, true)
    const lExtraLen = dv.getUint16(localOff + 28, true)
    const start = localOff + 30 + lNameLen + lExtraLen
    out.set(name, buf.subarray(start, start + compSize))
    off += 46 + nameLen + extraLen + commentLen
  }
  return out
}

async function decodeAudioPeaks(blob: Blob): Promise<{ peaks: Float32Array; duration: number }> {
  const buf = await blob.arrayBuffer()
  const decoded = await getDecodeCtx().decodeAudioData(buf)
  const N = 4096
  const out = new Float32Array(N)
  const ch = decoded.getChannelData(0)
  const per = Math.max(1, Math.floor(ch.length / N))
  const stride = Math.max(1, Math.floor(per / 64))
  for (let i = 0; i < N; i += 1) {
    let m = 0
    const base = i * per
    for (let j = 0; j < per; j += stride) m = Math.max(m, Math.abs(ch[base + j] ?? 0))
    out[i] = m
  }
  let maxPeak = 0
  for (let i = 0; i < N; i += 1) maxPeak = Math.max(maxPeak, out[i])
  if (maxPeak > 0) for (let i = 0; i < N; i += 1) out[i] = Math.pow(out[i] / maxPeak, 0.6)
  return { peaks: out, duration: decoded.duration }
}

// 波形预览要先把整首歌解成 PCM；超长/超大文件直接跳过波形，仍然可以加入轨道播放。
const MAX_WAVEFORM_SECONDS = 20 * 60
const MAX_WAVEFORM_SOURCE_BYTES = 256 * 1024 * 1024

/** 用 <audio> 只读元数据拿时长，避免为了时长而完整解码 */
const readAudioDuration = (blob: Blob) =>
  new Promise<number>((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const audio = new Audio()
    let done = false
    const finish = (fn: () => void) => {
      if (done) return
      done = true
      audio.onloadedmetadata = null
      audio.onerror = null
      URL.revokeObjectURL(url)
      fn()
    }
    audio.preload = "metadata"
    audio.onloadedmetadata = () => {
      const duration = audio.duration
      if (Number.isFinite(duration) && duration > 0) {
        finish(() => resolve(duration))
      } else {
        finish(() => reject(new Error("invalid audio duration")))
      }
    }
    audio.onerror = () => finish(() => reject(new Error("audio metadata error")))
    audio.src = url
  })

async function mixAudioBlobs(blobs: Blob[]): Promise<{ blob: Blob; peaks: Float32Array; duration: number }> {
  const ctx = getDecodeCtx()
  const buffers: AudioBuffer[] = []
  for (const b of blobs) buffers.push(await ctx.decodeAudioData(await b.arrayBuffer()))
  const sr = buffers[0]?.sampleRate ?? 44100
  const duration = Math.max(...buffers.map((b) => b.duration))
  const offline = new OfflineAudioContext(2, Math.ceil(duration * sr), sr)
  for (const buf of buffers) {
    const src = offline.createBufferSource()
    src.buffer = buf
    src.connect(offline.destination)
    src.start(0)
  }
  const mixed = await offline.startRendering()
  const left = mixed.getChannelData(0)
  const right = mixed.getChannelData(1)
  const n = left.length
  const pcm = new Int16Array(n * 2)
  for (let i = 0; i < n; i += 1) {
    pcm[i * 2] = Math.max(-1, Math.min(1, left[i])) * 32767
    pcm[i * 2 + 1] = Math.max(-1, Math.min(1, right[i])) * 32767
  }
  const wav = new ArrayBuffer(44 + pcm.byteLength)
  const dv = new DataView(wav)
  const w = (o: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) dv.setUint8(o + i, s.charCodeAt(i))
  }
  w(0, "RIFF")
  dv.setUint32(4, 36 + pcm.byteLength, true)
  w(8, "WAVEfmt ")
  dv.setUint32(16, 16, true)
  dv.setUint16(20, 1, true)
  dv.setUint16(22, 2, true)
  dv.setUint32(24, sr, true)
  dv.setUint32(28, sr * 4, true)
  dv.setUint16(32, 4, true)
  dv.setUint16(34, 16, true)
  w(36, "data")
  dv.setUint32(40, pcm.byteLength, true)
  new Uint8Array(wav, 44).set(new Uint8Array(pcm.buffer))
  const N = 4096
  const peaks = new Float32Array(N)
  const per = Math.max(1, Math.floor(n / N))
  const stride = Math.max(1, Math.floor(per / 64))
  for (let i = 0; i < N; i += 1) {
    let m = 0
    const base = i * per
    for (let j = 0; j < per; j += stride) m = Math.max(m, Math.abs(left[base + j] ?? 0))
    peaks[i] = m
  }
  let maxPeak = 0
  for (let i = 0; i < N; i += 1) maxPeak = Math.max(maxPeak, peaks[i])
  if (maxPeak > 0) for (let i = 0; i < N; i += 1) peaks[i] = Math.pow(peaks[i] / maxPeak, 0.6)
  return { blob: new Blob([wav], { type: "audio/wav" }), peaks, duration }
}

/** 把当前 song（含速度/拍号）序列化为 MIDI 快照，用于工程持久化 */
const songToSnapshot = (song: any): ArrayBuffer => {
  const bytes = songToMidi(song)
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

const sanitizeProjectFileName = (name: string) =>
  (name || "未命名工程").replace(/[\\/:*?"<>|]+/g, "_")

/** 把单个工程（一个顶部标签）序列化成 .dhf 单文件 ZIP */
const buildProjectBlob = async (tab: ProjectTab, state: DhfState): Promise<Blob> => {
  const pname = sanitizeProjectFileName(tab.name)
  const files: { name: string; data: Blob | Uint8Array }[] = []
  const entry: any = {
    id: tab.id,
    name: tab.name,
    project: pname,
    audioName: tab.audioName ?? null,
    stems: [],
    midi: null,
    assets: null,
    midiClips: clipsToPersist(tab) ?? null,
    mixer: mixerToPersist(tab) ?? null,
    timing:
      tab.timing && tab.timing.timebase === tab.song?.timebase
        ? tab.timing
        : timingForProject(tab.song, tab.audioZones, DEFAULT_TIMING_GRID_DIV),
    legacyAudioOffset: tab.legacyAudioOffset ?? 0,
  }
  const walkAssets = (nodes: AssetNode[]): any[] =>
    nodes.map((n) => {
      if (n.type === "folder") {
        return { type: "folder", id: n.id, name: n.name, children: walkAssets(n.children) }
      }
      const zp = `assets/${n.id}/${n.name}`
      files.push({ name: zp, data: n.blob })
      return {
        type: "file",
        id: n.id,
        name: n.name,
        kind: n.kind,
        path: zp,
        children: walkAssets(n.children ?? []),
      }
    })
  entry.assets = walkAssets(normalizeAssets(tab.assets ?? []))
  if (tab.midi) {
    const mp = `midi/${pname}.mid`
    files.push({ name: mp, data: new Uint8Array(tab.midi) })
    entry.midi = mp
  }
  if (tab.audio) {
    const ap = `audio/${tab.audioName || pname + ".audio"}`
    files.push({ name: ap, data: tab.audio })
    entry.audio = ap
  }
  for (const st of tab.stems ?? []) {
    const sp = `stems/${st.name}.wav`
    files.push({ name: sp, data: st.blob })
    entry.stems.push(sp)
  }
  const walkAudioZones = (zones: AudioZoneEntry[]): any[] =>
    zones.map((z) => {
      const zp = `audioZones/${z.id}/${z.name}`
      files.push({ name: zp, data: z.blob })
      const out: any = {
        id: z.id,
        name: z.name,
        path: zp,
        peaks: Array.from(z.peaks),
        duration: z.duration,
        startTick: audioZoneStart(z),
        offsetSec: audioZoneOffset(z),
        lengthSec: audioZoneLength(z),
        ...(z.playbackRate !== undefined ? { playbackRate: z.playbackRate } : {}),
        ...(z.audioTrackId !== undefined ? { audioTrackId: z.audioTrackId } : {}),
        ...(z.audioTrackName !== undefined ? { audioTrackName: z.audioTrackName } : {}),
      }
      if (z.parts && z.parts.length > 0) out.parts = walkAudioZones(z.parts)
      if (z.segments && z.segments.length > 0) out.segments = walkAudioZones(z.segments)
      return out
    })
  entry.audioZones = walkAudioZones(tab.audioZones ?? [])
  const meta = {
    app: "Hornet",
    format: 2,
    name: tab.name,
    savedAt: new Date().toISOString(),
    state: { ...state, audioZoneModel: AUDIO_ZONE_MODEL },
    tabs: [entry],
  }
  files.unshift({
    name: "project.json",
    data: new Blob([JSON.stringify(meta, null, 2)], { type: "application/json" }),
  })
  return makeZip(files)
}

/** Host confirms a project save only after its atomic replace completes. */
const hostErrorFromResponse = async (
  res: Response,
): Promise<Error & { retryable?: boolean }> => {
  let message = `host ${res.status}${res.statusText ? ` ${res.statusText}` : ""}`
  try {
    const body = (await res.json()) as {
      message?: unknown
      error?: unknown
    }
    if (typeof body.message === "string" && body.message.trim()) {
      message = body.message.trim()
    } else if (typeof body.error === "string" && body.error.trim()) {
      message = body.error.trim()
    }
  } catch {
    // The Host normally returns JSON errors; keep the HTTP fallback otherwise.
  }
  const err = new Error(message) as Error & { retryable?: boolean }
  err.retryable = res.status >= 500 || res.status === 408 || res.status === 429
  return err
}

const saveProjectBlobToHost = async (projectName: string, blob: Blob): Promise<void> => {
  const res = await fetch(
    `/host/dhf/save?project=${encodeURIComponent(projectName || "未命名工程")}`,
    { method: "POST", body: blob },
  )
  if (!res.ok) {
    throw await hostErrorFromResponse(res)
  }
}

const normalizeProjectName = (name: string, used: Set<string>): string => {
  const base = (name || "新项目").trim() || "新项目"
  if (!used.has(base)) return base
  let i = 2
  while (used.has(`${base} ${i}`)) i += 1
  return `${base} ${i}`
}

type ParsedDhfProject = {
  restored: ProjectTab[]
  state: any
  savedAtMs: number | null
}

/** 读取 .dhf 的 JSON/资产/MIDI，但不改动当前界面。打开和会话恢复共用。 */
const deserializeDhfBlob = async (blob: Blob): Promise<ParsedDhfProject> => {
  const entries = await readZip(blob)
  const pj = entries.get("project.json")
  if (!pj) throw new Error("缺少 project.json")
  const meta = JSON.parse(new TextDecoder().decode(pj))
  const legacyGridDiv = Number(meta.state?.gridDiv ?? 4)
  const deser = (nodes: any[]): AssetNode[] =>
    (nodes ?? []).map((n) =>
      n.type === "folder"
        ? { type: "folder", id: n.id, name: n.name, children: deser(n.children) }
        : {
            type: "file",
            id: n.id,
            name: n.name,
            kind: n.kind,
            blob: new Blob([entries.get(n.path) ?? new Uint8Array()] as BlobPart[]),
            ...(n.children ? { children: deser(n.children) } : {}),
          },
    )
  let restored: ProjectTab[] = (meta.tabs ?? []).map((e: any) => {
    const mb = e.midi ? entries.get(e.midi) : null
    const song = mb ? songFromArrayBuffer(mb.slice().buffer as ArrayBuffer, e.name) : emptySong()
    song.name = e.name
    const ab = e.audio ? entries.get(e.audio) : null
    const parsedTiming = parseProjectTiming(e.timing)
    const timing =
      parsedTiming !== null && parsedTiming.timebase === song.timebase
        ? parsedTiming
        : null
    const midiClips = clipsFromPersist(e.midiClips, song)
    if (midiClips) {
      for (const track of ((song.tracks ?? []) as any[]).filter(
        (t) => !t.isConductorTrack,
      )) {
        const clips = midiClips[String(track.id)]
        if (clips && clips.length > 0) {
          rebuildTrackNoteEventsFromClips(track, clips)
        }
      }
    }
    const deserZone = (z: any): AudioZoneEntry => ({
      id: z.id,
      name: z.name,
      blob: new Blob([entries.get(z.path) ?? new Uint8Array()] as BlobPart[]),
      peaks: Float32Array.from(z.peaks ?? []),
      duration: z.duration ?? 0,
      ...(z.startTick != null ? { startTick: z.startTick } : {}),
      ...(z.offsetSec != null ? { offsetSec: z.offsetSec } : {}),
      ...(z.lengthSec != null ? { lengthSec: z.lengthSec } : {}),
      ...(z.playbackRate != null ? { playbackRate: z.playbackRate } : {}),
      ...(z.audioTrackId != null ? { audioTrackId: z.audioTrackId } : {}),
      ...(z.audioTrackName != null ? { audioTrackName: z.audioTrackName } : {}),
      ...(z.parts ? { parts: z.parts.map(deserZone) } : {}),
      ...(z.segments ? { segments: z.segments.map(deserZone) } : {}),
    })
    return {
      ...(timing !== null ? { timing } : {}),
      id: e.id,
      name: e.name,
      song,
      midi: midiClips
        ? songToSnapshot(song)
        : mb
          ? (mb.slice().buffer as ArrayBuffer)
          : undefined,
      audio: ab ? new Blob([ab] as BlobPart[]) : undefined,
      audioName: e.audioName ?? undefined,
      assets: normalizeAssets(deser(e.assets)),
      audioZones: (e.audioZones ?? []).map(deserZone),
      stems: [],
      midiClips,
      mixer: mixerFromPersist(e.mixer, song),
      legacyAudioOffset: e.legacyAudioOffset ?? undefined,
    } as ProjectTab
  })
  if (restored.length === 0) throw new Error("文件里没有工程")
  const st = meta.state ?? {}
  // 兼容旧 .dhf：audioOffset 迁移为每个音频区的 startTick（负偏移变为裁掉开头）
  const oldAudioOffset = Number(st.audioOffset ?? 0)
  const legacyGeometry = st.audioZoneModel !== AUDIO_ZONE_MODEL
  if (legacyGeometry) {
    restored = restored.map((r) => ({
      ...r,
      audioZones: (r.audioZones ?? []).map((z) =>
        migrateAudioZoneGeometry(
          z,
          oldAudioOffset,
          tempoPointsOfSong(r.song),
          r.song.timebase,
        ),
      ),
    }))
  }
  for (const r of restored) {
    if (legacyGeometry) r.legacyAudioOffset = r.audio ? oldAudioOffset : 0
    r.legacyAudioOffset = r.legacyAudioOffset ?? 0
  }
  restored = restored.map((r) =>
    r.timing
      ? r
      : {
          ...r,
          timing: timingForProject(r.song, r.audioZones, legacyGridDiv),
        },
  )
  const savedAt = typeof meta.savedAt === "string" ? Date.parse(meta.savedAt) : NaN
  return {
    restored,
    state: st,
    savedAtMs: Number.isFinite(savedAt) ? savedAt : null,
  }
}

/** 旧 IndexedDB 工作区 -> 每个工程一个 .dhf 写到工程目录 */
const migrateWorkspaceToDisk = async (ws: SavedWorkspace): Promise<void> => {
  for (const s of ws.tabs) {
    const song = s.midi ? songFromArrayBuffer(s.midi, s.name) : emptySong()
    song.name = s.name
    const tab: ProjectTab = {
      id: s.id,
      name: s.name,
      song,
      midi: s.midi ?? null,
      audio: s.audio ?? null,
      audioName: s.audioName ?? "",
      assets: normalizeAssets(s.assets ?? []),
      audioZones: (s.audioZones ?? []).map((z) =>
        migrateAudioZoneGeometry(z, s.audioOffset ?? 0, tempoPointsOfSong(song), song.timebase),
      ),
      legacyAudioOffset: s.audio ? (s.audioOffset ?? 0) : 0,
    }
    const state: DhfState = {
      masterVol: 1,
      audioVol: 0.6,
      midiVol: 0.4,
      showNames: true,
      showWave: true,
      loop: { enabled: false, begin: null, end: null },
      groups: s.groups ?? null,
      mode: "page",
      activeTab: s.id,
      audioZoneModel: AUDIO_ZONE_MODEL,
    }
    const blob = await buildProjectBlob(tab, state)
    const res = await fetch(`/host/dhf/save?project=${encodeURIComponent(tab.name || "未命名工程")}`, {
      method: "POST",
      body: blob,
    })
    if (!res.ok) throw new Error(`host ${res.status}`)
  }
}

/** 递归读取拖入的文件/文件夹（目录读取按浏览器要求分批） */
const readDroppedEntry = async (entry: any, parentPath: string): Promise<AssetFileEntry[]> => {
  if (!entry) return []
  if (entry.isFile) {
    if (!isSupportedAssetName(entry.name)) return []
    const file = await new Promise<File>((resolve, reject) => entry.file(resolve, reject))
    return [{ file, path: parentPath ? `${parentPath}/${entry.name}` : entry.name }]
  }
  if (entry.isDirectory) {
    const reader = entry.createReader()
    const base = parentPath ? `${parentPath}/${entry.name}` : entry.name
    const out: AssetFileEntry[] = []
    for (;;) {
      const batch = await new Promise<any[]>((resolve, reject) => reader.readEntries(resolve, reject))
      if (batch.length === 0) break
      for (const child of batch) out.push(...(await readDroppedEntry(child, base)))
    }
    return out
  }
  return []
}

export const GlobalView: FC = () => {
  const { timebase, setSong } = useSong()
  const player = usePlayer()
  const {
    synth,
    synthGroup,
    player: playerStore,
    songStore,
    audioContext,
  } = useStores()
  const tracks = songStore.song.tracks
  const originalSongEnd = Number(songStore.song.endOfSong) || 0
  const { initSoundFont } = useSoundFont()
  const pendingWritesRef = useRef(0)

  const saveMaterial = useCallback(
    async (
      project: string,
      kind: "audio" | "midi" | "stems" | "score",
      name: string,
      data: Blob | ArrayBuffer,
    ): Promise<boolean> => {
      pendingWritesRef.current += 1
      try {
        const blob = data instanceof Blob ? data : new Blob([data])
        const res = await fetch(
          `/host/save?project=${encodeURIComponent(project || "未命名工程")}&kind=${kind}&name=${encodeURIComponent(name)}`,
          { method: "POST", body: blob },
        )
        if (!res.ok) throw new Error(`host ${res.status}`)
        return true
      } catch (err) {
        console.warn("save material:", err)
        return false
      } finally {
        pendingWritesRef.current -= 1
      }
    },
    [],
  )

  const ensureSoundFont = useCallback(async () => {
    try {
      synthGroup.activate()
      await synth.setup()
      await initSoundFont()
    } catch (err) {
      console.warn("soundfont:", err)
    }
  }, [synth, synthGroup, initSoundFont])

  const wrapRef = useRef<HTMLDivElement>(null)
  const layerRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const hlRef = useRef<HTMLCanvasElement>(null)
  const progressRef = useRef<HTMLDivElement>(null)
  const progressFillRef = useRef<HTMLDivElement>(null)
  const progressDotRef = useRef<HTMLDivElement>(null)

  const [viewBars, setViewBars] = useState(BASE_BARS)
  const viewBarsRef = useRef(viewBars)
  useEffect(() => {
    viewBarsRef.current = viewBars
  }, [viewBars])
  const [viewScaleY, setViewScaleY] = useState(1)
  const viewScaleYRef = useRef(1)
  viewScaleYRef.current = viewScaleY
  const [localPitchExpanded, setLocalPitchExpanded] = useState(false)
  const localPitchExpandedRef = useRef(false)
  localPitchExpandedRef.current = localPitchExpanded
  const skipLocalReframeRef = useRef(false)
  const suppressLocalAutoFrameRef = useRef(false)
  const lastTrackpadGestureRef = useRef(0)
  const [mode, setMode] = useState<"page" | "follow">("page")
  const [scrollTicks, setScrollTicks] = useState(0)
  const [midiRev, setMidiRev] = useState(0)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [synthReady, setSynthReady] = useState(false)
  const clockTextRef = useRef<HTMLDivElement>(null)
  const [pageActive, setPageActive] = useState(() =>
    typeof document === "undefined"
      ? true
      : document.visibilityState === "visible" && document.hasFocus(),
  )
  const [localZone, setLocalZone] = useState<string | null>(null)
  const localZoneRef = useRef<string | null>(null)
  localZoneRef.current = localZone
  const [showNames, setShowNames] = useState(true)
  const [showVelocityLane, setShowVelocityLane] = useState(false)
  const [showPedalLane, setShowPedalLane] = useState(false)
  const [scrollY, setScrollY] = useState(0)
  const showNamesRef = useRef(true)
  showNamesRef.current = showNames
  const scrollYRef = useRef(0)
  scrollYRef.current = scrollY

  const isPlaying = player.isPlaying
  const playingRef = useRef(isPlaying)
  playingRef.current = isPlaying
  const modeRef = useRef(mode)
  modeRef.current = mode
  const scrollRef = useRef(0)
  useEffect(() => {
    scrollRef.current = scrollTicks
  }, [scrollTicks])

  const clockRef = useRef({ tick: playerStore.position, at: performance.now(), speed: 0 })
  const lastPosRef = useRef(playerStore.position)
  const pauseFreezeRef = useRef<number | null>(null)
  const timebaseRef = useRef(timebase)
  timebaseRef.current = timebase
  useEffect(() => {
    clockRef.current = { tick: playerStore.position, at: performance.now(), speed: 0 }
    const unsub = playerStore.onPositionChanged.subscribe(() => {
      const now = performance.now()
      const prev = clockRef.current
      const next = playerStore.position
      if (!playingRef.current) {
        pauseFreezeRef.current = null
      }
      // 跳转（seek/循环/停止）时重置单调锚点。
      if (Math.abs(next - prev.tick) > 5) lastPosRef.current = next
      clockRef.current = { tick: next, at: now, speed: 0 }
    })
    return () => unsub()
  }, [playerStore])
  const estimatePosition = () => {
    const c = clockRef.current
    if (!playingRef.current || pauseFreezeRef.current !== null) {
      const pos = pauseFreezeRef.current ?? c.tick
      lastPosRef.current = pos
      return pos
    }
    const dt = Math.min(performance.now() - c.at, 250)
    // The scheduler advances at exactly this rate. Using the known rate
    // avoids the low-pass filter lagging behind tempo changes and producing
    // stutter in the playhead/following view.
    const bpm = playerStore.currentTempo
    const tickRate =
      Number.isFinite(bpm) && bpm > 0
        ? (bpm * (playerStore.playbackRate || 1) * timebaseRef.current) / 60000
        : 0
    // 单调：外推快了就不许回退，等真实 tick 追上来
    const p = Math.max(c.tick + tickRate * dt, lastPosRef.current)
    lastPosRef.current = p
    return p
  }

  // ---------------------------------------------------------------- data
  const trackZones: Zone[] = useMemo(() => {
    const list: Zone[] = []
    ;(tracks as any[]).forEach((track, i) => {
      if (track.isConductorTrack) return
      const events = (track.getEvents?.() ?? []) as any[]
      const trackId = String(track.id ?? i)
      const notes: Note[] = events
        .filter((e) => e.type === "channel" && e.subtype === "note")
        .map((e) => ({
          tick: e.tick,
          duration: e.duration,
          noteNumber: e.noteNumber,
          velocity: e.velocity,
          id: e.id,
          trackId,
          ...(e.staccato ? { staccato: true } : {}),
        }))
      notes.sort((a, b) => a.tick - b.tick)
      const prog = events.find((e) => e.subtype === "programChange")
      list.push({
        id: trackId,
        name: cleanName(track.name, list.length, prog?.value ?? 0),
        color: trackColorToHex(track.color) ?? PALETTE[list.length % PALETTE.length],
        notes,
        program: prog?.value ?? 0,
      })
    })
    return list
  }, [tracks, midiRev])


  const [groups, setGroups] = useState<string[][] | null>(null)
  const [activeGroupMemberId, setActiveGroupMemberId] = useState<string | null>(null)
  const [memberPaletteOpenId, setMemberPaletteOpenId] = useState<string | null>(null)
  const [trackRemovalPending, setTrackRemovalPending] = useState<TrackRemovalPending | null>(null)
  const [selectedTracks, setSelectedTracks] = useState<string[]>([])
  const [selectedMeasures, setSelectedMeasures] = useState<Set<number>>(
    () => new Set(),
  )
  const selectedMeasuresRef = useRef<Set<number>>(new Set())
  selectedMeasuresRef.current = selectedMeasures
  const independentNoteSelRef = useRef<Set<number>>(new Set())
  const excludedMeasureNoteSelRef = useRef<Set<number>>(new Set())
  const pendingViewRestoreRef = useRef<{
    tabId: string
    localZone: string | null
    scrollTicks: number
    scrollY: number
    activeSegmentMeasure: number
  } | null>(null)
  const pendingPlayheadRestoreRef = useRef<{
    tabId: string
    tick: number
  } | null>(null)
  const [rate, setRate] = useState(1)
  const [, setTimelineClipboardVersion] = useState(0)
  const [busy, setBusy] = useState("")
  const [auditionId, setAuditionId] = useState<string | null>(null)
  const [selectedAssets, setSelectedAssets] = useState<string[]>([])
  const [copiedAssetPath, setCopiedAssetPath] = useState<string | null>(null)
  const [inboxDir, setInboxDir] = useState(HORNET_INBOX_DIR)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [audioName, setAudioName] = useState("")
  const audioFileRef = useRef<Blob | null>(null)
  const [peaks, setPeaks] = useState<Float32Array | null>(null)
  const [audioDuration, setAudioDuration] = useState(0)
  const [audioOffset, setAudioOffset] = useState(0)
  const [openMenu, setOpenMenu] = useState<string | null>(null)
  const [mixerOpen, setMixerOpen] = useState(false)
  const [fileSub, setFileSub] = useState<"open" | "import" | "recent" | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null)
  const [tempoOpen, setTempoOpen] = useState(false)
  const [transportStopped, setTransportStopped] = useState(true)
  const [dragOverFiles, setDragOverFiles] = useState(false)
  const [leftMode, setLeftMode] = useState<"tracks" | "assets">("assets")
  const leftPanelRef = useRef<HTMLDivElement>(null)
  const leftPanelFocusedRef = useRef(false)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const dhfInputRef = useRef<HTMLInputElement>(null)
  const folderNewInputRef = useRef<HTMLInputElement>(null)
  const openProjectInputRef = useRef<HTMLInputElement>(null)
  const tempoPanelRef = useRef<HTMLDivElement>(null)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; node: AssetNode } | null>(null)
  const [trackMenu, setTrackMenu] = useState<{ x: number; y: number; rowId: string } | null>(null)
  const [dhfProjects, setDhfProjects] = useState<DhfProjectInfo[]>([])
  const dhfProjectsRef = useRef(dhfProjects)
  dhfProjectsRef.current = dhfProjects
  const saveCoordinatorRef = useRef<SaveCoordinator | null>(null)
  if (saveCoordinatorRef.current === null) {
    saveCoordinatorRef.current = new SaveCoordinator(saveProjectBlobToHost)
  }
  const saveCoordinator = saveCoordinatorRef.current
  const saveStore = useSyncExternalStore(
    saveCoordinator.subscribe,
    saveCoordinator.getSnapshot,
  )
  const pendingAutosaveRef = useRef<{
    tabId: string
    revision: number
    snapshot: SaveProjectSnapshot
    timer: number
  } | null>(null)
  const flushSaveRef = useRef<() => void>(() => {})
  /** 刚从磁盘/Git/会话恢复的标签不因“变成活动标签”而立即变脏。 */
  const skipNextAutosaveRef = useRef<Set<string>>(new Set())
  const savedMaterialKeysRef = useRef<Set<string>>(new Set())
  const deletedTabIdsRef = useRef<Set<string>>(new Set())
  const [bootReady, setBootReady] = useState(false)
  const sessionWritableRef = useRef(false)
  const lastSessionKeyRef = useRef("")
  const [recoveryNotice, setRecoveryNotice] = useState<{
    title: string
    detail?: string
    transient?: boolean
  } | null>(null)
  const [activeSegmentMeasure, setActiveSegmentMeasure] = useState(0)
  const activeSegmentMeasureRef = useRef(0)
  activeSegmentMeasureRef.current = activeSegmentMeasure
  const [coupleBoundaryMidi, setCoupleBoundaryMidi] = useState(false)
  const coupleBoundaryMidiRef = useRef(false)
  coupleBoundaryMidiRef.current = coupleBoundaryMidi
  const [boundaryDragHud, setBoundaryDragHud] = useState<BoundaryDragHud | null>(null)
  const boundaryDragRef = useRef<BoundaryDragInfo | null>(null)
  const boundaryDragCleanupRef = useRef<(() => void) | null>(null)
  const [showWave, setShowWave] = useState(true)
  const [loopOn, setLoopOn] = useState(false)
  const [loopBegin, setLoopBegin] = useState<number | null>(null)
  const [loopEnd, setLoopEnd] = useState<number | null>(null)
  const [masterVol, setMasterVol] = useState(1)
  const openInputRef = useRef<HTMLInputElement>(null)
  const loopShadeRef = useRef<HTMLDivElement>(null)
  const flagARef = useRef<HTMLDivElement>(null)
  const flagBRef = useRef<HTMLDivElement>(null)
  const loopBeginRef = useRef<number | null>(null)
  loopBeginRef.current = loopBegin
  const loopEndRef = useRef<number | null>(null)
  loopEndRef.current = loopEnd
  const loopOnRef = useRef(false)
  loopOnRef.current = loopOn
  const audioOffsetRef = useRef(0)
  audioOffsetRef.current = audioOffset
  const [tabs, setTabs] = useState<ProjectTab[]>([])
  const hydrated = useRef(false)
  const bootStartedRef = useRef(false)
  const [activeTab, setActiveTab] = useState<string | null>(null)
  const tabsRef = useRef(tabs)
  tabsRef.current = tabs
  const activeTabRef = useRef(activeTab)
  activeTabRef.current = activeTab
  const addAssetNodesRef = useRef<(nodes: AssetNode[], preferredName?: string) => void>(() => {})
  const dropHandlerRef = useRef<(roots: any[], fallbackFiles: File[]) => void>(() => {})
  const inboxSeenRef = useRef<Set<string>>(new Set())
  const [audioVol, setAudioVol] = useState(0.6)
  const audioVolRef = useRef(0.6)
  audioVolRef.current = audioVol
  const masterVolRef = useRef(1)
  masterVolRef.current = masterVol
  const rateRef = useRef(1)
  rateRef.current = rate
  const [midiVol, setMidiVol] = useState(0.4)
  const audioZoneEngineRef = useRef<AudioZoneEngine | null>(null)
  const audioZoneEngineDataRef = useRef<{
    zones: AudioZonePlaybackSpec[]
    mix: Record<string, { gain: number; audible: boolean }>
    volumes: { audioVol: number; masterVol: number }
    secondsAtTick: (tick: number) => number
  }>({
    zones: [],
    mix: {},
    volumes: { audioVol: 0.6, masterVol: 1 },
    secondsAtTick: () => 0,
  })
  const previewRef = useRef<HTMLAudioElement | null>(null)
  // ---------------------------------------------------------- 总览工作区编辑（选区 / 片段）
  const [editMenu, setEditMenu] = useState<{
    x: number
    y: number
    hasSel: boolean
    hasRange: boolean
    playing: boolean
  } | null>(null)
  /** 工作区时间选区（tick）；a = b 表示点击形成的编辑光标 */
  const editSelRef = useRef<{ a: number; b: number } | null>(null)
  const [selectedClips, setSelectedClips] = useState<SelectedClip[]>([])
  const selectedClipsRef = useRef(selectedClips)
  selectedClipsRef.current = selectedClips
  const [hoveredClip, setHoveredClip] = useState<SelectedClip | null>(null)
  const hoveredClipKeyRef = useRef<string | null>(null)
  const timelineClipboardRef = useRef<TimelineClipboard | null>(null)
  const selectedClipClipboardRef = useRef<ClipClipboard | null>(null)
  const timelineUndoRef = useRef<TimelineHistoryEntry[]>([])
  const timelineRedoRef = useRef<TimelineRedoEntry[]>([])
  /** 右键选择「移动/放缩」后进入的拖动模式 */
  const editModeRef = useRef<{ kind: "move" | "scale" } | null>(null)
  const editDragRef = useRef<{
    kind: "select" | "move" | "scale"
    startX: number
    startA: number
    startB: number
    snapMeasure?: number
    moved: boolean
    lastDelta: number
    lastEnd: number
  } | null>(null)
  const clipDragRef = useRef<ClipDragInfo | null>(null)
  const selShadeRef = useRef<HTMLDivElement>(null)
  const selCursorRef = useRef<HTMLDivElement>(null)
  const editGhostRef = useRef<HTMLDivElement>(null)
  const clipGhostRef = useRef<HTMLDivElement>(null)
  const rulerRef = useRef<HTMLDivElement>(null)
  // 分部视图 MIDI 编辑
  const midiSelRef = useRef<Set<number>>(new Set())
  const mergedNoteSelectionRef = useRef<Set<string>>(new Set())
  const clearLocalNoteSelectionState = () => {
    midiSelRef.current = new Set()
    mergedNoteSelectionRef.current = new Set()
    independentNoteSelRef.current = new Set()
    excludedMeasureNoteSelRef.current = new Set()
    selectedMeasuresRef.current = new Set()
    setSelectedMeasures(new Set())
  }
  const midiDragRef = useRef<MidiLocalDrag | null>(null)
  const pedalDragRef = useRef<PedalDragInfo | null>(null)
  const pedalMarqueeRef = useRef<PedalMarqueeInfo | null>(null)
  const pedalDragCleanupRef = useRef<(() => void) | null>(null)
  const pedalPanelRef = useRef<HTMLDivElement>(null)
  const pedalCanvasRef = useRef<HTMLCanvasElement>(null)
  const velocityDragRef = useRef<{ noteId: number; velocity: number } | null>(
    null,
  )
  const velocityDragCleanupRef = useRef<(() => void) | null>(null)
  const velocityCanvasRef = useRef<HTMLCanvasElement>(null)
  const pedalIntervalsRef = useRef<PedalInterval[]>([])
  const pedalHoverRef = useRef<{
    interval: PedalInterval
    edge: "start" | "end" | null
  } | null>(null)
  const pedalPreviewRef = useRef<{
    interval: PedalInterval
    startTick: number
    endTick: number | null
  } | null>(null)
  const [selectedPedalIds, setSelectedPedalIds] = useState<Set<number>>(
    new Set(),
  )
  const selectedPedalIdsRef = useRef(selectedPedalIds)
  selectedPedalIdsRef.current = selectedPedalIds
  const localHoverPitchRef = useRef<number | null>(null)
  const localKeyRepeatRef = useRef<
    Map<string, { delay: number; interval: number | null; action: () => void }>
  >(new Map())
  const stopLocalKeyRepeat = (id?: string) => {
    const repeats = localKeyRepeatRef.current
    if (id === undefined) {
      for (const entry of repeats.values()) {
        window.clearTimeout(entry.delay)
        if (entry.interval !== null) window.clearInterval(entry.interval)
      }
      repeats.clear()
      return
    }
    const entry = repeats.get(id)
    if (!entry) return
    window.clearTimeout(entry.delay)
    if (entry.interval !== null) window.clearInterval(entry.interval)
    repeats.delete(id)
  }
  const startLocalKeyRepeat = (id: string, action: () => void) => {
    stopLocalKeyRepeat(id)
    const repeats = localKeyRepeatRef.current
    const entry: {
      delay: number
      interval: number | null
      action: () => void
    } = { delay: 0, interval: null, action }
    entry.delay = window.setTimeout(() => {
      if (repeats.get(id) !== entry) return
      action()
      entry.interval = window.setInterval(() => {
        if (repeats.get(id) !== entry) return
        action()
      }, 200)
    }, 1000)
    repeats.set(id, entry)
  }
  const localUndoRef = useRef<
    Array<{
      tabId: string
      trackId: string
      beforeNotes: LocalNoteData[]
      afterNotes: LocalNoteData[]
      beforeClips: MidiClip[]
      afterClips: MidiClip[]
      seq?: number
    }>
  >([])
  const localRedoRef = useRef<
    Array<{
      tabId: string
      trackId: string
      beforeNotes: LocalNoteData[]
      afterNotes: LocalNoteData[]
      beforeClips: MidiClip[]
      afterClips: MidiClip[]
      seq?: number
    }>
  >([])
  const localNoteClipboardRef = useRef<LocalNoteClipboard | null>(null)
  const historySeqRef = useRef(0)
  const notePreviewRef = useRef<{ channel: number; noteNumber: number; timeout: number } | null>(null)
  const notePreviewSeqRef = useRef(0)
  const auditionLoadRef = useRef<Promise<void> | null>(null)
  const clearTimelineHistory = () => {
    timelineUndoRef.current = []
    timelineRedoRef.current = []
  }

  // 播放位置 -> 秒（用于和原音频对齐）
  const tempoMap = useMemo(() => {
    const conductor = (tracks as any[]).find((t) => t.isConductorTrack)
    const evs = ((conductor?.getEvents?.() ?? []) as any[])
      .filter((e) => e.subtype === "setTempo")
      .sort((a, b) => a.tick - b.tick)
    return evs.map((e) => ({ tick: e.tick, us: e.microsecondsPerBeat }))
  }, [tracks])

  const secondsToTick = useCallback(
    (sec: number) => secondsToTickOf(tempoMap, timebase, sec),
    [tempoMap, timebase],
  )

  const secondsAtTick = useCallback(
    (tick: number) => secondsAtTickOf(tempoMap, timebase, tick),
    [tempoMap, timebase],
  )

  const audioZoneEndTick = useCallback(
    (z: AudioZoneEntry) => audioZoneEndTickOf(z, tempoMap, timebase),
    [tempoMap, timebase],
  )

  const applyMidiVolume = useCallback(
    (v: number) => {
      synth.setVolume(Math.max(0, Math.min(1, v)))
    },
    [synth],
  )

  const auditionAsset = (f: AssetFile) => {
    if (previewRef.current && auditionId === f.id) {
      previewRef.current.pause()
      previewRef.current.currentTime = 0
      setAuditionId(null)
      return
    }
    if (previewRef.current) {
      previewRef.current.pause()
      URL.revokeObjectURL(previewRef.current.src)
      previewRef.current = null
    }
    const url = URL.createObjectURL(f.blob)
    const el = new Audio(url)
    previewRef.current = el
    setAuditionId(f.id)
    el.onended = () => {
      setAuditionId((cur) => (cur === f.id ? null : cur))
      URL.revokeObjectURL(url)
      if (previewRef.current === el) previewRef.current = null
    }
    void el.play().catch((err) => {
      console.warn("audition:", err)
      setAuditionId(null)
    })
  }

  useEffect(
    () => () => {
      if (previewRef.current) {
        previewRef.current.pause()
        previewRef.current = null
      }
    },
    [],
  )

  const decodePeaks = useCallback((file: Blob) => {
    if (!(file instanceof Blob)) {
      console.warn("decodePeaks: not a Blob")
      return
    }
    setBusy("解码波形…")
    void file
      .arrayBuffer()
      .then((buf) => getDecodeCtx().decodeAudioData(buf))
      .then((decoded) => {
        const N = 4096
        const out = new Float32Array(N)
        const ch = decoded.getChannelData(0)
        const per = Math.max(1, Math.floor(ch.length / N))
        // 长音频按步长抽样，避免每次导入都扫一遍全部采样
        const stride = Math.max(1, Math.floor(per / 64))
        for (let i = 0; i < N; i += 1) {
          let m = 0
          const base = i * per
          for (let j = 0; j < per; j += stride) m = Math.max(m, Math.abs(ch[base + j] ?? 0))
          out[i] = m
        }
        let maxPeak = 0
        for (let i = 0; i < N; i += 1) maxPeak = Math.max(maxPeak, out[i])
        if (maxPeak > 0) {
          for (let i = 0; i < N; i += 1) out[i] = Math.pow(out[i] / maxPeak, 0.6)
        }
        setPeaks(out)
        setAudioDuration(decoded.duration)
        setBusy("")
      })
      .catch((err) => {
        console.warn("audio decode:", err)
        setBusy("音频解码失败")
        window.setTimeout(() => setBusy(""), 4000)
      })
  }, [])

  const onImportAudio = (file: File) => {
    void file.arrayBuffer().then((bytes) => {
      const blob = new Blob([bytes], { type: file.type || "audio/mpeg" })
      addAssetNodes([createFile(file.name, "audio", blob)], file.name.replace(/\.[^.]+$/, ""))
      setOpenMenu(null)
    })
  }

  const addAssetNodes = (nodes: AssetNode[], preferredName?: string) => {
    if (!activeTab || tabs.length === 0) {
      const song = emptySong()
      const used = new Set<string>([
        ...tabsRef.current.map((t) => t.name),
        ...dhfProjectsRef.current.map((p) => p.name),
      ])
      const name = normalizeProjectName(preferredName || "新项目", used)
      song.name = name
      const id = `${Date.now()}`
      setTabs([
        {
          id,
          name,
          song,
          assets: nodes,
          timing: timingForProject(song, [], DEFAULT_TIMING_GRID_DIV),
        },
      ])
      setActiveTab(id)
      setSong(song)
      return
    }
    setTabs((ts) =>
      ts.map((t) =>
        t.id === activeTab
          ? {
              ...t,
              assets: nodes.reduce((acc, n) => addNode(acc, null, n), t.assets ?? []),
            }
          : t,
      ),
    )
  }

  addAssetNodesRef.current = addAssetNodes

  // 给所有工程里的真实 MIDI 轨道补齐片段容器（已有片段不动）
  useEffect(() => {
    setTabs((prev) => {
      let changed = false
      const next = prev.map((t) => {
        const nt = ensureMidiClipsInTab(t)
        if (nt !== t) changed = true
        return nt
      })
      return changed ? next : prev
    })
  }, [tabs])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      if (editMenu) {
        setEditMenu(null)
        return
      }
      if (editModeRef.current) {
        editModeRef.current = null
        editDragRef.current = null
        if (editGhostRef.current) editGhostRef.current.style.display = "none"
        setBusy("")
        return
      }
      editSelRef.current = null
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [editMenu])

  // 进入/退出分部视图或切换工程时清掉本地音符选择与撤销栈；编辑位置
  // 不随视图切换重置（仅切换工程时清掉）。
  useEffect(() => {
    const restoringView =
      pendingViewRestoreRef.current?.tabId === activeTab
    clearLocalNoteSelectionState()
    localPitchExpandedRef.current = false
    setLocalPitchExpanded(false)
    skipLocalReframeRef.current = false
    if (!restoringView) suppressLocalAutoFrameRef.current = false
    midiDragRef.current = null
    localHoverPitchRef.current = null
    localUndoRef.current = []
    localRedoRef.current = []
    editModeRef.current = null
    editDragRef.current = null
    setEditMenu(null)
  }, [localZone, activeTab])

  useEffect(() => {
    editSelRef.current = null
    selectedClipsRef.current = []
    setSelectedClips([])
    clipDragRef.current = null
    if (clipGhostRef.current) clipGhostRef.current.style.display = "none"
    hoveredClipKeyRef.current = null
    setHoveredClip(null)
  }, [activeTab])

  useEffect(() => {
    hoveredClipKeyRef.current = null
    setHoveredClip(null)
  }, [localZone])

  useEffect(() => {
    setMemberPaletteOpenId(null)
    setTrackRemovalPending(null)
  }, [activeTab, localZone])

  useEffect(() => {
    // 片段/音符剪贴板属于应用内的临时操作，不跨项目标签传递。
    timelineClipboardRef.current = null
    localNoteClipboardRef.current = null
  }, [activeTab])

  useEffect(() => {
    setSelectedAssets([])
    setSelectedTracks([])
  }, [activeTab])

  useEffect(() => {
    if (openMenu !== "file") setFileSub(null)
  }, [openMenu])

  useEffect(() => {
    if (
      leftMode !== "assets" ||
      selectedAssets.length === 0
    ) {
      return
    }
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return
      if (!leftPanelFocusedRef.current) return
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      const ids = selectedAssets
      setTabs((ts) =>
        ts.map((tab) => {
          if (tab.id !== activeTab) return tab
          const tree = normalizeAssets(tab.assets ?? [])
          if (e.shiftKey) {
            return { ...tab, assets: e.key === "ArrowUp" ? indentAssets(tree, ids) : outdentAssets(tree, ids) }
          }
          return { ...tab, assets: moveAssetSiblings(tree, ids, e.key === "ArrowUp" ? -1 : 1) }
        }),
      )
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [localZone, leftMode, selectedAssets, activeTab])

  useEffect(() => {
    if (!pageActive || isPlaying) return
    let stopped = false
    const poll = async () => {
      try {
        const res = await fetch("/host/inbox", { cache: "no-store" })
        if (!res.ok) return
        const data = await res.json()
        if (stopped) return
        if (data.dir) setInboxDir(String(data.dir))
        const list = (data.files ?? []) as { name: string; size: number; mtime: number }[]
        const fresh: AssetNode[] = []
        for (const f of list) {
          if (!/\.(mid|midi|wav|mp3|flac|ogg|m4a|aac|aif|aiff)$/i.test(f.name)) continue
          const key = `${f.name}|${f.size}|${f.mtime}`
          if (inboxSeenRef.current.has(key)) continue
          inboxSeenRef.current.add(key)
          const cur = tabsRef.current.find((t) => t.id === activeTabRef.current)
          if (flattenFiles(cur?.assets ?? []).some((a) => a.name === f.name)) continue
          const rr = await fetch(`/host/inbox/file?name=${encodeURIComponent(f.name)}`)
          if (!rr.ok) continue
          const bytes = await rr.arrayBuffer()
          const kind: "audio" | "midi" = /\.(mid|midi)$/i.test(f.name) ? "midi" : "audio"
          const blob = new Blob([bytes], {
            type: kind === "midi" ? "audio/midi" : rr.headers.get("content-type") || "audio/mpeg",
          })
          fresh.push(createFile(f.name, kind, blob))
        }
        if (fresh.length > 0) {
          addAssetNodesRef.current(fresh)
          setBusy(`已自动导入 ${fresh.length} 个素材`)
          window.setTimeout(() => setBusy(""), 2500)
        }
      } catch {
        // host 没有启动时忽略
      }
    }
    void poll()
    const id = window.setInterval(() => void poll(), 2000)
    return () => {
      stopped = true
      window.clearInterval(id)
    }
  }, [pageActive, isPlaying])

  // 拖入文件/文件夹到窗口：直接加入素材（不经过文件选择框）
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent) => {
      const types = e.dataTransfer?.types
      return !!types && Array.from(types).includes("Files")
    }
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth += 1
      setDragOverFiles(true)
    }
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy"
    }
    const onLeave = () => {
      if (depth === 0) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragOverFiles(false)
    }
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragOverFiles(false)
      const dt = e.dataTransfer
      if (!dt) return
      const roots: any[] = []
      for (const item of Array.from(dt.items || [])) {
        if (item.kind !== "file") continue
        const getEntry = (item as any).webkitGetAsEntry
        if (typeof getEntry !== "function") continue
        const entry = getEntry.call(item)
        if (entry) roots.push(entry)
      }
      const fallbackFiles = Array.from(dt.files || [])
      dropHandlerRef.current(roots, fallbackFiles)
    }
    window.addEventListener("dragenter", onEnter)
    window.addEventListener("dragover", onOver)
    window.addEventListener("dragleave", onLeave)
    window.addEventListener("drop", onDrop)
    return () => {
      window.removeEventListener("dragenter", onEnter)
      window.removeEventListener("dragover", onOver)
      window.removeEventListener("dragleave", onLeave)
      window.removeEventListener("drop", onDrop)
    }
  }, [])

  const openInboxFolder = () => {
    setOpenMenu(null)
    void fetch("/host/inbox/open", { method: "POST" }).catch(() => {})
  }

  const openFolderNew = (files: File[]) => {
    void nodesFromFileList(files).then((nodes) => {
      if (nodes.length === 0) return
      const first = files[0] as any
      const rel = (first.webkitRelativePath || first.name).split("/")[0] ?? "新项目"
      const used = new Set<string>([
        ...tabsRef.current.map((t) => t.name),
        ...dhfProjectsRef.current.map((p) => p.name),
      ])
      const name = normalizeProjectName(rel, used)
      const song = emptySong()
      song.name = name
      const id = `${Date.now()}`
      setTabs((t) => [
        ...t,
        {
          id,
          name,
          song,
          assets: nodes,
          timing: timingForProject(song, [], DEFAULT_TIMING_GRID_DIV),
        },
      ])
      setActiveTab(id)
      setSong(song)
      setBusy(`已打开文件夹：${name}`)
      window.setTimeout(() => setBusy(""), 2500)
    })
  }

  const onImportFolder = (files: File[]) => {
    const first = files[0] as any
    const folderName = first ? ((first.webkitRelativePath || first.name) as string).split("/")[0] : "新项目"
    void nodesFromFileList(files).then((nodes) => {
      if (nodes.length > 0) addAssetNodes(nodes, folderName)
      setOpenMenu(null)
    })
  }

  const importDropped = async (roots: any[], fallbackFiles: File[]) => {
    setBusy("正在读取拖入的文件…")
    try {
      const entries: AssetFileEntry[] = []
      const topNames: string[] = []
      for (const root of roots) {
        const found = await readDroppedEntry(root, "")
        if (found.length === 0) continue
        entries.push(...found)
        topNames.push(
          root.isDirectory
            ? String(root.name || "新项目")
            : String(root.name || "").replace(/\.[^.]+$/, ""),
        )
      }
      if (entries.length === 0 && fallbackFiles.length > 0) {
        for (const f of fallbackFiles) {
          if (!isSupportedAssetName(f.name)) continue
          entries.push({ file: f, path: f.name })
          topNames.push(f.name.replace(/\.[^.]+$/, ""))
        }
      }
      if (entries.length === 0) {
        setBusy("拖入的文件里没有音频 / MIDI 素材")
        window.setTimeout(() => setBusy(""), 3000)
        return
      }
      const nodes = await nodesFromFileEntries(entries)
      if (nodes.length === 0) {
        setBusy("拖入的文件里没有音频 / MIDI 素材")
        window.setTimeout(() => setBusy(""), 3000)
        return
      }
      addAssetNodesRef.current(nodes, topNames[0] || "新项目")
      setLeftMode("assets")
      setOpenMenu(null)
      setBusy(`已导入 ${nodes.length} 个素材`)
      window.setTimeout(() => setBusy(""), 2500)
    } catch (err) {
      console.warn("drop import:", err)
      setBusy("拖入导入失败")
      window.setTimeout(() => setBusy(""), 3000)
    }
  }

  dropHandlerRef.current = (roots, fallbackFiles) => {
    void importDropped(roots, fallbackFiles)
  }

  const copyAssetPath = async (path: string) => {
    let ok = false
    try {
      await navigator.clipboard.writeText(path)
      ok = true
    } catch {
      try {
        const ta = document.createElement("textarea")
        ta.value = path
        ta.style.position = "fixed"
        ta.style.opacity = "0"
        ta.style.pointerEvents = "none"
        document.body.appendChild(ta)
        ta.focus()
        ta.select()
        ok = document.execCommand("copy")
        ta.remove()
      } catch {
        ok = false
      }
    }
    if (!ok) {
      setBusy("复制路径失败")
      window.setTimeout(() => setBusy(""), 2500)
      return
    }
    setCopiedAssetPath(path)
    window.setTimeout(() => {
      setCopiedAssetPath((cur) => (cur === path ? null : cur))
    }, 1600)
  }

  const currentTempoAt = (tick: number) => {
    let bpm = 120
    for (const t of tempoMap) {
      if (t.tick > tick) break
      bpm = 60000000 / t.us
    }
    return bpm
  }

  const togglePlayback = () => {
    synthGroup.activate()
    if (!synth.isLoaded) void ensureSoundFont()
    if (isPlaying) {
      // Pause at the position currently drawn on screen, not at the last
      // 50ms player sample. Aligning the player avoids a visible snap on
      // pause and a second jump when playback resumes.
      const pausedAt = Math.round(
        clamp(lastPosRef.current, 0, data.current.contentTicks),
      )
      pauseFreezeRef.current = pausedAt
      player.stop()
      player.setPosition(pausedAt)
      clockRef.current = { tick: pausedAt, at: performance.now(), speed: 0 }
      lastPosRef.current = pausedAt
      return
    }
    const startTick = Math.round(
      clamp(
        pauseFreezeRef.current ?? lastPosRef.current,
        0,
        data.current.contentTicks,
      ),
    )
    pauseFreezeRef.current = null
    // Restart the visual clock from the current playhead instead of the last
    // paused sample. Otherwise the first frame extrapolates over the entire
    // pause and the playhead/progress handle jumps forward.
    clockRef.current = { tick: startTick, at: performance.now(), speed: 0 }
    lastPosRef.current = startTick
    player.setCurrentTempo(currentTempoAt(startTick))
    player.playOrPause()
  }

  const deleteAsset = (id: string) => {
    const cur = tabs.find((t) => t.id === activeTab)
    const node = cur ? findNode(cur.assets ?? [], id) : null
    const file = node && node.type === "file" ? node : null
    if (cur && file) {
      void fetch(
        `/host/delete?project=${encodeURIComponent(cur.name)}&kind=${file.kind}&name=${encodeURIComponent(file.name)}`,
        { method: "POST" },
      ).catch(() => {})
    }
    setTabs((ts) =>
      ts.map((t) => {
        if (t.id !== activeTab) return t
        const next = { ...t, assets: removeNode(t.assets ?? [], id) }
        if (file && t.audioName === file.name) {
          next.audio = null as any
          next.audioName = ""
        }
        return next
      }),
    )
  }

  const addAssetToTracks = (f: AssetFile) => {
    if (f.kind === "midi") {
      void f.blob.arrayBuffer().then((buf) => {
        try {
          const parsed = songFromArrayBuffer(buf, f.name)
          const cur = songStore.song
          const hasMidiNotes = (cur.tracks as any[]).some((tr) => {
            if (tr.isConductorTrack) return false
            return ((tr.getEvents?.() ?? []) as any[]).some(
              (e) => e.type === "channel" && e.subtype === "note",
            )
          })
          clearTimelineHistory()
          if (!hasMidiNotes) {
            // 空工程：整首歌采用 MIDI 自带的速度/拍号/轨道，再上轨道
            parsed.name = cur.name || parsed.name
            setTabs((ts) =>
              ts.map((t) => {
                if (t.id !== activeTab) return t
                const next = {
                  ...t,
                  song: parsed,
                  midi: songToSnapshot(parsed),
                  timing: timingForProject(
                    parsed,
                    t.audioZones,
                    DEFAULT_TIMING_GRID_DIV,
                  ),
                }
                delete next.midiClips
                return next
              }),
            )
            setSong(parsed)
            setLeftMode("tracks")
          } else {
            parsed.tracks.forEach((tr) => {
              if (!tr.isConductorTrack) cur.addTrack(tr.clone())
            })
            const snapshot = songToSnapshot(cur)
            setTabs((ts) =>
              ts.map((t) => (t.id === activeTab ? { ...t, midi: snapshot } : t)),
            )
            setLeftMode("tracks")
          }
        } catch (err) {
          console.warn("add midi to tracks:", err)
        }
      })
      return
    }
    const addZone = (peaks: Float32Array, duration: number) => {
      clearTimelineHistory()
      setTabs((ts) =>
        ts.map((t) => {
          if (t.id !== activeTab) return t
          const list = t.audioZones ?? []
          if (list.some((z) => z.name === f.name)) return t
          return {
            ...t,
            audioZones: [
              ...list,
              {
                id: newAudioZoneId(),
                name: f.name,
                blob: f.blob,
                peaks,
                duration,
                startTick: 0,
                offsetSec: 0,
                lengthSec: duration,
              },
            ],
          }
        }),
      )
      setLeftMode("tracks")
    }
    setBusy("读取音频信息…")
    void (async () => {
      let metaDuration = 0
      try {
        metaDuration = await readAudioDuration(f.blob)
      } catch (err) {
        console.warn("audio metadata:", err)
      }
      const tooLong = metaDuration > MAX_WAVEFORM_SECONDS
      const tooBig = f.blob.size > MAX_WAVEFORM_SOURCE_BYTES
      if (tooLong || tooBig) {
        if (metaDuration > 0) {
          addZone(new Float32Array(0), metaDuration)
          setBusy(tooLong ? "音频超过 20 分钟，已跳过波形解码" : "音频文件过大，已跳过波形解码")
        } else {
          setBusy("音频解码失败")
        }
        window.setTimeout(() => setBusy(""), 3500)
        return
      }
      setBusy("解码音频…")
      try {
        const { peaks, duration } = await decodeAudioPeaks(f.blob)
        addZone(peaks, duration)
        setBusy("")
      } catch (err) {
        console.warn("audio zone:", err)
        if (metaDuration > 0) {
          addZone(new Float32Array(0), metaDuration)
          setBusy("波形解码失败，已按无波形方式加入轨道")
        } else {
          setBusy("音频解码失败")
        }
        window.setTimeout(() => setBusy(""), 3500)
      }
    })()
  }

  const onImportMidi = (file: File) => {
    void file.arrayBuffer().then((data) => {
      addAssetNodes([createFile(file.name, "midi", new Blob([data]))], file.name.replace(/\.[^.]+$/, ""))
      setOpenMenu(null)
    })
  }

  const activateProjectTab = (tab: ProjectTab) => {
    if (hydrated.current && saveCoordinator.getSnapshot().projects[tab.id]) {
      skipNextAutosaveRef.current.add(tab.id)
    }
    setActiveTab(tab.id)
    setSong(tab.song)
    setAudioUrl(tab.audioUrl ?? null)
    setAudioName(tab.audioName ?? "")
    setAudioOffset(tab.legacyAudioOffset ?? 0)
    audioOffsetRef.current = tab.legacyAudioOffset ?? 0
    setGroups(null)
    setLocalZone(null)
    setSelectedTracks([])
    setSelectedAssets([])
    editSelRef.current = null
    editModeRef.current = null
    editDragRef.current = null
    if (editGhostRef.current) editGhostRef.current.style.display = "none"
    setEditMenu(null)
  }

  const switchTab = (id: string) => {
    const tab = tabs.find((t) => t.id === id)
    if (!tab) return
    if (id !== activeTab) flushSaveRef.current()
    activateProjectTab(tab)
  }

  const focusProjectTab = (name: string): boolean => {
    const existing = tabsRef.current.find((tab) => tab.name === name)
    if (!existing) return false
    if (existing.id !== activeTabRef.current) {
      switchTab(existing.id)
    }
    setOpenMenu(null)
    setFileSub(null)
    setBusy(`已打开项目「${name}」`)
    window.setTimeout(() => setBusy(""), 1600)
    return true
  }

  const makeDhfState = (): DhfState => ({
    masterVol,
    audioVol,
    midiVol,
    showNames,
    showWave,
    loop: { enabled: loopOn, begin: loopBegin, end: loopEnd },
    groups,
    mode,
    activeTab,
    audioZoneModel: AUDIO_ZONE_MODEL,
    showVelocityLane,
    showPedalLane,
    localZone,
    scrollTicks,
    scrollY,
    activeSegmentMeasure,
    rate,
    playheadTick: Math.max(0, Math.round(playerStore.position)),
    coupleBoundaryMidi,
  })
  const makeDhfStateRef = useRef(makeDhfState)
  makeDhfStateRef.current = makeDhfState

  const flushPendingAutosave = () => {
    const pending = pendingAutosaveRef.current
    if (!pending) return
    window.clearTimeout(pending.timer)
    pendingAutosaveRef.current = null
    saveCoordinator.enqueue(pending.snapshot)
  }

  const makeSaveSnapshot = (tab: ProjectTab): SaveProjectSnapshot => {
    const revision = saveCoordinator.markDirty(tab.id)
    const state = makeDhfStateRef.current()
    return {
      projectId: tab.id,
      projectName: tab.name,
      revision,
      createBlob: () => buildProjectBlob(tab, state),
      }
  }

  /** 立即把某个工程的当前状态排入保存队列。返回快照，便于等待 Host 确认。 */
  const queueProjectSave = (tab: ProjectTab): SaveProjectSnapshot | null => {
    if (deletedTabIdsRef.current.has(tab.id)) return null
    const pending = pendingAutosaveRef.current
    if (pending) {
      window.clearTimeout(pending.timer)
      pendingAutosaveRef.current = null
      if (pending.tabId !== tab.id) saveCoordinator.enqueue(pending.snapshot)
    }
    const snapshot = makeSaveSnapshot(tab)
    saveCoordinator.enqueue(snapshot)
    return snapshot
  }

  const flushActiveProjectNow = (): SaveProjectSnapshot | null => {
    const tab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!tab) {
      flushPendingAutosave()
      return null
    }
    return queueProjectSave(tab)
  }
  flushSaveRef.current = () => {
    flushActiveProjectNow()
  }
  const persistSessionSnapshot = () => {
    if (!sessionWritableRef.current) return
    const activeName =
      tabsRef.current.find((t) => t.id === activeTabRef.current)?.name ?? null
    writeWorkspaceSession(tabsRef.current, activeName)
  }

  // 自动保存：当前工程变动后写回工程目录的 .dhf 文件
  useEffect(() => {
    if (!hydrated.current) return
    const tab = tabs.find((t) => t.id === activeTab)
    if (!tab) {
      flushPendingAutosave()
      return
    }
    const prev = pendingAutosaveRef.current
    if (prev) {
      window.clearTimeout(prev.timer)
      pendingAutosaveRef.current = null
      if (prev.tabId !== tab.id) saveCoordinator.enqueue(prev.snapshot)
    }
    if (deletedTabIdsRef.current.has(tab.id)) return
    // 打开/切换标签本身不算编辑；第一次真正变更才建立未保存修订。
    if (skipNextAutosaveRef.current.delete(tab.id)) return
    const snapshot = makeSaveSnapshot(tab)
    const armTimer = (delay: number): void => {
      const timer = window.setTimeout(() => {
        const p = pendingAutosaveRef.current
        if (!p || p.tabId !== tab.id || p.revision !== snapshot.revision) return
        if (playingRef.current) {
          // Building a large .dhf while the transport is running steals the
          // main thread from the playhead. Keep the snapshot queued and retry
          // once playback stops.
          armTimer(400)
          return
        }
        pendingAutosaveRef.current = null
        saveCoordinator.enqueue(snapshot)
      }, delay)
    pendingAutosaveRef.current = {
      tabId: tab.id,
      revision: snapshot.revision,
      snapshot,
      timer,
    }
    }
    armTimer(800)
    // Playback-driven view state (active measure, follow scroll, playhead) is
    // intentionally not an autosave dependency. Rebuilding a large .dhf just
    // to persist those transient values would stall playback; they are still
    // captured whenever an actual edit triggers a save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    tabs,
    activeTab,
    masterVol,
    audioVol,
    midiVol,
    showNames,
    showWave,
    loopOn,
    loopBegin,
    loopEnd,
    groups,
    mode,
    showVelocityLane,
    showPedalLane,
    localZone,
    scrollY,
    rate,
    coupleBoundaryMidi,
  ])

  useEffect(() => {
    return () => {
      flushPendingAutosave()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 切换浏览器标签或关闭页面时，把仍在 800ms 防抖中的快照立即排队。
  // Host 完成原子替换后才算已保存；该回调只负责触发，不声称成功。
  useEffect(() => {
    const updateActive = () => {
      const active =
        document.visibilityState === "visible" && document.hasFocus()
      setPageActive(active)
      if (active && playingRef.current) {
        const pos = clamp(playerStore.position, 0, data.current.contentTicks)
        clockRef.current = {
          tick: pos,
          at: performance.now(),
          speed: 0,
        }
        lastPosRef.current = pos
      }
    }
    const flushOnHide = () => {
      if (document.visibilityState === "hidden") {
        flushPendingAutosave()
        persistSessionSnapshot()
      }
      updateActive()
    }
    const flushOnPageHide = () => {
      flushPendingAutosave()
      persistSessionSnapshot()
      setPageActive(false)
    }
    const onFocus = () => updateActive()
    const onBlur = () => updateActive()
    const onPageShow = () => updateActive()
    document.addEventListener("visibilitychange", flushOnHide)
    window.addEventListener("focus", onFocus)
    window.addEventListener("blur", onBlur)
    window.addEventListener("pagehide", flushOnPageHide)
    window.addEventListener("pageshow", onPageShow)
    updateActive()
    return () => {
      document.removeEventListener("visibilitychange", flushOnHide)
      window.removeEventListener("focus", onFocus)
      window.removeEventListener("blur", onBlur)
      window.removeEventListener("pagehide", flushOnPageHide)
      window.removeEventListener("pageshow", onPageShow)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Vite 的全量刷新/重连会打断正在编辑或播放的页面。开发态在刷新前先把
  // 当前工程的修订排入保存队列，并等 Host 确认（有超时上限），再让 Vite
  // 继续 reload/重连。生产构建中没有 import.meta.hot，此逻辑不会生效。
  useEffect(() => {
    const hot = (
      import.meta as ImportMeta & {
        hot?: {
          on: (event: string, callback: () => void | Promise<void>) => void
          off: (event: string, callback: () => void | Promise<void>) => void
        }
      }
    ).hot
    if (!hot) return
    const flushBeforeViteReload = async () => {
      try {
        flushPendingAutosave()
        const active = tabsRef.current.find(
          (tab) => tab.id === activeTabRef.current,
        )
        if (active) {
          const snapshot = queueProjectSave(active)
          if (snapshot) {
            await saveCoordinator.waitForRevision(
              active.id,
              snapshot.revision,
              4000,
            )
          }
        }
        const pending = Object.entries(
          saveCoordinator.getSnapshot().projects,
        ).filter(([, status]) => status.revision > status.savedRevision)
        await Promise.all(
          pending.map(([projectId, status]) =>
            saveCoordinator.waitForRevision(
              projectId,
              status.revision,
              4000,
            ),
          ),
        )
        persistSessionSnapshot()
      } catch (error) {
        console.warn("pre-reload flush:", error)
      }
    }
    hot.on("vite:beforeFullReload", flushBeforeViteReload)
    hot.on("vite:ws:disconnect", flushBeforeViteReload)
    return () => {
      hot.off("vite:beforeFullReload", flushBeforeViteReload)
      hot.off("vite:ws:disconnect", flushBeforeViteReload)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 素材也自动保存到工程目录（文件名与素材名相同），避免依赖手工同步
  useEffect(() => {
    if (!hydrated.current) return
    const timer = window.setTimeout(() => {
      const jobs: {
        key: string
        tabId: string
        project: string
        kind: "audio" | "midi"
        name: string
        blob: Blob
      }[] = []
      for (const tab of tabs) {
        if (deletedTabIdsRef.current.has(tab.id)) continue
        for (const f of flattenFiles(tab.assets ?? [])) {
          const key = `${tab.name}|${tab.id}|${f.id}|${f.kind}|${f.name}|${f.blob.size}`
          if (savedMaterialKeysRef.current.has(key)) continue
          savedMaterialKeysRef.current.add(key)
          jobs.push({ key, tabId: tab.id, project: tab.name, kind: f.kind, name: f.name, blob: f.blob })
        }
      }
      if (jobs.length === 0) return
      void (async () => {
        for (const job of jobs) {
          if (deletedTabIdsRef.current.has(job.tabId)) continue
          const ok = await saveMaterial(job.project, job.kind, job.name, job.blob)
          if (!ok) savedMaterialKeysRef.current.delete(job.key)
        }
      })()
    }, 500)
    return () => window.clearTimeout(timer)
  }, [tabs, saveMaterial])

  /** 把 .dhf 里的全局界面/传输状态应用到当前活动工程。 */
  const applyLoadedDhfState = (st: any, active: ProjectTab) => {
    setMasterVol(st.masterVol ?? 1)
    setAudioVol(st.audioVol ?? 0.6)
    setMidiVol(st.midiVol ?? 0.4)
    setShowNames(st.showNames ?? true)
    setShowWave(st.showWave ?? true)
    if (st.loop) {
      setLoopOn(!!st.loop.enabled)
      setLoopBegin(st.loop.begin ?? null)
      setLoopEnd(st.loop.end ?? null)
    }
    if (st.groups) setGroups(st.groups)
    if (st.mode) setMode(st.mode)
    setViewBars(BASE_BARS)
    setViewScaleY(1)
    viewBarsRef.current = BASE_BARS
    viewScaleYRef.current = 1
    localPitchExpandedRef.current = false
    setLocalPitchExpanded(false)
    setShowVelocityLane(st.showVelocityLane === true)
    setShowPedalLane(st.showPedalLane === true)
    setCoupleBoundaryMidi(st.coupleBoundaryMidi === true)
    skipLocalReframeRef.current = false
    suppressLocalAutoFrameRef.current = true
    const savedScrollTicks = Number.isFinite(st.scrollTicks)
      ? Math.max(0, Number(st.scrollTicks))
      : 0
    const savedScrollY = Number.isFinite(st.scrollY)
      ? Math.max(0, Number(st.scrollY))
      : 0
    scrollYRef.current = savedScrollY
    setScrollY(savedScrollY)
    setScrollTicks(savedScrollTicks)
    scrollRef.current = savedScrollTicks
    const savedRate = Number.isFinite(st.rate)
      ? clamp(Number(st.rate), 0.1, 2)
      : 1
    playerStore.playbackRate = savedRate
    setRate(savedRate)
    setActiveSegmentMeasure(
      Number.isFinite(st.activeSegmentMeasure)
        ? Math.max(0, Math.round(Number(st.activeSegmentMeasure)))
        : 0,
    )
    const savedLocalZone: string | null =
      typeof st.localZone === "string" ? String(st.localZone) : null
    let restoredLocalZone: string | null = null
    if (savedLocalZone) {
      const trackIds = new Set(
        ((active.song?.tracks ?? []) as any[])
          .filter((t) => !t.isConductorTrack)
          .map((t) => String(t.id)),
      )
      const audioIds = new Set((active.audioZones ?? []).map((z) => z.id))
      if (
        savedLocalZone
          .split("+")
          .every((id) => trackIds.has(id) || audioIds.has(id))
      ) {
        restoredLocalZone = savedLocalZone
      }
    }
    pendingViewRestoreRef.current = {
      tabId: active.id,
      localZone: restoredLocalZone,
      scrollTicks: savedScrollTicks,
      scrollY: savedScrollY,
      activeSegmentMeasure: Number.isFinite(st.activeSegmentMeasure)
        ? Math.max(0, Math.round(Number(st.activeSegmentMeasure)))
        : 0,
    }
    setLocalZone(restoredLocalZone)
    setAudioOffset(active.legacyAudioOffset ?? 0)
    audioOffsetRef.current = active.legacyAudioOffset ?? 0
    setActiveTab(active.id)
    setSong(active.song)
    setAudioUrl(active.audio ? URL.createObjectURL(active.audio) : null)
    setAudioName(active.audioName ?? "")
    if (active.audio) decodePeaks(active.audio)
    const savedPlayhead = Number.isFinite(st.playheadTick)
      ? Math.max(0, Math.round(Number(st.playheadTick)))
      : 0
    pendingPlayheadRestoreRef.current = {
      tabId: active.id,
      tick: savedPlayhead,
    }
    player.setPosition(savedPlayhead)
    clockRef.current = {
      tick: savedPlayhead,
      at: performance.now(),
      speed: 0,
    }
    lastPosRef.current = savedPlayhead
  }

  const restoreWorkspaceFromSession = async (
    projects: DhfProjectInfo[],
  ): Promise<{
    restored: number
    missing: string[]
    failed: string[]
    skipped?: boolean
  }> => {
    const session = readWorkspaceSession()
    if (!session) return { restored: 0, missing: [], failed: [] }
    const hostByName = indexDhfProjectFilesByName(projects)
    const missing: string[] = []
    const failed: string[] = []
    const loaded: { sourceName: string; parsed: ParsedDhfProject }[] = []
    for (const project of session.projects) {
      const info = hostByName.get(project.name)
      if (!info) {
        missing.push(project.name)
        continue
      }
      try {
        const res = await fetch(
          `/host/dhf/file?path=${encodeURIComponent(info.path)}`,
          { cache: "no-store" },
        )
        if (!res.ok) throw new Error(`host ${res.status}`)
        loaded.push({
          sourceName: project.name,
          parsed: await deserializeDhfBlob(await res.blob()),
        })
      } catch (err) {
        console.warn("restore workspace project:", project.name, err)
        failed.push(project.name)
      }
    }
    if (loaded.length === 0) {
      return { restored: 0, missing, failed }
    }
    if (tabsRef.current.length > 0) {
      // 用户在启动加载期间已经打开了项目；不要用旧会话覆盖当前工作区。
      return { restored: 0, missing, failed, skipped: true }
    }

    const usedNames = new Set<string>()
    const added: {
      sourceName: string
      oldId: string
      tab: ProjectTab
      state: any
      savedAtMs: number | null
    }[] = []
    for (const item of loaded) {
      item.parsed.restored.forEach((r, index) => {
        const name = normalizeProjectName(
          r.name || item.sourceName || "新项目",
          usedNames,
        )
        usedNames.add(name)
        r.name = name
        r.song.name = name
        added.push({
          sourceName: item.sourceName,
          oldId: r.id,
          tab: {
            ...r,
            id: `${Date.now()}-${added.length}-${index}-${Math.random().toString(36).slice(2, 6)}`,
            name,
          },
          state: item.parsed.state,
          savedAtMs: item.parsed.savedAtMs,
        })
      })
    }
    if (added.length === 0) return { restored: 0, missing, failed }

    const sessionActive = session.activeProject ?? session.projects[0]?.name
    const activeProject = added.filter((a) => a.sourceName === sessionActive)
    const activeEntry =
      activeProject.find((a) => a.oldId === activeProject[0]?.state?.activeTab) ??
      activeProject[0] ??
      added[0]

    for (const entry of added) {
      saveCoordinator.registerProject(entry.tab.id, entry.savedAtMs)
    }
    setTabs(added.map((a) => a.tab))
    applyLoadedDhfState(activeEntry.state, activeEntry.tab)
    setBusy("")
    return { restored: added.length, missing, failed }
  }

  // 启动：迁移旧 IndexedDB；从 Host 读取 .dhf 列表；恢复本标签页上次的
  // 工作区（只含打开的项目名和活动项目，不含项目内容）。
  useEffect(() => {
    // React StrictMode 会重复执行 effect；用 ref 防止迁移/新建工程做两遍
    if (bootStartedRef.current) return
    bootStartedRef.current = true
    const boot = async () => {
      try {
        const ws = await loadWorkspace()
        if (ws && ws.tabs.length > 0) {
          try {
            await migrateWorkspaceToDisk(ws)
            await clearWorkspace()
          } catch (err) {
            console.warn("migrate workspace to dhf:", err)
          }
        }
      } catch (err) {
        console.warn("load legacy workspace:", err)
      }
      let list: DhfProjectInfo[] | null = null
      try {
        const r = await fetch("/host/dhf/list", { cache: "no-store" })
        if (r.ok) {
          const d = (await r.json()) as { projects?: DhfProjectInfo[] }
          list = d.projects ?? []
          dhfProjectsRef.current = list
          setDhfProjects(list)
        }
      } catch {
        // host 未启动时忽略
      }
      const session = readWorkspaceSession()
      if (!session) {
        sessionWritableRef.current = true
      } else if (!list) {
        sessionWritableRef.current = false
        setRecoveryNotice({
          title: "未能恢复上次工作区",
          detail: "Host 当前不可用；会话记录已保留，启动 Host 后重新载入可重试。",
        })
      } else {
        try {
          const result = await restoreWorkspaceFromSession(list)
          if (result.skipped) {
            sessionWritableRef.current = true
            setRecoveryNotice({
              title: "已跳过工作区恢复",
              detail: "启动期间已有项目打开，当前工作区保持不变。",
            })
          } else if (result.restored > 0) {
            sessionWritableRef.current = true
            const issues = [
              ...result.missing.map((name) => `未找到「${name}」`),
              ...result.failed.map((name) => `读取失败「${name}」`),
            ]
            setRecoveryNotice({
              title: "已恢复上次工作区",
              detail: `${result.restored} 个项目${
                issues.length > 0 ? `；${issues.join("，")}` : ""
              }`,
              transient: issues.length === 0,
            })
          } else {
            sessionWritableRef.current = false
            const issues = [
              ...result.missing.map((name) => `未找到「${name}」`),
              ...result.failed.map((name) => `读取失败「${name}」`),
            ]
            setRecoveryNotice({
              title: "未能恢复上次工作区",
              detail:
                issues.join("，") ||
                "Host 中没有上次打开的项目；会话记录已保留。",
            })
          }
        } catch (err) {
          console.warn("restore workspace:", err)
          sessionWritableRef.current = false
          setRecoveryNotice({
            title: "未能恢复上次工作区",
            detail: err instanceof Error ? err.message : String(err),
          })
        }
      }
      hydrated.current = true
      setBootReady(true)
    }
    void boot()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 会话快照只记“哪些工程打开着、哪个是活动工程”，绝不写工程内容。
  // 恢复失败时保留旧快照，等 Host 可用后重载再试。
  useEffect(() => {
    if (!bootReady) return
    if (!sessionWritableRef.current) {
      if (tabs.length === 0) return
      sessionWritableRef.current = true
    }
    const activeName =
      tabs.find((t) => t.id === activeTab)?.name ?? null
    const key = JSON.stringify({
      active: activeName,
      projects: tabs.map((t) => t.name),
    })
    if (key === lastSessionKeyRef.current) return
    lastSessionKeyRef.current = key
    writeWorkspaceSession(tabs, activeName)
  }, [tabs, activeTab, bootReady])

  useEffect(() => {
    if (!recoveryNotice?.transient) return
    const timer = window.setTimeout(() => {
      setRecoveryNotice((current) =>
        current?.transient ? null : current,
      )
    }, 6000)
    return () => window.clearTimeout(timer)
  }, [recoveryNotice])

  const refreshDhfProjects = useCallback(async () => {
    try {
      const r = await fetch("/host/dhf/list", { cache: "no-store" })
      if (!r.ok) return
      const d = (await r.json()) as { projects?: DhfProjectInfo[] }
      const list = d.projects ?? []
      const previous = dhfProjectsRef.current
      const unchanged =
        previous.length === list.length &&
        previous.every((p, index) => {
          const next = list[index]
          return (
            p.path === next.path &&
            p.name === next.name &&
            p.mtime === next.mtime &&
            p.size === next.size
          )
        })
      dhfProjectsRef.current = list
      if (!unchanged) setDhfProjects(list)
    } catch {
      // host 未启动时忽略
    }
  }, [])

  useEffect(() => {
    if (!pageActive || isPlaying) return
    const t = window.setInterval(() => void refreshDhfProjects(), 3000)
    return () => window.clearInterval(t)
  }, [pageActive, isPlaying, refreshDhfProjects])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault()
        flushSaveRef.current()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const openDhfBlob = async (
    blob: Blob,
    opts: { fromHost?: boolean; avoidExistingProjectNames?: boolean } = {},
  ) => {
    try {
      const { restored, state: st, savedAtMs } = await deserializeDhfBlob(blob)
      // 打开 = 追加新的标签页，不覆盖当前正开着的工程
      const usedNames = new Set<string>(tabsRef.current.map((t) => t.name))
      if (opts.avoidExistingProjectNames) {
        // A manually saved root-level .dhf must not open under an existing
        // project's name, because autosave would overwrite that project.
        for (const project of dhfProjectsRef.current) {
          if (project.project) usedNames.add(project.name)
        }
      }
      const added = restored.map((r, index) => {
        const name = normalizeProjectName(r.name || "新项目", usedNames)
        usedNames.add(name)
        r.name = name
        r.song.name = name
        const tab: ProjectTab = {
          ...r,
          id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
          name,
        }
        return { oldId: r.id, tab }
      })
      setTabs((prev) => [...prev, ...added.map((a) => a.tab)])
      if (opts.fromHost) {
        for (const entry of added) {
          saveCoordinator.registerProject(entry.tab.id, savedAtMs)
          if (hydrated.current) skipNextAutosaveRef.current.add(entry.tab.id)
        }
      }
      const active = (added.find((a) => a.oldId === st.activeTab) ?? added[0]).tab
      applyLoadedDhfState(st, active)
      setFileSub(null)
      setBusy("已打开 .dhf")
      window.setTimeout(() => setBusy(""), 2500)
    } catch (err) {
      console.warn("open dhf:", err)
      setBusy(`打开失败：${err instanceof Error ? err.message : String(err)}`)
      window.setTimeout(() => setBusy(""), 5000)
    }
  }

  const openDhfFile = async (file: File) => {
    await refreshDhfProjects()
    const hostProject = findDhfProjectFileForSelection(
      file,
      dhfProjectsRef.current,
    )
    if (hostProject && focusProjectTab(hostProject.name)) return

    // Pass the File straight through. Copying a large .dhf once into an
    // ArrayBuffer and again into a Blob needlessly doubles memory use.
    void openDhfBlob(file, {
      fromHost: hostProject !== null,
      avoidExistingProjectNames: hostProject === null,
    })
  }

  const openDhfFromDisk = async (p: DhfProjectInfo) => {
    setOpenMenu(null)
    if (p.project && focusProjectTab(p.name)) return
    setBusy(`打开 ${p.name}…`)
    try {
      const r = await fetch(`/host/dhf/file?path=${encodeURIComponent(p.path)}`, { cache: "no-store" })
      if (!r.ok) throw new Error(`host ${r.status}`)
      await openDhfBlob(await r.blob(), {
        fromHost: true,
        // The project folder's own file is the real project. A root-level
        // manual save with the same name must become a separate copy.
        avoidExistingProjectNames: !p.project,
      })
    } catch (err) {
      setBusy(`打开失败：${err instanceof Error ? err.message : String(err)}`)
      window.setTimeout(() => setBusy(""), 4000)
    }
  }

  const createNewProject = () => {
    const song = emptySong()
    const used = new Set<string>([
      ...tabsRef.current.map((t) => t.name),
      ...dhfProjectsRef.current.map((p) => p.name),
    ])
    const name = normalizeProjectName("新项目", used)
    song.name = name
    const id = `${Date.now()}`
    setTabs((t) => [
      ...t,
      {
        id,
        name,
        song,
        timing: timingForProject(song, [], DEFAULT_TIMING_GRID_DIV),
      },
    ])
    setActiveTab(id)
    setSong(song)
    setOpenMenu(null)
  }

  const renameProject = async (tabId: string) => {
    if (activeTabRef.current !== tabId) {
      switchTab(tabId)
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
    }
    const tab = tabsRef.current.find((t) => t.id === tabId)
    if (!tab) return
    const input = window.prompt("重命名项目", tab.name)
    if (!input) return
    const nextName = input.trim()
    if (!nextName || nextName === tab.name) return
    if (tabsRef.current.some((t) => t.id !== tabId && t.name === nextName)) {
      setBusy("项目名已存在")
      window.setTimeout(() => setBusy(""), 2500)
      return
    }
    setBusy("保存后重命名…")
    try {
      const snapshot = queueProjectSave(tab)
      if (!snapshot) return
      const saved = await saveCoordinator.waitForRevision(
        tabId,
        snapshot.revision,
        10000,
      )
      if (!saved) {
        setBusy("保存失败，未重命名项目")
        window.setTimeout(() => setBusy(""), 4000)
        return
      }
      const idle = await saveCoordinator.waitUntilIdle(tabId, 10000)
      if (!idle) {
        setBusy("保存仍在进行，未重命名项目")
        window.setTimeout(() => setBusy(""), 4000)
        return
      }
      // 改名期间暂停该工程的保存，避免旧工程名继续写入旧目录。
      saveCoordinator.pauseProject(tabId)
      const res = await fetch(
        `/host/project/rename?from=${encodeURIComponent(tab.name)}&to=${encodeURIComponent(nextName)}`,
        { method: "POST" },
      )
      if (res.status === 409) {
        saveCoordinator.resumeProject(tabId)
        setBusy("同名的项目目录已存在，换个名字")
        window.setTimeout(() => setBusy(""), 3000)
        return
      }
      if (!res.ok) throw new Error(`host ${res.status}`)
      // 改名时可能已有新的未保存修订，丢弃旧工程名的排队任务，
      // 随后按新名字保存一份当前状态。
      const pendingOldName = pendingAutosaveRef.current
      if (pendingOldName?.tabId === tabId) {
        window.clearTimeout(pendingOldName.timer)
        pendingAutosaveRef.current = null
      }
      saveCoordinator.cancelPending(tabId)
      const latest = tabsRef.current.find((t) => t.id === tabId) ?? tab
      latest.song.name = nextName
      const renamed: ProjectTab = { ...latest, name: nextName }
      setTabs((ts) =>
        ts.map((t) => (t.id === tabId ? renamed : t)),
      )
      if (activeTabRef.current === tabId) setSong(latest.song)
      saveCoordinator.resumeProject(tabId)
      saveCoordinator.enqueue(makeSaveSnapshot(renamed))
      setBusy("已重命名项目")
      window.setTimeout(() => setBusy(""), 2500)
    } catch (err) {
      saveCoordinator.resumeProject(tabId)
      console.warn("rename project:", err)
      setBusy("重命名失败")
      window.setTimeout(() => setBusy(""), 3000)
    }
  }

  const stopTransportForProjectChange = () => {
    player.reset()
    setTransportStopped(true)
    setLoopOn(false)
    setLoopBegin(null)
    setLoopEnd(null)
    clockRef.current = { tick: 0, at: performance.now(), speed: 0 }
    lastPosRef.current = 0
    scrollRef.current = 0
    setScrollTicks(0)
  }

  const resetWorkspace = () => {
    setTabs([])
    setActiveTab(null)
    const song = emptySong()
    setSong(song)
    setAudioUrl(null)
    setAudioName("")
    setAudioOffset(0)
    audioOffsetRef.current = 0
    setGroups(null)
    setLocalZone(null)
    setSelectedTracks([])
    setSelectedAssets([])
    editSelRef.current = null
    editModeRef.current = null
    editDragRef.current = null
    if (editGhostRef.current) editGhostRef.current.style.display = "none"
    setEditMenu(null)
    setTransportStopped(true)
    setLoopOn(false)
    setLoopBegin(null)
    setLoopEnd(null)
    setTempoOpen(false)
    setDeleteTarget(null)
    setOpenMenu(null)
    setFileSub(null)
    setLeftMode("assets")
    playerStore.playbackRate = 1
    setRate(1)
    stopTransportForProjectChange()
  }

  const closeCurrentProject = async () => {
    setOpenMenu(null)
    setFileSub(null)
    const tab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!tab) return
    setBusy("保存中…")
    const snapshot = queueProjectSave(tab)
    if (!snapshot) {
      setBusy("")
      return
    }
    const saved = await saveCoordinator.waitForRevision(
      tab.id,
      snapshot.revision,
      10000,
    )
    if (!saved) {
      setBusy("保存失败，未关闭项目")
      window.setTimeout(() => setBusy(""), 4000)
      return
    }
    const idle = await saveCoordinator.waitUntilIdle(tab.id, 10000)
    if (!idle) {
      setBusy("保存仍在进行，未关闭项目")
      window.setTimeout(() => setBusy(""), 4000)
      return
    }
    saveCoordinator.pauseProject(tab.id)
    saveCoordinator.forgetProject(tab.id)
    stopTransportForProjectChange()
    const rest = tabsRef.current.filter((t) => t.id !== tab.id)
    setBusy("")
    if (rest.length === 0) {
      resetWorkspace()
      return
    }
    const index = tabsRef.current.findIndex((t) => t.id === tab.id)
    const next = rest[Math.min(Math.max(index, 0), rest.length - 1)]
    setTabs(rest)
    activateProjectTab(next)
  }

  const requestDeleteCurrentProject = () => {
    setOpenMenu(null)
    setFileSub(null)
    const tab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!tab) return
    setDeleteTarget({ id: tab.id, name: tab.name })
  }

  const confirmDeleteProject = async () => {
    const target = deleteTarget
    if (!target) return
    setDeleteTarget(null)
    const tab = tabsRef.current.find((t) => t.id === target.id)
    if (!tab) return
    deletedTabIdsRef.current.add(tab.id)
    const pending = pendingAutosaveRef.current
    if (pending?.tabId === tab.id) {
      window.clearTimeout(pending.timer)
      pendingAutosaveRef.current = null
    }
    // 删除前暂停该工程的保存，取消尚未开始的修订，并等正在传输的
    // 请求结束，避免删除完成后旧保存又把目录写回来。
    saveCoordinator.pauseProject(tab.id)
    saveCoordinator.cancelPending(tab.id)
    setBusy("等待保存结束后删除…")
    try {
      const idle = await saveCoordinator.waitUntilIdle(tab.id, 15000)
      if (!idle) {
        saveCoordinator.resumeProject(tab.id)
        deletedTabIdsRef.current.delete(tab.id)
        setBusy("保存仍在进行，未删除项目")
        window.setTimeout(() => setBusy(""), 4000)
        return
      }
      // 等正在进行的素材写入结束；素材写入也可能在工程目录里留下文件。
      const deadline = Date.now() + 15000
      while (pendingWritesRef.current > 0 && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 50))
      }
      if (pendingWritesRef.current > 0) {
        saveCoordinator.resumeProject(tab.id)
        deletedTabIdsRef.current.delete(tab.id)
        setBusy("素材仍在写入，未删除项目")
        window.setTimeout(() => setBusy(""), 4000)
        return
      }
      const res = await fetch(`/host/project/delete?name=${encodeURIComponent(tab.name)}`, { method: "POST" })
      if (!res.ok) throw new Error(`host ${res.status}`)
      saveCoordinator.forgetProject(tab.id)
      stopTransportForProjectChange()
      const rest = tabsRef.current.filter((t) => t.id !== tab.id)
      if (activeTabRef.current === tab.id) {
        if (rest.length === 0) {
          resetWorkspace()
        } else {
          const index = tabsRef.current.findIndex((t) => t.id === tab.id)
          const next = rest[Math.min(Math.max(index, 0), rest.length - 1)]
          setTabs(rest)
          activateProjectTab(next)
        }
      } else {
        setTabs(rest)
      }
      setBusy("已删除项目")
      window.setTimeout(() => setBusy(""), 3000)
      void refreshDhfProjects()
    } catch (err) {
      saveCoordinator.resumeProject(tab.id)
      deletedTabIdsRef.current.delete(tab.id)
      if (activeTabRef.current === tab.id) {
        // 删除失败时，把刚才可能被取消/暂停的修订重新排队保存。
        queueProjectSave(tab)
      }
      console.warn("delete project:", err)
      setBusy("删除失败")
      window.setTimeout(() => setBusy(""), 3000)
    }
  }

  const openAnyFile = (file: File) => {
    if (/\.(mid|midi)$/i.test(file.name)) onImportMidi(file)
    else onImportAudio(file)
    setOpenMenu(null)
  }

  /** 打开音频/MIDI 文件：新开一个以文件名命名的工程标签 */
  const openFileAsNewProject = (file: File) => {
    void file.arrayBuffer().then((bytes) => {
      const kind = /\.(mid|midi)$/i.test(file.name) ? "midi" : "audio"
      const blob = new Blob([bytes], {
        type: file.type || (kind === "midi" ? "audio/midi" : "audio/mpeg"),
      })
      const base = file.name.replace(/\.[^.]+$/, "") || "新项目"
      const used = new Set<string>([
        ...tabsRef.current.map((t) => t.name),
        ...dhfProjectsRef.current.map((p) => p.name),
      ])
      const name = normalizeProjectName(base, used)
      const song = emptySong()
      song.name = name
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      setTabs((ts) => [
        ...ts,
        {
          id,
          name,
          song,
          assets: [createFile(file.name, kind, blob)],
          timing: timingForProject(song, [], DEFAULT_TIMING_GRID_DIV),
        },
      ])
      setActiveTab(id)
      setSong(song)
      setOpenMenu(null)
      setFileSub(null)
      setBusy(`已打开文件：${name}`)
      window.setTimeout(() => setBusy(""), 2500)
    })
  }

  const saveDhf = async () => {
    const tab = tabs.find((t) => t.id === activeTab)
    if (!tab) return
    try {
      const blob = await buildProjectBlob(tab, makeDhfState())
      const title = sanitizeProjectFileName(tab.name)
      const picker = (window as any).showSaveFilePicker
      if (typeof picker === "function") {
        try {
          const handle = await picker({
            suggestedName: `${title}.dhf`,
            types: [{ description: "Hornet Project", accept: { "application/octet-stream": [".dhf"] } }],
          })
          const w = await handle.createWritable()
          await w.write(blob)
          await w.close()
        } catch (err: any) {
          if (err?.name === "AbortError") {
            setOpenMenu(null)
            return
          }
          throw err
        }
      } else {
        const a = document.createElement("a")
        a.href = URL.createObjectURL(blob)
        a.download = `${title}.dhf`
        a.click()
        window.setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      }
      setBusy("已导出 .dhf")
      window.setTimeout(() => setBusy(""), 3000)
    } catch (err) {
      console.warn("save dhf:", err)
      setBusy("导出 .dhf 失败")
      window.setTimeout(() => setBusy(""), 3000)
    }
    setOpenMenu(null)
  }

  const exportMusicXml = async () => {
    setOpenMenu(null)
    const tab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!tab) {
      setBusy("没有活动工程")
      window.setTimeout(() => setBusy(""), 3000)
      return
    }
    setBusy("正在导出 MusicXML…")
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0))
    try {
      const result = exportHornetMusicXml(
        {
          name: tab.name,
          song: tab.song,
          midiClips: tab.midiClips ?? null,
          timing: tab.timing ?? null,
          groups: groups ?? [],
        },
      )
      if (!result.ok) {
        console.warn("MusicXML export validation:", result)
        const details = result.issues
          .slice(0, 5)
          .map((issue) => `• ${issue.message}`)
          .join("\n")
        const more =
          result.issueCount > Math.min(result.issues.length, 5)
            ? `\n… 共 ${result.issueCount} 处问题`
            : ""
        window.alert(
          `MusicXML 导出失败（${result.issueCount} 处）\n${details}${more}`,
        )
        setBusy("MusicXML 导出失败")
        window.setTimeout(() => setBusy(""), 4000)
        return
      }
      const saved = await saveMaterial(
        tab.name,
        "score",
        result.fileName,
        new Blob([result.xml], {
          type: "application/vnd.recordare.musicxml+xml",
        }),
      )
      if (!saved) throw new Error("Host 写入失败")
      if (result.warnings.length > 0) {
        console.info("MusicXML export warnings:", result.warnings)
      }
      console.info("MusicXML export:", result.fileName, result.stats)
      setBusy(`已导出 MusicXML：${result.fileName}`)
      window.setTimeout(() => setBusy(""), 4000)
    } catch (err) {
      console.warn("MusicXML export:", err)
      setBusy(
        `MusicXML 导出失败：${err instanceof Error ? err.message : String(err)}`,
      )
      window.setTimeout(() => setBusy(""), 5000)
    }
  }

  const barAtTick = (tick: number) => {
    const bs = data.current.bars
    let found: Bar | undefined
    for (const bar of bs) {
      if (bar.tick <= tick) found = bar
      else break
    }
    return found
  }
  const measureAtTick = (tick: number) => barAtTick(tick)?.measure ?? 0
  const barForMeasure = (measure: number) =>
    data.current.bars.find((bar) => bar.measure === measure)
  const measureTickSpanAt = (tick: number) => {
    const measure = measureAtTick(tick)
    const startSec = getMeasureStartSeconds(activeTiming, measure)
    const endSec = getMeasureStartSeconds(activeTiming, measure + 1)
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) return 1
    return Math.max(
      1,
      Math.round(secondsToTick(endSec) - secondsToTick(startSec)),
    )
  }
  const activateMeasureForTick = (tick: number) => {
    const measure = measureAtTick(tick)
    activeSegmentMeasureRef.current = measure
    setActiveSegmentMeasure(measure)
  }
  /**
   * Per-measure snap. With no explicit measure, the target tick's own segment
   * applies. Drag operations pass the anchor segment so a whole note group
   * keeps one stable increment while crossing measures.
   */
  const snapToGridTick = (tick: number, measure?: number) => {
    const d = data.current
    const t = clamp(tick, 0, d.contentTicks)
    if (d.bars.length === 0) return Math.round(t)
    let bar = measure !== undefined ? barForMeasure(measure) : barAtTick(t)
    if (!bar) bar = barAtTick(t)
    if (!bar || !(bar.snapStepSec > 0)) return Math.round(t)
    const snapped = snapTickToMeasureLattice(
      t,
      bar.startSec,
      bar.snapStepSec,
      tempoMap,
      timebase,
    )
    return Math.round(clamp(snapped, 0, d.contentTicks))
  }
  /**
   * Editing position is intentionally independent from playback. Operations
   * that need a destination use this marker; playback is only consulted when
   * no marker exists yet, and that initialization is immediately visible.
   */
  const ensureEditPosition = (noSnap = false) => {
    const existing = editSelRef.current
    if (existing) return existing.a
    const raw = Math.round(
      clamp(estimatePosition(), 0, data.current.contentTicks),
    )
    const measure = measureAtTick(raw)
    const tick = noSnap ? raw : snapToGridTick(raw, measure)
    editSelRef.current = { a: tick, b: tick }
    return tick
  }
  useEffect(() => {
    if (!localZone || editSelRef.current) return
    const tick = ensureEditPosition()
    activateMeasureForTick(tick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localZone])
  const applyActiveTiming = (next: ProjectTiming) => {
    activeTimingRef.current = next
    setTabs((ts) =>
      ts.map((t) =>
        t.id === activeTabRef.current ? { ...t, timing: next } : t,
      ),
    )
  }

  const changeRatePercent = (percent: number) => {
    const next = clamp(Math.round(percent), 10, 200) / 100
    playerStore.playbackRate = next
    setRate(next)
  }

  const cycleLoopAt = (rawTick: number) => {
    // 停止状态下：关闭循环，且不允许启动
    if (transportStopped) {
      setLoopOn(false)
      return
    }
    const tick = snapToGridTick(rawTick)
    activateMeasureForTick(tick)
    if (loopOn) {
      // 已生效时再次点击：关闭效果并清掉旗子
      setLoopOn(false)
      setLoopBegin(null)
      setLoopEnd(null)
      return
    }
    if (loopBegin != null && loopEnd != null) {
      if (loopBegin === loopEnd) {
        setLoopBegin(null)
        setLoopEnd(null)
        setLoopOn(false)
      } else {
        setLoopOn(true)
        const startTick = Math.min(loopBegin, loopEnd)
        player.setPosition(startTick)
        clockRef.current = { tick: startTick, at: performance.now(), speed: 0 }
        lastPosRef.current = startTick
      }
      return
    }
    if (loopBegin == null) {
      setLoopBegin(tick)
      setLoopEnd(null)
      return
    }
    if (tick === loopBegin) {
      // 两次插旗位置一致 = 关闭效果
      setLoopBegin(null)
      setLoopEnd(null)
      setLoopOn(false)
      return
    }
    const startTick = Math.min(loopBegin, tick)
    const endTick = Math.max(loopBegin, tick)
    setLoopBegin(startTick)
    setLoopEnd(endTick)
    setLoopOn(true)
    // 第二面旗子落下的瞬间强制回到第一面旗子，避免播放头已经越过循环终点
    player.setPosition(startTick)
    clockRef.current = { tick: startTick, at: performance.now(), speed: 0 }
    lastPosRef.current = startTick
  }

  useEffect(() => {
    try {
      if (loopBegin == null || loopEnd == null) {
        player.setLoop(null)
      } else {
        const b = Math.min(loopBegin, loopEnd)
        const e = Math.max(loopBegin, loopEnd)
        player.setLoop({ begin: b, end: e, enabled: loopOn })
      }
    } catch (err) {
      console.warn("loop:", err)
    }
  }, [loopBegin, loopEnd, loopOn, player])

  useEffect(() => {
    if (isPlaying) setTransportStopped(false)
  }, [isPlaying])

  // 停止状态下循环效果必须关闭
  useEffect(() => {
    if (transportStopped && loopOn) setLoopOn(false)
  }, [transportStopped, loopOn])

  useEffect(() => {
    if (!tempoOpen) return
    const onDown = (e: PointerEvent) => {
      if (!tempoPanelRef.current?.contains(e.target as Node)) setTempoOpen(false)
    }
    window.addEventListener("pointerdown", onDown, true)
    return () => window.removeEventListener("pointerdown", onDown, true)
  }, [tempoOpen])

  useEffect(() => {
    applyMidiVolume(midiVol * masterVol)
  }, [midiVol, masterVol, audioVol, applyMidiVolume])

  // 修复：音频已加载但没有工程（热更新后或旧版本遗留）→ 自动建工程并挂上
  useEffect(() => {
    if (!audioUrl || !audioName) return
    if (tabs.some((t) => t.audioName === audioName)) return
    if (tabs.length === 0) {
      const projectName = audioName.replace(/\.[^.]+$/, "")
      const song = emptySong()
      song.name = projectName
      const id = `${Date.now()}`
      setTabs((t) => [
        ...t,
        {
          id,
          name: projectName,
          song,
          audio: audioFileRef.current,
          audioName,
          timing: timingForProject(song, [], DEFAULT_TIMING_GRID_DIV),
        },
      ])
      setActiveTab(id)
      setSong(song)
      if (audioFileRef.current) void saveMaterial(projectName, "audio", audioName, audioFileRef.current)
    } else {
      setTabs((ts) =>
        ts.map((t, i) => (i === 0 && !t.audio ? { ...t, audio: audioFileRef.current, audioName } : t)),
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioUrl, audioName, tabs.length])

  useEffect(() => {
    const ids = trackZones.map((z) => z.id)
    const idSet = new Set(ids)
    setGroups((gs) => {
      if (gs == null) return ids.map((id) => [id])
      const next = gs
        .map((group) => group.filter((id) => idSet.has(id)))
        .filter((group) => group.length > 0)
      const present = new Set(next.flat())
      const missing = ids.filter((id) => !present.has(id))
      if (missing.length > 0) next.push(...missing.map((id) => [id]))
      const same =
        next.length === gs.length &&
        next.every(
          (group, i) =>
            group.length === gs[i]?.length &&
            group.every((id, j) => id === gs[i]?.[j]),
        )
      return same ? gs : next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackZones])

  const zones: Zone[] = useMemo(() => {
    const map = new Map(trackZones.map((z) => [z.id, z]))
    const gs = groups ?? trackZones.map((z) => [z.id])
    return gs.map((ids) => {
      const members = ids.map((id) => map.get(id)).filter(Boolean) as Zone[]
      const notes: Note[] = members
        .flatMap((m) => m.notes.map((n) => ({ ...n, color: m.color })))
        .sort((a, b) => a.tick - b.tick)
      return {
        id: ids.join("+"),
        name: members.map((m) => m.name).join(" + ") || "区",
        color: members[0]?.color ?? "#8a93a6",
        notes,
        program: members[0]?.program ?? 0,
      }
    })
  }, [trackZones, groups])

  const totalTicks = useMemo(() => {
    let end = 0
    for (const z of zones) for (const n of z.notes) end = Math.max(end, n.tick + n.duration)
    // 音频区也要算进总长度，否则只有音频的工程只能播 4 个小节
    const curTab = tabs.find((t) => t.id === activeTab)
    const audioZones = curTab?.audioZones ?? []
    for (const z of audioZones) {
      if (audioZoneLength(z) > 0) end = Math.max(end, audioZoneEndTick(z))
    }
    for (const clips of Object.values(curTab?.midiClips ?? {})) {
      for (const c of clips) end = Math.max(end, c.startTick + c.lengthTick)
    }
    end = Math.max(end, originalSongEnd)
    // 兼容旧的「原音」监听音频
    if (audioDuration > 0) {
      end = Math.max(end, secondsToTick(audioDuration + audioOffset))
    }
    return Math.max(end, timebase * 16)
  }, [zones, timebase, audioDuration, audioOffset, secondsToTick, tabs, activeTab, audioZoneEndTick, originalSongEnd])

  // 音频可能比 MIDI 长：把播放器终点设为真实总长度
  useEffect(() => {
    playerStore.setEndTick(totalTicks)
  }, [totalTicks, playerStore])


  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  const activeTiming = useMemo(() => {
    const tab = tabs.find((t) => t.id === activeTab)
    return tab?.timing && tab.timing.timebase === tab.song?.timebase
      ? tab.timing
      : timingForProject(tab?.song, tab?.audioZones, DEFAULT_TIMING_GRID_DIV)
  }, [tabs, activeTab, timebase])
  const activeTimingRef = useRef(activeTiming)
  activeTimingRef.current = activeTiming
  const workspaceTicks = useMemo(() => {
    const contentSec = secondsAtTick(totalTicks)
    const measure = measureIndexAtSeconds(activeTiming, contentSec)
    const measureSec = getMeasureDurationSeconds(activeTiming, measure)
    const marginSec = Number.isFinite(measureSec) ? Math.max(0, measureSec * 4) : 0
    const marginTicks = Math.max(
      0,
      Math.round(secondsToTick(contentSec + marginSec) - totalTicks),
    )
    return totalTicks + marginTicks
  }, [totalTicks, activeTiming, secondsAtTick, secondsToTick])
  useEffect(() => {
    const tick = clamp(Math.round(estimatePosition()), 0, totalTicks)
    const measure = measureAtTick(tick)
    activeSegmentMeasureRef.current = measure
    setActiveSegmentMeasure(measure)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab])

  /**
   * The ruler is driven by the independent grid, then projected into content
   * ticks only for drawing and existing tick-based navigation. Grid positions
   * are not rounded to MIDI ticks here.
   */
  const bars: Bar[] = useMemo(() => {
    const out: Bar[] = []
    const barEndTicks = localZone ? totalTicks : workspaceTicks
    for (let measure = 0; measure < 1_000_000; measure += 1) {
      const startSec = getMeasureStartSeconds(activeTiming, measure)
      const durationSec = getMeasureDurationSeconds(activeTiming, measure)
      const snapInfo = getSegmentSnapStep(activeTiming, measure)
      const startTick = contentTickAtSeconds(
        tempoMap,
        timebase,
        startSec,
      )
      if (!Number.isFinite(startTick)) break
      if (startTick > barEndTicks + 1e-6) break
      const snapStepSec = rationalToNumber(snapInfo.step) * durationSec
      const snapStepCount =
        snapStepSec > 0 && durationSec > 0 ? durationSec / snapStepSec : 0
      const snapTicks: number[] = []
      if (
        snapStepSec > 0 &&
        snapInfo.step.numerator > 0 &&
        snapInfo.step.denominator > 0
      ) {
        // Step count inside (0, 1) of the measure. The exact rational count
        // avoids a floating-point ratio deciding whether the last line exists.
        const interiorCount = Math.min(
          4096,
          Math.floor(
            (snapInfo.step.denominator - 1) / snapInfo.step.numerator,
          ),
        )
        for (let index = 1; index <= interiorCount; index += 1) {
          const stepOffsetSec = index * snapStepSec
          if (stepOffsetSec >= durationSec - 1e-9) break
          const snapTick = contentTickAtSeconds(
            tempoMap,
            timebase,
            startSec + stepOffsetSec,
          )
          if (snapTick <= barEndTicks + 1e-6) snapTicks.push(snapTick)
        }
      }
      out.push({
        tick: startTick,
        label: measure + 1,
        measure,
        startSec,
        durationSec,
        snapStepSec,
        snapTicks,
        snapStepCount,
      })
      if (startTick >= barEndTicks - 1e-6) break
    }
    if (out.length === 0) {
      out.push({
        tick: 0,
        label: 1,
        measure: 0,
        startSec: 0,
        durationSec: 0,
        snapStepSec: 0,
        snapTicks: [],
        snapStepCount: 0,
      })
    }
    return out
  }, [activeTiming, tempoMap, timebase, totalTicks, workspaceTicks, localZone])
  const gridDrawPlan = useMemo(() => {
    const visible = Math.max(viewBars * 4 * timebase, timebase)
    const pxPerTickNow =
      size.w > 0 ? (size.w - PAD_L - PAD_R) / visible : 0
    let minMeasurePx = Number.POSITIVE_INFINITY
    for (let index = 1; index < bars.length; index += 1) {
      const span = (bars[index].tick - bars[index - 1].tick) * pxPerTickNow
      if (span > 0.001) minMeasurePx = Math.min(minMeasurePx, span)
    }
    if (!Number.isFinite(minMeasurePx) || minMeasurePx <= 0) {
      return {
        lineStride: 1,
        labelStride: 1,
        minMeasurePx,
        boundaryDragEnabled: true,
      }
    }
    // Never drop structural measure boundaries: users rely on every barline
    // even at low zoom. Only labels are thinned to avoid overlapping text.
    const lineStride = 1
    const labelStride = Math.max(1, Math.ceil(44 / minMeasurePx))
    return {
      lineStride,
      labelStride,
      minMeasurePx,
      // Keep direct boundary dragging available at practical overview zooms.
      // Only truly sub-pixel measures stop exposing grab targets.
      boundaryDragEnabled: minMeasurePx >= 4,
    }
  }, [bars, size.w, timebase, viewBars])

  const rows: Row[] = useMemo(() => {
    const laneH = 0
    const curTab = tabs.find((t) => t.id === activeTab)
    const azs = curTab?.audioZones ?? []
    const clipMap = curTab?.midiClips ?? {}
    const azH = 64
    const audioTrackMap = new Map<string, AudioZoneEntry[]>()
    for (const z of azs) {
      const trackId = audioZoneTrackId(z)
      const list = audioTrackMap.get(trackId)
      if (list) list.push(z)
      else audioTrackMap.set(trackId, [z])
    }
    const azRows: Row[] = [...audioTrackMap.entries()].map(([trackId, clips], i) => {
      const z = clips[0]
      const top = RULER_H + 8 + laneH + i * (azH + GAP)
      return {
        id: trackId,
        name: audioZoneTrackName(z),
        color: "#6FB3E0",
        notes: [],
        program: 0,
        top,
        height: azH,
        cy: top + azH / 2,
        amp: 0,
        lo: 0,
        hi: 0,
        audioPeaks: z.peaks,
        audioDuration: z.duration,
        audioStartTick: audioZoneStart(z),
        audioOffsetSec: audioZoneOffset(z),
        audioLengthSec: audioZoneLength(z),
        audioPlaybackRate: audioZoneSpeed(z),
        ...(z.segments ? { audioSegments: z.segments } : {}),
        audioClips: clips,
        noteMaxDuration: 0,
      }
    })
    const azTotal = azRows.length * (azH + GAP)
    const availH = Math.max(size.h - RULER_H - 12 - laneH - azTotal, 120)
    // 固定厚度：按"6 个区刚好铺满"计算，区数变化时厚度不变
    const FIXED_ZONES = 6
    const h = Math.max(72, (availH - GAP * (FIXED_ZONES - 1)) / FIXED_ZONES)
    const midiRows: Row[] = zones.map((zone, i) => {
      const pitches = zone.notes.map((n) => n.noteNumber)
      const lo = pitches.length > 0 ? Math.min(...pitches) : 60
      const hi = pitches.length > 0 ? Math.max(...pitches) : 60
      const top = RULER_H + 8 + laneH + azTotal + i * (h + GAP)
      const clips: RowClip[] = zone.id.split("+").flatMap((tid) =>
        (clipMap[tid] ?? []).map((c) => ({
          id: c.id,
          startTick: c.startTick,
          endTick: c.startTick + c.lengthTick,
          trackId: tid,
        })),
      )
      let noteMaxDuration = 0
      for (const note of zone.notes) {
        if (note.duration > noteMaxDuration) noteMaxDuration = note.duration
      }
      return {
        ...zone,
        top,
        height: h,
        cy: top + h / 2,
        amp: Math.min(26, h / 2 - 15),
        lo,
        hi,
        clips,
        noteMaxDuration,
      }
    })
    return [...azRows, ...midiRows].map((row) => ({
      ...row,
      top: RULER_H + (row.top - RULER_H) * viewScaleY,
      height: row.height * viewScaleY,
      cy: RULER_H + (row.cy - RULER_H) * viewScaleY,
      amp: row.amp * viewScaleY,
    }))
  }, [zones, size.h, showWave, audioUrl, tabs, activeTab, viewScaleY])

  // ---------------------------------------------------------------- 混音器
  const mixerTab = tabs.find((t) => t.id === activeTab)
  const mixerState = mixerTab?.mixer ?? {}
  const mixerAnySolo =
    trackZones.some((z) => mixerState.tracks?.[z.id]?.solo) ||
    (mixerTab?.audioZones ?? []).some((z) => mixerState.zones?.[z.id]?.solo)
  const audioMixInfo: Record<string, { gain: number; audible: boolean }> = {}
  for (const z of mixerTab?.audioZones ?? []) {
    const st = mixerState.zones?.[z.id] ?? {}
    const mix = {
      gain: st.gain ?? 1,
      audible: !st.mute && (!mixerAnySolo || !!st.solo),
    }
    audioMixInfo[z.id] = mix
    for (const part of audioClipSegments(z)) {
      audioMixInfo[part.id] = mix
    }
  }

  const engineZones: AudioZonePlaybackSpec[] = []
  for (const z of mixerTab?.audioZones ?? []) {
    for (const part of audioClipSegments(z)) {
      engineZones.push({
        id: part.id,
        blob: part.blob,
        startTick: audioZoneStart(part),
        endTick: audioZoneEndTick(part),
        offsetSec: audioZoneOffset(part),
        lengthSec: audioZoneLength(part),
        speed: audioZoneSpeed(part),
        sourceDurationSec: part.duration,
        sourceName: part.name,
      })
    }
  }
  // The old single-audio channel predates audio zones. Schedule it on the
  // same Web Audio timeline instead of keeping a second HTMLAudioElement clock.
  if (mixerTab?.audio != null && audioDuration > 0) {
    const legacyStartTick = Math.max(0, secondsToTick(audioOffset))
    const legacyOffsetSec = Math.max(
      0,
      secondsAtTick(legacyStartTick) - audioOffset,
    )
    const legacyLengthSec = Math.max(0, audioDuration - legacyOffsetSec)
    if (legacyLengthSec > 0) {
      engineZones.push({
        id: "__legacy_audio__",
        blob: mixerTab.audio,
        startTick: legacyStartTick,
        endTick: Math.max(
          legacyStartTick,
          secondsToTick(audioOffset + audioDuration),
        ),
        offsetSec: legacyOffsetSec,
        lengthSec: legacyLengthSec,
        sourceDurationSec: audioDuration,
        ...(mixerTab.audioName
          ? { sourceName: mixerTab.audioName }
          : {}),
      })
    }
  }
  audioZoneEngineDataRef.current = {
    zones: engineZones,
    mix: audioMixInfo,
    volumes: { audioVol, masterVol },
    secondsAtTick,
  }
  const audioMixSig = (mixerTab?.audioZones ?? [])
    .map((z) => `${z.id}:${audioMixInfo[z.id]?.gain ?? 1}:${audioMixInfo[z.id]?.audible ? 1 : 0}`)
    .join("|")

  useEffect(() => {
    const engine = new AudioZoneEngine({
      context: audioContext,
      getZones: () => audioZoneEngineDataRef.current.zones,
      getMix: () => audioZoneEngineDataRef.current.mix,
      getVolumes: () => audioZoneEngineDataRef.current.volumes,
      getSecondsAtTick: (tick) =>
        audioZoneEngineDataRef.current.secondsAtTick(tick),
      onDecodeError: (zoneId, error) => {
        console.warn("audio zone decode failed:", zoneId, error)
      },
      onInitialDuration: (zoneId, initialDuration) => {
        if (!(initialDuration > 0)) return
        setTabs((ts) =>
          ts.map((tab) => {
            if (tab.id !== activeTabRef.current) return tab
            const zones = tab.audioZones
            if (!zones || zones.length === 0) return tab
            let changed = false
            const next = zones.map((zone) => {
              if (zone.id !== zoneId) return zone
              const oldDuration = zone.duration
              // Browsers can inflate a VBR MP3's duration after playback
              // starts. The metadata duration is the one this app originally
              // used; clamp back to it when a full-source zone was inflated.
              if (!(oldDuration > initialDuration + 0.1)) return zone
              if (
                zone.segments !== undefined ||
                zone.parts !== undefined ||
                audioZoneOffset(zone) > 0.001 ||
                audioZoneSpeed(zone) !== 1 ||
                Math.abs(audioZoneLength(zone) - oldDuration) > 0.1
              ) {
                return zone
              }
              changed = true
              return {
                ...zone,
                duration: initialDuration,
                lengthSec: initialDuration,
              }
            })
            return changed ? { ...tab, audioZones: next } : tab
          }),
        )
      },
    })
    audioZoneEngineRef.current = engine
    const unsubscribe = playerStore.setTimelineListener(engine)
    if (playerStore.isPlaying) {
      engine.onPlay(playerStore.position)
    }
    return () => {
      unsubscribe()
      engine.dispose()
      if (audioZoneEngineRef.current === engine) {
        audioZoneEngineRef.current = null
      }
    }
  }, [audioContext, playerStore])

  useEffect(() => {
    const engine = audioZoneEngineRef.current
    engine?.syncZones()
    if (engine && !playerStore.isPlaying) {
      engine.prepareStreams(playerStore.position)
    }
  }, [
    mixerTab?.audioZones,
    mixerTab?.audio,
    audioDuration,
    audioOffset,
    audioZoneEndTick,
    secondsAtTick,
  ])

  useEffect(() => {
    audioZoneEngineRef.current?.refreshMix()
  }, [audioMixSig, audioVol, masterVol])

  const midiAudible: Record<string, boolean> = {}
  for (const z of trackZones) {
    const st = mixerState.tracks?.[z.id] ?? {}
    midiAudible[z.id] = !st.mute && (!mixerAnySolo || !!st.solo)
  }
  const midiAudibleSig = trackZones.map((z) => `${z.id}:${midiAudible[z.id] ? 1 : 0}`).join("|")
  const mixerTracks = trackZones.map((z) => ({
    id: z.id,
    name: z.name,
    program: z.program,
    state: mixerState.tracks?.[z.id] ?? {},
  }))
  const mixerZones = (mixerTab?.audioZones ?? []).map((z) => ({
    id: z.id,
    name: z.name,
    state: mixerState.zones?.[z.id] ?? {},
  }))
  const prevMidiMuteRef = useRef<Record<string, boolean>>({})
  useEffect(() => {
    const mutes: Record<string, boolean> = {}
    for (const z of trackZones) mutes[z.id] = !midiAudible[z.id]
    synthGroup.trackMute = { mutes: { ...mutes } as any, solos: {} }
    if (isPlaying) {
      for (const z of trackZones) {
        const nowMuted = !!mutes[z.id]
        const wasMuted = !!prevMidiMuteRef.current[z.id]
        if (nowMuted && !wasMuted) {
          const track = ((songStore.song.tracks ?? []) as any[]).find((t) => String(t.id) === z.id)
          const ch = track?.channel
          if (typeof ch === "number") player.allSoundsOffChannel(ch)
        }
      }
    }
    prevMidiMuteRef.current = mutes
  }, [trackZones, midiAudibleSig, isPlaying, synthGroup, player, songStore])

  // 轨道多选只在同类型（音频区 / MIDI 行）之间进行
  useEffect(() => {
    setSelectedTracks((prev) => {
      const ids = new Set(rows.map((r) => r.id))
      const next = prev.filter((id) => ids.has(id))
      return next.length === prev.length ? prev : next
    })
  }, [rows])

  const selectTrackRow = (row: Row, additive: boolean) => {
    const isAudio = !!row.audioPeaks
    setSelectedTracks((prev) => {
      if (!additive) return [row.id]
      const selectedRows = prev.map((id) => rows.find((r) => r.id === id)).filter(Boolean) as Row[]
      if (selectedRows.length > 0 && selectedRows.some((r) => !!r.audioPeaks !== isAudio)) return [row.id]
      if (prev.includes(row.id)) return prev.filter((id) => id !== row.id)
      return [...prev, row.id]
    })
  }

  const moveAudioRows = (ids: string[], dir: -1 | 1) => {
    if (ids.length > 0) clearTimelineHistory()
    setTabs((ts) =>
      ts.map((t) => {
        if (t.id !== activeTab) return t
        const zs = t.audioZones ?? []
        const order = reorderSelectedIds(zs.map((z) => z.id), new Set(ids), dir)
        if (order.every((id, i) => id === zs[i]?.id)) return t
        const map = new Map(zs.map((z) => [z.id, z]))
        return { ...t, audioZones: order.map((id) => map.get(id)!).filter(Boolean) }
      }),
    )
  }

  const moveMidiRows = (ids: string[], dir: -1 | 1) => {
    setGroups((gs) => {
      const base = (gs ?? trackZones.map((z) => [z.id])).filter((g) => g.length > 0)
      const order = reorderSelectedIds(base.map((g) => g.join("+")), new Set(ids), dir)
      if (order.every((id, i) => id === base[i]?.join("+"))) return gs
      const map = new Map(base.map((g) => [g.join("+"), g]))
      return order.map((id) => map.get(id)!)
    })
  }

  const mergeSelectedTracks = () => {
    setOpenMenu(null)
    const pickedRows = rows.filter((r) => selectedTracks.includes(r.id))
    if (pickedRows.length < 2) return
    const allAudio = pickedRows.every((r) => !!r.audioPeaks)
    const allMidi = pickedRows.every((r) => !r.audioPeaks)
    if (!allAudio && !allMidi) return

    if (allMidi) {
      const base = (groups ?? trackZones.map((z) => [z.id])).filter((g) => g.length > 0)
      const pickedIds = new Set(pickedRows.map((r) => r.id))
      const merged = base.filter((g) => pickedIds.has(g.join("+"))).flatMap((g) => g)
      if (merged.length === 0) return
      if (merged.length > 9) {
        setBusy("一个合并组最多支持 9 条轨道")
        window.setTimeout(() => setBusy(""), 3000)
        return
      }
      const firstIndex = base.findIndex((g) => pickedIds.has(g.join("+")))
      const kept = base.filter((g) => !pickedIds.has(g.join("+")))
      kept.splice(Math.min(Math.max(firstIndex, 0), kept.length), 0, merged)
      const before = captureTimelineSnapshot(false, { includeLocalZone: true })
      setGroups(kept)
      if (localZoneRef.current && pickedIds.has(localZoneRef.current)) {
        setLocalZone(merged.join("+"))
      }
      setSelectedTracks([merged.join("+")])
      if (before) pushTimelineHistory("合并轨道", before)
      return
    }

    const tab = tabs.find((t) => t.id === activeTab)
    const zones = tab?.audioZones ?? []
    const picked = pickedRows
      .map((r) => zones.find((z) => z.id === r.id))
      .filter(Boolean) as AudioZoneEntry[]
    if (picked.length < 2) return
    if (
      picked.some(
        (z) =>
          audioZoneStart(z) !== 0 ||
          audioZoneOffset(z) !== 0 ||
          Math.abs(audioZoneLength(z) - z.duration) > 0.001,
      )
    ) {
      setBusy("对齐或裁剪过的音频区暂不支持合并")
      window.setTimeout(() => setBusy(""), 3000)
      return
    }
    setBusy("混合音频轨道…")
    void mixAudioBlobs(picked.map((z) => z.blob))
      .then(({ blob, peaks, duration }) => {
        clearTimelineHistory()
        const newId = newAudioZoneId()
        const pickedIds = new Set(picked.map((z) => z.id))
        const merged: AudioZoneEntry = {
          id: newId,
          name: picked.map((z) => z.name).join(" + "),
          blob,
          peaks,
          duration,
          startTick: 0,
          offsetSec: 0,
          lengthSec: duration,
          parts: picked.flatMap((z) => flattenAudioZone(z)),
        }
        setTabs((ts) =>
          ts.map((t) => {
            if (t.id !== activeTab) return t
            const zs = t.audioZones ?? []
            const firstIndex = zs.findIndex((z) => pickedIds.has(z.id))
            const kept = zs.filter((z) => !pickedIds.has(z.id))
            kept.splice(Math.min(firstIndex < 0 ? 0 : firstIndex, kept.length), 0, merged)
            return { ...t, audioZones: kept }
          }),
        )
        setSelectedTracks([newId])
        setBusy("")
      })
      .catch((err) => {
        console.warn("merge audio tracks:", err)
        setBusy("合并失败")
        window.setTimeout(() => setBusy(""), 3000)
      })
  }

  const splitSelectedTracks = () => {
    setOpenMenu(null)
    const pickedRows = rows.filter((r) => selectedTracks.includes(r.id))
    if (pickedRows.length === 0) return
    const audioIds = new Set(pickedRows.filter((r) => !!r.audioPeaks).map((r) => r.id))
    const midiIds = new Set(pickedRows.filter((r) => !r.audioPeaks).map((r) => r.id))

    if (audioIds.size > 0) {
      const tab = tabs.find((t) => t.id === activeTab)
      const assetFiles = flattenFiles(tab?.assets ?? [])
      void (async () => {
        let counter = 0
        const nextId = () => `az-${Date.now()}-${counter++}`
        const out: AudioZoneEntry[] = []
        for (const z of tab?.audioZones ?? []) {
          if (!audioIds.has(z.id)) {
            out.push(z)
            continue
          }
          if (z.parts && z.parts.length > 0) {
            out.push(...z.parts.flatMap(flattenAudioZone))
            continue
          }
          // 旧版本合并的音频区没有 parts：按名字从素材里找回原始音频
          const names = z.name.split(" + ").map((s) => s.trim()).filter(Boolean)
          if (names.length < 2) {
            out.push(z)
            continue
          }
          const parts: AudioZoneEntry[] = []
          let ok = true
          for (const partName of names) {
            const file = assetFiles.find(
              (f) => f.name === partName || f.name.replace(/\.[^.]+$/, "") === partName,
            )
            if (!file) {
              ok = false
              break
            }
            const { peaks, duration } = await decodeAudioPeaks(file.blob)
            parts.push({ id: nextId(), name: file.name, blob: file.blob, peaks, duration, startTick: 0, offsetSec: 0, lengthSec: duration })
          }
          if (ok) out.push(...parts)
          else out.push(z)
        }
        clearTimelineHistory()
        setTabs((ts) =>
          ts.map((t) => {
            if (t.id !== activeTab) return t
            return { ...t, audioZones: out }
          }),
        )
      })().catch((err) => {
        console.warn("split audio tracks:", err)
        setBusy("拆分失败")
        window.setTimeout(() => setBusy(""), 3000)
      })
    }

    if (midiIds.size > 0) {
      const base = (groups ?? trackZones.map((z) => [z.id])).filter((g) => g.length > 0)
      const out: string[][] = []
      for (const g of base) {
        if (midiIds.has(g.join("+"))) for (const id of g) out.push([id])
        else out.push(g)
      }
      if (JSON.stringify(out) !== JSON.stringify(base)) {
        const before = captureTimelineSnapshot(false, { includeLocalZone: true })
        setGroups(out)
        if (localZoneRef.current && midiIds.has(localZoneRef.current)) {
          setLocalZone(null)
        }
        if (before) pushTimelineHistory("拆分轨道", before)
      }
    }
    setSelectedTracks([])
  }

  const renameTrackRow = (rowId: string) => {
    const row = rows.find((r) => r.id === rowId)
    if (!row) return
    const name = window.prompt("重命名轨道", row.name)
    if (!name || !name.trim()) return
    const nextName = name.trim()
    if (row.audioPeaks) {
      clearTimelineHistory()
      setTabs((ts) =>
        ts.map((t) =>
          t.id === activeTab
            ? { ...t, audioZones: (t.audioZones ?? []).map((z) => (z.id === rowId ? { ...z, name: nextName } : z)) }
            : t,
        ),
      )
      return
    }
    const cur = songStore.song as any
    rowId.split("+").forEach((id) => {
      const tr = cur.tracks.find((x: any) => String(x.id) === id)
      if (tr) tr.setName(nextName)
    })
    const snapshot = songToSnapshot(cur)
    setTabs((ts) => ts.map((t) => (t.id === activeTab ? { ...t, midi: snapshot } : t)))
  }

  const exportAudioTrackRow = (rowId: string) => {
    const row = rows.find((item) => item.id === rowId)
    if (!row?.audioPeaks) return
    const sources: Array<{ blob: Blob; name: string }> = []
    const seen = new Set<Blob>()
    for (const clip of row.audioClips ?? []) {
      for (const source of audioClipSegments(clip)) {
        if (seen.has(source.blob)) continue
        seen.add(source.blob)
        sources.push({
          blob: source.blob,
          name: source.name || `${row.name || "音频"}.mp3`,
        })
      }
    }
    if (sources.length === 0) return
    const useTrackPrefix = sources.length > 1
    sources.forEach((source, index) => {
      const url = URL.createObjectURL(source.blob)
      const link = document.createElement("a")
      link.href = url
      link.download = useTrackPrefix
        ? `${row.name || "轨道"} - ${index + 1} - ${source.name}`
        : source.name
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 30000)
    })
    setBusy(
      sources.length === 1
        ? "已导出轨道音频源文件"
        : `已导出 ${sources.length} 个轨道音频源文件`,
    )
    window.setTimeout(() => setBusy(""), 3000)
  }

  useEffect(() => {
    if (leftMode !== "tracks" || selectedTracks.length === 0) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return
      if (!leftPanelFocusedRef.current) return
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      e.preventDefault()
      const dir = e.key === "ArrowUp" ? -1 : 1
      const pickedRows = rows.filter((r) => selectedTracks.includes(r.id))
      moveAudioRows(pickedRows.filter((r) => !!r.audioPeaks).map((r) => r.id), dir)
      moveMidiRows(pickedRows.filter((r) => !r.audioPeaks).map((r) => r.id), dir)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localZone, leftMode, selectedTracks, rows, activeTab, tabs, groups, trackZones])

  const activeZone = useMemo(() => {
    if (!localZone) return null
    const found = zones.find((z) => z.id === localZone)
    if (found) return found
    if (localZone.includes("+")) return null
    // 这条轨可能仍属于合并组：此时 zones 里只有组 zone，但 trackZones 始终保留真实单轨。
    const singleTrackZone = trackZones.find((z) => z.id === localZone)
    if (singleTrackZone) return singleTrackZone
    // 兜底：真实轨道暂时没有进入 trackZones 时仍能停留在分部视图。
    const track = ((songStore.song.tracks ?? []) as any[]).find(
      (t) => !t.isConductorTrack && String(t.id) === localZone,
    )
    if (!track) return null
    const events = (track.getEvents?.() ?? []) as any[]
    const prog = events.find((e) => e.subtype === "programChange")
      return {
        id: localZone,
        name: cleanName(track.name, 0, prog?.value ?? 0),
        color: trackColorToHex(track.color) ?? PALETTE[0],
        notes: [],
        program: prog?.value ?? 0,
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zones, trackZones, localZone, tracks, midiRev])

  const activeNoteMaxDuration = useMemo(() => {
    let max = 0
    for (const note of activeZone?.notes ?? []) {
      if (note.duration > max) max = note.duration
    }
    return max
  }, [activeZone])

  const activeGroupMemberIds =
    activeZone?.id.includes("+") ? activeZone.id.split("+") : []
  const resolvedActiveGroupMemberId = activeGroupMemberIds.includes(
    activeGroupMemberId ?? "",
  )
    ? activeGroupMemberId
    : activeGroupMemberIds[0] ?? null
  const localMemberGroup =
    localZone && !localZone.includes("+")
      ? ((groups ?? []).find(
          (group) => group.length > 1 && group.includes(localZone),
        ) ?? null)
      : null
  const localMemberGroupId = localMemberGroup
    ? localMemberGroup.join("+")
    : null

  const activeNoteById = useMemo(() => {
    const map = new Map<number, Note>()
    for (const note of activeZone?.notes ?? []) {
      if (note.id != null) map.set(note.id, note)
    }
    return map
  }, [activeZone])

  const activeAudioZone = useMemo(
    () =>
      localZone
        ? (tabs.find((t) => t.id === activeTab)?.audioZones ?? []).find((z) => z.id === localZone) ?? null
        : null,
    [tabs, activeTab, localZone],
  )

  const activePedalIntervals = useMemo(() => {
    if (!activeZone || localZone?.includes("+")) return []
    const track = ((songStore.song.tracks ?? []) as any[]).find(
      (t) => String(t.id) === activeZone.id,
    )
    if (!track) return []
    const events = ((track.getEvents?.() ?? []) as any[])
      .filter(
        (e) =>
          e.type === "channel" &&
          e.subtype === "controller" &&
          e.controllerType === 64 &&
          typeof e.value === "number",
      )
      .map((e) => ({ id: e.id, tick: e.tick, value: e.value }))
    return extractPedalIntervals(events)
  }, [activeZone, tracks, midiRev, localZone])
  pedalIntervalsRef.current = activePedalIntervals
  useEffect(() => {
    pedalDragCleanupRef.current?.()
    pedalDragCleanupRef.current = null
    velocityDragCleanupRef.current?.()
    velocityDragCleanupRef.current = null
    document.body.style.cursor = ""
    pedalDragRef.current = null
    pedalMarqueeRef.current = null
    velocityDragRef.current = null
    pedalPreviewRef.current = null
    pedalHoverRef.current = null
    selectedPedalIdsRef.current = new Set()
    setSelectedPedalIds(new Set())
  }, [localZone, activeTab])
  useEffect(() => {
    if (showPedalLane) return
    pedalDragCleanupRef.current?.()
    pedalDragCleanupRef.current = null
    pedalDragRef.current = null
    pedalMarqueeRef.current = null
    pedalPreviewRef.current = null
    pedalHoverRef.current = null
    document.body.style.cursor = ""
  }, [showPedalLane])
  useEffect(() => {
    if (showVelocityLane) return
    velocityDragCleanupRef.current?.()
    velocityDragCleanupRef.current = null
    velocityDragRef.current = null
  }, [showVelocityLane])
  useEffect(
    () => () => {
      pedalDragCleanupRef.current?.()
      pedalDragCleanupRef.current = null
      velocityDragCleanupRef.current?.()
      velocityDragCleanupRef.current = null
      document.body.style.cursor = ""
    },
    [],
  )

  const localLayout: LocalLayout | null = useMemo(
    () =>
      localLayoutFor(
        activeZone,
        size.h,
        viewScaleY,
        localPitchExpanded,
      ),
    [activeZone, size.h, viewScaleY, localPitchExpanded],
  )
  // Default framing is the old note-range fold with no scroll offset. Once the
  // user expands the vertical range by panning/zooming, center the note fold in
  // that larger content (a gesture-driven expansion skips this reset).
  useEffect(() => {
    if (!localZone || !localLayout) return
    if (suppressLocalAutoFrameRef.current) return
    if (skipLocalReframeRef.current) {
      skipLocalReframeRef.current = false
      return
    }
    const next = localPitchExpanded ? localDefaultScrollY(localLayout) : 0
    scrollYRef.current = next
    setScrollY(next)
    // Vertical zoom/pan is intentionally not a reset trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    localZone,
    activeZone?.id,
    size.h,
    localPitchExpanded,
  ])

  useEffect(() => {
    if (!localZone || !activeZone) return
    const min = localMinViewScaleY(
      activeZone,
      size.h,
    )
    if (viewScaleYRef.current < min) {
      viewScaleYRef.current = min
      setViewScaleY(min)
    }
  }, [localZone, activeZone, size.h, viewScaleY])

  const hoveredClipKey = hoveredClip ? selectedClipKey(hoveredClip) : null
  const data = useRef({
    bars,
    rows,
    activeZone,
    activeNoteMaxDuration,
    activeNoteById,
    activeAudioZone,
    localLayout,
    totalTicks: localZone ? totalTicks : workspaceTicks,
    contentTicks: totalTicks,
    timebase,
    size,
    viewBars,
    peaks,
    audioDuration,
    secondsAtTick,
    showAudioLane: false,
    showWave: true,
    localPitchExpanded: false,
    selectedMeasures: new Set<number>(),
    selectedClipKeys: new Set<string>(),
    hoveredClipKey: null as string | null,
    audioZones: [] as AudioZoneEntry[],
    audioMix: {} as Record<string, { gain: number; audible: boolean }>,
    gridDrawPlan,
  })
  data.current = {
    bars,
    rows,
    activeZone,
    activeNoteMaxDuration,
    activeNoteById,
    activeAudioZone,
    localLayout,
    totalTicks: localZone ? totalTicks : workspaceTicks,
    contentTicks: totalTicks,
    timebase,
    size,
    viewBars,
    peaks,
    audioDuration,
    secondsAtTick,
    showAudioLane: false,
    showWave,
    localPitchExpanded,
    selectedMeasures,
    selectedClipKeys: new Set(selectedClips.map(selectedClipKey)),
    hoveredClipKey,
    audioZones: tabs.find((t) => t.id === activeTab)?.audioZones ?? [],
    audioMix: audioMixInfo,
    gridDrawPlan,
  }

  const pxPerTick = useCallback(() => {
    const d = data.current
    const visible = Math.max(d.viewBars * 4 * d.timebase, d.timebase)
    return (d.size.w - PAD_L - PAD_R) / visible
  }, [])
  // 延音踏板是工作区下方的独立小窗口：只有自己的画布和 RAF，不参与本地音符布局，
  // 因此开关它不会改变工作区的缩放、滚动、行高或音符位置。
  useEffect(() => {
    if (!showPedalLane || !activeZone || !localLayout) return
    const canvas = pedalCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    let raf = 0
    const draw = () => {
      const d = data.current
      const rect = canvas.getBoundingClientRect()
      const width = Math.max(1, rect.width)
      const height = Math.max(1, rect.height)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const pixelW = Math.max(1, Math.round(width * dpr))
      const pixelH = Math.max(1, Math.round(height * dpr))
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW
        canvas.height = pixelH
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)
      const ppt = pxPerTick()
      const scrollPx = Math.round(scrollRef.current * ppt)
      const xOf = (tick: number) => PAD_L + tick * ppt - scrollPx
      const barY = 6
      const barH = Math.max(10, height - 12)
      const dragPreview = pedalPreviewRef.current
      const selectedIds = selectedPedalIdsRef.current
      const hovered = pedalHoverRef.current
      for (const interval of pedalIntervalsRef.current) {
        const isPreview =
          dragPreview !== null &&
          dragPreview.interval.startEventId === interval.startEventId
        const startTick = isPreview
          ? dragPreview.startTick
          : interval.startTick
        const endTick = isPreview ? dragPreview.endTick : interval.endTick
        const x1 = xOf(startTick)
        const x2 = endTick === null ? xOf(d.totalTicks) : xOf(endTick)
        if (x2 < -20 || x1 > width + 20) continue
        const selected = selectedIds.has(interval.startEventId)
        const hover = hovered?.interval.startEventId === interval.startEventId
        const left = Math.min(x1, x2)
        const barWidth = Math.max(2, x2 - x1)
        ctx.save()
        ctx.fillStyle = selected
          ? "rgba(242,208,138,0.38)"
          : hover
            ? "rgba(130,180,240,0.32)"
            : "rgba(130,180,240,0.2)"
        roundRect(ctx, left, barY, barWidth, barH, 5)
        ctx.fill()
        if (selected) {
          ctx.shadowColor = "rgba(242,208,138,0.8)"
          ctx.shadowBlur = 8
        }
        ctx.strokeStyle = selected
          ? "rgba(255,244,214,0.98)"
          : "rgba(160,205,255,0.7)"
        ctx.lineWidth = selected ? 2 : 1.2
        roundRect(ctx, left, barY, barWidth, barH, 5)
        ctx.stroke()
        ctx.restore()
        if (selected || hover) {
          const handleW = selected ? 5 : 4
          const handleH = selected ? barH + 4 : barH
          ctx.fillStyle = selected
            ? "rgba(255,255,255,0.98)"
            : "rgba(225,240,255,0.85)"
          roundRect(
            ctx,
            x1 - handleW / 2,
            barY + (barH - handleH) / 2,
            handleW,
            handleH,
            2,
          )
          ctx.fill()
          roundRect(
            ctx,
            x2 - handleW / 2,
            barY + (barH - handleH) / 2,
            handleW,
            handleH,
            2,
          )
          ctx.fill()
        }
        if (interval.endTick === null && !isPreview) {
          ctx.save()
          ctx.setLineDash([4, 3])
          ctx.strokeStyle = "rgba(160,205,255,0.8)"
          ctx.lineWidth = 1.2
          ctx.beginPath()
          ctx.moveTo(x2, barY + 2)
          ctx.lineTo(x2, barY + barH - 2)
          ctx.stroke()
          ctx.restore()
        }
      }
      const marquee = pedalMarqueeRef.current
      if (marquee && marquee.dragged) {
        const mx = Math.min(marquee.startX, marquee.x)
        const mw = Math.abs(marquee.x - marquee.startX)
        ctx.save()
        ctx.setLineDash([5, 4])
        ctx.fillStyle = "rgba(168,200,255,0.12)"
        ctx.strokeStyle = "rgba(190,216,255,0.9)"
        ctx.lineWidth = 1.2
        ctx.fillRect(mx, 2, mw, height - 4)
        ctx.strokeRect(mx + 0.5, 2.5, mw, height - 5)
        ctx.restore()
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [showPedalLane, activeZone, localLayout, pxPerTick])
  // 力度栏同样是不参与工作区布局的底部独立小窗口；它只画自己的 canvas。
  useEffect(() => {
    if (!showVelocityLane || !activeZone || !localLayout) return
    const canvas = velocityCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    let raf = 0
    const draw = () => {
      const d = data.current
      const rect = canvas.getBoundingClientRect()
      const width = Math.max(1, rect.width)
      const height = Math.max(1, rect.height)
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const pixelW = Math.max(1, Math.round(width * dpr))
      const pixelH = Math.max(1, Math.round(height * dpr))
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW
        canvas.height = pixelH
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)
      if (!d.activeZone) {
        raf = requestAnimationFrame(draw)
        return
      }
      const ppt = pxPerTick()
      const scrollPx = Math.round(scrollRef.current * ppt)
      const xOf = (tick: number) => PAD_L + tick * ppt - scrollPx
      const usable = Math.max(1, height - 12)
      const drag = velocityDragRef.current
      for (const note of d.activeZone.notes) {
        if (note.id == null) continue
        const x = xOf(note.tick)
        if (x < -10 || x > width + 10) continue
        const velocity =
          drag && drag.noteId === note.id
            ? drag.velocity
            : (note.velocity ?? 100)
        const barH = Math.max(1, Math.round((velocity / 127) * usable))
        ctx.fillStyle = midiSelRef.current.has(note.id)
          ? "rgba(255,255,255,0.92)"
          : "rgba(150,190,240,0.75)"
        ctx.fillRect(Math.round(x) - 2, height - 6 - barH, 5, barH)
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [showVelocityLane, activeZone, localLayout, pxPerTick])

  const visibleTicks = useCallback(() => Math.max(data.current.viewBars * 4 * data.current.timebase, data.current.timebase), [])

  // ---------------------------------------------------------------- tiles → DOM
  const tiles = useRef<Map<number, HTMLCanvasElement>>(new Map())
  const layerKey = useRef("")
  const gridBarsRef = useRef<Bar[] | null>(null)

  const renderTile = useCallback(
    (index: number) => {
      const d = data.current
      const ppt = pxPerTick()
      // 高度要覆盖全部轨道：区数 > 6 时内容高于视口，靠纵向平移查看
      const lastRow = d.rows[d.rows.length - 1]
      const localExtent =
        d.activeZone && d.localLayout
          ? d.localLayout.yTop +
            d.localLayout.rowH * (d.localLayout.hi - d.localLayout.lo + 1) +
            12
          : 0
      const contentH = Math.max(
        d.size.h,
        lastRow ? lastRow.top + lastRow.height + 14 : d.size.h,
        localExtent,
      )
      // 轨道很多时限制像素密度，避免贴图占用过多显存
      const dpr = Math.min(window.devicePixelRatio || 1, contentH > 1600 ? 1 : 2)
      const canvas = document.createElement("canvas")
      canvas.setAttribute("data-grid-tile", String(index))
      canvas.width = TILE_W * dpr
      canvas.height = contentH * dpr
      canvas.style.position = "absolute"
      canvas.style.left = `${index * TILE_W}px`
      canvas.style.top = "0"
      canvas.style.width = `${TILE_W}px`
      canvas.style.height = `${contentH}px`
      const ctx = canvas.getContext("2d")
      if (!ctx) return canvas
      ctx.scale(dpr, dpr)
      const x0 = index * TILE_W
      const toX = (t: number) => PAD_L + t * ppt - x0
      ctx.textBaseline = "middle"

      // The timeline is still drawn in content ticks, but every fine line
      // below is the active snap lattice projected to ticks. Measure lines
      // remain a separate white structural layer: no independent beat/local
      // subdivision grid is kept alive behind the snap grid.
      const tileStartTick = (x0 - PAD_L) / ppt
      const tileEndTick = (x0 + TILE_W - PAD_L) / ppt
      const barOverlaps = (b: Bar, nextTick: number) =>
        nextTick >= tileStartTick && b.tick <= tileEndTick
      const firstBar = Math.max(0, lowerBoundTick(d.bars, tileStartTick) - 1)

      ctx.setLineDash([])
      if (d.localLayout !== null || d.activeAudioZone !== null) {
        ctx.strokeStyle = "rgba(112,166,255,0.54)"
        ctx.lineWidth = 1
        ctx.beginPath()
        for (let i = firstBar; i < d.bars.length; i += 1) {
          const b = d.bars[i]
          if (b.tick > tileEndTick) break
          const nextTick =
            i + 1 < d.bars.length ? d.bars[i + 1].tick : d.totalTicks
          if (!barOverlaps(b, nextTick)) continue
          if (b.snapTicks.length === 0) continue
          // Hide a measure's snap layer only when its first snap interval is
          // sub-3px; the rendered lines still come from that measure's exact
          // snap lattice. This is a density guard, not a separate grid.
          const firstSnapSpacingPx = (b.snapTicks[0] - b.tick) * ppt
          if (!(firstSnapSpacingPx >= 3)) continue
          for (const tick of b.snapTicks) {
            const x = toX(tick)
            if (x < -2 || x > TILE_W + 2) continue
            ctx.moveTo(x, RULER_H)
            ctx.lineTo(x, contentH)
          }
        }
        ctx.stroke()
      }

      const { lineStride } = d.gridDrawPlan
      ctx.strokeStyle = "rgba(238,245,255,0.68)"
      ctx.lineWidth = 1.4
      ctx.beginPath()
      for (let i = firstBar; i < d.bars.length; i += 1) {
        const b = d.bars[i]
        if (b.tick > tileEndTick) break
        if (lineStride > 1 && b.measure % lineStride !== 0) continue
        const x = toX(b.tick)
        if (x < -60 || x > TILE_W + 20) continue
        ctx.moveTo(Math.round(x) + 0.5, RULER_H - 9)
        ctx.lineTo(Math.round(x) + 0.5, contentH - 6)
      }
      ctx.stroke()

      if (d.activeAudioZone) {
        const z = d.activeAudioZone
        const areaTop = RULER_H + 10
        const areaH = Math.max(80, d.size.h - areaTop - 16)
        const mid = areaTop + areaH / 2
        const amp = areaH / 2 - 8
        ctx.fillStyle = "rgba(12,16,24,0.92)"
        roundRect(ctx, -20, areaTop, TILE_W + 40, areaH, 12)
        ctx.fill()
        if (d.showWave && z.peaks.length > 0) {
          ctx.fillStyle = "rgba(190,220,245,0.85)"
          const clipStart = audioZoneStart(z)
          const clipOffset = audioZoneOffset(z)
          const clipLen = audioZoneLength(z) * audioZoneSpeed(z)
          const clipStartSec = secondsAtTick(clipStart)
          for (let px = 0; px < TILE_W; px += 1) {
            const t = (px + x0 - PAD_L) / ppt
            if (t < clipStart) continue
            const sec = secondsAtTick(t) - clipStartSec + clipOffset
            if (sec < clipOffset || sec >= clipOffset + clipLen) continue
            const idx = Math.min(z.peaks.length - 1, Math.floor((sec / Math.max(z.duration, 0.001)) * z.peaks.length))
            const v = z.peaks[idx] ?? 0
            const hgt = Math.max(2, v * amp)
            ctx.fillRect(px, mid - hgt, 1, hgt * 2)
          }
        }
        return canvas
      }

      const zone = d.activeZone
      if (zone && d.localLayout) {
        const L = d.localLayout
        const h = L.noteH
        for (const blackKey of [true, false]) {
          ctx.strokeStyle = blackKey ? "rgba(255,255,255,0.035)" : "rgba(255,255,255,0.06)"
          ctx.lineWidth = 1
          ctx.beginPath()
          for (let p = L.lo; p <= L.hi; p += 1) {
            const black = [1, 3, 6, 8, 10].includes(p % 12)
            if (black !== blackKey) continue
            const y = L.yTop + (L.hi - p) * L.rowH
            ctx.moveTo(PAD_L, y + L.rowH - 0.5)
            ctx.lineTo(TILE_W, y + L.rowH - 0.5)
          }
          ctx.stroke()
        }
        const firstNote = lowerBoundTick(
          zone.notes,
          tileStartTick - d.activeNoteMaxDuration - (ppt > 0 ? 10 / ppt : 0) - 1,
        )
        for (let i = firstNote; i < zone.notes.length; i += 1) {
          const n = zone.notes[i]
          if (n.tick > tileEndTick) break
          const x = toX(n.tick)
          const w = Math.max(n.duration * ppt - 2, 10)
          if (x + w < 0 || x > TILE_W) continue
          const y = L.yTop + (L.hi - n.noteNumber) * L.rowH - h / 2
          const nc = n.color ?? zone.color
          ctx.fillStyle = hexA(nc, 0.2)
          roundRect(ctx, x, y, w, h, 3)
          ctx.fill()
          ctx.strokeStyle = hexA(nc, 0.7)
          ctx.lineWidth = 1
          roundRect(ctx, x, y, w, h, 3)
          ctx.stroke()
        }
        return canvas
      }

      if (d.showAudioLane) {
        const laneTop = RULER_H + 4
        ctx.fillStyle = "rgba(12,16,24,0.92)"
        ctx.fillRect(-20, laneTop, TILE_W + 40, AUDIO_LANE_H - 6)
        const mid = laneTop + (AUDIO_LANE_H - 6) / 2
        const amp = (AUDIO_LANE_H - 6) / 2 - 3
        ctx.fillStyle = "rgba(255,255,255,0.82)"
        if (d.peaks && d.audioDuration > 0) {
          for (let px = 0; px < TILE_W; px += 1) {
            const t = (px + x0 - PAD_L) / ppt
            const sec = secondsAtTick(t) - audioOffsetRef.current
            if (sec < 0 || sec >= d.audioDuration) continue
            const idx = Math.min(d.peaks.length - 1, Math.floor((sec / d.audioDuration) * d.peaks.length))
            const v = d.peaks[idx] ?? 0
            const hgt = Math.max(2, v * amp)
            ctx.fillRect(px, mid - hgt, 1, hgt * 2)
          }
        } else {
          ctx.fillStyle = "rgba(255,255,255,0.5)"
          ctx.font = "600 11px 'Roboto Mono', monospace"
          ctx.fillText("波形解码中…", PAD_L + 8, mid)
        }
      }

      for (const row of d.rows) {
        const grad = ctx.createLinearGradient(0, row.top, 0, row.top + row.height)
        grad.addColorStop(0, hexA(row.color, 0.07))
        grad.addColorStop(0.5, hexA(row.color, 0.03))
        grad.addColorStop(1, hexA(row.color, 0.06))
        ctx.fillStyle = grad
        roundRect(ctx, -20, row.top, TILE_W + 40, row.height, 10)
        ctx.fill()
        ctx.strokeStyle = hexA(row.color, 0.1)
        ctx.lineWidth = 1
        ctx.stroke()

        if (row.audioPeaks) {
          ctx.fillStyle = "rgba(12,16,24,0.9)"
          roundRect(ctx, -20, row.top, TILE_W + 40, row.height, 10)
          ctx.fill()
          const amp = row.height / 2 - 6
          const mid = row.top + row.height / 2
          for (const clip of row.audioClips ?? []) {
            const clipStart = audioZoneStart(clip)
            const timelineLen = audioZoneLength(clip)
            const clipStartSec = secondsAtTick(clipStart)
            const clipEnd = secondsToTick(clipStartSec + timelineLen)
            const clipX = toX(clipStart)
            const clipW = Math.max(2, (clipEnd - clipStart) * ppt)
            if (clipX + clipW < -40 || clipX > TILE_W + 40) continue
            const selected = d.selectedClipKeys.has(audioClipKey(clip.id))
            const hovered = d.hoveredClipKey === audioClipKey(clip.id)
            ctx.fillStyle = selected
              ? "rgba(190,220,245,0.14)"
              : hovered
                ? "rgba(190,220,245,0.09)"
                : "rgba(190,220,245,0.04)"
            roundRect(ctx, clipX, row.top + 3, clipW, row.height - 6, 8)
            ctx.fill()
            if (d.showWave) for (const seg of audioClipSegments(clip)) {
              if (seg.peaks.length === 0) continue
              const segStart = audioZoneStart(seg)
              const segLength = audioZoneLength(seg)
              const segEnd = secondsToTick(
                secondsAtTick(segStart) + segLength,
              )
              const segX0 = Math.max(0, Math.floor(toX(segStart)))
              const segX1 = Math.min(
                TILE_W,
                Math.ceil(toX(segEnd)) + 1,
              )
              if (segX1 <= segX0) continue
              const segStartSec = secondsAtTick(segStart)
              const segOffset = audioZoneOffset(seg)
              const segSpeed = audioZoneSpeed(seg)
              const segDuration = seg.duration || 1
              ctx.fillStyle = "rgba(190,220,245,0.8)"
              for (let px = segX0; px < segX1; px += 1) {
                const t = (px + x0 - PAD_L) / ppt
                if (t < segStart || t >= segEnd) continue
                const sec =
                  segOffset +
                  (secondsAtTick(t) - segStartSec) * segSpeed
                const idx = Math.min(
                  seg.peaks.length - 1,
                  Math.floor((sec / segDuration) * seg.peaks.length),
                )
                const v = seg.peaks[idx] ?? 0
                const hgt = Math.max(2, v * amp)
                ctx.fillRect(px, mid - hgt, 1, hgt * 2)
              }
            }
            // 选中/悬停边框画在波形上方，边缘更醒目
            ctx.save()
            if (selected) {
              ctx.shadowColor = "rgba(150,200,255,0.85)"
              ctx.shadowBlur = 8
            }
            ctx.strokeStyle = selected
              ? "rgba(244,250,255,0.98)"
              : hovered
                ? "rgba(215,234,255,0.62)"
                : "rgba(190,220,245,0.16)"
            ctx.lineWidth = selected ? 2 : 1
            roundRect(ctx, clipX, row.top + 3, clipW, row.height - 6, 8)
            ctx.stroke()
            ctx.restore()
            if (selected || hovered) {
              const handleW = selected ? 5 : 4
              const handleH = selected ? 26 : 20
              ctx.fillStyle = selected
                ? "rgba(255,255,255,0.98)"
                : "rgba(235,244,255,0.9)"
              roundRect(
                ctx,
                clipX - handleW / 2,
                mid - handleH / 2,
                handleW,
                handleH,
                2,
              )
              ctx.fill()
              roundRect(
                ctx,
                clipX + clipW - handleW / 2,
                mid - handleH / 2,
                handleW,
                handleH,
                2,
              )
              ctx.fill()
            }
          }
          continue
        }

        if (row.clips && row.clips.length > 0) {
          for (const c of row.clips) {
            const cx = toX(c.startTick)
            const cw = Math.max(2, (c.endTick - c.startTick) * ppt)
            if (cx + cw < -40 || cx > TILE_W + 40) continue
            const selected = d.selectedClipKeys.has(
              midiClipKey(c.trackId, c.id),
            )
            const hovered =
              d.hoveredClipKey === midiClipKey(c.trackId, c.id)
            ctx.fillStyle = selected
              ? hexA(row.color, 0.18)
              : hovered
                ? hexA(row.color, 0.12)
                : hexA(row.color, 0.06)
            roundRect(ctx, cx, row.top + 3, cw, row.height - 6, 8)
            ctx.fill()
            ctx.save()
            if (selected) {
              ctx.shadowColor = hexA(row.color, 0.9)
              ctx.shadowBlur = 8
            }
            ctx.strokeStyle = selected
              ? "rgba(244,250,255,0.98)"
              : hexA(row.color, hovered ? 0.65 : 0.25)
            ctx.lineWidth = selected ? 2 : 1
            roundRect(ctx, cx, row.top + 3, cw, row.height - 6, 8)
            ctx.stroke()
            ctx.restore()
            if (selected || hovered) {
              const midY = row.top + row.height / 2
              const handleW = selected ? 5 : 4
              const handleH = selected ? 26 : 20
              ctx.fillStyle = selected
                ? "rgba(255,255,255,0.98)"
                : "rgba(235,244,255,0.9)"
              roundRect(
                ctx,
                cx - handleW / 2,
                midY - handleH / 2,
                handleW,
                handleH,
                2,
              )
              ctx.fill()
              roundRect(
                ctx,
                cx + cw - handleW / 2,
                midY - handleH / 2,
                handleW,
                handleH,
                2,
              )
              ctx.fill()
            }
          }
        }

        const yOf = (p: number) =>
          row.hi === row.lo ? row.cy : row.cy - row.amp * (((p - row.lo) / (row.hi - row.lo)) * 2 - 1)
        const noteH = Math.max(16, Math.min(26, row.height - 26))
        const firstTileNote = lowerBoundTick(
          row.notes,
          tileStartTick - row.noteMaxDuration - (ppt > 0 ? 40 / ppt : 0) - 1,
        )

        ctx.strokeStyle = hexA(row.color, 0.22)
        ctx.lineWidth = 1
        let prev: { x: number; y: number } | null = null
        for (let i = firstTileNote; i < row.notes.length; i += 1) {
          const n = row.notes[i]
          if (n.tick > tileEndTick) break
          const x = toX(n.tick)
          const w = Math.max(n.duration * ppt, 24)
          if (x + w < -40 || x > TILE_W + 40) continue
          const y = yOf(n.noteNumber)
          if (prev) {
            const mx = (prev.x + x) / 2
            const my = (prev.y + y) / 2
            ctx.beginPath()
            ctx.moveTo(prev.x, prev.y)
            ctx.lineTo(mx, my)
            ctx.lineTo(x, y)
            ctx.stroke()
          }
          prev = { x: x + w - 3, y }
        }

        for (let i = firstTileNote; i < row.notes.length; i += 1) {
          const n = row.notes[i]
          if (n.tick > tileEndTick) break
          const x = toX(n.tick)
          const w = Math.max(n.duration * ppt - 2, 24)
          if (x + w < -40 || x > TILE_W + 40) continue
          const y = yOf(n.noteNumber) - noteH / 2
          const nc = n.color ?? row.color
          ctx.fillStyle = hexA(nc, 0.18)
          roundRect(ctx, x, y, w, noteH, 8)
          ctx.fill()
          ctx.strokeStyle = hexA(nc, 0.62)
          ctx.lineWidth = 1.2
          roundRect(ctx, x, y, w, noteH, 8)
          ctx.stroke()
        }
      }
      return canvas
    },
    [pxPerTick],
  )

  const syncTiles = useCallback(
    (scrollPx: number) => {
      const layer = layerRef.current
      const d = data.current
      if (!layer) return
      const worldWidth = d.totalTicks * pxPerTick() + PAD_L + PAD_R
      const first = Math.floor(Math.max(0, scrollPx - PAD_L) / TILE_W) - 1
      const last = Math.floor((scrollPx + d.size.w) / TILE_W) + 1
      const total = Math.ceil(worldWidth / TILE_W)
      for (let i = Math.max(0, first); i <= Math.min(total - 1, last); i += 1) {
        if (!tiles.current.has(i)) {
          const tile = renderTile(i)
          tiles.current.set(i, tile)
          layer.appendChild(tile)
        }
      }
      for (const [i, el] of tiles.current) {
        if (i < first - 1 || i > last + 1) {
          el.remove()
          tiles.current.delete(i)
        }
      }
    },
    [pxPerTick, renderTile],
  )

  // 缩放/窗口/视图变化：全部重建
  const rowOrderSig = rows.map((r) => r.id).join(",")
  const curEditTab = tabs.find((t) => t.id === activeTab)
  const zoneGeomSig = (curEditTab?.audioZones ?? [])
    .map((z) => `${z.id}:${audioZoneStart(z)}:${audioZoneOffset(z)}:${audioZoneLength(z)}`)
    .join(",")
  const clipGeomSig = Object.entries(curEditTab?.midiClips ?? {})
    .map(([trackId, clips]) =>
      `${trackId}:${clips.map((c) => `${c.id}:${c.startTick}:${c.lengthTick}`).join("-")}`,
    )
    .join("|")
  const selectedClipSig = selectedClips.map(selectedClipKey).sort().join(",")
      const rebuildKey = `${viewBars}|${size.w}|${size.h}|${localZone ?? "all"}|${rows.length}|${rowOrderSig}|${midiRev}|${showNames}|${peaks ? peaks.length : 0}|${audioDuration}|${audioUrl ? 1 : 0}|${showWave}|${viewScaleY}|${localPitchExpanded}|${zoneGeomSig}|${clipGeomSig}|${selectedClipSig}|${hoveredClipKey ?? ""}`
  useEffect(() => {
    if (layerKey.current === rebuildKey && gridBarsRef.current === bars) return
    layerKey.current = rebuildKey
    gridBarsRef.current = bars
    const layer = layerRef.current
    if (!layer) return
    for (const el of tiles.current.values()) el.remove()
    tiles.current.clear()
    syncTiles(Math.round(scrollRef.current * pxPerTick()))
  }, [bars, rebuildKey, pxPerTick, syncTiles])

  // ---------------------------------------------------------------- frame loop
  useEffect(() => {
    const wrap = wrapRef.current
    const layer = layerRef.current
    const playhead = playheadRef.current
    const hl = hlRef.current
    if (!wrap || !layer || !playhead || !hl || size.w === 0) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    hl.width = size.w * dpr
    hl.height = size.h * dpr
    hl.style.width = `${size.w}px`
    hl.style.height = `${size.h}px`
    const ctx = hl.getContext("2d")
    if (!ctx) return

    let raf = 0
    let lastLayerTransform = ""
    let lastPlayheadX: number | null = null
    const loop = () => {
      const d = data.current
      const ppt = pxPerTick()
      const vis = visibleTicks()
      const total = d.totalTicks
      const contentTotal = d.contentTicks
      const pos = clamp(estimatePosition(), 0, contentTotal)
      const maxScroll = Math.max(0, total - vis)

      if (playingRef.current) {
        if (modeRef.current === "follow") {
          scrollRef.current = clamp(pos - vis * 0.32, 0, maxScroll)
        } else {
          const x = PAD_L + (pos - scrollRef.current) * ppt
          if (x > size.w * 0.9) {
            const next = clamp(scrollRef.current + vis * 0.85, 0, maxScroll)
            if (next !== scrollRef.current) {
              scrollRef.current = next
              setScrollTicks(next)
            }
          } else if (x < PAD_L - 1) {
            const next = clamp(pos - vis * 0.1, 0, maxScroll)
            scrollRef.current = next
            setScrollTicks(next)
          }
        }
      }
      const loopArmed = loopOnRef.current && loopBeginRef.current != null && loopEndRef.current != null
      if (playingRef.current && pos >= contentTotal - 1 && !loopArmed) {
        playerStore.reset()
        pauseFreezeRef.current = null
        setTransportStopped(true)
        setLoopOn(false)
        setLoopBegin(null)
        setLoopEnd(null)
        clockRef.current = { tick: 0, at: performance.now(), speed: 0 }
        lastPosRef.current = 0
        scrollRef.current = 0
        setScrollTicks(0)
      }

      const scroll = clamp(scrollRef.current, 0, maxScroll)
      const scrollPx = Math.round(scroll * ppt)
      syncTiles(scrollPx)
      const layerTransform = `translate3d(${-scrollPx}px, ${-scrollYRef.current}px, 0)`
      if (layerTransform !== lastLayerTransform) {
        layer.style.transform = layerTransform
        lastLayerTransform = layerTransform
      }

      {
        const lb = loopBeginRef.current
        const le = loopEndRef.current
        const shade = loopShadeRef.current
        const fa = flagARef.current
        const fb = flagBRef.current
        if (shade && fa && fb) {
          if (lb != null && le != null && loopOnRef.current) {
            const b = Math.min(lb, le)
            const e = Math.max(lb, le)
            const xb = PAD_L + b * ppt - scrollPx
            const xe = PAD_L + e * ppt - scrollPx
            shade.style.display = "block"
            shade.style.transform = `translate3d(${xb}px, 0, 0)`
            shade.style.width = `${Math.max(0, xe - xb)}px`
            fa.style.display = "block"
            fb.style.display = "block"
            fa.style.transform = `translate3d(${xb}px, 0, 0)`
            fb.style.transform = `translate3d(${xe}px, 0, 0)`
          } else {
            shade.style.display = "none"
            fa.style.display = lb != null ? "block" : "none"
            fb.style.display = le != null ? "block" : "none"
            if (lb != null) fa.style.transform = `translate3d(${PAD_L + lb * ppt - scrollPx}px, 0, 0)`
            if (le != null) fb.style.transform = `translate3d(${PAD_L + le * ppt - scrollPx}px, 0, 0)`
          }
        }
      }

      // 总览工作区的时间选区 / 编辑光标
      {
        const sel = editSelRef.current
        const shade = selShadeRef.current
        const cursor = selCursorRef.current
        if (shade && cursor) {
          if (sel) {
            cursor.style.display = "block"
            cursor.style.transform = `translate3d(${Math.round(PAD_L + sel.a * ppt - scrollPx)}px, 0, 0)`
          } else {
            cursor.style.display = "none"
          }
          if (sel && sel.b - sel.a > 0.5) {
            const xa = PAD_L + sel.a * ppt - scrollPx
            const xb = PAD_L + sel.b * ppt - scrollPx
            shade.style.display = "block"
            shade.style.transform = `translate3d(${xa}px, 0, 0)`
            shade.style.width = `${Math.max(0, xb - xa)}px`
          } else {
            shade.style.display = "none"
          }
        }
      }

      const headX = PAD_L + (pos - scroll) * ppt
      const roundedHeadX = Math.round(headX)
      if (roundedHeadX !== lastPlayheadX) {
        playhead.style.transform = `translate3d(${roundedHeadX}px, 0, 0)`
        lastPlayheadX = roundedHeadX
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, size.w, size.h)
      ctx.textBaseline = "middle"
      const xOf = (t: number) => PAD_L + t * ppt - scrollPx
      const selectedIntervals: Array<{ a: number; b: number }> = []
      for (const measure of d.selectedMeasures) {
        const index = d.bars.findIndex((b) => b.measure === measure)
        if (index < 0) continue
        const bar = d.bars[index]
        const next = d.bars[index + 1]?.tick ?? d.totalTicks
        selectedIntervals.push({ a: bar.tick, b: Math.max(bar.tick, next) })
      }
      if (selectedIntervals.length > 0) {
        const bottom = d.localLayout ? d.localLayout.areaBottom : d.size.h
        ctx.save()
        ctx.fillStyle = "rgba(242,208,138,0.11)"
        for (const interval of selectedIntervals) {
          const x1 = Math.max(PAD_L, xOf(interval.a))
          const x2 = Math.min(d.size.w, xOf(interval.b))
          if (x2 <= x1) continue
          ctx.fillRect(x1, RULER_H, x2 - x1, Math.max(0, bottom - RULER_H))
        }
        ctx.restore()
      }
      ctx.save()
      ctx.translate(0, -scrollYRef.current)
      if (d.activeAudioZone) {
        // 音频区分部视图：贴图里已经画好波形，只保留播放头
      } else if (d.activeZone && d.localLayout) {
        const L = d.localLayout
        const h = L.noteH
        const selSet = midiSelRef.current
        const zone = d.activeZone
        const notes = zone.notes
        const maxDuration = d.activeNoteMaxDuration
        // 固定琴键（不随谱面滚动）
        ctx.fillStyle = "rgba(10,14,22,0.96)"
        ctx.fillRect(0, L.yTop - 6, PAD_L - KEY_W + KEY_W + 6, L.rowH * (L.hi - L.lo + 1) + 12)
        for (let p = L.lo; p <= L.hi; p += 1) {
          const y = L.yTop + (L.hi - p) * L.rowH
          const black = [1, 3, 6, 8, 10].includes(p % 12)
          ctx.fillStyle = black ? "#171d26" : "#d7dbe3"
          ctx.fillRect(PAD_L - KEY_W, y, KEY_W, Math.max(L.rowH - 0.5, 3))
          if (p % 12 === 0) {
            ctx.fillStyle = black ? "#8d97a8" : "#3c4553"
            ctx.font = "9px 'Roboto Mono', monospace"
            ctx.fillText(`C${p / 12 - 1}`, PAD_L - KEY_W + 4, y + L.rowH / 2)
          }
        }
        const activeStart = lowerBoundTick(notes, pos - maxDuration - 1)
        for (let i = activeStart; i < notes.length; i += 1) {
          const n = notes[i]
          if (n.tick > pos) break
          if (n.tick + n.duration <= pos) continue
          const x = xOf(n.tick)
          const w = Math.max(n.duration * ppt - 2, 10)
          const y = L.yTop + (L.hi - n.noteNumber) * L.rowH - h / 2
          const nc = n.color ?? zone.color
          ctx.save()
          ctx.shadowColor = hexA(nc, 0.85)
          ctx.shadowBlur = 12
          ctx.fillStyle = hexA(nc, 0.85)
          roundRect(ctx, x, y, w, h, 3)
          ctx.fill()
          ctx.restore()
          if (showNamesRef.current && w > 30) {
            ctx.font = "700 10px 'Roboto Mono', monospace"
            ctx.fillStyle = "#0a0c11"
            ctx.fillText(pitchName(n.noteNumber), x + 5, y + h / 2)
          }
        }
        const selectedNotes: Note[] = []
        if (zone.id.includes("+")) {
          const mergedSel = mergedNoteSelectionRef.current
          for (const n of notes) {
            if (
              n.id != null &&
              n.trackId &&
              mergedSel.has(noteSelectionKey(n.trackId, n.id))
            ) {
              selectedNotes.push(n)
            }
          }
        } else {
          for (const id of selSet) {
            const n = d.activeNoteById.get(id)
            if (n) selectedNotes.push(n)
          }
        }
        if (selectedNotes.length > 0) {
          for (const n of selectedNotes) {
            const x = xOf(n.tick)
            const w = Math.max(n.duration * ppt - 2, 10)
            const y = L.yTop + (L.hi - n.noteNumber) * L.rowH - h / 2
            ctx.fillStyle = "rgba(255,255,255,0.16)"
            roundRect(ctx, x, y, w, h, 3)
            ctx.fill()
            ctx.strokeStyle = "rgba(255,255,255,0.95)"
            ctx.lineWidth = 1.4
            roundRect(ctx, x, y, w, h, 3)
            ctx.stroke()
          }
        }
        // Static note names are drawn on the DPR-2 overlay rather than inside
        // the grid tile; the tile intentionally drops to DPR 1 for tall
        // content, which made these white labels blur when zoomed in.
        if (showNamesRef.current && L.rowH > 9) {
          ctx.font = "700 10px 'Roboto Mono', monospace"
          ctx.fillStyle = "#FFFFFF"
          const labelStartTick = (scrollPx - PAD_L) / ppt - maxDuration - 2
          const labelEndTick = (scrollPx - PAD_L + d.size.w) / ppt + 2
          const firstLabel = lowerBoundTick(notes, labelStartTick)
          for (let i = firstLabel; i < notes.length; i += 1) {
            const n = notes[i]
            if (n.tick > labelEndTick) break
            if (pos >= n.tick && pos < n.tick + n.duration) continue
            const x = xOf(n.tick)
            const w = Math.max(n.duration * ppt - 2, 10)
            if (x + w < 0 || x > d.size.w || w <= 30) continue
            const y = L.yTop + (L.hi - n.noteNumber) * L.rowH - h / 2
            const visibleY = y - scrollYRef.current
            if (visibleY + h < 0 || visibleY > d.size.h) continue
            ctx.fillText(pitchName(n.noteNumber), x + 5, y + h / 2)
          }
        }
        const ld = midiDragRef.current
        if (ld && (ld.kind === "move" || ld.kind === "resize")) {
          ctx.save()
          ctx.setLineDash([4, 3])
          ctx.strokeStyle = "rgba(255,255,255,0.9)"
          ctx.fillStyle = "rgba(255,255,255,0.08)"
          ctx.lineWidth = 1.2
          for (const id of selSet) {
            const n = d.activeNoteById.get(id)
            if (!n) continue
            const nt = ld.kind === "move" ? n.tick + ld.deltaTick : n.tick
            const nd =
              ld.kind === "resize" || ld.kind === "move"
                ? Math.max(1, n.duration + ld.deltaDur)
                : n.duration
            const np = ld.kind === "move" ? n.noteNumber + ld.deltaNote : n.noteNumber
            const x = xOf(nt)
            const w = Math.max(nd * ppt - 2, 10)
            const y = L.yTop + (L.hi - np) * L.rowH - h / 2
            roundRect(ctx, x, y, w, h, 3)
            ctx.fill()
            ctx.stroke()
          }
          ctx.restore()
        }
      } else {
        const labelEndTick = (scrollPx - PAD_L + size.w) / ppt + 2
        for (const row of d.rows) {
          if (row.notes.length === 0) continue
          const yOf = (p: number) =>
            row.hi === row.lo ? row.cy : row.cy - row.amp * (((p - row.lo) / (row.hi - row.lo)) * 2 - 1)
          const noteH = Math.max(16, Math.min(26, row.height - 26))
          const maxDuration = row.noteMaxDuration
          const activeStart = lowerBoundTick(row.notes, pos - maxDuration - 1)
          for (let i = activeStart; i < row.notes.length; i += 1) {
            const n = row.notes[i]
            if (n.tick > pos) break
            if (n.tick + n.duration <= pos) continue
            const x = xOf(n.tick)
            const w = Math.max(n.duration * ppt, 24)
            const y = yOf(n.noteNumber) - noteH / 2
            const nc = n.color ?? row.color
            ctx.save()
            ctx.shadowColor = hexA(nc, 0.85)
            ctx.shadowBlur = 14
            ctx.fillStyle = hexA(nc, 0.8)
            roundRect(ctx, x, y, w, noteH, 8)
            ctx.fill()
            ctx.restore()
            ctx.strokeStyle = "rgba(255,255,255,0.9)"
            ctx.lineWidth = 1.4
            roundRect(ctx, x, y, w, noteH, 8)
            ctx.stroke()
            if (
              selectedIntervals.some((interval) =>
                noteSoundsInRange(n.tick, n.duration, interval),
              )
            ) {
              ctx.fillStyle = "rgba(255,255,255,0.2)"
              roundRect(ctx, x, y, w, noteH, 8)
              ctx.fill()
              ctx.strokeStyle = "rgba(242,208,138,0.95)"
              ctx.lineWidth = 2
              roundRect(ctx, x, y, w, noteH, 8)
              ctx.stroke()
            }
            if (showNamesRef.current && w > 30) {
              ctx.font = "700 11px 'Roboto Mono', monospace"
              ctx.fillStyle = "#0a0c11"
              ctx.fillText(pitchName(n.noteNumber), x + 8, y + noteH / 2)
            }
          }
          if (!showNamesRef.current) continue
          const labelStartTick =
            (scrollPx - PAD_L) / ppt - maxDuration - 2
          const firstLabel = lowerBoundTick(row.notes, labelStartTick)
          for (let i = firstLabel; i < row.notes.length; i += 1) {
            const n = row.notes[i]
            if (n.tick > labelEndTick) break
            if (pos >= n.tick && pos < n.tick + n.duration) continue
            const x = xOf(n.tick)
            const w = Math.max(n.duration * ppt - 2, 24)
            if (x + w >= 0 && x <= size.w && w > 30) {
              const y = yOf(n.noteNumber) - noteH / 2
              const visibleY = y - scrollYRef.current
              if (visibleY + noteH >= 0 && visibleY <= size.h) {
                ctx.font = "700 11px 'Roboto Mono', monospace"
                ctx.fillStyle = "#FFFFFF"
                ctx.fillText(pitchName(n.noteNumber), x + 8, y + noteH / 2)
              }
            }
          }
        }
      }

      ctx.restore()

      // 分部视图框选虚线框（范围提示）
      if (d.activeZone && d.localLayout) {
        const ld = midiDragRef.current
        if (ld && (ld.kind === "marquee" || ld.kind === "groupMarquee")) {
          const mx = Math.min(ld.startX, ld.x)
          const mw = Math.abs(ld.x - ld.startX)
          const my = Math.max(RULER_H, Math.min(ld.startY, ld.y))
          const bottom = Math.max(RULER_H, Math.max(ld.startY, ld.y))
          const mh = bottom - my
          ctx.save()
          ctx.setLineDash([5, 4])
          ctx.fillStyle = "rgba(168,200,255,0.12)"
          ctx.strokeStyle = "rgba(190,216,255,0.9)"
          ctx.lineWidth = 1.2
          ctx.fillRect(mx, my, mw, mh)
          ctx.strokeRect(mx + 0.5, my + 0.5, mw, mh)
          ctx.restore()
        }
      }

      // Measure numbers live on the fixed overlay so they follow the same
      // horizontal scroll as the playback bar, including follow mode.
      {
        const barStartTick = (scrollPx - PAD_L - 80) / ppt
        const barEndTick = (scrollPx - PAD_L + size.w + 80) / ppt
        const firstBar = lowerBoundTick(d.bars, barStartTick)
        // Keep the measure header opaque so notes and the fine snap grid do
        // not bleed through behind the measure numbers.
        ctx.save()
        ctx.fillStyle = "#080c13"
        ctx.fillRect(0, 0, size.w, RULER_H)
        const { lineStride } = d.gridDrawPlan
        ctx.strokeStyle = "rgba(238,245,255,0.92)"
        ctx.lineWidth = 1.4
        ctx.beginPath()
        for (let bi = firstBar; bi < d.bars.length; bi += 1) {
          const bar = d.bars[bi]
          if (bar.tick > barEndTick) break
          if (lineStride > 1 && bar.measure % lineStride !== 0) continue
          const x = xOf(bar.tick)
          if (x < -20 || x > size.w + 20) continue
          ctx.moveTo(Math.round(x) + 0.5, 0)
          ctx.lineTo(Math.round(x) + 0.5, RULER_H)
        }
        ctx.stroke()
        ctx.restore()
        const stride = Math.max(1, d.gridDrawPlan.labelStride)
        ctx.save()
        ctx.textBaseline = "middle"
        ctx.font = "600 11px 'Roboto Mono', monospace"
        ctx.fillStyle = "rgba(241,247,255,0.96)"
        for (let bi = firstBar; bi < d.bars.length; bi += 1) {
          const bar = d.bars[bi]
          if (bar.tick > barEndTick) break
          if (bar.measure % stride !== 0) continue
          const x = xOf(bar.tick)
          if (x < -60 || x > size.w + 20) continue
          ctx.fillText(String(bar.label), Math.round(x) + 5, 15)
        }
        ctx.restore()
      }

      const visTicks = visibleTicks()
      if (hThumbRef.current && hScrollRef.current) {
        const barW = hScrollRef.current.clientWidth
        const frac = clamp(visTicks / Math.max(total, 1), 0.02, 1)
        const thumbW = Math.max(24, barW * frac)
        hThumbRef.current.style.width = `${thumbW}px`
        const maxScroll = Math.max(1e-6, total - visTicks)
        const ratio = clamp(scroll / maxScroll, 0, 1)
        hThumbRef.current.style.transform = `translate3d(${ratio * (barW - thumbW)}px, 0, 0)`
      }

      // 固定层：纵向滚动条
      const localScroll = d.localLayout
      const localAreaH = localScroll
        ? Math.max(1, localScroll.areaBottom - localScroll.areaTop)
        : 1
      const contentH = localScroll
        ? localScroll.rowH * (localScroll.hi - localScroll.lo + 1)
        : d.rows.length
          ? d.rows[d.rows.length - 1].top +
            d.rows[d.rows.length - 1].height +
            12
          : 0
      const maxY = localScroll
        ? Math.max(0, contentH - localAreaH)
        : Math.max(0, contentH - size.h)
      if (maxY > 0) {
        const trackX = size.w - 10
        ctx.fillStyle = "rgba(255,255,255,0.06)"
        ctx.fillRect(trackX, 0, 6, size.h)
        const thumbH = Math.max(30, (size.h / contentH) * size.h)
        const thumbY = (scrollYRef.current / maxY) * (size.h - thumbH)
        ctx.fillStyle = "rgba(200,214,235,0.35)"
        roundRect(ctx, trackX, thumbY, 6, thumbH, 3)
        ctx.fill()
      }

      const fill = progressFillRef.current
      const dot = progressDotRef.current
      if (fill && dot) {
        const ratio = clamp(pos / Math.max(contentTotal, 1), 0, 1)
        const barWidth = progressRef.current?.clientWidth || 200
        fill.style.transform = `scaleX(${ratio})`
        // 圆球中心与黄色进度条末端使用同一宽度，避免错位
        dot.style.transform = `translate3d(${ratio * barWidth}px, 0, 0)`
      }
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [pxPerTick, size, syncTiles, visibleTicks, playerStore])

  // Trackpads report pinch as a ctrl+wheel gesture and two-finger swipes as
  // horizontal/vertical wheel deltas. Own both natively so the page never
  // zooms or navigates, and keep the pointer's content position anchored.
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const onTrackpadWheel = (event: WheelEvent) => {
      event.preventDefault()
      event.stopPropagation()
      lastTrackpadGestureRef.current = performance.now()
      if (
        midiDragRef.current ||
        editDragRef.current ||
        boundaryDragRef.current ||
        editModeRef.current
      ) {
        return
      }
      const d = data.current
      if (d.localLayout) suppressLocalAutoFrameRef.current = false
      const rect = wrap.getBoundingClientRect()
      const unit =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? d.size.h : 1
      if (event.ctrlKey || event.metaKey) {
        if (event.deltaY === 0) return
        const delta = clamp(event.deltaY * unit, -120, 120)
        const factor = Math.exp(delta * TRACKPAD_PINCH_SENSITIVITY)
        const currentBars = viewBarsRef.current
        const currentScale = viewScaleYRef.current
        const minScaleY =
          d.localLayout && d.activeZone
            ? localMinViewScaleY(
                d.activeZone,
                d.size.h,
              )
            : MIN_VIEW_SCALE_Y
        const currentVisible = Math.max(
          currentBars * 4 * d.timebase,
          d.timebase,
        )
        const lower = Math.max(
          currentBars / MAX_BARS,
          minScaleY / currentScale,
        )
        const upper = Math.min(
          currentBars / MIN_BARS,
          MAX_VIEW_SCALE_Y / currentScale,
        )
        const magnification = clamp(1 / factor, lower, upper)
        if (Math.abs(magnification - 1) < 1e-6) return
        const nextBars = clamp(
          currentBars / magnification,
          MIN_BARS,
          MAX_BARS,
        )
        const nextScale = clamp(
          currentScale * magnification,
          minScaleY,
          MAX_VIEW_SCALE_Y,
        )
        const width = Math.max(1, d.size.w - PAD_L - PAD_R)
        const nextVisible = Math.max(
          nextBars * 4 * d.timebase,
          d.timebase,
        )
        const currentPpt = width / currentVisible
        const nextPpt = width / nextVisible
        const pointerX = clamp(
          event.clientX - rect.left,
          PAD_L,
          Math.max(PAD_L, d.size.w - PAD_R),
        )
        const tickAtPointer =
          scrollRef.current + (pointerX - PAD_L) / currentPpt
        const maxScroll = Math.max(0, d.totalTicks - nextVisible)
        const nextScroll = clamp(
          tickAtPointer - (pointerX - PAD_L) / nextPpt,
          0,
          maxScroll,
        )
        const pointerY = event.clientY - rect.top
        const local = d.localLayout
        let nextScrollY = scrollYRef.current
        let expandLocal = false
        if (local && d.activeZone) {
          const nextLayout = localLayoutFor(
            d.activeZone,
            d.size.h,
            nextScale,
            true,
          )
          if (nextLayout) {
            const pitchAtPointer =
              local.hi -
              (scrollYRef.current + pointerY - local.yTop) / local.rowH
            nextScrollY =
              nextLayout.yTop +
              (nextLayout.hi - pitchAtPointer) * nextLayout.rowH -
              pointerY
            const maxY = Math.max(
              0,
              nextLayout.rowH * (nextLayout.hi - nextLayout.lo + 1) -
                (nextLayout.areaBottom - nextLayout.areaTop),
            )
            nextScrollY = clamp(nextScrollY, 0, maxY)
            expandLocal = !d.localPitchExpanded
          }
        } else {
          const contentH = d.rows.length
            ? d.rows[d.rows.length - 1].top +
              d.rows[d.rows.length - 1].height +
              12
            : 0
          const ratio = nextScale / currentScale
          const anchorContent = scrollYRef.current + pointerY
          nextScrollY =
            RULER_H + (anchorContent - RULER_H) * ratio - pointerY
          const nextContentH = RULER_H + (contentH - RULER_H) * ratio
          nextScrollY = clamp(
            nextScrollY,
            0,
            Math.max(0, nextContentH - d.size.h),
          )
        }
        viewBarsRef.current = nextBars
        viewScaleYRef.current = nextScale
        scrollRef.current = nextScroll
        scrollYRef.current = nextScrollY
        setViewBars(nextBars)
        setViewScaleY(nextScale)
        setScrollTicks(nextScroll)
        setScrollY(nextScrollY)
        if (expandLocal) {
          skipLocalReframeRef.current = true
          localPitchExpandedRef.current = true
          setLocalPitchExpanded(true)
        }
        return
      }
      if (event.deltaX === 0 && event.deltaY === 0) return
      let dx = event.deltaX * unit
      let dy = event.deltaY * unit
      if (event.shiftKey && Math.abs(dx) < Math.abs(dy)) {
        dx = dy
        dy = 0
      }
      const horizontal = clamp(
        (dx * TRACKPAD_PAN_SENSITIVITY) / Math.max(pxPerTick(), 1e-9),
        -d.totalTicks,
        d.totalTicks,
      )
      const maxH = Math.max(0, d.totalTicks - visibleTicks())
      if (horizontal !== 0) {
        const next = clamp(scrollRef.current + horizontal, 0, maxH)
        scrollRef.current = next
        setScrollTicks(next)
      }
      const vertical = dy * TRACKPAD_PAN_SENSITIVITY
      if (vertical !== 0) {
        let maxY = 0
        if (d.localLayout) {
          let layout = d.localLayout
          if (!d.localPitchExpanded && d.activeZone) {
            const expanded = localLayoutFor(
              d.activeZone,
              d.size.h,
              viewScaleYRef.current,
              true,
            )
            if (expanded) {
              layout = expanded
              scrollYRef.current = localDefaultScrollY(expanded)
              skipLocalReframeRef.current = true
              localPitchExpandedRef.current = true
              setLocalPitchExpanded(true)
            }
          }
          maxY = Math.max(
            0,
            layout.rowH * (layout.hi - layout.lo + 1) -
              (layout.areaBottom - layout.areaTop),
          )
        } else {
          const contentH = d.rows.length
            ? d.rows[d.rows.length - 1].top +
              d.rows[d.rows.length - 1].height +
              12
            : 0
          maxY = Math.max(0, contentH - d.size.h)
        }
        const next = clamp(scrollYRef.current + vertical, 0, maxY)
        scrollYRef.current = next
        setScrollY(next)
      }
    }
    wrap.addEventListener("wheel", onTrackpadWheel, { passive: false })
    return () => wrap.removeEventListener("wheel", onTrackpadWheel)
  }, [pxPerTick, visibleTicks])

  // 暂停：视图停在播放头
  const prevPlaying = useRef(isPlaying)
  useEffect(() => {
    const was = prevPlaying.current
    prevPlaying.current = isPlaying
    if (was && !isPlaying) {
      pauseFreezeRef.current = null
      const vis = visibleTicks()
      const maxScroll = Math.max(0, data.current.totalTicks - vis)
      const next = clamp(scrollRef.current, 0, maxScroll)
      scrollRef.current = next
      setScrollTicks(next)
      // Let the streaming element finish its short pause fade before
      // re-aligning it. This keeps the audio exactly at the frozen playhead.
      window.setTimeout(() => {
        if (!playingRef.current) {
          audioZoneEngineRef.current?.prepareStreams(playerStore.position)
        }
      }, 80)
    }
  }, [isPlaying, visibleTicks])

  // ---------------------------------------------------------------- 时钟 / 音色
  // 时间显示：当前位置对应的秒数（保留 1 位小数），跟随播放头的真实位置更新
  useEffect(() => {
    if (!pageActive) return
    const id = window.setInterval(() => {
      const pos = Math.max(0, clockRef.current.tick)
      const clockEl = clockTextRef.current
      const clockText = `${secondsAtTick(pos).toFixed(1)}s`
      if (clockEl && clockEl.textContent !== clockText) {
        clockEl.textContent = clockText
      }
      if (playingRef.current) {
        const measure = measureAtTick(Math.round(pos))
        if (activeSegmentMeasureRef.current !== measure) {
          activeSegmentMeasureRef.current = measure
          setActiveSegmentMeasure(measure)
        }
      }
    }, 100)
    return () => window.clearInterval(id)
  }, [pageActive, secondsAtTick])

  useEffect(() => {
    if (!pageActive) return
    const check = () => {
      if (synth.isLoaded !== synthReady) setSynthReady(synth.isLoaded)
    }
    check()
    const t = window.setInterval(check, 900)
    return () => window.clearInterval(t)
  }, [pageActive, synth, synthReady])

  // ---------------------------------------------------------------- 交互
  const stopAndRewind = useCallback(() => {
    // Player.stop() 只停止调度，不归零；reset() 才会把 tick 设回 0
    player.reset()
    pauseFreezeRef.current = null
    setTransportStopped(true)
    setLoopOn(false)
    setLoopBegin(null)
    setLoopEnd(null)
    clockRef.current = { tick: 0, at: performance.now(), speed: 0 }
    lastPosRef.current = 0
    scrollRef.current = 0
    setScrollTicks(0)
    activeSegmentMeasureRef.current = 0
    setActiveSegmentMeasure(0)
  }, [player])

  // 播放到结尾自然停止后，和“停止”按钮一样回到开头
  const stopAndRewindRef = useRef(stopAndRewind)
  stopAndRewindRef.current = stopAndRewind
  useEffect(() => {
    return playerStore.onIsPlayingChanged.subscribe(() => {
      if (!playerStore.isPlaying && playerStore.stoppedAtEnd) {
        stopAndRewindRef.current()
      }
    })
  }, [playerStore])

  const seekTo = (tick: number) => {
    const t = Math.round(clamp(tick, 0, data.current.contentTicks))
    pauseFreezeRef.current = null
    player.setPosition(t)
    audioZoneEngineRef.current?.prepareStreams(t)
    clockRef.current = { tick: t, at: performance.now(), speed: 0 }
    lastPosRef.current = t
    activateMeasureForTick(t)
  }

  const seekFromProgress = (clientX: number) => {
    const el = progressRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    seekTo(
      ((clientX - rect.left) / Math.max(rect.width, 1)) *
        data.current.contentTicks,
    )
  }

  const hScrollRef = useRef<HTMLDivElement>(null)
  const hThumbRef = useRef<HTMLDivElement>(null)

  const scrollYFromBar = (clientY: number) => {
    const el = wrapRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const ratio = clamp((clientY - rect.top) / Math.max(rect.height, 1), 0, 1)
    const d = data.current
    let maxY = 0
    if (d.localLayout) {
      maxY = Math.max(
        0,
        d.localLayout.rowH * (d.localLayout.hi - d.localLayout.lo + 1) -
          (d.localLayout.areaBottom - d.localLayout.areaTop),
      )
    } else {
      const contentH = d.rows.length
        ? d.rows[d.rows.length - 1].top +
          d.rows[d.rows.length - 1].height +
          12
        : 0
      maxY = Math.max(0, contentH - d.size.h)
    }
    setScrollY(clamp(maxY * ratio, 0, maxY))
  }

  const scrollFromBar = (clientX: number) => {
    const el = hScrollRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const ratio = clamp((clientX - rect.left) / Math.max(rect.width, 1), 0, 1)
    const vis = visibleTicks()
    const maxScroll = Math.max(0, data.current.totalTicks - vis)
    scrollRef.current = clamp(maxScroll * ratio, 0, maxScroll)
    setScrollTicks(scrollRef.current)
  }

  // ------------------------------------------------------------ 总览工作区编辑
  const tickFromClientX = (clientX: number) => {
    const el = wrapRef.current
    if (!el) return 0
    const rect = el.getBoundingClientRect()
    return scrollRef.current + (clientX - rect.left - PAD_L) / pxPerTick()
  }
  const snapEditTick = (tick: number, noSnap: boolean) => {
    const t = clamp(tick, 0, data.current.totalTicks)
    return noSnap ? Math.round(t) : snapToGridTick(t)
  }
  const setEditSel = (sel: { a: number; b: number } | null) => {
    editSelRef.current = sel
      ? { a: Math.min(sel.a, sel.b), b: Math.max(sel.a, sel.b) }
      : null
  }
  const uniqueAudioName = (base: string, used: Set<string>) => {
    const root = base.replace(/( \d+)+$/, "")
    let name = root
    let i = 2
    while (used.has(name)) {
      name = `${root} ${i}`
      i += 1
    }
    used.add(name)
    return name
  }
  const editTargets = () => {
    const trackIds = new Set<string>()
    const zoneIds = new Set<string>()
    const addRow = (row: Row) => {
      if (row.audioPeaks !== undefined) zoneIds.add(row.id)
      else row.id.split("+").forEach((id) => trackIds.add(id))
    }
    if (selectedTracks.length === 0) rows.forEach(addRow)
    else
      selectedTracks.forEach((id) => {
        const row = rows.find((r) => r.id === id)
        if (row) addRow(row)
      })
    return { trackIds: [...trackIds], zoneIds: [...zoneIds] }
  }
  const splitAudioZoneAt = (z: AudioZoneEntry, tick: number, used: Set<string>): AudioZoneEntry[] => {
    const start = audioZoneStart(z)
    const end = audioZoneEndTick(z)
    if (tick <= start + 0.5 || tick >= end - 0.5) return [z]
    const startSec = secondsAtTick(start)
    const cutSec = secondsAtTick(tick) - startSec
    const len = audioZoneLength(z)
    if (cutSec <= 0.000001 || cutSec >= len - 0.000001) return [z]
    const off = audioZoneOffset(z)
    const left: AudioZoneEntry = { ...z, lengthSec: cutSec }
    delete left.parts
    const right: AudioZoneEntry = {
      ...z,
      id: newAudioZoneId(),
      name: uniqueAudioName(z.name, used),
      startTick: tick,
      offsetSec: off + cutSec,
      lengthSec: len - cutSec,
    }
    delete right.parts
    return [left, right]
  }
  const splitAudioZoneAtTicks = (z: AudioZoneEntry, ticks: number[], used: Set<string>): AudioZoneEntry[] =>
    ticks.reduce<AudioZoneEntry[]>((parts, t) => parts.flatMap((p) => splitAudioZoneAt(p, t, used)), [z])
  const applyAudioZonesEdit = (
    targets: { zoneIds: string[] },
    fn: (zones: AudioZoneEntry[], targetSet: Set<string>) => AudioZoneEntry[],
  ) => {
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return false
    const zones = curTab.audioZones ?? []
    if (zones.length === 0) return false
    const targetSet = new Set(targets.zoneIds)
    const next = fn(zones, targetSet)
    if (next === zones) return false
    setTabs((ts) => ts.map((t) => (t.id === activeTabRef.current ? { ...t, audioZones: next } : t)))
    return true
  }
  const applyMidiClipsEdit = (
    targets: { trackIds: string[] },
    fn: (clips: MidiClip[], trackId: string) => MidiClip[],
  ): boolean => {
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab || targets.trackIds.length === 0) return false
    const song = songStore.song
    const trackList = ((song.tracks ?? []) as any[]).filter((t) => !t.isConductorTrack)
    const prepared = ensureMidiClipsInTab({ ...curTab, song })
    const clipsMap: MidiClipMap = { ...(prepared.midiClips ?? {}) }
    const trackById = new Map(trackList.map((t) => [String(t.id), t]))
    let changed = false
    for (const tid of targets.trackIds) {
      const track = trackById.get(tid)
      const clips = clipsMap[tid]
      if (!track || !clips) continue
      const next = fn(clips, tid)
      if (next !== clips) {
        clipsMap[tid] = next
        rebuildTrackNoteEventsFromClips(track, next)
        changed = true
      }
    }
    if (!changed) return false
    const snapshot = songToSnapshot(song)
    setTabs((ts) =>
      ts.map((t) => (t.id === activeTabRef.current ? { ...t, midiClips: clipsMap, midi: snapshot } : t)),
    )
    setMidiRev((v) => v + 1)
    return true
  }
  const captureTimelineSnapshot = (
    includeTiming = false,
    options: { includeSong?: boolean; includeLocalZone?: boolean } = {},
  ): TimelineClipSnapshot | null => {
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return null
    const prepared = ensureMidiClipsInTab({ ...curTab, song: songStore.song })
    const midiClips: MidiClipMap = { ...(prepared.midiClips ?? {}) }
    for (const track of ((songStore.song.tracks ?? []) as any[]).filter(
      (t) => !t.isConductorTrack,
    )) {
      const trackId = String(track.id)
      if (!Object.prototype.hasOwnProperty.call(midiClips, trackId)) {
        midiClips[trackId] = []
      }
    }
    const sel = editSelRef.current
    const timing = prepared.timing ?? activeTimingRef.current
    const cc64: Record<string, PedalEventSnapshot[]> = {}
    const trackColors: Record<string, TrackColor | null> = {}
    for (const track of ((songStore.song.tracks ?? []) as any[]).filter(
      (t) => !t.isConductorTrack,
    )) {
      const trackId = String(track.id)
      cc64[trackId] = ((track.getEvents?.() ?? []) as any[])
        .filter(
          (e) =>
            e.type === "channel" &&
            e.subtype === "controller" &&
            e.controllerType === SUSTAIN_CONTROLLER_TYPE,
        )
        .map((e) => ({ tick: e.tick, value: e.value }))
      const color = (track.color ?? null) as TrackColor | null
      trackColors[trackId] = color
        ? { red: color.red, green: color.green, blue: color.blue, alpha: color.alpha }
        : null
    }
    const serializedSong = options.includeSong
      ? (JSON.parse(JSON.stringify(songStore.song.serialize())) as any)
      : undefined
    return {
      audioZones: curTab.audioZones ?? [],
      midiClips,
      selection: sel ? { a: sel.a, b: sel.b } : null,
      clipSelection: selectedClipsRef.current.map((c) => ({ ...c })),
      timingAnchors: timing.anchors,
      cc64,
      groups: groups ?? null,
      trackColors,
      ...(includeTiming
        ? {
            timing: JSON.parse(JSON.stringify(timing)) as ProjectTiming,
          }
        : {}),
      ...(serializedSong ? { song: serializedSong as unknown } : {}),
      ...(options.includeLocalZone ? { localZone: localZoneRef.current } : {}),
    }
  }
  const pushTimelineHistory = (label: string, before: TimelineClipSnapshot) => {
    timelineUndoRef.current.push({
      label,
      before,
      seq: ++historySeqRef.current,
    })
    if (timelineUndoRef.current.length > 30) {
      timelineUndoRef.current.splice(0, timelineUndoRef.current.length - 30)
    }
    timelineRedoRef.current = []
    localRedoRef.current = []
  }
  const createMergedMemberTrack = (sourceTrackId?: string) => {
    if (isPlaying) return
    const baseGroups = (groups ?? trackZones.map((zone) => [zone.id])).filter(
      (group) => group.length > 0,
    )
    let groupIds: string[]
    let sourceId: string
    if (sourceTrackId) {
      const sourceGroup = baseGroups.find((group) =>
        group.includes(sourceTrackId),
      )
      groupIds = sourceGroup ? [...sourceGroup] : [sourceTrackId]
      sourceId = sourceTrackId
    } else {
      if (!activeZone) return
      groupIds = activeZone.id.includes("+")
        ? activeZone.id.split("+")
        : [activeZone.id]
      sourceId =
        activeGroupMemberId && groupIds.includes(activeGroupMemberId)
          ? activeGroupMemberId
          : groupIds[0]
    }
    const sourceTrack = ((songStore.song.tracks ?? []) as any[]).find(
      (track) => String(track.id) === sourceId,
    )
    if (!sourceTrack) return
    const sourceZone = trackZones.find((zone) => zone.id === sourceId)
    const sourceGroup =
      baseGroups.find((group) => group.join("+") === groupIds.join("+")) ??
      baseGroups.find((group) => group.includes(sourceId)) ??
      groupIds
    if (sourceGroup.length >= 9) {
      setBusy("一个合并组最多支持 9 条轨道")
      window.setTimeout(() => setBusy(""), 3000)
      return
    }
    const before = captureTimelineSnapshot(false, {
      includeSong: true,
      includeLocalZone: true,
    })
    if (!before) return
    const existingTrackIds = new Set(
      ((songStore.song.tracks ?? []) as any[]).map((track) => String(track.id)),
    )
    const existingNames = new Set(
      ((songStore.song.tracks ?? []) as any[])
        .map((track) => (typeof track.name === "string" ? track.name : ""))
        .filter(Boolean),
    )
    const baseName = sourceZone?.name || sourceTrack.name || "轨道"
    let suffix = 2
    while (existingNames.has(`${baseName} ${suffix}`)) suffix += 1
    songStore.song.addNewTrack()
    const created = ((songStore.song.tracks ?? []) as any[]).find(
      (track) => !existingTrackIds.has(String(track.id)),
    )
    if (!created) return
    const usedChannels = new Set(
      ((songStore.song.tracks ?? []) as any[])
        .filter(
          (track) =>
            track !== created &&
            !track.isConductorTrack &&
            typeof track.channel === "number",
        )
        .map((track) => track.channel),
    )
    const channelOrder = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 9]
    const channel = channelOrder.find((candidate) => !usedChannels.has(candidate))
    if (channel !== undefined) created.channel = channel
    const color = sourceTrack.color
      ? {
          red: sourceTrack.color.red,
          green: sourceTrack.color.green,
          blue: sourceTrack.color.blue,
          alpha: sourceTrack.color.alpha,
        }
      : hexToTrackColor(sourceZone?.color ?? PALETTE[0])
    created.setName(`${baseName} ${suffix}`)
    applyTrackColor(created, color)
    // 新建成员继承来源轨的延音踏板（CC64）；踏板事件跟随新轨自己的 channel。
    const sourcePedalEvents = ((sourceTrack.getEvents?.() ?? []) as any[]).filter(
      (event) =>
        event.type === "channel" &&
        event.subtype === "controller" &&
        event.controllerType === SUSTAIN_CONTROLLER_TYPE,
    )
    if (sourcePedalEvents.length > 0) {
      created.addEvents(
        sourcePedalEvents.map((event) => ({
          type: "channel",
          subtype: "controller",
          tick: Math.max(0, Math.round(event.tick)),
          controllerType: SUSTAIN_CONTROLLER_TYPE,
          value: Math.max(0, Math.min(127, Math.round(event.value))),
        })),
      )
    }
    const newId = String(created.id)
    const newGroup = [...sourceGroup, newId]
    const sourceKey = sourceGroup.join("+")
    const nextGroups = baseGroups.some((group) => group.join("+") === sourceKey)
      ? baseGroups.map((group) =>
          group.join("+") === sourceKey ? newGroup : group,
        )
      : [...baseGroups, newGroup]
    setGroups(nextGroups)
    setSelectedTracks([])
    setLocalZone(newGroup.join("+"))
    setActiveGroupMemberId(newId)
    setMemberPaletteOpenId(null)
    clearLocalNoteSelectionState()
    const snapshot = songToSnapshot(songStore.song)
    const curTabId = activeTabRef.current
    setTabs((ts) =>
      ts.map((t) =>
        t.id === curTabId ? { ...t, midi: snapshot } : t,
      ),
    )
    setMidiRev((v) => v + 1)
    pushTimelineHistory("新建成员轨道", before)
  }
  const enterMemberLocalView = (memberId: string) => {
    if (!memberId || memberId.includes("+")) return
    const group = (groups ?? []).find((entry) => entry.includes(memberId))
    if (!group || group.length < 2) return
    setActiveGroupMemberId(memberId)
    setMemberPaletteOpenId(null)
    clearLocalNoteSelectionState()
    midiDragRef.current = null
    setLocalZone(memberId)
  }
  const returnToMergedGroup = () => {
    if (!localMemberGroupId || !localZone) return
    setActiveGroupMemberId(localZone)
    setMemberPaletteOpenId(null)
    clearLocalNoteSelectionState()
    midiDragRef.current = null
    setLocalZone(localMemberGroupId)
  }
  const setTrackDisplayColor = (trackId: string, hex: string) => {
    const track = ((songStore.song.tracks ?? []) as any[]).find(
      (item) => String(item.id) === trackId,
    )
    if (!track) return
    const before = captureTimelineSnapshot(false)
    const changed = applyTrackColor(track, hexToTrackColor(hex))
    setActiveGroupMemberId(trackId)
    setMemberPaletteOpenId(null)
    if (!changed) return
    const snapshot = songToSnapshot(songStore.song)
    const curTabId = activeTabRef.current
    setTabs((ts) =>
      ts.map((t) =>
        t.id === curTabId ? { ...t, midi: snapshot } : t,
      ),
    )
    setMidiRev((v) => v + 1)
    if (before) pushTimelineHistory("更改轨道颜色", before)
  }
  const splitActiveGroup = () => {
    if (!activeZone?.id.includes("+")) return
    const groupId = activeZone.id
    const base = (groups ?? trackZones.map((zone) => [zone.id])).filter(
      (group) => group.length > 0,
    )
    const out: string[][] = []
    for (const group of base) {
      if (group.join("+") === groupId) {
        for (const id of group) out.push([id])
      } else {
        out.push(group)
      }
    }
    if (JSON.stringify(out) === JSON.stringify(base)) return
    const before = captureTimelineSnapshot(false, { includeLocalZone: true })
    setGroups(out)
    setSelectedTracks([])
    setLocalZone(null)
    setActiveGroupMemberId(null)
    setMemberPaletteOpenId(null)
    if (before) pushTimelineHistory("拆分轨道", before)
  }
  const requestRemoveTrackRow = (rowId: string) => {
    setTrackMenu(null)
    const row = rows.find((item) => item.id === rowId)
    if (!row) return
    if (row.audioPeaks || rowId.startsWith("az-")) {
      const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
      const zone = (curTab?.audioZones ?? []).find((item) => item.id === rowId)
      if (!zone) return
      setTrackRemovalPending({
        kind: "audio",
        audioZoneId: zone.id,
        name: zone.name,
      })
      return
    }
    const trackIds = rowId.split("+")
    const names = trackIds.map(
      (id) =>
        trackZones.find((zone) => zone.id === id)?.name ??
        ((songStore.song.tracks ?? []) as any[]).find(
          (track) => String(track.id) === id,
        )?.name ??
        "轨道",
    )
    const noteCount = trackIds.reduce(
      (sum, id) =>
        sum + (trackZones.find((zone) => zone.id === id)?.notes.length ?? 0),
      0,
    )
    setTrackRemovalPending({ kind: "midi", trackIds, names, noteCount })
  }
  const requestRemoveMember = (trackId: string) => {
    const zone = trackZones.find((item) => item.id === trackId)
    const track = ((songStore.song.tracks ?? []) as any[]).find(
      (item) => String(item.id) === trackId,
    )
    if (!track) return
    setMemberPaletteOpenId(null)
    setTrackRemovalPending({
      kind: "midi",
      trackIds: [trackId],
      names: [zone?.name ?? track.name ?? "轨道"],
      noteCount: zone?.notes.length ?? 0,
    })
  }
  const confirmTrackRemoval = () => {
    const pending = trackRemovalPending
    setTrackRemovalPending(null)
    if (!pending) return
    if (pending.kind === "audio") {
      const before = captureTimelineSnapshot(false, { includeLocalZone: true })
      const curTabId = activeTabRef.current
      setTabs((ts) =>
        ts.map((t) =>
          t.id === curTabId
            ? {
                ...t,
                audioZones: (t.audioZones ?? []).filter(
                  (zone) => zone.id !== pending.audioZoneId,
                ),
              }
            : t,
        ),
      )
      setLocalZone((current) =>
        current === pending.audioZoneId ? null : current,
      )
      setSelectedTracks((current) =>
        current.filter((id) => id !== pending.audioZoneId),
      )
      if (before) pushTimelineHistory("移除轨道", before)
      return
    }
    const before = captureTimelineSnapshot(false, {
      includeSong: true,
      includeLocalZone: true,
    })
    const removed = new Set(pending.trackIds)
    for (const id of pending.trackIds) {
      const track = ((songStore.song.tracks ?? []) as any[]).find(
        (item) => String(item.id) === id,
      )
      if (track) songStore.song.removeTrack(track.id)
    }
    const baseGroups = (groups ?? trackZones.map((zone) => [zone.id])).filter(
      (group) => group.length > 0,
    )
    const nextGroups = baseGroups
      .map((group) => group.filter((id) => !removed.has(id)))
      .filter((group) => group.length > 0)
    setGroups(nextGroups)
    const currentLocal = localZoneRef.current
    if (currentLocal) {
      const currentIds = currentLocal.split("+")
      if (currentIds.some((id) => removed.has(id))) {
        const remaining = currentIds.filter((id) => !removed.has(id))
        if (remaining.length === 0) {
          setLocalZone(null)
        } else if (remaining.length === 1) {
          setLocalZone(remaining[0])
        } else {
          const group = nextGroups.find(
            (item) =>
              item.length === remaining.length &&
              remaining.every((id) => item.includes(id)),
          )
          setLocalZone(group ? group.join("+") : remaining.join("+"))
        }
      }
    }
    const curTabId = activeTabRef.current
    setTabs((ts) =>
      ts.map((t) => {
        if (t.id !== curTabId) return t
        const nextClips = { ...(t.midiClips ?? {}) }
        for (const id of pending.trackIds) delete nextClips[id]
        return { ...t, midiClips: nextClips, midi: songToSnapshot(songStore.song) }
      }),
    )
    setMidiRev((v) => v + 1)
    setSelectedTracks([])
    setActiveGroupMemberId(null)
    setMemberPaletteOpenId(null)
    clearLocalNoteSelectionState()
    if (before) pushTimelineHistory("移除轨道", before)
  }
  const currentEditTab = () =>
    tabsRef.current.find((t) => t.id === activeTabRef.current)
  const clipIntervalByRef = (
    clip: SelectedClip,
    tab: ProjectTab | undefined = currentEditTab(),
  ): { start: number; end: number; trackKey: string } | null => {
    if (!tab) return null
    if (clip.kind === "audio") {
      const z = (tab.audioZones ?? []).find((item) => item.id === clip.zoneId)
      if (!z) return null
      return {
        start: audioZoneStart(z),
        end: audioZoneEndTick(z),
        trackKey: `a:${audioZoneTrackId(z)}`,
      }
    }
    const midiClip = (tab.midiClips?.[clip.trackId] ?? []).find(
      (item) => item.id === clip.clipId,
    )
    if (!midiClip) return null
    return {
      start: midiClip.startTick,
      end: midiClip.startTick + midiClip.lengthTick,
      trackKey: `m:${clip.trackId}`,
    }
  }
  const cloneAudioClipWithNewIds = (
    clip: AudioZoneEntry,
    newTrackId?: string,
    newTrackName?: string,
  ): AudioZoneEntry => ({
    ...clip,
    id: newAudioZoneId(),
    ...(clip.segments
      ? { segments: clip.segments.map((part) => cloneAudioClipWithNewIds(part)) }
      : {}),
    ...(clip.parts
      ? { parts: clip.parts.map((part) => cloneAudioClipWithNewIds(part)) }
      : {}),
    ...(newTrackId !== undefined ? { audioTrackId: newTrackId } : {}),
    ...(newTrackName !== undefined ? { audioTrackName: newTrackName } : {}),
  })
  const shiftAudioClipTree = (
    clip: AudioZoneEntry,
    delta: number,
  ): AudioZoneEntry => ({
    ...clip,
    startTick: audioZoneStart(clip) + delta,
    ...(clip.segments
      ? { segments: clip.segments.map((part) => shiftAudioClipTree(part, delta)) }
      : {}),
    ...(clip.parts
      ? { parts: clip.parts.map((part) => shiftAudioClipTree(part, delta)) }
      : {}),
  })
  const splitAudioClipAt = (
    z: AudioZoneEntry,
    tick: number,
    used: Set<string>,
  ): AudioZoneEntry[] => {
    const start = audioZoneStart(z)
    const end = audioZoneEndTick(z)
    if (tick <= start + 0.5 || tick >= end - 0.5) return [z]
    const trackId = audioZoneTrackId(z)
    const trackName = audioZoneTrackName(z)
    if (z.segments === undefined) {
      const startSec = secondsAtTick(start)
      const cutSec = secondsAtTick(tick) - startSec
      const length = audioZoneLength(z)
      if (cutSec <= 0.000001 || cutSec >= length - 0.000001) return [z]
      const speed = audioZoneSpeed(z)
      const left: AudioZoneEntry = {
        ...z,
        audioTrackId: trackId,
        audioTrackName: trackName,
        startTick: start,
        lengthSec: cutSec,
      }
      const right: AudioZoneEntry = {
        ...z,
        id: newAudioZoneId(),
        name: uniqueAudioName(z.name, used),
        audioTrackId: trackId,
        audioTrackName: trackName,
        startTick: tick,
        offsetSec: audioZoneOffset(z) + cutSec * speed,
        lengthSec: length - cutSec,
      }
      return [left, right]
    }
    const leftParts: AudioZoneEntry[] = []
    const rightParts: AudioZoneEntry[] = []
    for (const part of z.segments) {
      const partStart = audioZoneStart(part)
      const partEnd = audioZoneEndTick(part)
      if (partEnd <= tick + 0.5) {
        leftParts.push(part)
      } else if (partStart >= tick - 0.5) {
        rightParts.push(part)
      } else {
        const pieces = splitAudioClipAt(part, tick, used)
        if (pieces.length >= 2) {
          leftParts.push(pieces[0])
          rightParts.push(pieces[pieces.length - 1])
        } else {
          leftParts.push(part)
        }
      }
    }
    const makeTop = (
      parts: AudioZoneEntry[],
      pieceStart: number,
      pieceEnd: number,
      id: string,
      name: string,
    ): AudioZoneEntry => {
      const first = parts[0]
      const lengthSec = Math.max(
        0,
        secondsAtTick(pieceEnd) - secondsAtTick(pieceStart),
      )
      return {
        ...z,
        id,
        name,
        blob: first?.blob ?? z.blob,
        peaks: first?.peaks ?? z.peaks,
        duration: first?.duration ?? z.duration,
        audioTrackId: trackId,
        audioTrackName: trackName,
        startTick: pieceStart,
        offsetSec: first ? audioZoneOffset(first) : audioZoneOffset(z),
        lengthSec,
        playbackRate: 1,
        segments: parts,
      }
    }
    return [
      makeTop(leftParts, start, tick, z.id, z.name),
      makeTop(
        rightParts,
        tick,
        end,
        newAudioZoneId(),
        uniqueAudioName(z.name, used),
      ),
    ]
  }
  const whiteMeasureTicks = () =>
    data.current.bars.map((bar) => bar.tick)
  const snapTickToWhiteMeasure = (tick: number) => {
    const ticks = whiteMeasureTicks()
    if (ticks.length === 0) return Math.round(tick)
    let best = ticks[0]
    let bestDistance = Math.abs(tick - best)
    for (const candidate of ticks) {
      const distance = Math.abs(tick - candidate)
      if (distance < bestDistance) {
        best = candidate
        bestDistance = distance
      }
    }
    return Math.round(best)
  }
  const ensureOverviewEditPosition = () => {
    const existing = editSelRef.current
    if (existing) return existing.a
    const raw = Math.round(
      clamp(estimatePosition(), 0, data.current.totalTicks),
    )
    const tick = snapTickToWhiteMeasure(raw)
    setEditSel({ a: tick, b: tick })
    activateMeasureForTick(tick)
    return tick
  }
  const clipSnapTargets = (excluded: Set<string>) => {
    const targets = whiteMeasureTicks()
    const sel = editSelRef.current
    if (sel) targets.push(sel.a)
    targets.push(lastPosRef.current)
    const tab = currentEditTab()
    for (const z of tab?.audioZones ?? []) {
      if (excluded.has(audioClipKey(z.id))) continue
      targets.push(audioZoneStart(z), audioZoneEndTick(z))
    }
    for (const [trackId, clips] of Object.entries(tab?.midiClips ?? {})) {
      for (const clip of clips) {
        if (excluded.has(midiClipKey(trackId, clip.id))) continue
        targets.push(clip.startTick, clip.startTick + clip.lengthTick)
      }
    }
    return targets
  }
  const snapClipEdgeTick = (tick: number, excluded: Set<string>) => {
    const ppt = pxPerTick()
    if (ppt <= 0) return Math.round(tick)
    const targets = clipSnapTargets(excluded)
    let best = tick
    let bestDistance = 8 / ppt
    for (const target of targets) {
      const distance = Math.abs(target - tick)
      if (distance <= bestDistance) {
        best = target
        bestDistance = distance
      }
    }
    return Math.round(best)
  }
  const snapMoveDelta = (
    rawDelta: number,
    selection: SelectedClip[] = selectedClipsRef.current,
  ) => {
    const selectedKeys = new Set(selection.map(selectedClipKey))
    const tab = currentEditTab()
    const targets = clipSnapTargets(selectedKeys)
    const ppt = pxPerTick()
    if (ppt <= 0) return rawDelta
    const maxDistance = 8 / ppt
    let bestDelta = rawDelta
    let bestDistance = maxDistance
    for (const ref of selection) {
      const interval = clipIntervalByRef(ref, tab)
      if (!interval) continue
      for (const edge of [interval.start, interval.end]) {
        const movedEdge = edge + rawDelta
        for (const target of targets) {
          const adjust = target - movedEdge
          const distance = Math.abs(adjust)
          if (distance <= bestDistance) {
            bestDelta = rawDelta + adjust
            bestDistance = distance
          }
        }
      }
    }
    return bestDelta
  }
  const clipMoveBlockers = (selection: SelectedClip[]) => {
    const tab = currentEditTab()
    if (!tab) return null
    const selectedKeys = new Set(selection.map(selectedClipKey))
    const selectedByTrack = new Map<string, Array<{ start: number; end: number }>>()
    const othersByTrack = new Map<string, Array<{ start: number; end: number }>>()
    const push = (
      map: Map<string, Array<{ start: number; end: number }>>,
      key: string,
      value: { start: number; end: number },
    ) => {
      const list = map.get(key)
      if (list) list.push(value)
      else map.set(key, [value])
    }
    for (const z of tab.audioZones ?? []) {
      const interval = {
        start: audioZoneStart(z),
        end: audioZoneEndTick(z),
      }
      const trackKey = `a:${audioZoneTrackId(z)}`
      if (selectedKeys.has(audioClipKey(z.id))) {
        push(selectedByTrack, trackKey, interval)
      } else {
        push(othersByTrack, trackKey, interval)
      }
    }
    for (const [trackId, clips] of Object.entries(tab.midiClips ?? {})) {
      for (const clip of clips) {
        const interval = {
          start: clip.startTick,
          end: clip.startTick + clip.lengthTick,
        }
        const trackKey = `m:${trackId}`
        if (selectedKeys.has(midiClipKey(trackId, clip.id))) {
          push(selectedByTrack, trackKey, interval)
        } else {
          push(othersByTrack, trackKey, interval)
        }
      }
    }
    const allSelected = [...selectedByTrack.values()].flat()
    if (allSelected.length === 0) return null
    const minStart = Math.min(...allSelected.map((interval) => interval.start))
    const invalid: Array<{ lo: number; hi: number }> = []
    for (const [trackKey, selectedIntervals] of selectedByTrack) {
      const others = othersByTrack.get(trackKey) ?? []
      for (const selected of selectedIntervals) {
        for (const other of others) {
          const lo = other.start - selected.end
          const hi = other.end - selected.start
          if (lo < hi) invalid.push({ lo, hi })
        }
      }
    }
    invalid.sort((a, b) => a.lo - b.lo)
    const merged: Array<{ lo: number; hi: number }> = []
    for (const interval of invalid) {
      const last = merged[merged.length - 1]
      if (last && interval.lo <= last.hi + 1e-6) {
        last.hi = Math.max(last.hi, interval.hi)
      } else {
        merged.push({ ...interval })
      }
    }
    return { minStart, merged }
  }
  const resolveClipMoveDelta = (
    rawDelta: number,
    jumpToNext: boolean,
    selection: SelectedClip[] = selectedClipsRef.current,
  ) => {
    const blockers = clipMoveBlockers(selection)
    if (!blockers) return rawDelta
    let delta = Math.max(rawDelta, -blockers.minStart)
    const contains = blockers.merged.find(
      (interval) => delta > interval.lo + 1e-6 && delta < interval.hi - 1e-6,
    )
    if (!contains) return delta
    if (jumpToNext) {
      delta = rawDelta >= 0 ? contains.hi : contains.lo
    } else {
      delta = rawDelta >= 0 ? contains.lo : contains.hi
    }
    return Math.max(delta, -blockers.minStart)
  }
  const selectionMidiIds = (selection: SelectedClip[]) =>
    new Set(
      selection
        .filter((clip): clip is Extract<SelectedClip, { kind: "midi" }> => clip.kind === "midi")
        .map((clip) => clip.clipId),
    )
  const selectionAudioIds = (selection: SelectedClip[]) =>
    new Set(
      selection
        .filter((clip): clip is Extract<SelectedClip, { kind: "audio" }> => clip.kind === "audio")
        .map((clip) => clip.zoneId),
    )
  const applyMoveClips = (selection: SelectedClip[], delta: number) => {
    if (Math.abs(delta) < 0.5) return false
    const midiIds = selectionMidiIds(selection)
    const audioIds = selectionAudioIds(selection)
    let changed = false
    if (midiIds.size > 0) {
      const trackIds = [...new Set(
        selection
          .filter((clip): clip is Extract<SelectedClip, { kind: "midi" }> => clip.kind === "midi")
          .map((clip) => clip.trackId),
      )]
      changed =
        applyMidiClipsEdit({ trackIds }, (clips) =>
          clips.map((clip) =>
            midiIds.has(clip.id)
              ? { ...clip, startTick: clip.startTick + delta }
              : clip,
          ),
        ) || changed
    }
    if (audioIds.size > 0) {
      changed =
        applyAudioZonesEdit({ zoneIds: [...audioIds] }, (zones) =>
          zones.map((zone) =>
            audioIds.has(zone.id)
              ? shiftAudioClipTree(zone, delta)
              : zone,
          ),
        ) || changed
    }
    return changed
  }
  const scaleAudioClipTree = (
    clip: AudioZoneEntry,
    newStartTick: number,
    newLengthSec: number,
  ): AudioZoneEntry => {
    const oldLength = Math.max(audioZoneLength(clip), 1e-6)
    const safeLength = Math.max(newLengthSec, 1e-4)
    if (clip.segments === undefined) {
      const sourceLength = oldLength * audioZoneSpeed(clip)
      return {
        ...clip,
        startTick: newStartTick,
        lengthSec: safeLength,
        playbackRate: sourceLength / safeLength,
      }
    }
    const factor = safeLength / oldLength
    const oldStartSec = secondsAtTick(audioZoneStart(clip))
    const newStartSec = secondsAtTick(newStartTick)
    return {
      ...clip,
      startTick: newStartTick,
      lengthSec: safeLength,
      playbackRate: 1,
      segments: clip.segments.map((part) => {
        const partStart = audioZoneStart(part)
        const relativeSec = secondsAtTick(partStart) - oldStartSec
        const partStartTick = Math.max(
          0,
          Math.round(secondsToTick(newStartSec + relativeSec * factor)),
        )
        return scaleAudioClipTree(
          part,
          partStartTick,
          audioZoneLength(part) * factor,
        )
      }),
    }
  }
  const resizePrimaryClip = (
    primary: SelectedClip,
    mode: "resize-left" | "resize-right",
    rawEdgeTick: number,
  ) => {
    const tab = currentEditTab()
    if (!tab) return false
    const interval = clipIntervalByRef(primary, tab)
    if (!interval) return false
    const primaryKey = selectedClipKey(primary)
    const excluded = new Set([primaryKey])
    const snapEdge = snapClipEdgeTick(rawEdgeTick, excluded)
    const others: Array<{ start: number; end: number }> = []
    for (const z of tab.audioZones ?? []) {
      const key = { kind: "audio" as const, zoneId: z.id }
      if (selectedClipKey(key) === primaryKey) continue
      const trackKey = `a:${audioZoneTrackId(z)}`
      if (trackKey === interval.trackKey) {
        others.push({ start: audioZoneStart(z), end: audioZoneEndTick(z) })
      }
    }
    for (const [trackId, clips] of Object.entries(tab.midiClips ?? {})) {
      for (const clip of clips) {
        const key = { kind: "midi" as const, trackId, clipId: clip.id }
        if (selectedClipKey(key) === primaryKey) continue
        if (`m:${trackId}` === interval.trackKey) {
          others.push({
            start: clip.startTick,
            end: clip.startTick + clip.lengthTick,
          })
        }
      }
    }
    const minimumLength = 1
    let newStart = interval.start
    let newEnd = interval.end
    if (mode === "resize-left") {
      let leftLimit = 0
      for (const other of others) {
        if (other.end <= interval.start + 0.5) {
          leftLimit = Math.max(leftLimit, other.end)
        }
      }
      newStart = Math.min(
        Math.max(snapEdge, leftLimit),
        interval.end - minimumLength,
      )
      if (newStart < 0) newStart = 0
    } else {
      let rightLimit = Number.POSITIVE_INFINITY
      for (const other of others) {
        if (other.start > interval.start + 0.5) {
          rightLimit = Math.min(rightLimit, other.start)
        }
      }
      newEnd = Math.max(
        Math.min(snapEdge, rightLimit),
        interval.start + minimumLength,
      )
    }
    if (Math.abs(newStart - interval.start) < 0.5 && Math.abs(newEnd - interval.end) < 0.5) {
      return false
    }
    if (primary.kind === "audio") {
      const newLengthSec = Math.max(
        1e-4,
        secondsAtTick(newEnd) - secondsAtTick(newStart),
      )
      return applyAudioZonesEdit({ zoneIds: [primary.zoneId] }, (zones) =>
        zones.map((zone) =>
          zone.id === primary.zoneId
            ? scaleAudioClipTree(zone, newStart, newLengthSec)
            : zone,
        ),
      )
    }
    return applyMidiClipsEdit({ trackIds: [primary.trackId] }, (clips) =>
      clips.map((clip) =>
        clip.id === primary.clipId
          ? scaleMidiClipTo(
              clip,
              newStart,
              Math.max(1, newEnd - newStart),
            )
          : clip,
      ),
    )
  }
  const computeResizeGeometry = (
    primary: SelectedClip,
    mode: "resize-left" | "resize-right",
    rawEdgeTick: number,
  ) => {
    const tab = currentEditTab()
    if (!tab) return null
    const interval = clipIntervalByRef(primary, tab)
    if (!interval) return null
    const primaryKey = selectedClipKey(primary)
    const snapEdge = snapClipEdgeTick(rawEdgeTick, new Set([primaryKey]))
    const others: Array<{ start: number; end: number }> = []
    for (const z of tab.audioZones ?? []) {
      if (audioClipKey(z.id) === primaryKey) continue
      if (`a:${audioZoneTrackId(z)}` === interval.trackKey) {
        others.push({ start: audioZoneStart(z), end: audioZoneEndTick(z) })
      }
    }
    for (const [trackId, clips] of Object.entries(tab.midiClips ?? {})) {
      if (`m:${trackId}` !== interval.trackKey) continue
      for (const clip of clips) {
        if (midiClipKey(trackId, clip.id) === primaryKey) continue
        others.push({
          start: clip.startTick,
          end: clip.startTick + clip.lengthTick,
        })
      }
    }
    let newStart = interval.start
    let newEnd = interval.end
    if (mode === "resize-left") {
      let leftLimit = 0
      for (const other of others) {
        if (other.end <= interval.start + 0.5) {
          leftLimit = Math.max(leftLimit, other.end)
        }
      }
      newStart = Math.min(
        Math.max(snapEdge, leftLimit),
        interval.end - 1,
      )
      if (newStart < 0) newStart = 0
    } else {
      let rightLimit = Number.POSITIVE_INFINITY
      for (const other of others) {
        if (other.start > interval.start + 0.5) {
          rightLimit = Math.min(rightLimit, other.start)
        }
      }
      newEnd = Math.max(
        Math.min(snapEdge, rightLimit),
        interval.start + 1,
      )
    }
    return { start: newStart, end: newEnd, interval }
  }
  const splitSelectedClipsAt = (tick: number) => {
    if (isPlaying || localZone) return false
    const selection = selectedClipsRef.current
    if (selection.length === 0) return false
    const tab = currentEditTab()
    if (!tab) return false
    const selectedMidi = selection.filter(
      (clip): clip is Extract<SelectedClip, { kind: "midi" }> =>
        clip.kind === "midi",
    )
    const selectedAudio = selection.filter(
      (clip): clip is Extract<SelectedClip, { kind: "audio" }> =>
        clip.kind === "audio",
    )
    const usedNames = new Set((tab.audioZones ?? []).map((z) => z.name))
    const audioPieces = new Map<string, AudioZoneEntry[]>()
    for (const clip of selectedAudio) {
      const zone = (tab.audioZones ?? []).find((item) => item.id === clip.zoneId)
      if (!zone) continue
      const start = audioZoneStart(zone)
      const end = audioZoneEndTick(zone)
      if (!(tick > start + 0.5 && tick < end - 0.5)) continue
      audioPieces.set(zone.id, splitAudioClipAt(zone, tick, usedNames))
    }
    const midiPieces = new Map<string, MidiClip[]>()
    const midiNextByTrack = new Map<string, MidiClip[]>()
    for (const clip of selectedMidi) {
      const clips = tab.midiClips?.[clip.trackId] ?? []
      const source = clips.find((item) => item.id === clip.clipId)
      if (!source) continue
      const start = source.startTick
      const end = source.startTick + source.lengthTick
      if (!(tick > start + 0.5 && tick < end - 0.5)) continue
      const pieces = splitMidiClipsAt([source], tick)
      if (pieces.length < 2) continue
      midiPieces.set(source.id, pieces)
      const next = clips.flatMap((item) =>
        item.id === source.id ? pieces : [item],
      )
      midiNextByTrack.set(clip.trackId, next)
    }
    if (audioPieces.size === 0 && midiPieces.size === 0) return false
    const before = captureTimelineSnapshot()
    if (!before) return false
    if (midiNextByTrack.size > 0) {
      applyMidiClipsEdit(
        { trackIds: [...midiNextByTrack.keys()] },
        (_clips, trackId) => midiNextByTrack.get(trackId) ?? _clips,
      )
    }
    if (audioPieces.size > 0) {
      applyAudioZonesEdit(
        { zoneIds: [...audioPieces.keys()] },
        (zones) => zones.flatMap((zone) => audioPieces.get(zone.id) ?? [zone]),
      )
    }
    const nextSelection: SelectedClip[] = []
    for (const clip of selection) {
      if (clip.kind === "audio") {
        const pieces = audioPieces.get(clip.zoneId)
        if (pieces) {
          for (const piece of pieces) {
            nextSelection.push({ kind: "audio", zoneId: piece.id })
          }
        } else {
          nextSelection.push(clip)
        }
      } else {
        const pieces = midiPieces.get(clip.clipId)
        if (pieces) {
          for (const piece of pieces) {
            nextSelection.push({
              kind: "midi",
              trackId: clip.trackId,
              clipId: piece.id,
            })
          }
        } else {
          nextSelection.push(clip)
        }
      }
    }
    setSelectedClips(nextSelection)
    pushTimelineHistory("切分片段", before)
    return true
  }
  const mergeAudioClipsTo = (clips: AudioZoneEntry[]): AudioZoneEntry | null => {
    if (clips.length === 0) return null
    const sorted = [...clips].sort(
      (a, b) => audioZoneStart(a) - audioZoneStart(b),
    )
    const first = sorted[0]
    const startTick = Math.min(...sorted.map(audioZoneStart))
    const endTick = Math.max(...sorted.map(audioZoneEndTick))
    const segments: AudioZoneEntry[] = []
    for (const clip of sorted) {
      for (const part of audioClipSegments(clip)) {
        segments.push(cloneAudioClipWithNewIds(part))
      }
    }
    segments.sort(
      (a, b) => audioZoneStart(a) - audioZoneStart(b),
    )
    const merged: AudioZoneEntry = {
      ...first,
      id: first.id,
      name: first.name,
      audioTrackId: audioZoneTrackId(first),
      audioTrackName: audioZoneTrackName(first),
      startTick,
      lengthSec: Math.max(
        0,
        secondsAtTick(endTick) - secondsAtTick(startTick),
      ),
      offsetSec: audioZoneOffset(first),
      playbackRate: 1,
      segments,
    }
    delete merged.parts
    return merged
  }
  const mergeSelectedClips = () => {
    if (isPlaying || localZone) return false
    const selection = selectedClipsRef.current
    if (selection.length < 2) return false
    const tab = currentEditTab()
    if (!tab) return false
    const selectedMidi = selection.filter(
      (clip): clip is Extract<SelectedClip, { kind: "midi" }> =>
        clip.kind === "midi",
    )
    const selectedAudio = selection.filter(
      (clip): clip is Extract<SelectedClip, { kind: "audio" }> =>
        clip.kind === "audio",
    )
    const midiGroups = new Map<string, Set<string>>()
    for (const clip of selectedMidi) {
      const set = midiGroups.get(clip.trackId)
      if (set) set.add(clip.clipId)
      else midiGroups.set(clip.trackId, new Set([clip.clipId]))
    }
    const audioGroups = new Map<string, Set<string>>()
    for (const clip of selectedAudio) {
      const zone = (tab.audioZones ?? []).find((item) => item.id === clip.zoneId)
      if (!zone) continue
      const trackId = audioZoneTrackId(zone)
      const set = audioGroups.get(trackId)
      if (set) set.add(zone.id)
      else audioGroups.set(trackId, new Set([zone.id]))
    }
    const midiMerge = new Map<string, MidiClip>()
    const audioMerge = new Map<string, AudioZoneEntry>()
    for (const [trackId, ids] of midiGroups) {
      if (ids.size < 2) continue
      const clips = tab.midiClips?.[trackId] ?? []
      const selectedClips = clips.filter((clip) => ids.has(clip.id))
      if (selectedClips.length < 2) continue
      const start = Math.min(...selectedClips.map((clip) => clip.startTick))
      const end = Math.max(
        ...selectedClips.map((clip) => clip.startTick + clip.lengthTick),
      )
      const hasUnselectedBetween = clips.some(
        (clip) =>
          !ids.has(clip.id) &&
          clip.startTick < end - 0.5 &&
          clip.startTick + clip.lengthTick > start + 0.5,
      )
      if (hasUnselectedBetween) {
        setBusy("中间有未选中的片段，无法合并")
        window.setTimeout(() => setBusy(""), 2500)
        return false
      }
      const merged = mergeMidiClipsTo(selectedClips)
      if (merged) midiMerge.set(trackId, merged)
    }
    for (const [trackId, ids] of audioGroups) {
      if (ids.size < 2) continue
      const zones = (tab.audioZones ?? []).filter(
        (zone) => audioZoneTrackId(zone) === trackId,
      )
      const selectedZones = zones.filter((zone) => ids.has(zone.id))
      if (selectedZones.length < 2) continue
      const start = Math.min(...selectedZones.map(audioZoneStart))
      const end = Math.max(...selectedZones.map(audioZoneEndTick))
      const hasUnselectedBetween = zones.some(
        (zone) =>
          !ids.has(zone.id) &&
          audioZoneStart(zone) < end - 0.5 &&
          audioZoneEndTick(zone) > start + 0.5,
      )
      if (hasUnselectedBetween) {
        setBusy("中间有未选中的片段，无法合并")
        window.setTimeout(() => setBusy(""), 2500)
        return false
      }
      const merged = mergeAudioClipsTo(selectedZones)
      if (merged) audioMerge.set(trackId, merged)
    }
    if (midiMerge.size === 0 && audioMerge.size === 0) return false
    const before = captureTimelineSnapshot()
    if (!before) return false
    if (midiMerge.size > 0) {
      const targetTracks = [...midiMerge.keys()]
      applyMidiClipsEdit({ trackIds: targetTracks }, (clips, trackId) => {
        const merged = midiMerge.get(trackId)
        if (!merged) return clips
        const ids = midiGroups.get(trackId) ?? new Set<string>()
        return clips
          .filter((clip) => !ids.has(clip.id))
          .concat(merged)
          .sort((a, b) => a.startTick - b.startTick)
      })
    }
    if (audioMerge.size > 0) {
      const mergedIds = new Set<string>()
      for (const [trackId, ids] of audioGroups) {
        if (!audioMerge.has(trackId)) continue
        for (const id of ids) mergedIds.add(id)
      }
      applyAudioZonesEdit(
        { zoneIds: [...mergedIds] },
        (zones) => {
          const next: AudioZoneEntry[] = []
          const emitted = new Set<string>()
          for (const zone of zones) {
            const trackId = audioZoneTrackId(zone)
            const merged = audioMerge.get(trackId)
            const ids = audioGroups.get(trackId)
            if (merged && ids?.has(zone.id)) {
              if (!emitted.has(trackId)) {
                next.push(merged)
                emitted.add(trackId)
              }
              continue
            }
            next.push(zone)
          }
          return next
        },
      )
    }
    const groupedMidiIds = new Map<string, Set<string>>()
    for (const [trackId, ids] of midiGroups) {
      if (midiMerge.has(trackId)) groupedMidiIds.set(trackId, ids)
    }
    const groupedAudioIds = new Set<string>()
    for (const [trackId, ids] of audioGroups) {
      if (!audioMerge.has(trackId)) continue
      for (const id of ids) groupedAudioIds.add(id)
    }
    const nextSelection: SelectedClip[] = []
    for (const [trackId, merged] of midiMerge) {
      void trackId
      nextSelection.push({ kind: "midi", trackId, clipId: merged.id })
    }
    for (const [trackId, merged] of audioMerge) {
      void trackId
      nextSelection.push({ kind: "audio", zoneId: merged.id })
    }
    for (const clip of selection) {
      if (clip.kind === "midi") {
        if (groupedMidiIds.get(clip.trackId)?.has(clip.clipId)) continue
        nextSelection.push(clip)
      } else {
        if (groupedAudioIds.has(clip.zoneId)) continue
        nextSelection.push(clip)
      }
    }
    setSelectedClips(nextSelection)
    pushTimelineHistory("合并片段", before)
    return true
  }
  const deleteSelectedClips = () => {
    if (isPlaying || localZone) return false
    const selection = selectedClipsRef.current
    if (selection.length === 0) return false
    const tab = currentEditTab()
    if (!tab) return false
    const audioIds = new Set<string>()
    const midiByTrack = new Map<string, Set<string>>()
    for (const clip of selection) {
      if (clip.kind === "audio") {
        audioIds.add(clip.zoneId)
      } else {
        const ids = midiByTrack.get(clip.trackId) ?? new Set<string>()
        ids.add(clip.clipId)
        midiByTrack.set(clip.trackId, ids)
      }
    }
    const before = captureTimelineSnapshot()
    if (!before) return false
    const trackById = new Map(
      ((songStore.song.tracks ?? []) as any[])
        .filter((track) => !track.isConductorTrack)
        .map((track) => [String(track.id), track]),
    )
    const nextClips: MidiClipMap = { ...(tab.midiClips ?? {}) }
    let midiChanged = false
    for (const [trackId, clipIds] of midiByTrack) {
      const clips = nextClips[trackId] ?? []
      const remaining = clips.filter((clip) => !clipIds.has(clip.id))
      if (remaining.length === clips.length) continue
      const track = trackById.get(trackId)
      if (track) rebuildTrackNoteEventsFromClips(track, remaining)
      if (remaining.length > 0) nextClips[trackId] = remaining
      else delete nextClips[trackId]
      midiChanged = true
    }
    let nextAudioZones = tab.audioZones ?? []
    let audioChanged = false
    if (audioIds.size > 0) {
      const filtered = nextAudioZones.filter((zone) => !audioIds.has(zone.id))
      if (filtered.length !== nextAudioZones.length) {
        nextAudioZones = filtered
        audioChanged = true
      }
    }
    if (!midiChanged && !audioChanged) return false
    const midiSnapshot = midiChanged ? songToSnapshot(songStore.song) : null
    setTabs((ts) =>
      ts.map((t) =>
        t.id === tab.id
          ? {
              ...t,
              audioZones: nextAudioZones,
              midiClips: nextClips,
              ...(midiSnapshot ? { midi: midiSnapshot } : {}),
            }
          : t,
      ),
    )
    if (midiChanged) setMidiRev((v) => v + 1)
    selectedClipsRef.current = []
    setSelectedClips([])
    hideClipGhost()
    pushTimelineHistory("删除片段", before)
    return true
  }
  const newAudioTrackId = () => {
    const existing = new Set(
      (currentEditTab()?.audioZones ?? []).map(audioZoneTrackId),
    )
    let id = ""
    do {
      id = `at-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    } while (existing.has(id))
    return id
  }
  const copySelectedClips = () => {
    if (isPlaying || localZone) return false
    const selection = selectedClipsRef.current
    if (selection.length === 0) return false
    const tab = currentEditTab()
    if (!tab) return false
    const resolved = selection
      .map((clip) => ({ clip, interval: clipIntervalByRef(clip, tab) }))
      .filter(
        (
          entry,
        ): entry is {
          clip: SelectedClip
          interval: { start: number; end: number; trackKey: string }
        } => entry.interval !== null,
      )
    if (resolved.length === 0) return false
    const minStart = Math.min(...resolved.map((entry) => entry.interval.start))
    const audioOrder = rows
      .filter((row) => row.audioPeaks)
      .map((row) => row.id)
    const midiOrder = ((songStore.song.tracks ?? []) as any[])
      .filter((track) => !track.isConductorTrack)
      .map((track) => String(track.id))
    const audioGroups = new Map<string, ClipClipboardGroup>()
    const midiGroups = new Map<string, ClipClipboardGroup>()
    for (const { clip, interval } of resolved) {
      if (clip.kind === "audio") {
        const zone = (tab.audioZones ?? []).find(
          (item) => item.id === clip.zoneId,
        )
        if (!zone) continue
        const trackId = audioZoneTrackId(zone)
        let group = audioGroups.get(trackId)
        if (!group) {
          group = {
            kind: "audio",
            sourceTrackId: trackId,
            sourceTrackName:
              rows.find((row) => row.id === trackId)?.name ??
              audioZoneTrackName(zone),
            items: [],
          }
          audioGroups.set(trackId, group)
        }
        group.items.push({
          relativeStart: interval.start - minStart,
          audioZone: cloneAudioClipWithNewIds(zone),
        })
      } else {
        const source = (tab.midiClips?.[clip.trackId] ?? []).find(
          (item) => item.id === clip.clipId,
        )
        if (!source) continue
        let group = midiGroups.get(clip.trackId)
        if (!group) {
          const track = ((songStore.song.tracks ?? []) as any[]).find(
            (item) => String(item.id) === clip.trackId,
          )
          group = {
            kind: "midi",
            sourceTrackId: clip.trackId,
            sourceTrackName: String(track?.name ?? "MIDI"),
            items: [],
          }
          midiGroups.set(clip.trackId, group)
        }
        group.items.push({
          relativeStart: interval.start - minStart,
          midiClip: cloneMidiClips([source])[0],
        })
      }
    }
    const sortGroups = (
      groups: Map<string, ClipClipboardGroup>,
      order: string[],
    ) =>
      [...groups.values()].sort((a, b) => {
        const ai = order.indexOf(a.sourceTrackId)
        const bi = order.indexOf(b.sourceTrackId)
        return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) -
          (bi < 0 ? Number.MAX_SAFE_INTEGER : bi)
      })
    const groups = [
      ...sortGroups(audioGroups, audioOrder),
      ...sortGroups(midiGroups, midiOrder),
    ]
    if (groups.length === 0) return false
    selectedClipClipboardRef.current = { groups }
    setTimelineClipboardVersion((value) => value + 1)
    return true
  }
  const pasteSelectedClips = () => {
    if (isPlaying || localZone) return false
    const clipboard = selectedClipClipboardRef.current
    if (!clipboard || clipboard.groups.length === 0) return false
    const tab = currentEditTab()
    if (!tab) return false
    const before = captureTimelineSnapshot()
    if (!before) return false
    const anchorStart = editSelRef.current?.a ?? 0
    const selectedRow = rows.find((row) => row.id === selectedTracks[0])
    const selectedIsAudio = !!selectedRow?.audioPeaks
    const selectedIsMidi =
      !!selectedRow && !selectedRow.audioPeaks
    const midiTracks = ((songStore.song.tracks ?? []) as any[]).filter(
      (track) => !track.isConductorTrack,
    )
    const midiTrackIds = midiTracks.map((track) => String(track.id))
    const selectedMidiIds = selectedIsMidi
      ? selectedRow.id
          .split("+")
          .filter((id) => midiTrackIds.includes(id))
      : []
    const selectedAudioTrack = selectedIsAudio
      ? { id: selectedRow.id, name: selectedRow.name }
      : null
    const targetFor: Array<{
      group: ClipClipboardGroup
      trackId: string
      trackName: string
    }> = []
    const ensureNewAudioTrack = () => {
      const id = newAudioTrackId()
      return id
    }
    const ensureNewMidiTrack = (): string => {
      const existing = new Set(
        ((songStore.song.tracks ?? []) as any[]).map((track) =>
          String(track.id),
        ),
      )
      songStore.song.addNewTrack()
      const created = ((songStore.song.tracks ?? []) as any[]).find(
        (track) => !existing.has(String(track.id)),
      )
      if (!created) return ""
      const id = String(created.id)
      return id
    }
    for (const kind of ["audio", "midi"] as const) {
      const groups = clipboard.groups.filter((group) => group.kind === kind)
      if (groups.length === 0) continue
      const selectedTargets =
        kind === "audio"
          ? selectedAudioTrack
            ? [selectedAudioTrack]
            : []
          : selectedMidiIds.map((id) => {
              const track = midiTracks.find((item) => String(item.id) === id)
              return { id, name: String(track?.name ?? "MIDI") }
            })
      if (groups.length === 1) {
        if (selectedTargets.length > 0) {
          targetFor.push({
            group: groups[0],
            trackId: selectedTargets[0].id,
            trackName: selectedTargets[0].name,
          })
        } else if (kind === "audio") {
          const id = ensureNewAudioTrack()
          targetFor.push({
            group: groups[0],
            trackId: id,
            trackName: groups[0].sourceTrackName,
          })
        } else {
          const id = ensureNewMidiTrack()
          targetFor.push({
            group: groups[0],
            trackId: id,
            trackName: groups[0].sourceTrackName,
          })
        }
        continue
      }
      const existingTargets =
        kind === "audio"
          ? rows
              .filter((row) => row.audioPeaks)
              .map((row) => ({ id: row.id, name: row.name }))
          : midiTracks.map((track) => ({
              id: String(track.id),
              name: String(track.name ?? "MIDI"),
            }))
      const targetTracks: Array<{ id: string; name: string }> = []
      const seen = new Set<string>()
      for (const target of [...selectedTargets, ...existingTargets]) {
        if (seen.has(target.id)) continue
        if (kind === "midi" && !midiTrackIds.includes(target.id)) continue
        seen.add(target.id)
        targetTracks.push(target)
      }
      groups.forEach((group, index) => {
        const existingTarget = targetTracks[index]
        if (existingTarget) {
          targetFor.push({
            group,
            trackId: existingTarget.id,
            trackName: existingTarget.name,
          })
        } else if (kind === "audio") {
          const id = ensureNewAudioTrack()
          targetFor.push({
            group,
            trackId: id,
            trackName: group.sourceTrackName,
          })
        } else {
          const id = ensureNewMidiTrack()
          targetFor.push({
            group,
            trackId: id,
            trackName: group.sourceTrackName,
          })
        }
      })
    }
    if (targetFor.length === 0) return false
    const audioIntervals = new Map<string, Array<{ start: number; end: number }>>()
    const midiIntervals = new Map<string, Array<{ start: number; end: number }>>()
    const addAudioInterval = (trackId: string, start: number, end: number) => {
      const list = audioIntervals.get(trackId)
      if (list) list.push({ start, end })
      else audioIntervals.set(trackId, [{ start, end }])
    }
    const addMidiInterval = (trackId: string, start: number, end: number) => {
      const list = midiIntervals.get(trackId)
      if (list) list.push({ start, end })
      else midiIntervals.set(trackId, [{ start, end }])
    }
    for (const target of targetFor) {
      if (target.group.kind === "audio") {
        for (const zone of tab.audioZones ?? []) {
          if (audioZoneTrackId(zone) !== target.trackId) continue
          addAudioInterval(
            target.trackId,
            audioZoneStart(zone),
            audioZoneEndTick(zone),
          )
        }
      } else {
        for (const clip of tab.midiClips?.[target.trackId] ?? []) {
          addMidiInterval(
            target.trackId,
            clip.startTick,
            clip.startTick + clip.lengthTick,
          )
        }
      }
    }
    let anchor = anchorStart
    for (let iteration = 0; iteration < 10000; iteration += 1) {
      let next = anchor
      for (const target of targetFor) {
        for (const item of target.group.items) {
          const itemStart = anchor + item.relativeStart
          if (target.group.kind === "audio" && item.audioZone) {
            const end = secondsToTick(
              secondsAtTick(itemStart) +
                audioZoneLength(item.audioZone),
            )
            for (const existing of audioIntervals.get(target.trackId) ?? []) {
              if (itemStart < existing.end - 0.5 && end > existing.start + 0.5) {
                next = Math.max(next, existing.end - item.relativeStart)
              }
            }
          } else if (target.group.kind === "midi" && item.midiClip) {
            const end = itemStart + item.midiClip.lengthTick
            for (const existing of midiIntervals.get(target.trackId) ?? []) {
              if (itemStart < existing.end - 0.5 && end > existing.start + 0.5) {
                next = Math.max(next, existing.end - item.relativeStart)
              }
            }
          }
        }
      }
      if (Math.abs(next - anchor) < 1e-6) break
      anchor = Math.ceil(next)
    }
    const pastedAudio: AudioZoneEntry[] = []
    const pastedMidi: Array<{ trackId: string; clip: MidiClip }> = []
    const pastedSelection: SelectedClip[] = []
    for (const target of targetFor) {
      for (const item of target.group.items) {
        const targetStart = anchor + item.relativeStart
        if (item.audioZone) {
          const cloned = cloneAudioClipWithNewIds(
            item.audioZone,
            target.trackId,
            target.trackName,
          )
          const shifted = shiftAudioClipTree(
            cloned,
            targetStart - audioZoneStart(cloned),
          )
          pastedAudio.push(shifted)
          pastedSelection.push({ kind: "audio", zoneId: shifted.id })
        } else if (item.midiClip) {
          const clip = cloneMidiClips([item.midiClip])[0]
          clip.id = newClipId()
          clip.startTick = targetStart
          pastedMidi.push({ trackId: target.trackId, clip })
          pastedSelection.push({
            kind: "midi",
            trackId: target.trackId,
            clipId: clip.id,
          })
        }
      }
    }
    if (pastedAudio.length === 0 && pastedMidi.length === 0) return false
    const prepared = ensureMidiClipsInTab({
      ...tab,
      song: songStore.song,
    })
    const clipsMap: MidiClipMap = { ...(prepared.midiClips ?? {}) }
    if (pastedMidi.length > 0) {
      for (const entry of pastedMidi) {
        const list = clipsMap[entry.trackId] ?? []
        clipsMap[entry.trackId] = list
      }
    }
    const tracksById = new Map(
      ((songStore.song.tracks ?? []) as any[]).map((track) => [
        String(track.id),
        track,
      ]),
    )
    if (pastedMidi.length > 0) {
      for (const target of targetFor) {
        if (target.group.kind !== "midi") continue
        if (clipsMap[target.trackId] === undefined) {
          clipsMap[target.trackId] = []
        }
      }
      for (const entry of pastedMidi) {
        const list = clipsMap[entry.trackId] ?? []
        clipsMap[entry.trackId] = [...list, entry.clip]
      }
      for (const [trackId, track] of tracksById) {
        if (!clipsMap[trackId]) continue
        if (!pastedMidi.some((entry) => entry.trackId === trackId)) continue
        rebuildTrackNoteEventsFromClips(track, clipsMap[trackId] ?? [])
      }
    }
    const snapshot = songToSnapshot(songStore.song)
    const nextAudioZones = [...(tab.audioZones ?? []), ...pastedAudio]
    setTabs((ts) =>
      ts.map((item) => {
        if (item.id !== tab.id) return item
        return {
          ...item,
          ...(pastedMidi.length > 0
            ? { midiClips: clipsMap, midi: snapshot }
            : {}),
          ...(pastedAudio.length > 0
            ? { audioZones: nextAudioZones }
            : {}),
        }
      }),
    )
    if (pastedMidi.length > 0) setMidiRev((value) => value + 1)
    setSelectedClips(pastedSelection)
    pushTimelineHistory("粘贴片段", before)
    return true
  }
  const captureTimelineClipboard = (): TimelineClipboard | null => {
    const sel = editSelRef.current
    if (!sel || sel.b - sel.a <= 0.5) return null
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return null
    const targets = editTargets()
    const prepared = ensureMidiClipsInTab({ ...curTab, song: songStore.song })
    const a = sel.a
    const b = sel.b
    const audio: TimelineAudioClip[] = []
    const usedNames = new Set((prepared.audioZones ?? []).map((z) => z.name))
    for (const z of prepared.audioZones ?? []) {
      if (!targets.zoneIds.includes(z.id)) continue
      const parts = splitAudioZoneAtTicks(z, [a, b], usedNames)
      for (const p of parts) {
        if (audioZoneStart(p) < a - 0.5 || audioZoneEndTick(p) > b + 0.5) continue
        audio.push({
          name: p.name,
          blob: p.blob,
          peaks: p.peaks,
          duration: p.duration,
          startTick: audioZoneStart(p) - a,
          offsetSec: audioZoneOffset(p),
          lengthSec: audioZoneLength(p),
        })
      }
    }
    const midi: TimelineMidiTrackClip[] = []
    const clipsMap = prepared.midiClips ?? {}
    for (const tid of targets.trackIds) {
      const clips = clipsMap[tid]
      if (!clips) continue
      const split = splitMidiClipsAt(splitMidiClipsAt(clips, a), b)
      const inside = clipsInsideRange(split, a, b).map((c) => ({
        startTick: c.startTick - a,
        lengthTick: c.lengthTick,
        notes: c.notes.map((n) => ({ ...n })),
      }))
      if (inside.length > 0) midi.push({ trackId: tid, clips: inside })
    }
    if (audio.length === 0 && midi.length === 0) return null
    return { tabId: activeTabRef.current ?? "", fromTick: a, toTick: b, audio, midi }
  }
  const pasteTimelineClipboardAt = (clip: TimelineClipboard, destRaw: number): boolean => {
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab || clip.tabId !== curTab.id) return false
    const dest = Math.max(0, Math.round(destRaw))
    let changed = false
    if (clip.audio.length > 0) {
      const usedNames = new Set((curTab.audioZones ?? []).map((z) => z.name))
      const additions: AudioZoneEntry[] = clip.audio.map((c) => ({
        id: newAudioZoneId(),
        name: uniqueAudioName(c.name, usedNames),
        blob: c.blob,
        peaks: c.peaks,
        duration: c.duration,
        startTick: Math.max(0, dest + c.startTick),
        offsetSec: c.offsetSec,
        lengthSec: c.lengthSec,
      }))
      setTabs((ts) =>
        ts.map((t) =>
          t.id === curTab.id ? { ...t, audioZones: [...(t.audioZones ?? []), ...additions] } : t,
        ),
      )
      changed = true
    }
    const midiByTrack = new Map(clip.midi.map((m) => [m.trackId, m.clips]))
    const existingTrackIds = new Set(
      ((songStore.song.tracks ?? []) as any[])
        .filter((tr) => !tr.isConductorTrack)
        .map((tr) => String(tr.id)),
    )
    const trackIds = [...midiByTrack.keys()].filter((id) => existingTrackIds.has(id))
    if (trackIds.length > 0) {
      const midiChanged = applyMidiClipsEdit({ trackIds }, (clips, trackId) => {
        const source = midiByTrack.get(trackId)
        if (!source || source.length === 0) return clips
        const additions: MidiClip[] = source.map((c) => ({
          id: newClipId(),
          startTick: Math.max(0, dest + c.startTick),
          lengthTick: c.lengthTick,
          notes: c.notes.map((n) => ({ ...n })),
        }))
        return [...clips, ...additions].sort((a, b) => a.startTick - b.startTick)
      })
      changed = midiChanged || changed
    }
    return changed
  }
  const copyTimelineSelection = (): boolean => {
    if (isPlaying || localZone) return false
    const clip = captureTimelineClipboard()
    if (!clip) return false
    timelineClipboardRef.current = clip
    setTimelineClipboardVersion((v) => v + 1)
    return true
  }
  const pasteTimelineAt = (destRaw: number): boolean => {
    if (isPlaying || localZone) return false
    const clip = timelineClipboardRef.current
    if (!clip || clip.tabId !== activeTabRef.current) return false
    const before = captureTimelineSnapshot()
    if (!before) return false
    const changed = pasteTimelineClipboardAt(clip, destRaw)
    if (changed) {
      pushTimelineHistory("粘贴", before)
      setEditSel({ a: destRaw, b: destRaw + Math.max(0, clip.toTick - clip.fromTick) })
    }
    return changed
  }
  const duplicateTimelineSelection = (): boolean => {
    if (isPlaying || localZone) return false
    const sel = editSelRef.current
    if (!sel || sel.b - sel.a <= 0.5) return false
    const clip = captureTimelineClipboard()
    if (!clip) return false
    const before = captureTimelineSnapshot()
    if (!before) return false
    const changed = pasteTimelineClipboardAt(clip, sel.b)
    if (changed) {
      pushTimelineHistory("创建副本", before)
      setEditSel({ a: sel.b, b: sel.b + (sel.b - sel.a) })
    }
    return changed
  }
  const editCutSelection = () => {
    const sel = editSelRef.current
    if (!sel) return false
    const before = captureTimelineSnapshot()
    if (!before) return false
    const targets = editTargets()
    const ticks = sel.b - sel.a > 0.5 ? [sel.a, sel.b] : [sel.a]
    const audioChanged = applyAudioZonesEdit(targets, (zones, targetSet) => {
      const used = new Set(zones.map((z) => z.name))
      let changed = false
      const next = zones.flatMap((z) => {
        if (!targetSet.has(z.id)) return [z]
        const parts = splitAudioZoneAtTicks(z, ticks, used)
        if (parts.length !== 1 || parts[0] !== z) changed = true
        return parts
      })
      return changed ? next : zones
    })
    const midiChanged = applyMidiClipsEdit(targets, (clips) => {
      let next = clips
      for (const t of ticks) next = splitMidiClipsAt(next, t)
      return next
    })
    const changed = audioChanged || midiChanged
    if (changed) pushTimelineHistory("切割", before)
    return changed
  }
  const editMoveSelection = (delta: number): number => {
    const sel = editSelRef.current
    if (!sel || Math.abs(delta) < 0.5) return 0
    const before = captureTimelineSnapshot()
    if (!before) return 0
    const targets = editTargets()
    let midiDelta = 0
    applyMidiClipsEdit(targets, (clips) => {
      const res = moveMidiClipsInRange(clips, sel.a, sel.b, delta)
      if (res.delta !== 0) midiDelta = res.delta
      return res.clips
    })
    // Audio and MIDI rows can both be targeted when nothing is selected on the
    // left. Move both by the same delta; previously audio was skipped whenever
    // any MIDI clip moved, which changed their relative alignment.
    const audioDelta = midiDelta !== 0 ? midiDelta : delta
    let audioUsed = 0
    applyAudioZonesEdit(targets, (zones, targetSet) => {
      if (targetSet.size === 0) return zones
      const used = new Set(zones.map((z) => z.name))
      const expanded = zones.map((z) => (targetSet.has(z.id) ? splitAudioZoneAtTicks(z, [sel.a, sel.b], used) : [z]))
      const moving = expanded.flatMap((parts, idx) =>
        targetSet.has(zones[idx].id)
          ? parts.filter(
              (p) => audioZoneStart(p) >= sel.a - 0.5 && audioZoneEndTick(p) <= sel.b + 0.5,
            )
          : [],
      )
      if (moving.length === 0) return zones
      const minStart = Math.min(...moving.map((p) => audioZoneStart(p)))
      const d = Math.round(Math.max(audioDelta, -minStart))
      if (d === 0) return zones
      const movingSet = new Set(moving)
      const next = expanded.flatMap((parts) =>
        parts.map((p) => {
          if (!movingSet.has(p)) return p
          const moved = { ...p, startTick: Math.max(0, audioZoneStart(p) + d) }
          delete moved.parts
          return moved
        }),
      )
      audioUsed = d
      return next
    })
    const used = midiDelta !== 0 ? midiDelta : audioUsed
    if (used !== 0) pushTimelineHistory("移动", before)
    return used
  }
  const editScaleSelection = (newEndRaw: number) => {
    const sel = editSelRef.current
    if (!sel || sel.b - sel.a <= 0.5) return { end: sel ? sel.b : 0, changed: false }
    const before = captureTimelineSnapshot()
    if (!before) return { end: sel.b, changed: false }
    const newEnd = Math.max(sel.a + 1, Math.round(newEndRaw))
    const targets = editTargets()
    let actualEnd = sel.b
    let midiChanged = false
    applyMidiClipsEdit(targets, (clips) => {
      const res = scaleMidiClipsInRange(clips, sel.a, sel.b, newEnd)
      if (res.clips !== clips) {
        actualEnd = res.newEnd
        midiChanged = true
      }
      return res.clips
    })
    // 音频：只做非破坏性裁剪（拖拽后的末端 = 选区末端）；不变速、不改音高
    const audioChanged = applyAudioZonesEdit(targets, (zones, targetSet) => {
      let changed = false
      const next = zones.map((z) => {
        if (!targetSet.has(z.id)) return z
        const zs = audioZoneStart(z)
        const ze = audioZoneEndTick(z)
        if (!(ze > sel.a + 0.5 && zs < sel.b - 0.5)) return z
        if (newEnd <= zs + 0.5) return z
        const maxLen = Math.max(0, z.duration - audioZoneOffset(z))
        const desired = secondsAtTick(newEnd) - secondsAtTick(zs)
        const len = clamp(desired, Math.min(0.02, maxLen), maxLen)
        if (Math.abs(len - audioZoneLength(z)) < 0.0005) return z
        changed = true
        const trimmed = { ...z, lengthSec: len }
        delete trimmed.parts
        return trimmed
      })
      return changed ? next : zones
    })
    const changed = midiChanged || audioChanged
    if (changed) pushTimelineHistory("放缩", before)
    return { end: actualEnd, changed }
  }
  const hideEditGhost = () => {
    if (editGhostRef.current) editGhostRef.current.style.display = "none"
  }
  const restoreTimelineSnapshot = (snap: TimelineClipSnapshot) => {
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return
    const restoredSong = snap.song ? Song.deserialize(snap.song) : null
    const activeSong = restoredSong ?? songStore.song
    const trackList = ((activeSong.tracks ?? []) as any[]).filter((t) => !t.isConductorTrack)
    for (const track of trackList) {
      const tid = String(track.id)
      if (!Object.prototype.hasOwnProperty.call(snap.midiClips, tid)) continue
      rebuildTrackNoteEventsFromClips(track, snap.midiClips[tid] ?? [])
    }
    if (snap.cc64) {
      for (const track of trackList) {
        const tid = String(track.id)
        if (!Object.prototype.hasOwnProperty.call(snap.cc64, tid)) continue
        const current = ((track.getEvents?.() ?? []) as any[]).filter(
          (e) =>
            e.type === "channel" &&
            e.subtype === "controller" &&
            e.controllerType === SUSTAIN_CONTROLLER_TYPE,
        )
        if (current.length > 0) {
          track.removeEvents(current.map((e) => e.id))
        }
        const restored = snap.cc64[tid] ?? []
        if (restored.length > 0) {
          track.addEvents(
            restored.map((event) => ({
              type: "channel",
              subtype: "controller",
              tick: Math.max(0, Math.round(event.tick)),
              controllerType: SUSTAIN_CONTROLLER_TYPE,
              value: Math.max(0, Math.min(127, Math.round(event.value))),
            })),
          )
        }
      }
    }
    if (snap.trackColors) {
      for (const track of trackList) {
        const tid = String(track.id)
        if (!Object.prototype.hasOwnProperty.call(snap.trackColors, tid)) continue
        const color = snap.trackColors[tid]
        applyTrackColor(
          track,
          color
            ? { red: color.red, green: color.green, blue: color.blue, alpha: color.alpha }
            : null,
        )
      }
    }
    if (restoredSong) setSong(restoredSong)
    if (snap.groups !== undefined) {
      setGroups(snap.groups ? snap.groups.map((group) => [...group]) : null)
    }
    const snapshot = songToSnapshot(activeSong)
    const currentTiming = curTab.timing ?? activeTimingRef.current
    const restoredTiming = snap.timing
      ? (JSON.parse(JSON.stringify(snap.timing)) as ProjectTiming)
      : {
          ...currentTiming,
          anchors: snap.timingAnchors,
        }
    if (snap.timing) activeTimingRef.current = restoredTiming
    setTabs((ts) =>
      ts.map((t) =>
        t.id === curTab.id
          ? {
              ...t,
              audioZones: snap.audioZones,
              midiClips: snap.midiClips,
              song: activeSong,
              midi: snapshot,
              timing: restoredTiming,
            }
          : t,
      ),
    )
    setMidiRev((v) => v + 1)
    setSelectedClips(snap.clipSelection ?? [])
    clearLocalNoteSelectionState()
    midiDragRef.current = null
    pedalDragRef.current = null
    pedalPreviewRef.current = null
    pedalHoverRef.current = null
    selectedPedalIdsRef.current = new Set()
    setSelectedPedalIds(new Set())
    editDragRef.current = null
    editModeRef.current = null
    hideEditGhost()
    editSelRef.current = snap.selection ? { a: snap.selection.a, b: snap.selection.b } : null
    if (snap.localZone !== undefined) {
      setLocalZone(snap.localZone)
    }
    setActiveGroupMemberId(null)
    setMemberPaletteOpenId(null)
  }
  const undoTimelineEdit = () => {
    if (isPlaying || editDragRef.current || editModeRef.current || boundaryDragRef.current) return false
    const entry = timelineUndoRef.current.pop()
    if (!entry) return false
    const after = captureTimelineSnapshot(entry.before.timing !== undefined, {
      includeSong: entry.before.song !== undefined,
      includeLocalZone: entry.before.localZone !== undefined,
    })
    if (!after) {
      timelineUndoRef.current.push(entry)
      return false
    }
    timelineRedoRef.current.push({ ...entry, after })
    restoreTimelineSnapshot(entry.before)
    return true
  }
  const redoTimelineEdit = () => {
    if (isPlaying || editDragRef.current || editModeRef.current || boundaryDragRef.current) return false
    const entry = timelineRedoRef.current.pop()
    if (!entry) return false
    timelineUndoRef.current.push({
      label: entry.label,
      before: entry.before,
      seq: entry.seq,
    })
    restoreTimelineSnapshot(entry.after)
    return true
  }
  const showEditGhost = (a: number, b: number) => {
    const g = editGhostRef.current
    const wrap = wrapRef.current
    if (!g || !wrap) return
    const ppt = pxPerTick()
    const scrollPx = clamp(scrollRef.current, 0, Math.max(0, data.current.totalTicks - visibleTicks())) * ppt
    const xa = PAD_L + a * ppt - scrollPx
    const xb = PAD_L + b * ppt - scrollPx
    g.style.display = "block"
    g.style.transform = `translate3d(${xa}px, 0, 0)`
    g.style.width = `${Math.max(0, xb - xa)}px`
  }
  const seekFromRuler = (clientX: number) => {
    seekTo(tickFromClientX(clientX))
  }
  const beginRulerSeek = (clientX: number) => {
    seekFromRuler(clientX)
    const onMove = (ev: any) => seekFromRuler(ev.clientX)
    const onUp = () => {
      window.removeEventListener("mousemove", onMove)
      window.removeEventListener("mouseup", onUp)
    }
    window.addEventListener("mousemove", onMove)
    window.addEventListener("mouseup", onUp)
  }
  const rowAtClientY = (clientY: number) => {
    const rect = wrapRef.current?.getBoundingClientRect()
    if (!rect) return null
    const y = clientY - rect.top + scrollYRef.current
    for (const row of data.current.rows) {
      if (y >= row.top && y <= row.top + row.height) return row
    }
    return null
  }
  const clipHitAtPointer = (clientX: number, clientY: number) => {
    const row = rowAtClientY(clientY)
    if (!row) return { row: null, clip: null, edge: null as "left" | "right" | null }
    const tick = tickFromClientX(clientX)
    const rect = wrapRef.current?.getBoundingClientRect()
    const ppt = pxPerTick()
    const toX = (value: number) =>
      (rect?.left ?? 0) +
      PAD_L +
      value * ppt -
      scrollRef.current * ppt
    if (row.audioPeaks) {
      for (const zone of row.audioClips ?? []) {
        const start = audioZoneStart(zone)
        const end = audioZoneEndTick(zone)
        if (tick < start - 0.5 || tick > end + 0.5) continue
        const leftDistance = Math.abs(clientX - toX(start))
        const rightDistance = Math.abs(clientX - toX(end))
        const edge =
          Math.min(leftDistance, rightDistance) <= 7
            ? leftDistance <= rightDistance
              ? "left"
              : "right"
            : null
        return {
          row,
          clip: { kind: "audio" as const, zoneId: zone.id },
          edge,
        }
      }
    } else {
      for (const clip of row.clips ?? []) {
        if (tick < clip.startTick - 0.5 || tick > clip.endTick + 0.5) continue
        const leftDistance = Math.abs(clientX - toX(clip.startTick))
        const rightDistance = Math.abs(clientX - toX(clip.endTick))
        const edge =
          Math.min(leftDistance, rightDistance) <= 7
            ? leftDistance <= rightDistance
              ? "left"
              : "right"
            : null
        return {
          row,
          clip: {
            kind: "midi" as const,
            trackId: clip.trackId,
            clipId: clip.id,
          },
          edge,
        }
      }
    }
    return { row, clip: null, edge: null as "left" | "right" | null }
  }
  const applyEditClickAt = (clientX: number, clientY: number) => {
    const tick = snapTickToWhiteMeasure(tickFromClientX(clientX))
    activateMeasureForTick(tick)
    editSelRef.current = { a: tick, b: tick }
    setEditSel({ a: tick, b: tick })
    const row = rowAtClientY(clientY)
    if (row) setSelectedTracks([row.id])
  }
  const showClipGhost = (rowId: string, start: number, end: number) => {
    const ghost = clipGhostRef.current
    if (!ghost) return
    const row = data.current.rows.find((item) => item.id === rowId)
    if (!row) return
    const ppt = pxPerTick()
    const x = PAD_L + start * ppt - scrollRef.current * ppt
    const y = row.top - scrollYRef.current
    ghost.style.display = "block"
    ghost.style.transform = `translate3d(${x}px, ${y}px, 0)`
    ghost.style.width = `${Math.max(1, (end - start) * ppt)}px`
    ghost.style.height = `${Math.max(1, row.height)}px`
  }
  const hideClipGhost = () => {
    if (clipGhostRef.current) clipGhostRef.current.style.display = "none"
  }
  const clipDragPreview = (drag: ClipDragInfo, clientX: number) => {
    if (drag.mode === "move") {
      const rawDelta = tickFromClientX(clientX) - drag.startTick
      const snapped = snapMoveDelta(rawDelta, drag.selection)
      const delta = Math.round(
        resolveClipMoveDelta(snapped, false, drag.selection),
      )
      const primary = drag.primary
      const interval = clipIntervalByRef(primary)
      if (!interval) return { delta, ghost: null }
      return {
        delta,
        ghost: {
          rowId: drag.rowId,
          start: interval.start + delta,
          end: interval.end + delta,
        },
      }
    }
    const geometry = computeResizeGeometry(
      drag.primary,
      drag.mode,
      tickFromClientX(clientX),
    )
    if (!geometry) return { delta: 0, ghost: null }
    return {
      delta: 0,
      ghost: {
        rowId: drag.rowId,
        start: drag.mode === "resize-left" ? geometry.start : geometry.interval.start,
        end: drag.mode === "resize-right" ? geometry.end : geometry.interval.end,
      },
    }
  }
  const onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return
    if (activeZone && localLayout) {
      onLocalMidiMouseDown(e)
      return
    }
    if (!localZone) {
      clearMeasureSelection()
      setEditMenu(null)
      editModeRef.current = null
      editDragRef.current = null
      hideEditGhost()
      hideClipGhost()
      const hit = clipHitAtPointer(e.clientX, e.clientY)
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl) {
        if (hit.clip) {
          const key = selectedClipKey(hit.clip)
          const previous = selectedClipsRef.current
          const next = previous.some((clip) => selectedClipKey(clip) === key)
            ? previous.filter((clip) => selectedClipKey(clip) !== key)
            : [...previous, hit.clip]
          selectedClipsRef.current = next
          setSelectedClips(next)
          if (hit.row) setSelectedTracks([hit.row.id])
        } else {
          applyEditClickAt(e.clientX, e.clientY)
        }
        return
      }
      if (hit.clip && hit.row) {
        const key = selectedClipKey(hit.clip)
        const wasSelected = selectedClipsRef.current.some(
          (clip) => selectedClipKey(clip) === key,
        )
        let selection = selectedClipsRef.current
        if (e.detail >= 2) {
          selection = [hit.clip]
          selectedClipsRef.current = selection
          setSelectedClips(selection)
        } else if (!wasSelected) {
          selectedClipsRef.current = []
          setSelectedClips([])
          applyEditClickAt(e.clientX, e.clientY)
          return
        }
        setSelectedTracks([hit.row.id])
        if (!isPlaying) {
          const before = captureTimelineSnapshot()
          if (!before) return
          clipDragRef.current = {
            mode:
              hit.edge === "left"
                ? "resize-left"
                : hit.edge === "right"
                  ? "resize-right"
                  : "move",
            startX: e.clientX,
            startY: e.clientY,
            lastX: e.clientX,
            lastY: e.clientY,
            startTick: tickFromClientX(e.clientX),
            primary: hit.clip,
            selection,
            rowId: hit.row.id,
            before,
            moved: false,
          }
          if (hit.edge && wrapRef.current) {
            wrapRef.current.style.cursor = "ew-resize"
          }
          e.preventDefault()
        } else {
          applyEditClickAt(e.clientX, e.clientY)
        }
        return
      }
      selectedClipsRef.current = []
      setSelectedClips([])
      applyEditClickAt(e.clientX, e.clientY)
      return
    }
    clearMeasureSelection()
    setEditMenu(null)
    const tick = snapEditTick(tickFromClientX(e.clientX), e.altKey)
    const ppt = pxPerTick()
    const sel = editSelRef.current
    const scopeRect = wrapRef.current?.getBoundingClientRect()
    // 右键菜单选过「移动 / 放缩」：接下来直接拖动
    const armed = editModeRef.current
    if (armed && sel && sel.b - sel.a > 0.5 && !isPlaying) {
      const snapMeasure = measureAtTick(armed.kind === "move" ? sel.a : sel.b)
      activeSegmentMeasureRef.current = snapMeasure
      setActiveSegmentMeasure(snapMeasure)
      editDragRef.current = {
        kind: armed.kind,
        startX: e.clientX,
        startA: sel.a,
        startB: sel.b,
        snapMeasure,
        moved: false,
        lastDelta: 0,
        lastEnd: sel.b,
      }
      hideEditGhost()
      return
    }
    // 已有选区：拖动选区内部 = 移动；拖选区右边 = 放缩 / 裁剪
    if (sel && sel.b - sel.a > 0.5 && scopeRect && !isPlaying) {
      const xa = scopeRect.left + PAD_L + sel.a * ppt - scrollRef.current * ppt
      const xb = scopeRect.left + PAD_L + sel.b * ppt - scrollRef.current * ppt
      if (Math.abs(e.clientX - xb) <= 6) {
        const snapMeasure = measureAtTick(sel.b)
        activeSegmentMeasureRef.current = snapMeasure
        setActiveSegmentMeasure(snapMeasure)
        editDragRef.current = {
          kind: "scale",
          startX: e.clientX,
          startA: sel.a,
          startB: sel.b,
          snapMeasure,
          moved: false,
          lastDelta: 0,
          lastEnd: sel.b,
        }
        hideEditGhost()
        return
      }
      if (e.clientX >= xa - 2 && e.clientX <= xb - 6) {
        const snapMeasure = measureAtTick(sel.a)
        activeSegmentMeasureRef.current = snapMeasure
        setActiveSegmentMeasure(snapMeasure)
        editDragRef.current = {
          kind: "move",
          startX: e.clientX,
          startA: sel.a,
          startB: sel.b,
          snapMeasure,
          moved: false,
          lastDelta: 0,
          lastEnd: sel.b,
        }
        hideEditGhost()
        return
      }
    }
    // 新建时间选区（单击 = 编辑光标）
    editModeRef.current = null
    activateMeasureForTick(tick)
    editDragRef.current = {
      kind: "select",
      startX: e.clientX,
      startA: tick,
      startB: tick,
      moved: false,
      lastDelta: 0,
      lastEnd: tick,
    }
    setEditSel({ a: tick, b: tick })
    hideEditGhost()
  }
  const onMouseMove = (e: MouseEvent) => {
    const wrap = wrapRef.current
    if (midiDragRef.current) {
      onLocalMidiMouseMove(e)
      return
    }
    if (activeZone && localLayout) {
      const p = localPoint(e.clientX, e.clientY)
      const yWorld = p.y + scrollYRef.current
      const inPitchArea =
        p.y < localLaneTop() &&
        yWorld >= localLayout.yTop &&
        yWorld <
          localLayout.yTop +
            localLayout.rowH * (localLayout.hi - localLayout.lo + 1)
      localHoverPitchRef.current = inPitchArea
        ? clamp(
            localLayout.hi -
              Math.floor((yWorld - localLayout.yTop) / localLayout.rowH),
            0,
            127,
          )
        : null
      if (wrap) {
        let cursor = ""
        if (!isPlaying && localMidiEditable && inPitchArea) {
            const hit = localHitNote(p.x, p.y)
            if (hit) {
              const r = localNoteRect(hit)
              if (p.x >= r.x + r.w - 6) cursor = "ew-resize"
            }
        }
        if (wrap.style.cursor !== cursor) wrap.style.cursor = cursor
      }
      return
    }
    const clipDrag = clipDragRef.current
    if (!clipDrag && !localZone) {
      const hit = clipHitAtPointer(e.clientX, e.clientY)
      const nextKey = hit.clip ? selectedClipKey(hit.clip) : null
      if (hoveredClipKeyRef.current !== nextKey) {
        hoveredClipKeyRef.current = nextKey
        setHoveredClip(hit.clip)
      }
      if (wrap && !boundaryDragRef.current) {
        let cursor = ""
        if (!isPlaying) {
          if (hit.edge) {
            cursor = "ew-resize"
          } else if (editModeRef.current?.kind === "scale") {
            cursor = "ew-resize"
          } else if (!hit.clip) {
            const sel = editSelRef.current
            if (sel && sel.b - sel.a > 0.5) {
              const ppt = pxPerTick()
              const xb =
                wrap.getBoundingClientRect().left +
                PAD_L +
                sel.b * ppt -
                scrollRef.current * ppt
              if (Math.abs(e.clientX - xb) <= 6) cursor = "ew-resize"
            }
          }
        }
        if (wrap.style.cursor !== cursor) wrap.style.cursor = cursor
      }
    }
    if (clipDrag) {
      clipDrag.lastX = e.clientX
      clipDrag.lastY = e.clientY
      if (
        Math.abs(e.clientX - clipDrag.startX) > 2 ||
        Math.abs(e.clientY - clipDrag.startY) > 2
      ) {
        clipDrag.moved = true
      }
      if (clipDrag.moved) {
        const preview = clipDragPreview(clipDrag, e.clientX)
        if (preview.ghost) {
          showClipGhost(
            preview.ghost.rowId,
            preview.ghost.start,
            preview.ghost.end,
          )
        }
      }
      return
    }
    const d = editDragRef.current
    if (!d) return
    const ppt = pxPerTick()
    const rawDelta = (e.clientX - d.startX) / ppt
    if (d.kind === "select") {
      if (Math.abs(e.clientX - d.startX) > 2) d.moved = true
      if (d.moved) {
        const b = snapEditTick(tickFromClientX(e.clientX), e.altKey)
        setEditSel({ a: d.startA, b })
      }
      return
    }
    if (d.kind === "move") {
      const newA = e.altKey
        ? Math.round(d.startA + rawDelta)
        : snapToGridTick(d.startA + rawDelta, d.snapMeasure)
      const delta = Math.max(newA - d.startA, -Math.floor(d.startA))
      d.lastDelta = delta
      d.moved = Math.abs(delta) > 0
      showEditGhost(d.startA + delta, d.startB + delta)
      return
    }
    if (d.kind === "scale") {
      const rawEnd = e.altKey
        ? Math.round(d.startB + rawDelta)
        : snapToGridTick(d.startB + rawDelta, d.snapMeasure)
      const end = Math.max(d.startA + 1, rawEnd)
      d.lastEnd = end
      d.moved = Math.abs(end - d.startB) > 0
      showEditGhost(d.startA, end)
    }
  }
  const onMouseUp = (e?: MouseEvent) => {
    if (midiDragRef.current) {
      onLocalMidiMouseUp()
      return
    }
    if (activeZone && localLayout) return
    const clipDrag = clipDragRef.current
    if (clipDrag) {
      clipDragRef.current = null
      hideClipGhost()
      const finalX = e?.clientX ?? clipDrag.lastX
      const finalY = e?.clientY ?? clipDrag.lastY
      if (!clipDrag.moved) {
        applyEditClickAt(finalX, finalY)
      } else if (clipDrag.mode === "move") {
        const preview = clipDragPreview(clipDrag, finalX)
        if (preview.delta !== 0) {
          const changed = applyMoveClips(clipDrag.selection, preview.delta)
          if (changed) {
            pushTimelineHistory("移动片段", clipDrag.before)
          }
        }
      } else {
        const changed = resizePrimaryClip(
          clipDrag.primary,
          clipDrag.mode,
          tickFromClientX(finalX),
        )
        if (changed) {
          pushTimelineHistory("拉伸片段", clipDrag.before)
        }
      }
      setBusy("")
      return
    }
    const d = editDragRef.current
    editDragRef.current = null
    editModeRef.current = null
    hideEditGhost()
    if (!d) return
    if (d.kind === "select") return
    const sel = editSelRef.current
    if (!sel) return
    if (d.kind === "move") {
      if (d.lastDelta === 0) return
      const used = editMoveSelection(d.lastDelta)
      if (used !== 0) setEditSel({ a: sel.a + used, b: sel.b + used })
    } else {
      const newEnd = Math.max(sel.a + 1, d.lastEnd)
      if (Math.abs(newEnd - sel.b) < 1) return
      const result = editScaleSelection(newEnd)
      if (result.changed && Math.abs(result.end - sel.b) >= 1) setEditSel({ a: sel.a, b: result.end })
    }
    setBusy("")
  }
  const onCanvasContextMenu = (e: MouseEvent) => {
    e.preventDefault()
    if (activeZone && localLayout) return
    if (!localZone) return
    if (!wrapRef.current) return
    const tick = snapEditTick(tickFromClientX(e.clientX), e.altKey)
    activateMeasureForTick(tick)
    const sel = editSelRef.current
    if (!(sel && tick >= sel.a - 0.5 && tick <= sel.b + 0.5)) setEditSel({ a: tick, b: tick })
    const cur = editSelRef.current
    setEditMenu({
      x: e.clientX,
      y: e.clientY,
      hasSel: !!cur,
      hasRange: !!cur && cur.b - cur.a > 0.5,
      playing: isPlaying,
    })
    setSelectedAssets([])
  }
  const armEditMode = (kind: "move" | "scale") => {
    setEditMenu(null)
    if (isPlaying) return
    editModeRef.current = { kind }
    setBusy(kind === "move" ? "移动：在画布上左右拖动，Esc 取消" : "放缩：在画布上左右拖动，Esc 取消")
  }

  // ---------------------------------------------------------------- 分部视图 MIDI 编辑
  const localMidiEditable = !!(activeZone && localLayout && !activeZone.id.includes("+"))
  const localGroupSelectable = !!(activeZone && localLayout && activeZone.id.includes("+"))
  const localNoteEvents = (track: any) =>
    ((track?.getEvents?.() ?? []) as any[]).filter((e) => e.type === "channel" && e.subtype === "note")
  const localNoteData = (track: any): LocalNoteData[] =>
    localNoteEvents(track).map((e) => ({
      tick: e.tick,
      duration: e.duration,
      noteNumber: e.noteNumber,
      velocity: e.velocity ?? 100,
      ...(e.staccato ? { staccato: true } : {}),
    }))
  const noteDurationSec = (startTick: number, duration: number) =>
    Math.max(0, secondsAtTick(startTick + duration) - secondsAtTick(startTick))
  const noteStaccato = (startTick: number, duration: number, bar: Bar | undefined) =>
    !!bar && bar.snapStepSec > 0 && noteDurationSec(startTick, duration) < bar.snapStepSec / 2
  /**
   * Endpoint snapping for a moved note. A movement larger than a quarter snap
   * skips snapping for the whole operation; short notes keep their duration.
   */
  const moveNoteGeometry = (
    startTick: number,
    duration: number,
    rawStartTick: number,
    bar: Bar | undefined,
    free: boolean,
  ) => {
    const rawStart = Math.max(0, Math.round(rawStartTick))
    if (!bar || !(bar.snapStepSec > 0) || free) {
      return {
        tick: rawStart,
        duration,
        staccato: noteStaccato(startTick, duration, bar),
      }
    }
    const short = noteStaccato(startTick, duration, bar)
    const movement = Math.abs(
      secondsAtTick(rawStart) - secondsAtTick(startTick),
    )
    if (movement > bar.snapStepSec / 4) {
      return { tick: rawStart, duration, staccato: short }
    }
    const start = snapToGridTick(rawStart, bar.measure)
    if (short) {
      return { tick: start, duration, staccato: true }
    }
    const end = snapToGridTick(rawStart + duration, bar.measure)
    let nextDuration = Math.max(1, end - start)
    const becameShort = noteStaccato(start, nextDuration, bar)
    if (becameShort) {
      nextDuration = duration
    }
    return {
      tick: start,
      duration: nextDuration,
      staccato: becameShort,
    }
  }
  const createNoteGeometry = (
    rawStartTick: number,
    duration: number,
    bar: Bar | undefined,
    free: boolean,
  ) => {
    const rawStart = Math.max(0, Math.round(rawStartTick))
    const start = free || !bar
      ? rawStart
      : snapToGridTick(rawStart, bar.measure)
    const short = noteStaccato(rawStart, duration, bar)
    if (free || !bar || !(bar.snapStepSec > 0) || short) {
      return { tick: start, duration, staccato: short }
    }
    const end = snapToGridTick(rawStart + duration, bar.measure)
    let nextDuration = Math.max(1, end - start)
    const becameShort = noteStaccato(start, nextDuration, bar)
    if (becameShort) {
      nextDuration = duration
    }
    return {
      tick: start,
      duration: nextDuration,
      staccato: becameShort,
    }
  }
  const replaceTrackNoteEvents = (track: any, notes: LocalNoteData[]) => {
    const old = localNoteEvents(track)
    if (old.length > 0) track.removeEvents(old.map((e) => e.id))
    if (notes.length > 0) {
      track.addEvents(
        notes.map((n) => ({
          type: "channel",
          subtype: "note",
          tick: Math.max(0, Math.round(n.tick)),
          duration: Math.max(1, Math.round(n.duration)),
          noteNumber: Math.max(0, Math.min(127, Math.round(n.noteNumber))),
          velocity: Math.max(1, Math.min(127, Math.round(n.velocity ?? 100))),
          ...(n.staccato ? { staccato: true } : {}),
        })),
      )
    }
  }
  const localPoint = (clientX: number, clientY: number) => {
    const rect = wrapRef.current?.getBoundingClientRect()
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) }
  }
  const localNoteRect = (n: Note) => {
    const L = localLayout!
    const ppt = pxPerTick()
    const scrollPx = scrollRef.current * ppt
    const x = PAD_L + n.tick * ppt - scrollPx
    const w = Math.max(n.duration * ppt - 2, 10)
    const y = L.yTop + (L.hi - n.noteNumber) * L.rowH - L.noteH / 2 - scrollYRef.current
    return { x, y, w, h: L.noteH }
  }
  const localHitNote = (x: number, y: number): Note | null => {
    if (!activeZone) return null
    const notes = activeZone.notes
    for (let i = notes.length - 1; i >= 0; i -= 1) {
      const n = notes[i]
      if (n.id == null) continue
      const r = localNoteRect(n)
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return n
    }
    return null
  }
  const localLaneTop = () => size.h
  const localVelocityFromClientY = (clientY: number) => {
    const canvas = velocityCanvasRef.current
    if (!canvas) return 100
    const rect = canvas.getBoundingClientRect()
    const usable = Math.max(1, rect.height - 12)
    const y = clientY - rect.top
    return Math.max(
      1,
      Math.min(127, Math.round(((rect.height - 6 - y) / usable) * 127)),
    )
  }
  const localHitVelocity = (x: number): Note | null => {
    if (!activeZone) return null
    const ppt = pxPerTick()
    const scrollPx = scrollRef.current * ppt
    let best: Note | null = null
    let bestDist = Infinity
    for (const n of activeZone.notes) {
      if (n.id == null) continue
      const bx = PAD_L + n.tick * ppt - scrollPx
      const d = Math.abs(x - bx)
      if (d <= 6 && d < bestDist) {
        best = n
        bestDist = d
      }
    }
    return best
  }
  const pedalEventsOfTrack = (track: any): any[] =>
    ((track?.getEvents?.() ?? []) as any[]).filter(
      (e) =>
        e.type === "channel" &&
        e.subtype === "controller" &&
        e.controllerType === SUSTAIN_CONTROLLER_TYPE,
    )
  const normalizePedalEventTies = (track: any) => {
    const events = pedalEventsOfTrack(track)
      .slice()
      .sort((a, b) => a.tick - b.tick || a.id - b.id)
    const byTick = new Map<number, any[]>()
    for (const event of events) {
      const list = byTick.get(event.tick)
      if (list) list.push(event)
      else byTick.set(event.tick, [event])
    }
    for (const [tick, list] of byTick) {
      if (list.length < 2) continue
      const desired = [...list].sort((a, b) => {
        const aDown = a.value >= 64 ? 1 : 0
        const bDown = b.value >= 64 ? 1 : 0
        return aDown - bDown || a.id - b.id
      })
      if (desired.every((event, index) => event.id === list[index].id)) {
        continue
      }
      track.removeEvents(list.map((event) => event.id))
      track.addEvents(
        desired.map((event) => ({
          type: "channel",
          subtype: "controller",
          tick,
          controllerType: SUSTAIN_CONTROLLER_TYPE,
          value: event.value,
        })),
      )
    }
  }
  const clearPedalSelection = () => {
    selectedPedalIdsRef.current = new Set()
    setSelectedPedalIds(new Set())
  }
  const setPedalSelection = (ids: Set<number>) => {
    selectedPedalIdsRef.current = ids
    setSelectedPedalIds(ids)
  }
  const selectedPedalIntervals = (): PedalInterval[] =>
    pedalIntervalsRef.current.filter((interval) =>
      selectedPedalIdsRef.current.has(interval.startEventId),
    )
  const refreshPedalSnapshot = () => {
    const snapshot = songToSnapshot(songStore.song)
    setTabs((ts) =>
      ts.map((t) =>
        t.id === activeTabRef.current ? { ...t, midi: snapshot } : t,
      ),
    )
    setMidiRev((v) => v + 1)
  }
  const pedalMeasureInterval = (
    measure: number,
  ): { a: number; b: number } | null => {
    const all = data.current.bars
    const index = all.findIndex((bar) => bar.measure === measure)
    if (index < 0) return null
    const bar = all[index]
    const endTick = all[index + 1]?.tick ?? data.current.totalTicks
    return { a: bar.tick, b: Math.max(bar.tick, endTick) }
  }
  const localPedalTickAtX = (x: number) => {
    const ppt = Math.max(pxPerTick(), 1e-9)
    return clamp(
      scrollRef.current + (x - PAD_L) / ppt,
      0,
      data.current.contentTicks,
    )
  }
  const pedalHitAt = (
    x: number,
  ): { interval: PedalInterval; edge: "start" | "end" | null } | null => {
    if (!showPedalLane) return null
    const ppt = pxPerTick()
    const scrollPx = scrollRef.current * ppt
    const intervals = pedalIntervalsRef.current
    let body: { interval: PedalInterval; edge: null } | null = null
    for (let index = intervals.length - 1; index >= 0; index -= 1) {
      const interval = intervals[index]
      const startX = PAD_L + interval.startTick * ppt - scrollPx
      const endTick =
        interval.endTick === null ? data.current.totalTicks : interval.endTick
      const endX = PAD_L + endTick * ppt - scrollPx
      const left = Math.min(startX, endX)
      const right = Math.max(startX, endX)
      const startDistance = Math.abs(x - startX)
      const endDistance = Math.abs(x - endX)
      if (startDistance <= 6 || endDistance <= 6) {
        return {
          interval,
          edge: startDistance <= endDistance ? "start" : "end",
        }
      }
      if (body === null && x >= left && x <= right) {
        body = { interval, edge: null }
      }
    }
    return body
  }
  const beginPedalWindowCapture = (
    onMove: (event: globalThis.MouseEvent) => void,
    onUp: (event: globalThis.MouseEvent) => void,
  ) => {
    const onWindowMove = (event: globalThis.MouseEvent) => onMove(event)
    const onWindowUp = (event: globalThis.MouseEvent) => {
      cleanup()
      onUp(event)
    }
    const cleanup = () => {
      window.removeEventListener("mousemove", onWindowMove)
      window.removeEventListener("mouseup", onWindowUp)
      pedalDragCleanupRef.current = null
    }
    pedalDragCleanupRef.current?.()
    pedalDragCleanupRef.current = cleanup
    window.addEventListener("mousemove", onWindowMove)
    window.addEventListener("mouseup", onWindowUp)
  }
  const pedalsInMarquee = (x1: number, x2: number): Set<number> => {
    const ppt = pxPerTick()
    const scrollPx = Math.round(scrollRef.current * ppt)
    const loX = Math.min(x1, x2)
    const hiX = Math.max(x1, x2)
    const ids = new Set<number>()
    for (const interval of pedalIntervalsRef.current) {
      const endTick =
        interval.endTick === null ? data.current.totalTicks : interval.endTick
      const startX = PAD_L + interval.startTick * ppt - scrollPx
      const endX = PAD_L + endTick * ppt - scrollPx
      // 与视觉一致：把描边和端点手柄（±2.5px）算进判定范围。
      const left = Math.min(startX, endX) - 3
      const right = Math.max(startX, endX) + 3
      if (right >= loX && left <= hiX) {
        ids.add(interval.startEventId)
      }
    }
    return ids
  }
  const onPedalMarqueeMove = (event: {
    clientX: number
    clientY: number
  }) => {
    const marquee = pedalMarqueeRef.current
    if (!marquee) return
    const p = localPoint(event.clientX, event.clientY)
    marquee.x = p.x
    if (Math.abs(p.x - marquee.startX) > 3) marquee.dragged = true
  }
  const finishPedalMarquee = (event: globalThis.MouseEvent) => {
    const marquee = pedalMarqueeRef.current
    document.body.style.cursor = ""
    if (pedalPanelRef.current) pedalPanelRef.current.style.cursor = "default"
    if (!marquee) return
    onPedalMarqueeMove(event)
    pedalMarqueeRef.current = null
    if (!marquee.dragged) {
      if (marquee.fromEmpty && !marquee.fromHeader) {
        clearPedalSelection()
        setLocalEditPositionAtClientX(event.clientX, event.altKey)
      }
      return
    }
    const marqueeIds = pedalsInMarquee(marquee.startX, marquee.x)
    const next = new Set(marquee.additive ? marquee.startSelection : [])
    for (const id of marqueeIds) next.add(id)
    setPedalSelection(next)
  }
  const onPedalMouseDown = (
    e: MouseEvent,
    p: { x: number },
    options?: { forceEmpty?: boolean; fromHeader?: boolean },
  ) => {
    if (!localMidiEditable || !activeZone || isPlaying) return
    let hit = options?.forceEmpty ? null : pedalHitAt(p.x)
    if (hit && !options?.forceEmpty) {
      const canvas = pedalCanvasRef.current
      if (canvas) {
        const rect = canvas.getBoundingClientRect()
        const canvasY = e.clientY - rect.top
        // 只有画在区间带高度里的点击才算命中区间；上下留白算空白，开始框选。
        if (canvasY < 6 || canvasY > rect.height - 6) hit = null
      }
    }
    const additive = e.ctrlKey || e.metaKey || e.shiftKey
    const startSelection = new Set(selectedPedalIdsRef.current)
    if (!hit) {
      if (!additive) clearPedalSelection()
      pedalMarqueeRef.current = {
        startX: p.x,
        x: p.x,
        additive,
        fromEmpty: true,
        fromHeader: options?.fromHeader === true,
        startSelection,
        dragged: false,
      }
      beginPedalWindowCapture(onPedalMarqueeMove, finishPedalMarquee)
      document.body.style.cursor = "crosshair"
      e.preventDefault()
      return
    }
    const id = hit.interval.startEventId
    if (hit.edge) {
      const next = additive
        ? new Set([...selectedPedalIdsRef.current, id])
        : new Set([id])
      setPedalSelection(next)
      const before = captureTimelineSnapshot()
      if (!before) return
      pedalDragRef.current = {
        interval: hit.interval,
        edge: hit.edge,
        startX: p.x,
        startTick: hit.interval.startTick,
        endTick: hit.interval.endTick ?? data.current.totalTicks,
        before,
        moved: false,
      }
      pedalPreviewRef.current = {
        interval: hit.interval,
        startTick: hit.interval.startTick,
        endTick: hit.interval.endTick,
      }
      beginPedalWindowCapture(onPedalMouseMove, (event) => {
        document.body.style.cursor = ""
        if (pedalPanelRef.current) pedalPanelRef.current.style.cursor = "default"
        finishPedalDrag(event)
      })
      document.body.style.cursor = "ew-resize"
    } else {
      const next = new Set(additive ? selectedPedalIdsRef.current : [])
      if (additive && next.has(id)) next.delete(id)
      else next.add(id)
      setPedalSelection(next)
      pedalMarqueeRef.current = {
        startX: p.x,
        x: p.x,
        additive,
        fromEmpty: false,
        fromHeader: false,
        startSelection,
        dragged: false,
      }
      beginPedalWindowCapture(onPedalMarqueeMove, finishPedalMarquee)
      document.body.style.cursor = "crosshair"
    }
    e.preventDefault()
  }
  const onPedalMouseMove = (e: {
    clientX: number
    clientY: number
    altKey: boolean
  }) => {
    const drag = pedalDragRef.current
    if (!drag) return
    const p = localPoint(e.clientX, e.clientY)
    const rawTick = localPedalTickAtX(p.x)
    const snapped = e.altKey
      ? Math.round(rawTick)
      : snapToGridTick(rawTick, measureAtTick(rawTick))
    if (drag.edge === "start") {
      const originalEnd =
        drag.interval.endTick === null
          ? data.current.totalTicks
          : drag.interval.endTick
      const startTick = Math.max(
        0,
        Math.min(snapped, Math.max(0, originalEnd - 1)),
      )
      pedalPreviewRef.current = {
        interval: drag.interval,
        startTick,
        endTick: drag.interval.endTick,
      }
    } else {
      const endTick = Math.max(
        drag.interval.startTick + 1,
        Math.min(data.current.contentTicks, snapped),
      )
      pedalPreviewRef.current = {
        interval: drag.interval,
        startTick: drag.interval.startTick,
        endTick,
      }
    }
    if (Math.abs(p.x - drag.startX) > 0.5) drag.moved = true
    document.body.style.cursor = "ew-resize"
  }
  const finishPedalDrag = (e?: {
    clientX: number
    clientY: number
    altKey: boolean
  }) => {
    const drag = pedalDragRef.current
    if (!drag) return
    if (e) onPedalMouseMove(e)
    pedalDragRef.current = null
    const preview = pedalPreviewRef.current
    pedalPreviewRef.current = null
    pedalDragCleanupRef.current?.()
    pedalDragCleanupRef.current = null
    document.body.style.cursor = ""
    if (pedalPanelRef.current) pedalPanelRef.current.style.cursor = "default"
    if (!drag.moved || !preview || !activeZone || !localMidiEditable) return
    const track = ((songStore.song.tracks ?? []) as any[]).find(
      (t) => String(t.id) === activeZone.id,
    )
    if (!track) return
    let changed = false
    if (drag.edge === "start") {
      const nextStart = Math.max(0, Math.round(preview.startTick))
      if (nextStart !== drag.interval.startTick) {
        track.updateEvent(drag.interval.startEventId, { tick: nextStart })
        changed = true
      }
    } else {
      const nextEnd = Math.max(
        0,
        Math.round(preview.endTick ?? data.current.contentTicks),
      )
      if (drag.interval.endEventId === null) {
        track.addEvent({
          type: "channel",
          subtype: "controller",
          tick: nextEnd,
          controllerType: SUSTAIN_CONTROLLER_TYPE,
          value: 0,
        })
        changed = true
      } else if (nextEnd !== drag.interval.endTick) {
        track.updateEvent(drag.interval.endEventId, { tick: nextEnd })
        changed = true
      }
    }
    if (!changed) return
    normalizePedalEventTies(track)
    refreshPedalSnapshot()
    pushTimelineHistory("调整踏板", drag.before)
  }
  const deleteSelectedPedalIntervals = () => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const ids = selectedPedalIdsRef.current
    if (ids.size === 0) return
    const intervals = pedalIntervalsRef.current.filter((interval) =>
      ids.has(interval.startEventId),
    )
    if (intervals.length === 0) return
    const track = ((songStore.song.tracks ?? []) as any[]).find(
      (t) => String(t.id) === activeZone.id,
    )
    if (!track) return
    const before = captureTimelineSnapshot()
    if (!before) return
    const eventIds = new Set<number>()
    for (const interval of intervals) {
      for (const id of pedalIntervalEventIds(interval)) eventIds.add(id)
    }
    if (eventIds.size === 0) return
    track.removeEvents([...eventIds])
    normalizePedalEventTies(track)
    refreshPedalSnapshot()
    clearPedalSelection()
    pushTimelineHistory("删除踏板", before)
  }
  const applyQuickPedalToSelectedMeasures = (separatePerMeasure: boolean) => {
    if (!localMidiEditable || !activeZone || isPlaying) return
    const measures = [...selectedMeasuresRef.current].sort((a, b) => a - b)
    if (measures.length === 0) return
    const track = ((songStore.song.tracks ?? []) as any[]).find(
      (t) => String(t.id) === activeZone.id,
    )
    if (!track) return
    const ranges = measures
      .map((measure) => pedalMeasureInterval(measure))
      .filter(
        (range): range is { a: number; b: number } =>
          range !== null && range.b > range.a,
      )
    if (ranges.length === 0) return
    const targetRanges = separatePerMeasure
      ? ranges
      : [{ a: ranges[0].a, b: ranges[ranges.length - 1].b }]
    const before = captureTimelineSnapshot()
    if (!before) return
    const currentEvents = pedalEventsOfTrack(track)
    const firstStart = targetRanges[0].a
    const removeIds = new Set<number>()
    for (const event of currentEvents) {
      const inside = targetRanges.some(
        (range) => event.tick >= range.a && event.tick < range.b,
      )
      if (inside) removeIds.add(event.id)
    }
    const beforeEvents = currentEvents
      .filter((event) => event.tick < firstStart)
      .map((event) => ({
        id: event.id,
        tick: event.tick,
        value: event.value,
      }))
    const intervalsBefore = extractPedalIntervals(beforeEvents)
    const pressedBefore =
      intervalsBefore.length > 0 &&
      intervalsBefore[intervalsBefore.length - 1].endTick === null
    const specs = buildPedalEventsForRanges(
      targetRanges.map((range) => ({
        startTick: range.a,
        endTick: range.b,
      })),
    )
    if (pressedBefore) {
      specs.push({ tick: firstStart, value: 0 })
      specs.sort((a, b) => a.tick - b.tick || a.value - b.value)
    }
    if (removeIds.size > 0) track.removeEvents([...removeIds])
    const added =
      specs.length > 0
        ? (track.addEvents(
            specs.map((event) => ({
              type: "channel",
              subtype: "controller",
              tick: Math.max(0, Math.round(event.tick)),
              controllerType: SUSTAIN_CONTROLLER_TYPE,
              value: Math.max(0, Math.min(127, Math.round(event.value))),
            })),
          ) as any[])
        : []
    if (removeIds.size === 0 && added.length === 0) return
    normalizePedalEventTies(track)
    refreshPedalSnapshot()
    const intervalsAfter = extractPedalIntervals(
      pedalEventsOfTrack(track).map((event) => ({
        id: event.id,
        tick: event.tick,
        value: event.value,
      })),
    )
    const selectedIds = new Set<number>()
    for (const interval of intervalsAfter) {
      if (
        targetRanges.some(
          (range) =>
            interval.startTick >= range.a && interval.startTick < range.b,
        )
      ) {
        selectedIds.add(interval.startEventId)
      }
    }
    selectedPedalIdsRef.current = selectedIds
    setSelectedPedalIds(selectedIds)
    pushTimelineHistory(separatePerMeasure ? "每小节踏板" : "连续踏板", before)
  }
  const snapSelectedPedalIntervals = () => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const selected = selectedPedalIntervals()
    if (selected.length === 0) return
    const snapTick = (tick: number) =>
      findNearestNoteSnapTick(tick, data.current.bars, data.current.totalTicks)
    const updates: Array<{ id: number; tick: number }> = []
    for (const interval of selected) {
      const start = interval.startTick
      const end = interval.endTick
      let nextStart = snapTick(start) ?? start
      let nextEnd = end
      if (end !== null) {
        const snappedEnd = snapTick(end)
        if (snappedEnd !== null) nextEnd = snappedEnd
        if (nextEnd !== null && nextEnd <= nextStart) {
          nextEnd = nextStart + 1
        }
      }
      nextStart = Math.max(0, nextStart)
      if (nextStart !== start) {
        updates.push({ id: interval.startEventId, tick: nextStart })
      }
      if (
        nextEnd !== null &&
        nextEnd !== end &&
        interval.endEventId != null
      ) {
        updates.push({ id: interval.endEventId, tick: Math.max(0, nextEnd) })
      }
    }
    if (updates.length === 0) return
    const before = captureTimelineSnapshot()
    if (!before) return
    for (const update of updates) {
      track.updateEvent(update.id, { tick: update.tick })
    }
    normalizePedalEventTies(track)
    refreshPedalSnapshot()
    pushTimelineHistory("吸附踏板", before)
  }
  const splitSelectedPedalIntervals = () => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const selected = selectedPedalIntervals()
    if (selected.length === 0) return
    const cutTick = ensureEditPosition()
    const touched = selected.filter((interval) => {
      const end = interval.endTick ?? data.current.totalTicks
      return cutTick > interval.startTick && cutTick < end
    })
    if (touched.length === 0) return
    const before = captureTimelineSnapshot()
    if (!before) return
    for (const _interval of touched) {
      track.addEvents([
        {
          type: "channel",
          subtype: "controller",
          tick: cutTick,
          controllerType: SUSTAIN_CONTROLLER_TYPE,
          value: 0,
        },
        {
          type: "channel",
          subtype: "controller",
          tick: cutTick,
          controllerType: SUSTAIN_CONTROLLER_TYPE,
          value: 127,
        },
      ])
    }
    normalizePedalEventTies(track)
    refreshPedalSnapshot()
    const selectedStarts = new Set(
      selected.map((interval) => interval.startTick),
    )
    const intervalsAfter = extractPedalIntervals(
      pedalEventsOfTrack(track).map((event) => ({
        id: event.id,
        tick: event.tick,
        value: event.value,
      })),
    )
    const next = new Set<number>()
    for (const interval of intervalsAfter) {
      if (
        selectedStarts.has(interval.startTick) ||
        interval.startTick === cutTick
      ) {
        next.add(interval.startEventId)
      }
    }
    setPedalSelection(next)
    pushTimelineHistory("切割踏板", before)
  }
  const mergeSelectedPedalIntervals = () => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const selected = selectedPedalIntervals()
    if (selected.length < 2) return
    const selectedIds = new Set(
      selected.map((interval) => interval.startEventId),
    )
    const chains: PedalInterval[][] = []
    let current: PedalInterval[] = []
    for (const interval of pedalIntervalsRef.current) {
      if (selectedIds.has(interval.startEventId)) {
        current.push(interval)
      } else {
        if (current.length > 1) chains.push(current)
        current = []
      }
    }
    if (current.length > 1) chains.push(current)
    if (chains.length === 0) return
    const removable = new Set<number>()
    for (const chain of chains) {
      for (let index = 0; index < chain.length; index += 1) {
        const interval = chain[index]
        if (index > 0) removable.add(interval.startEventId)
        if (index < chain.length - 1 && interval.endEventId != null) {
          removable.add(interval.endEventId)
        }
        for (const id of interval.interiorEventIds) removable.add(id)
      }
    }
    if (removable.size === 0) return
    const before = captureTimelineSnapshot()
    if (!before) return
    track.removeEvents([...removable])
    normalizePedalEventTies(track)
    refreshPedalSnapshot()
    const selectedStarts = new Set(
      selected.map((interval) => interval.startTick),
    )
    const intervalsAfter = extractPedalIntervals(
      pedalEventsOfTrack(track).map((event) => ({
        id: event.id,
        tick: event.tick,
        value: event.value,
      })),
    )
    const next = new Set<number>()
    for (const interval of intervalsAfter) {
      if (selectedStarts.has(interval.startTick)) {
        next.add(interval.startEventId)
      }
    }
    setPedalSelection(next)
    pushTimelineHistory("合并踏板", before)
  }
  const repeatSelectedPedalIntervals = () => {
    if (!localMidiEditable || isPlaying || !activeZone) return false
    const track = findRealTrack(activeZone.id)
    if (!track) return false
    const selected = selectedPedalIntervals().filter(
      (interval): interval is PedalInterval & { endTick: number } =>
        interval.endTick !== null,
    )
    if (selected.length === 0) return false
    const minTick = Math.min(...selected.map((interval) => interval.startTick))
    const maxEnd = Math.max(...selected.map((interval) => interval.endTick))
    let targetTick = maxEnd
    const bar = barForMeasure(measureAtTick(maxEnd))
    if (bar && bar.snapStepSec > 0) {
      const relative =
        (secondsAtTick(maxEnd) - bar.startSec) / bar.snapStepSec
      const index = Math.ceil(relative - 1e-9)
      targetTick = Math.max(
        maxEnd,
        Math.round(
          contentTickAtSeconds(
            tempoMap,
            timebase,
            bar.startSec + index * bar.snapStepSec,
          ),
        ),
      )
    }
    const offset = targetTick - minTick
    if (offset <= 0) return false
    const specs: Array<{ tick: number; value: number }> = []
    for (const interval of selected) {
      specs.push({
        tick: interval.startTick + offset,
        value: interval.startValue,
      })
      specs.push({
        tick: interval.endTick + offset,
        value: interval.endValue ?? 0,
      })
    }
    specs.sort(
      (a, b) =>
        a.tick - b.tick || (a.value >= 64 ? 1 : 0) - (b.value >= 64 ? 1 : 0),
    )
    const before = captureTimelineSnapshot()
    if (!before) return false
    track.addEvents(
      specs.map((event) => ({
        type: "channel",
        subtype: "controller",
        tick: Math.max(0, Math.round(event.tick)),
        controllerType: SUSTAIN_CONTROLLER_TYPE,
        value: Math.max(0, Math.min(127, Math.round(event.value))),
      })),
    )
    normalizePedalEventTies(track)
    refreshPedalSnapshot()
    const intervalsAfter = extractPedalIntervals(
      pedalEventsOfTrack(track).map((event) => ({
        id: event.id,
        tick: event.tick,
        value: event.value,
      })),
    )
    const next = new Set<number>()
    for (const interval of intervalsAfter) {
      if (
        selected.some(
          (source) =>
            interval.startTick === source.startTick + offset &&
            interval.endTick === source.endTick + offset,
        )
      ) {
        next.add(interval.startEventId)
      }
    }
    setPedalSelection(next)
    pushTimelineHistory("重复踏板", before)
    return true
  }
  const nudgeSelectedPedalIntervals = (direction: -1 | 1) => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const selected = selectedPedalIntervals()
    if (selected.length === 0) return
    const anchorTick = Math.min(...selected.map((interval) => interval.startTick))
    const targetTick = findAdjacentNoteSnapTick(
      anchorTick,
      direction,
      data.current.bars,
      data.current.totalTicks,
    )
    if (targetTick === null) return
    const delta = targetTick - anchorTick
    if (delta === 0) return
    const before = captureTimelineSnapshot()
    if (!before) return
    const updates: Array<{ id: number; tick: number }> = []
    for (const interval of selected) {
      updates.push({
        id: interval.startEventId,
        tick: Math.max(0, interval.startTick + delta),
      })
      if (interval.endEventId != null && interval.endTick !== null) {
        updates.push({
          id: interval.endEventId,
          tick: Math.max(0, interval.endTick + delta),
        })
      }
    }
    for (const update of updates) {
      track.updateEvent(update.id, { tick: update.tick })
    }
    normalizePedalEventTies(track)
    refreshPedalSnapshot()
    const expectedStarts = new Set(
      selected.map((interval) => interval.startTick + delta),
    )
    const intervalsAfter = extractPedalIntervals(
      pedalEventsOfTrack(track).map((event) => ({
        id: event.id,
        tick: event.tick,
        value: event.value,
      })),
    )
    const next = new Set<number>()
    for (const interval of intervalsAfter) {
      if (expectedStarts.has(interval.startTick)) {
        next.add(interval.startEventId)
      }
    }
    setPedalSelection(next)
    pushTimelineHistory("移动踏板", before)
  }
  const resizeSelectedPedalIntervals = (direction: -1 | 1) => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const selected = selectedPedalIntervals()
    const closed = selected.filter(
      (interval): interval is PedalInterval & { endTick: number } =>
        interval.endTick !== null,
    )
    if (closed.length === 0) return
    const anchorEnd = Math.max(
      ...closed.map((interval) => interval.endTick),
    )
    const anchorEndBar = barAtTick(anchorEnd)
    if (!anchorEndBar || !(anchorEndBar.snapStepSec > 0)) return
    const targetTick = findAdjacentNoteSnapTick(
      anchorEnd,
      direction,
      data.current.bars,
      data.current.totalTicks,
    )
    let delta: number
    if (targetTick === null) {
      if (direction > 0) return
      delta = -Infinity
    } else {
      delta = targetTick - anchorEnd
    }
    if (direction < 0) {
      const minDuration = Math.min(
        ...closed.map((interval) => interval.endTick - interval.startTick),
      )
      delta = Math.max(delta, 1 - minDuration)
    }
    if (delta === 0) return
    const allIntervals = pedalIntervalsRef.current
    const indexById = new Map(
      allIntervals.map((interval, index) => [interval.startEventId, index]),
    )
    const updates: Array<{ id: number; tick: number }> = []
    for (const interval of closed) {
      if (interval.endEventId == null) continue
      let nextEnd = interval.endTick + delta
      if (delta > 0) {
        const index = indexById.get(interval.startEventId)
        const nextInterval =
          index !== undefined ? allIntervals[index + 1] : undefined
        if (nextInterval && nextEnd > nextInterval.startTick) {
          // 单行踏板区间不能重叠：延长时停在下一个区间起点。
          nextEnd = nextInterval.startTick
        }
      }
      if (nextEnd !== interval.endTick) {
        updates.push({
          id: interval.endEventId,
          tick: Math.max(0, nextEnd),
        })
      }
    }
    if (updates.length === 0) return
    const before = captureTimelineSnapshot()
    if (!before) return
    for (const update of updates) {
      track.updateEvent(update.id, { tick: update.tick })
    }
    normalizePedalEventTies(track)
    refreshPedalSnapshot()
    const selectedStarts = new Set(
      selected.map((interval) => interval.startTick),
    )
    const intervalsAfter = extractPedalIntervals(
      pedalEventsOfTrack(track).map((event) => ({
        id: event.id,
        tick: event.tick,
        value: event.value,
      })),
    )
    const next = new Set<number>()
    for (const interval of intervalsAfter) {
      if (selectedStarts.has(interval.startTick)) {
        next.add(interval.startEventId)
      }
    }
    setPedalSelection(next)
    pushTimelineHistory("放缩踏板", before)
  }
  const onVelocityMouseDown = (e: MouseEvent, x: number) => {
    if (!localMidiEditable || !activeZone || isPlaying) return
    const hit = localHitVelocity(x)
    if (!hit || hit.id == null) return
    e.preventDefault()
    if (selectedPedalIdsRef.current.size > 0) clearPedalSelection()
    clearLocalNoteSelectionState()
    independentNoteSelRef.current = new Set([hit.id])
    const targetMeasure = measureAtTick(hit.tick)
    activeSegmentMeasureRef.current = targetMeasure
    setActiveSegmentMeasure(targetMeasure)
    midiSelRef.current = new Set([hit.id])
    velocityDragRef.current = {
      noteId: hit.id,
      velocity: localVelocityFromClientY(e.clientY),
    }
    const onMove = (event: globalThis.MouseEvent) => {
      if (!velocityDragRef.current) return
      velocityDragRef.current.velocity = localVelocityFromClientY(
        event.clientY,
      )
    }
    const onUp = () => {
      cleanup()
      finishVelocityDrag()
    }
    const cleanup = () => {
      window.removeEventListener("mousemove", onMove)
      window.removeEventListener("mouseup", onUp)
      velocityDragCleanupRef.current = null
    }
    velocityDragCleanupRef.current?.()
    velocityDragCleanupRef.current = cleanup
    window.addEventListener("mousemove", onMove)
    window.addEventListener("mouseup", onUp)
  }
  const finishVelocityDrag = () => {
    const drag = velocityDragRef.current
    velocityDragRef.current = null
    velocityDragCleanupRef.current?.()
    velocityDragCleanupRef.current = null
    if (!drag || !activeZone || isPlaying) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return
    const beforeNotes = localNoteData(track)
    const beforeClips = cloneMidiClips(curTab.midiClips?.[activeZone.id] ?? [])
    const events = localNoteEvents(track)
    const ev = events.find((event) => event.id === drag.noteId)
    if (!ev || (ev.velocity ?? 100) === drag.velocity) return
    track.updateEvent(drag.noteId, { velocity: drag.velocity })
    commitLocalNotes(activeZone.id, beforeNotes, beforeClips, localNoteData(track))
  }
  const pushLocalHistory = (entry: {
    tabId: string
    trackId: string
    beforeNotes: LocalNoteData[]
    afterNotes: LocalNoteData[]
    beforeClips: MidiClip[]
    afterClips: MidiClip[]
  }) => {
    localUndoRef.current.push({
      ...entry,
      seq: ++historySeqRef.current,
    })
    if (localUndoRef.current.length > 80) localUndoRef.current.shift()
    localRedoRef.current = []
    timelineRedoRef.current = []
  }
  const commitLocalNotes = (
    trackId: string,
    beforeNotes: LocalNoteData[],
    beforeClips: MidiClip[],
    afterNotes: LocalNoteData[],
  ) => {
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return
    const afterClips = syncClipsFromTrackNotes(afterNotes, beforeClips)
    const snapshot = songToSnapshot(songStore.song)
    pushLocalHistory({
      tabId: curTab.id,
      trackId,
      beforeNotes,
      afterNotes,
      beforeClips: cloneMidiClips(beforeClips),
      afterClips: cloneMidiClips(afterClips),
    })
    setTabs((ts) =>
      ts.map((t) =>
        t.id === curTab.id
          ? { ...t, midiClips: { ...(t.midiClips ?? {}), [trackId]: afterClips }, midi: snapshot }
          : t,
      ),
    )
    setMidiRev((v) => v + 1)
  }
  const applyLocalHistory = (
    entry: { tabId: string; trackId: string; beforeNotes: LocalNoteData[]; afterNotes: LocalNoteData[]; beforeClips: MidiClip[]; afterClips: MidiClip[] },
    undo: boolean,
  ) => {
    const track = findRealTrack(entry.trackId)
    if (!track) return
    replaceTrackNoteEvents(track, undo ? entry.beforeNotes : entry.afterNotes)
    const clips = cloneMidiClips(undo ? entry.beforeClips : entry.afterClips)
    const snapshot = songToSnapshot(songStore.song)
    const curTabId = activeTabRef.current
    setTabs((ts) =>
      ts.map((t) =>
        t.id === curTabId
          ? { ...t, midiClips: { ...(t.midiClips ?? {}), [entry.trackId]: clips }, midi: snapshot }
          : t,
      ),
    )
    setMidiRev((v) => v + 1)
    clearLocalNoteSelectionState()
    midiDragRef.current = null
  }
  const undoLocalNoteEdit = () => {
    if (!localMidiEditable || isPlaying) return
    const entry = localUndoRef.current.pop()
    if (!entry) return
    localRedoRef.current.push(entry)
    applyLocalHistory(entry, true)
  }
  const redoLocalNoteEdit = () => {
    if (!localMidiEditable || isPlaying) return
    const entry = localRedoRef.current.pop()
    if (!entry) return
    localUndoRef.current.push(entry)
    applyLocalHistory(entry, false)
  }
  const undoLocalOrTimeline = () => {
    const local = localUndoRef.current[localUndoRef.current.length - 1]
    const timeline = timelineUndoRef.current[timelineUndoRef.current.length - 1]
    if (
      timeline &&
      (!local || (timeline.seq ?? 0) > (local.seq ?? 0))
    ) {
      undoTimelineEdit()
      return
    }
    undoLocalNoteEdit()
  }
  const redoLocalOrTimeline = () => {
    const local = localRedoRef.current[localRedoRef.current.length - 1]
    const timeline = timelineRedoRef.current[timelineRedoRef.current.length - 1]
    if (
      timeline &&
      (!local || (timeline.seq ?? 0) > (local.seq ?? 0))
    ) {
      redoTimelineEdit()
      return
    }
    redoLocalNoteEdit()
  }
  const deleteSelectedLocalNotes = () => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const ids = new Set(midiSelRef.current)
    if (ids.size === 0) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return
    const existing = localNoteEvents(track).filter((e) => ids.has(e.id))
    if (existing.length === 0) return
    const beforeNotes = localNoteData(track)
    const beforeClips = cloneMidiClips(curTab.midiClips?.[activeZone.id] ?? [])
    track.removeEvents(existing.map((e) => e.id))
    commitLocalNotes(activeZone.id, beforeNotes, beforeClips, localNoteData(track))
    clearLocalNoteSelectionState()
  }
  const insertLocalNoteData = (track: any, notes: LocalNoteData[]) => {
    if (notes.length === 0) return [] as number[]
    const inserted = track.addEvents(
      notes.map((n) => ({
        type: "channel",
        subtype: "note",
        tick: Math.max(0, Math.round(n.tick)),
        duration: Math.max(1, Math.round(n.duration)),
        noteNumber: Math.max(0, Math.min(127, Math.round(n.noteNumber))),
        velocity: Math.max(1, Math.min(127, Math.round(n.velocity ?? 100))),
        ...(n.staccato ? { staccato: true } : {}),
      })),
    ) as any[]
    return inserted.map((e) => e?.id).filter((id): id is number => typeof id === "number")
  }
  const assignSelectedMergedNotes = (memberIndex: number) => {
    if (isPlaying || !activeZone || !localZone?.includes("+")) return
    const targetId = activeGroupMemberIds[memberIndex]
    if (!targetId) return
    const selected = activeZone.notes.filter(
      (note) =>
        note.id != null &&
        note.trackId &&
        mergedNoteSelectionRef.current.has(
          noteSelectionKey(note.trackId, note.id),
        ),
    )
    if (selected.length === 0) return
    const targetTrack = findRealTrack(targetId)
    if (!targetTrack) return
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return
    const toMove: Array<{
      trackId: string
      eventId: number
      data: LocalNoteData
    }> = []
    const keptKeys = new Set<string>()
    for (const note of selected) {
      if (note.id == null || !note.trackId) continue
      const key = noteSelectionKey(note.trackId, note.id)
      if (note.trackId === targetId) {
        keptKeys.add(key)
        continue
      }
      const sourceTrack = findRealTrack(note.trackId)
      const event = localNoteEvents(sourceTrack).find(
        (candidate: any) => candidate.id === note.id,
      )
      if (!sourceTrack || !event) continue
      toMove.push({
        trackId: note.trackId,
        eventId: event.id,
        data: {
          tick: event.tick,
          duration: event.duration,
          noteNumber: event.noteNumber,
          velocity: event.velocity ?? 100,
          ...(event.staccato ? { staccato: true } : {}),
        },
      })
    }
    if (toMove.length === 0) return
    const before = captureTimelineSnapshot(false)
    if (!before) return
    const removedByTrack = new Map<string, number[]>()
    for (const item of toMove) {
      const ids = removedByTrack.get(item.trackId) ?? []
      ids.push(item.eventId)
      removedByTrack.set(item.trackId, ids)
    }
    for (const [trackId, ids] of removedByTrack) {
      const track = findRealTrack(trackId)
      if (track) track.removeEvents(ids)
    }
    const insertedIds = insertLocalNoteData(
      targetTrack,
      toMove.map((item) => item.data),
    )
    const nextSelection = new Set(keptKeys)
    for (const id of insertedIds) {
      nextSelection.add(noteSelectionKey(targetId, id))
    }
    mergedNoteSelectionRef.current = nextSelection
    const baseClips = curTab.midiClips ?? {}
    const nextClips = { ...baseClips }
    const involved = new Set<string>([targetId, ...removedByTrack.keys()])
    for (const trackId of involved) {
      const track = findRealTrack(trackId)
      if (!track) continue
      nextClips[trackId] = syncClipsFromTrackNotes(
        localNoteData(track),
        baseClips[trackId],
      )
    }
    const snapshot = songToSnapshot(songStore.song)
    const curTabId = activeTabRef.current
    setTabs((ts) =>
      ts.map((t) =>
        t.id === curTabId
          ? { ...t, midiClips: nextClips, midi: snapshot }
          : t,
      ),
    )
    setMidiRev((v) => v + 1)
    setActiveGroupMemberId(targetId)
    pushTimelineHistory("移动音符到轨道", before)
  }
  const insertLocalNotesWithHistory = (notes: LocalNoteData[]): boolean => {
    if (!localMidiEditable || !activeZone || isPlaying) return false
    const track = findRealTrack(activeZone.id)
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!track || !curTab) return false
    const beforeNotes = localNoteData(track)
    const beforeClips = cloneMidiClips(curTab.midiClips?.[activeZone.id] ?? [])
    const createdIds = insertLocalNoteData(track, notes)
    if (createdIds.length === 0) return false
    commitLocalNotes(activeZone.id, beforeNotes, beforeClips, localNoteData(track))
    clearLocalNoteSelectionState()
    independentNoteSelRef.current = new Set(createdIds)
    midiSelRef.current = new Set(createdIds)
    return true
  }
  const selectedLocalNoteData = (track: any) => {
    const ids = midiSelRef.current
    if (ids.size === 0) return []
    return localNoteEvents(track)
      .filter((e: any) => ids.has(e.id))
      .map((e: any) => ({
        tick: e.tick,
        duration: e.duration,
        noteNumber: e.noteNumber,
        velocity: e.velocity ?? 100,
        ...(e.staccato ? { staccato: true } : {}),
      }))
  }
  const copySelectedLocalNotes = () => {
    if (!localMidiEditable || !activeZone) return false
    const track = findRealTrack(activeZone.id)
    if (!track) return false
    const selected = selectedLocalNoteData(track)
    if (selected.length === 0) return false
    const anchorTick = Math.min(...selected.map((n: LocalNoteData) => n.tick))
    selected.sort((a: LocalNoteData, b: LocalNoteData) => a.tick - b.tick || a.noteNumber - b.noteNumber)
    localNoteClipboardRef.current = {
      tabId: activeTabRef.current ?? "",
      anchorTick,
      notes: selected.map((n: LocalNoteData) => ({ ...n, tick: n.tick - anchorTick })),
    }
    return true
  }
  const pasteLocalNotesAt = (destTick: number) => {
    if (!localMidiEditable || !activeZone || isPlaying) return false
    const clip = localNoteClipboardRef.current
    if (!clip || clip.tabId !== activeTabRef.current) return false
    const dest = Math.max(0, Math.round(destTick))
    const notes = clip.notes.map((n) => ({ ...n, tick: dest + n.tick }))
    if (notes.length === 0) return false
    return insertLocalNotesWithHistory(notes)
  }
  const duplicateSelectedLocalNotes = () => {
    if (!localMidiEditable || !activeZone || isPlaying) return false
    const track = findRealTrack(activeZone.id)
    if (!track) return false
    const selected = selectedLocalNoteData(track)
    if (selected.length === 0) return false
    const minTick = Math.min(...selected.map((n: LocalNoteData) => n.tick))
    const maxEnd = Math.max(...selected.map((n: LocalNoteData) => n.tick + n.duration))
    const offset = maxEnd - minTick
    if (offset <= 0) return false
    return insertLocalNotesWithHistory(
      selected.map((n: LocalNoteData) => ({ ...n, tick: n.tick + offset })),
    )
  }
  const localProgramAtTick = (track: any, tick: number, fallback: number) => {
    let program = fallback
    const events = ((track.getEvents?.() ?? []) as any[])
      .filter((e) => e.type === "channel" && e.subtype === "programChange")
      .sort((a, b) => a.tick - b.tick)
    for (const e of events) {
      if (e.tick > tick) break
      program = e.value
    }
    return program
  }
  const releaseLocalNotePreview = () => {
    const current = notePreviewRef.current
    if (!current) return
    notePreviewRef.current = null
    window.clearTimeout(current.timeout)
    player.sendEvent(noteOffMidiEvent(0, current.channel, current.noteNumber, 0) as any)
  }
  const stopLocalNotePreview = () => {
    notePreviewSeqRef.current += 1
    releaseLocalNotePreview()
  }
  const sendLocalNotePreview = (
    channel: number,
    program: number,
    noteNumber: number,
    velocity: number,
    sendVolume: boolean,
  ) => {
    releaseLocalNotePreview()
    synthGroup.activate()
    player.sendEvent(programChangeMidiEvent(0, channel, program) as any)
    if (sendVolume) player.sendEvent(volumeMidiEvent(0, channel, 100) as any)
    player.sendEvent(noteOnMidiEvent(0, channel, noteNumber, velocity) as any)
    const timeout = window.setTimeout(() => {
      const current = notePreviewRef.current
      if (!current || current.channel !== channel || current.noteNumber !== noteNumber) return
      notePreviewRef.current = null
      player.sendEvent(noteOffMidiEvent(0, channel, noteNumber, 0) as any)
    }, 260)
    notePreviewRef.current = { channel, noteNumber, timeout }
  }
  const localPreviewChannel = (track: any) => {
    if (track.isRhythmTrack) {
      return {
        channel:
          typeof track.channel === "number"
            ? Math.max(0, Math.min(15, Math.round(track.channel)))
            : 9,
        sendVolume: false,
      }
    }
    const used = new Set(
      ((songStore.song.tracks ?? []) as any[])
        .filter((t) => !t.isConductorTrack && typeof t.channel === "number")
        .map((t) => Math.max(0, Math.min(15, Math.round(t.channel)))),
    )
    for (let ch = 0; ch < 16; ch += 1) {
      if (ch !== 9 && !used.has(ch)) return { channel: ch, sendVolume: true }
    }
    return {
      channel:
        typeof track.channel === "number"
          ? Math.max(0, Math.min(15, Math.round(track.channel)))
          : 0,
      sendVolume: false,
    }
  }
  const startLocalNotePreview = (noteNumber: number, velocity: number, tick: number) => {
    if (!activeZone || isPlaying) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const { channel, sendVolume } = localPreviewChannel(track)
    const program = localProgramAtTick(track, tick, activeZone.program)
    const note = Math.max(0, Math.min(127, Math.round(noteNumber)))
    const vel = Math.max(1, Math.min(127, Math.round(velocity)))
    const seq = ++notePreviewSeqRef.current
    releaseLocalNotePreview()
    if (synth.isLoaded) {
      sendLocalNotePreview(channel, program, note, vel, sendVolume)
      return
    }
    if (!auditionLoadRef.current) {
      auditionLoadRef.current = ensureSoundFont().finally(() => {
        auditionLoadRef.current = null
      })
    }
    void auditionLoadRef.current
      .then(() => {
        if (seq !== notePreviewSeqRef.current || !synth.isLoaded) return
        sendLocalNotePreview(channel, program, note, vel, sendVolume)
      })
      .catch((err) => {
        console.warn("audition:", err)
      })
  }
  const previewSelectedLocalNotePitch = (
    selected: any[],
    semitones: number,
  ) => {
    if (selected.length === 0 || semitones === 0) return
    const anchor = selected.reduce((top, event) =>
      event.noteNumber > top.noteNumber ? event : top,
    )
    startLocalNotePreview(
      clamp(anchor.noteNumber + semitones, 0, 127),
      anchor.velocity ?? 100,
      anchor.tick,
    )
  }
  const cutSelectedLocalNotes = () => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const track = findRealTrack(activeZone.id)
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!track || !curTab) return
    const cutTick = ensureEditPosition()
    const selected = localNoteEvents(track).filter((event: any) =>
      midiSelRef.current.has(event.id),
    )
    if (selected.length === 0) return
    const beforeNotes = localNoteData(track)
    const beforeClips = cloneMidiClips(curTab.midiClips?.[activeZone.id] ?? [])
    const newIds: number[] = []
    let changed = false
    for (const event of selected) {
      const start = event.tick
      const end = event.tick + event.duration
      if (!(cutTick > start && cutTick < end)) continue
      const leftDuration = cutTick - start
      const rightDuration = end - cutTick
      if (leftDuration <= 0 || rightDuration <= 0) continue
      const leftStaccato = noteStaccato(
        start,
        leftDuration,
        barForMeasure(measureAtTick(start)),
      )
      const rightStaccato = noteStaccato(
        cutTick,
        rightDuration,
        barForMeasure(measureAtTick(cutTick)),
      )
      track.updateEvent(event.id, {
        duration: leftDuration,
        staccato: leftStaccato,
      })
      const [rightId] = insertLocalNoteData(track, [
        {
          tick: cutTick,
          duration: rightDuration,
          noteNumber: event.noteNumber,
          velocity: event.velocity ?? 100,
          staccato: rightStaccato,
        },
      ])
      if (rightId !== undefined) {
        newIds.push(rightId)
        independentNoteSelRef.current.add(rightId)
        excludedMeasureNoteSelRef.current.delete(rightId)
      }
      changed = true
    }
    if (!changed) return
    commitLocalNotes(
      activeZone.id,
      beforeNotes,
      beforeClips,
      localNoteData(track),
    )
    if (newIds.length > 0) {
      midiSelRef.current = new Set([...midiSelRef.current, ...newIds])
    }
  }
  const mergeSelectedLocalNotes = () => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const track = findRealTrack(activeZone.id)
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!track || !curTab) return
    const selected = localNoteEvents(track).filter((event: any) =>
      midiSelRef.current.has(event.id),
    )
    if (selected.length < 2) return
    const selectedIds = new Set(selected.map((event: any) => event.id))
    const byPitch = new Map<number, any[]>()
    for (const event of localNoteEvents(track)) {
      const group = byPitch.get(event.noteNumber) ?? []
      group.push(event)
      byPitch.set(event.noteNumber, group)
    }
    const chains: any[][] = []
    for (const group of byPitch.values()) {
      group.sort(
        (a: any, b: any) =>
          a.tick - b.tick || a.duration - b.duration || a.id - b.id,
      )
      let chain: any[] = []
      for (const event of group) {
        if (selectedIds.has(event.id)) {
          chain.push(event)
        } else {
          if (chain.length > 1) chains.push(chain)
          chain = []
        }
      }
      if (chain.length > 1) chains.push(chain)
    }
    if (chains.length === 0) return
    const beforeNotes = localNoteData(track)
    const beforeClips = cloneMidiClips(curTab.midiClips?.[activeZone.id] ?? [])
    const removedIds = new Set<number>()
    for (const chain of chains) {
      const first = chain[0]
      const end = Math.max(
        ...chain.map((event: any) => event.tick + event.duration),
      )
      const duration = end - first.tick
      if (duration <= 0) continue
      const dropped = chain.slice(1)
      track.updateEvent(first.id, {
        tick: first.tick,
        duration,
        velocity: first.velocity ?? 100,
        staccato: noteStaccato(
          first.tick,
          duration,
          barForMeasure(measureAtTick(first.tick)),
        ),
      })
      track.removeEvents(dropped.map((event: any) => event.id))
      for (const event of dropped) {
        removedIds.add(event.id)
        independentNoteSelRef.current.delete(event.id)
        excludedMeasureNoteSelRef.current.delete(event.id)
      }
    }
    if (removedIds.size === 0) return
    commitLocalNotes(
      activeZone.id,
      beforeNotes,
      beforeClips,
      localNoteData(track),
    )
    midiSelRef.current = new Set(
      [...midiSelRef.current].filter((id) => !removedIds.has(id)),
    )
  }
  const repeatSelectedLocalNotes = () => {
    if (!localMidiEditable || isPlaying || !activeZone) return false
    const track = findRealTrack(activeZone.id)
    if (!track) return false
    const selected = selectedLocalNoteData(track)
    if (selected.length === 0) return false
    const minTick = Math.min(...selected.map((note) => note.tick))
    const maxEnd = Math.max(
      ...selected.map((note) => note.tick + note.duration),
    )
    let targetTick = maxEnd
    const bar = barForMeasure(measureAtTick(maxEnd))
    if (bar && bar.snapStepSec > 0) {
      const relative =
        (secondsAtTick(maxEnd) - bar.startSec) / bar.snapStepSec
      const index = Math.ceil(relative - 1e-9)
      targetTick = Math.max(
        maxEnd,
        Math.round(
          contentTickAtSeconds(
            tempoMap,
            timebase,
            bar.startSec + index * bar.snapStepSec,
          ),
        ),
      )
    }
    const offset = targetTick - minTick
    if (offset <= 0) return false
    return insertLocalNotesWithHistory(
      selected.map((note) => ({ ...note, tick: note.tick + offset })),
    )
  }
  const alignSelectedLocalNoteEnds = () => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const selected = localNoteEvents(track).filter((event: any) =>
      midiSelRef.current.has(event.id),
    )
    if (selected.length === 0) return
    const targetTick = ensureEditPosition()
    const updates = selected
      .filter((event: any) => targetTick > event.tick)
      .map((event: any) => {
        const duration = targetTick - event.tick
        return {
          id: event.id,
          duration,
          staccato: noteStaccato(
            event.tick,
            duration,
            barForMeasure(measureAtTick(event.tick)),
          ),
        }
      })
    if (updates.length === 0) return
    commitLocalNotePropertyEdits(track, updates)
  }
  const sustainSelectedLocalNotes = () => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const selected = localNoteEvents(track).filter((event: any) =>
      midiSelRef.current.has(event.id),
    )
    if (selected.length === 0) return
    const byStart = new Map<number, any[]>()
    for (const event of selected) {
      const group = byStart.get(event.tick) ?? []
      group.push(event)
      byStart.set(event.tick, group)
    }
    const starts = [...byStart.keys()].sort((a, b) => a - b)
    if (starts.length < 2) return
    const updates: Array<{
      id: number
      duration: number
      staccato: boolean
    }> = []
    for (let index = 0; index < starts.length - 1; index += 1) {
      const start = starts[index]
      const nextStart = starts[index + 1]
      const duration = nextStart - start
      for (const event of byStart.get(start) ?? []) {
        updates.push({
          id: event.id,
          duration,
          staccato: noteStaccato(
            start,
            duration,
            barForMeasure(measureAtTick(start)),
          ),
        })
      }
    }
    if (updates.length === 0) return
    commitLocalNotePropertyEdits(track, updates)
  }
  useEffect(() => {
    stopLocalNotePreview()
    return () => stopLocalNotePreview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localZone, activeTab, isPlaying])
  const setLocalEditPositionAtClientX = (
    clientX: number,
    noSnap: boolean,
  ) => {
    const raw = clamp(tickFromClientX(clientX), 0, data.current.contentTicks)
    const measure = measureAtTick(raw)
    const tick = noSnap ? Math.round(raw) : snapToGridTick(raw, measure)
    editSelRef.current = { a: tick, b: tick }
    activateMeasureForTick(tick)
  }
  const onLocalMidiMouseDown = (e: MouseEvent) => {
    if (!localMidiEditable && !localGroupSelectable) return
    if (!activeZone || !localLayout) return
    if (e.button !== 0) return
    const p = localPoint(e.clientX, e.clientY)
    const additive = e.ctrlKey || e.metaKey || e.shiftKey
    if (selectedPedalIdsRef.current.size > 0) clearPedalSelection()
    const hit = localHitNote(p.x, p.y)
    if (localGroupSelectable) {
      if (hit && hit.id != null && hit.trackId) {
        const key = noteSelectionKey(hit.trackId, hit.id)
        if (additive) {
          if (mergedNoteSelectionRef.current.has(key)) {
            mergedNoteSelectionRef.current.delete(key)
          } else {
            mergedNoteSelectionRef.current.add(key)
          }
        } else {
          mergedNoteSelectionRef.current = new Set([key])
        }
        setActiveGroupMemberId(hit.trackId)
        e.preventDefault()
        return
      }
      if (!additive) mergedNoteSelectionRef.current = new Set()
      midiDragRef.current = {
        kind: "groupMarquee",
        startX: p.x,
        startY: p.y,
        x: p.x,
        y: p.y,
        additive,
      }
      e.preventDefault()
      return
    }
    if (hit && hit.id != null) {
      if (additive) {
        if (midiSelRef.current.has(hit.id)) {
          independentNoteSelRef.current.delete(hit.id)
          excludedMeasureNoteSelRef.current.add(hit.id)
        } else {
          independentNoteSelRef.current.add(hit.id)
          excludedMeasureNoteSelRef.current.delete(hit.id)
        }
        syncLocalNoteSelection()
      } else {
        const keepGroup = midiSelRef.current.has(hit.id)
        const currentSelected = keepGroup
          ? new Set(midiSelRef.current)
          : null
        clearMeasureSelection()
        excludedMeasureNoteSelRef.current = new Set()
        independentNoteSelRef.current =
          currentSelected ?? new Set([hit.id])
        midiSelRef.current =
          currentSelected ?? new Set([hit.id])
      }
      if (isPlaying) return
      if (!midiSelRef.current.has(hit.id)) return
      startLocalNotePreview(hit.noteNumber, hit.velocity ?? 100, hit.tick)
      const r = localNoteRect(hit)
      const kind = p.x >= r.x + r.w - 6 ? "resize" : "move"
      if (kind === "resize" && wrapRef.current) {
        wrapRef.current.style.cursor = "ew-resize"
      }
      const snapMeasure = measureAtTick(hit.tick)
      activeSegmentMeasureRef.current = snapMeasure
      setActiveSegmentMeasure(snapMeasure)
      midiDragRef.current = {
        kind,
        startX: e.clientX,
        startY: e.clientY,
        anchorTick: hit.tick,
        anchorNote: hit.noteNumber,
        anchorEnd: hit.tick + hit.duration,
        anchorVelocity: hit.velocity ?? 100,
        snapMeasure,
        deltaTick: 0,
        deltaNote: 0,
        deltaDur: 0,
      }
      e.preventDefault()
      return
    }
    if (additive) {
      const current = new Set(midiSelRef.current)
      clearMeasureSelection()
      excludedMeasureNoteSelRef.current = new Set()
      independentNoteSelRef.current = current
      midiSelRef.current = current
    } else {
      clearMeasureSelection()
      independentNoteSelRef.current = new Set()
      excludedMeasureNoteSelRef.current = new Set()
      midiSelRef.current = new Set()
    }
    if (isPlaying) {
      setLocalEditPositionAtClientX(e.clientX, e.altKey)
      return
    }
    setLocalEditPositionAtClientX(e.clientX, e.altKey)
    midiDragRef.current = {
      kind: "marquee",
      startX: p.x,
      startY: p.y,
      x: p.x,
      y: p.y,
      additive,
    }
    e.preventDefault()
  }
  const onLocalMidiMouseMove = (e: MouseEvent) => {
    const d = midiDragRef.current
    if (!d || !activeZone || !localLayout) return
    const p = localPoint(e.clientX, e.clientY)
    if (d.kind === "marquee" || d.kind === "groupMarquee") {
      d.x = p.x
      d.y = p.y
      return
    }
    const ppt = pxPerTick()
    const selNotes = activeZone.notes.filter((n) => n.id != null && midiSelRef.current.has(n.id))
    if (selNotes.length === 0) {
      midiDragRef.current = null
      return
    }
    if (d.kind === "move") {
      const rawTick = d.anchorTick + (e.clientX - d.startX) / ppt
      const bar = barForMeasure(d.snapMeasure)
      const geometry = moveNoteGeometry(
        d.anchorTick,
        d.anchorEnd - d.anchorTick,
        rawTick,
        bar,
        e.altKey || Math.abs(e.clientX - d.startX) < 0.5,
      )
      let deltaTick = geometry.tick - d.anchorTick
      d.deltaDur = geometry.duration - (d.anchorEnd - d.anchorTick)
      let deltaNote = Math.round((d.startY - e.clientY) / localLayout.rowH)
      const minTick = Math.min(...selNotes.map((n) => n.tick))
      deltaTick = Math.max(deltaTick, -minTick)
      const minPitch = Math.min(...selNotes.map((n) => n.noteNumber))
      const maxPitch = Math.max(...selNotes.map((n) => n.noteNumber))
      const prevDeltaNote = d.deltaNote
      deltaNote = Math.max(deltaNote, -minPitch)
      deltaNote = Math.min(deltaNote, 127 - maxPitch)
      d.deltaTick = deltaTick
      d.deltaNote = deltaNote
      if (deltaNote !== prevDeltaNote) {
        startLocalNotePreview(
          d.anchorNote + deltaNote,
          d.anchorVelocity,
          Math.max(0, d.anchorTick + deltaTick),
        )
      }
    } else if (d.kind === "resize") {
      const rawEnd = d.anchorEnd + (e.clientX - d.startX) / ppt
      const bar = barForMeasure(d.snapMeasure)
      const short =
        !!bar &&
        bar.snapStepSec > 0 &&
        noteDurationSec(d.anchorTick, Math.max(1, rawEnd - d.anchorTick)) <
          bar.snapStepSec / 2
      const newEnd =
        e.altKey || short
          ? Math.round(rawEnd)
          : snapToGridTick(rawEnd, d.snapMeasure)
      d.deltaDur = newEnd - d.anchorEnd
    }
  }
  const onLocalMidiMouseUp = () => {
    const d = midiDragRef.current
    midiDragRef.current = null
    if (!d || !activeZone) return
    if (d.kind === "groupMarquee") {
      const x1 = Math.min(d.startX, d.x)
      const x2 = Math.max(d.startX, d.x)
      const y1 = Math.min(d.startY, d.y)
      const y2 = Math.max(d.startY, d.y)
      const next = new Set<string>(
        d.additive ? mergedNoteSelectionRef.current : [],
      )
      for (const n of activeZone.notes) {
        if (n.id == null || !n.trackId) continue
        const r = localNoteRect(n)
        if (r.x + r.w >= x1 && r.x <= x2 && r.y + r.h >= y1 && r.y <= y2) {
          next.add(noteSelectionKey(n.trackId, n.id))
        }
      }
      mergedNoteSelectionRef.current = next
      return
    }
    if (d.kind === "marquee") {
      const x1 = Math.min(d.startX, d.x)
      const x2 = Math.max(d.startX, d.x)
      const y1 = Math.min(d.startY, d.y)
      const y2 = Math.max(d.startY, d.y)
      const next = new Set<number>(d.additive ? midiSelRef.current : [])
      for (const n of activeZone.notes) {
        if (n.id == null) continue
        const r = localNoteRect(n)
        if (r.x + r.w >= x1 && r.x <= x2 && r.y + r.h >= y1 && r.y <= y2) next.add(n.id)
      }
      independentNoteSelRef.current = next
      excludedMeasureNoteSelRef.current = new Set()
      selectedMeasuresRef.current = new Set()
      setSelectedMeasures(new Set())
      midiSelRef.current = next
      return
    }
    if (isPlaying) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return
    const beforeNotes = localNoteData(track)
    const beforeClips = cloneMidiClips(curTab.midiClips?.[activeZone.id] ?? [])
    const events = localNoteEvents(track)
    if (d.kind === "move") {
      if (d.deltaTick === 0 && d.deltaNote === 0 && d.deltaDur === 0) return
      const bar = barForMeasure(d.snapMeasure)
      for (const id of midiSelRef.current) {
        const ev = events.find((e) => e.id === id)
        if (!ev) continue
        const nextTick = Math.max(0, ev.tick + d.deltaTick)
        const nextDuration = Math.max(1, ev.duration + d.deltaDur)
        track.updateEvent(id, {
          tick: nextTick,
          noteNumber: Math.max(0, Math.min(127, ev.noteNumber + d.deltaNote)),
          duration: nextDuration,
          staccato: noteStaccato(nextTick, nextDuration, bar),
        })
      }
    } else if (d.kind === "resize") {
      if (d.deltaDur === 0) return
      const bar = barForMeasure(d.snapMeasure)
      for (const id of midiSelRef.current) {
        const ev = events.find((e) => e.id === id)
        if (!ev) continue
        const nextDuration = Math.max(1, ev.duration + d.deltaDur)
        track.updateEvent(id, {
          duration: nextDuration,
          staccato: noteStaccato(ev.tick, nextDuration, bar),
        })
      }
    }
    commitLocalNotes(activeZone.id, beforeNotes, beforeClips, localNoteData(track))
  }
  const createLocalNoteAtEditPosition = (noSnap = false) => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    let selected: Note | null = null
    for (const id of midiSelRef.current) {
      const note = activeZone.notes.find((candidate) => candidate.id === id)
      if (note) selected = note
    }
    const pitch = clamp(
      localHoverPitchRef.current ?? selected?.noteNumber ?? 60,
      0,
      127,
    )
    const duration = Math.max(1, selected?.duration ?? timebase)
    const velocity = selected?.velocity ?? 100
    const editTick = ensureEditPosition(noSnap)
    const editMeasure = measureAtTick(editTick)
    const geometry = createNoteGeometry(
      editTick,
      duration,
      barForMeasure(editMeasure),
      noSnap,
    )
    const tick = geometry.tick
    if (tick !== editTick) {
      const currentEdit = editSelRef.current
      if (currentEdit && currentEdit.b - currentEdit.a <= 0.5) {
        editSelRef.current = { a: tick, b: tick }
      }
    }
    activateMeasureForTick(tick)
    const track = findRealTrack(activeZone.id)
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!track || !curTab) return
    const beforeNotes = localNoteData(track)
    const beforeClips = cloneMidiClips(curTab.midiClips?.[activeZone.id] ?? [])
    const created = track.addEvent({
      type: "channel",
      subtype: "note",
      tick,
      duration: geometry.duration,
      noteNumber: pitch,
      velocity,
      staccato: geometry.staccato,
    })
    commitLocalNotes(activeZone.id, beforeNotes, beforeClips, localNoteData(track))
    if (created && created.id != null) {
      clearLocalNoteSelectionState()
      independentNoteSelRef.current = new Set([created.id])
      midiSelRef.current = new Set([created.id])
      startLocalNotePreview(pitch, velocity, tick)
    }
  }
  const selectedLocalNoteEvents = (track: any) => {
    const ids = midiSelRef.current
    if (ids.size === 0) return [] as any[]
    return localNoteEvents(track).filter((event: any) => ids.has(event.id))
  }
  const commitLocalNotePropertyEdits = (
    track: any,
    updates: Array<{
      id: number
      tick?: number
      duration?: number
      noteNumber?: number
      staccato?: boolean
    }>,
  ): boolean => {
    if (
      !localMidiEditable ||
      isPlaying ||
      !activeZone ||
      updates.length === 0
    ) {
      return false
    }
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return false
    const events = localNoteEvents(track)
    const byId = new Map<number, any>(events.map((event: any) => [event.id, event]))
    const beforeNotes = localNoteData(track)
    const beforeClips = cloneMidiClips(curTab.midiClips?.[activeZone.id] ?? [])
    let changed = false
    for (const update of updates) {
      const event = byId.get(update.id)
      if (!event) continue
      const nextTick = Math.max(0, Math.round(update.tick ?? event.tick))
      const nextDuration = Math.max(
        1,
        Math.round(update.duration ?? event.duration),
      )
      const nextNoteNumber = clamp(
        Math.round(update.noteNumber ?? event.noteNumber),
        0,
        127,
      )
      const nextStaccato =
        update.staccato !== undefined
          ? update.staccato
          : event.staccato === true
      if (
        nextTick === event.tick &&
        nextDuration === event.duration &&
        nextNoteNumber === event.noteNumber &&
        nextStaccato === (event.staccato === true)
      ) {
        continue
      }
      track.updateEvent(update.id, {
        tick: nextTick,
        duration: nextDuration,
        noteNumber: nextNoteNumber,
        staccato: nextStaccato,
      })
      changed = true
    }
    if (!changed) return false
    commitLocalNotes(
      activeZone.id,
      beforeNotes,
      beforeClips,
      localNoteData(track),
    )
    return true
  }
  /**
   * X: quantize the currently selected existing notes against the snap
   * lattice of each endpoint's own measure. Only endpoints inside selected
   * measures are snapped; independently selected notes snap both endpoints.
   * This is a one-shot command and does not alter the normal mouse/keyboard/
   * creation snap rules.
   */
  const snapSelectedLocalNotes = () => {
    if (!localMidiEditable || isPlaying || !activeZone || midiDragRef.current) {
      return
    }
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const selected = selectedLocalNoteEvents(track)
    if (selected.length === 0) return

    // "选区" for X is the time range covered by selected measures.
    const mergedRanges: Array<{ a: number; b: number }> = []
    for (const measure of selectedMeasuresRef.current) {
      const range = measureInterval(measure)
      if (!range) continue
      mergedRanges.push(range)
    }
    mergedRanges.sort((left, right) => left.a - right.a)
    const selectedRanges: Array<{ a: number; b: number }> = []
    for (const range of mergedRanges) {
      const last = selectedRanges[selectedRanges.length - 1]
      if (last && range.a <= last.b) {
        last.b = Math.max(last.b, range.b)
      } else {
        selectedRanges.push({ ...range })
      }
    }
    const inSelectedMeasures = (tick: number) =>
      selectedRanges.some((range) => tick >= range.a && tick <= range.b)
    const snapTick = (tick: number) =>
      findNearestNoteSnapTick(tick, data.current.bars, data.current.totalTicks)

    const updates: Array<{
      id: number
      tick: number
      duration: number
      staccato: boolean
    }> = []
    for (const event of selected) {
      const independent = independentNoteSelRef.current.has(event.id)
      const startSelected = independent || inSelectedMeasures(event.tick)
      const endSelected =
        independent || inSelectedMeasures(event.tick + event.duration)
      if (!startSelected && !endSelected) continue

      const startBar = barAtTick(event.tick)
      const short = !!startBar && noteStaccato(event.tick, event.duration, startBar)
      if (short && startSelected) {
        // 短音符规则：只吸起点，保留原时值并标记 staccato
        const start = snapTick(event.tick)
        if (start === null) continue
        updates.push({
          id: event.id,
          tick: start,
          duration: event.duration,
          staccato: true,
        })
        continue
      }

      const originalEnd = event.tick + event.duration
      let nextStart = event.tick
      let nextEnd = originalEnd
      if (startSelected) {
        const start = snapTick(event.tick)
        if (start !== null) nextStart = start
      }
      if (endSelected) {
        const end = snapTick(originalEnd)
        if (end !== null) nextEnd = end
      }
      const duration = Math.max(1, nextEnd - nextStart)
      const targetBar = barAtTick(nextStart) ?? startBar
      updates.push({
        id: event.id,
        tick: nextStart,
        duration,
        staccato: noteStaccato(nextStart, duration, targetBar),
      })
    }
    if (updates.length === 0) return
    commitLocalNotePropertyEdits(track, updates)
  }
  const nudgeSelectedLocalNotes = (direction: -1 | 1) => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const selected = selectedLocalNoteEvents(track)
    if (selected.length === 0) return
    const anchorTick = Math.min(...selected.map((event: any) => event.tick))
    const targetTick = findAdjacentNoteSnapTick(
      anchorTick,
      direction,
      data.current.bars,
      data.current.totalTicks,
    )
    if (targetTick === null) return
    const delta = targetTick - anchorTick
    if (delta === 0) return
    commitLocalNotePropertyEdits(
      track,
      selected.map((event: any) => ({
        id: event.id,
        tick: event.tick + delta,
        staccato: noteStaccato(
          event.tick + delta,
          event.duration,
          barAtTick(event.tick + delta),
        ),
      })),
    )
  }
  const shiftSelectedLocalNotePitch = (semitones: number) => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    if (!Number.isSafeInteger(semitones) || semitones === 0) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const selected = selectedLocalNoteEvents(track)
    if (selected.length === 0) return
    commitLocalNotePropertyEdits(
      track,
      selected.map((event: any) => ({
        id: event.id,
        noteNumber: clamp(event.noteNumber + semitones, 0, 127),
      })),
    )
    previewSelectedLocalNotePitch(selected, semitones)
  }
  const resizeSelectedLocalNotes = (direction: -1 | 1) => {
    if (!localMidiEditable || isPlaying || !activeZone) return
    const track = findRealTrack(activeZone.id)
    if (!track) return
    const selected = selectedLocalNoteEvents(track)
    if (selected.length === 0) return
    const anchorEnd = Math.max(
      ...selected.map((event: any) => event.tick + event.duration),
    )
    const anchorEndBar = barAtTick(anchorEnd)
    if (!anchorEndBar || !(anchorEndBar.snapStepSec > 0)) return
    const targetTick = findAdjacentNoteSnapTick(
      anchorEnd,
      direction,
      data.current.bars,
      data.current.totalTicks,
    )
    let delta: number
    if (targetTick === null) {
      if (direction > 0) return
      // No earlier visible grid line: the explicit minimum-length rule still
      // applies so the last shrink can create a 1-tick staccato note.
      delta = -Infinity
    } else {
      delta = targetTick - anchorEnd
    }
    if (direction < 0) {
      const minDuration = Math.min(
        ...selected.map((event: any) => event.duration),
      )
      // One uniform delta keeps a multi-selection consistent; never push any
      // selected note below the one-tick minimum. The 1-tick clamp is
      // intentional so a note can be shortened into a staccato note.
      delta = Math.max(delta, 1 - minDuration)
    }
    if (delta === 0) return
    commitLocalNotePropertyEdits(
      track,
      selected.map((event: any) => ({
        id: event.id,
        duration: event.duration + delta,
        staccato: noteStaccato(
          event.tick,
          event.duration + delta,
          barAtTick(event.tick),
        ),
      })),
    )
  }
  // ---------------------------------------------------------- 小节边界拖动
  const measureBoundaryHitForIndex = (index: number): BoundaryHit | null => {
    const bars = data.current.bars
    if (index < 0 || index >= bars.length) return null
    const rightBar = bars[index]
    if (index > 0 && bars[index - 1].measure + 1 !== rightBar.measure) {
      return null
    }
    return {
      rightBar,
      leftMeasure: index === 0 ? -1 : bars[index - 1].measure,
      rightMeasure: rightBar.measure,
    }
  }
  const applyBoundaryMidiCoupling = (
    drag: BoundaryDragInfo,
    finalTiming: ProjectTiming,
  ) => {
    const transform = getBoundaryContentTransform(
      drag.beforeTiming,
      finalTiming,
      drag.rightMeasure,
      tempoMap,
    )
    if (!transform) return false
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return false
    const baseClips = drag.beforeSnapshot.midiClips
    const clipsMap: MidiClipMap = { ...baseClips }
    const trackList = ((songStore.song.tracks ?? []) as any[]).filter(
      (track) => !track.isConductorTrack,
    )
    let changed = false
    for (const track of trackList) {
      let notesChanged = false
      let controllerChanged = false
      for (const event of localNoteEvents(track)) {
        const mapped = transformBoundaryNote(
          { tick: event.tick, duration: event.duration },
          transform,
        )
        if (!mapped) continue
        if (
          mapped.tick === Math.round(event.tick) &&
          mapped.duration === Math.round(event.duration)
        ) {
          continue
        }
        track.updateEvent(event.id, {
          tick: mapped.tick,
          duration: mapped.duration,
        })
        notesChanged = true
      }
      for (const event of ((track.getEvents?.() ?? []) as any[]).filter(
        (e) =>
          e.type === "channel" &&
          e.subtype === "controller" &&
          e.controllerType === SUSTAIN_CONTROLLER_TYPE,
      )) {
        const mappedTick = transformBoundaryTick(event.tick, transform)
        if (mappedTick === null || mappedTick === Math.round(event.tick)) {
          continue
        }
        track.updateEvent(event.id, { tick: mappedTick })
        controllerChanged = true
      }
      if (!notesChanged && !controllerChanged) continue
      changed = true
      const trackId = String(track.id)
      if (notesChanged) {
        clipsMap[trackId] = syncClipsFromTrackNotes(
          localNoteData(track),
          baseClips[trackId],
        )
      }
    }
    if (!changed) return false
    const snapshot = songToSnapshot(songStore.song)
    setTabs((ts) =>
      ts.map((t) =>
        t.id === activeTabRef.current
          ? {
              ...t,
              timing: finalTiming,
              midiClips: clipsMap,
              midi: snapshot,
            }
          : t,
      ),
    )
    setMidiRev((value) => value + 1)
    return true
  }

  const moveBoundaryDrag = (clientX: number) => {
    const drag = boundaryDragRef.current
    if (!drag) return
    const rawTick = clamp(tickFromClientX(clientX), 0, data.current.totalTicks)
    let targetSec = secondsAtTick(rawTick)
    targetSec = clamp(targetSec, drag.minSec, drag.maxSec)
    drag.targetSec = targetSec
    const moved = Math.abs(targetSec - drag.oldBoundarySec) > 1e-6
    if (moved) {
      const next = setMeasureStartSeconds(
        drag.beforeTiming,
        drag.rightMeasure,
        targetSec,
      )
      drag.moved = true
      applyActiveTiming(next)
      setBoundaryDragHud({
        leftMeasure: drag.leftMeasure,
        rightMeasure: drag.rightMeasure,
        leftBefore:
          drag.leftMeasure >= 0 ? drag.oldBoundarySec - drag.leftStartSec : 0,
        leftAfter:
          drag.leftMeasure >= 0 ? targetSec - drag.leftStartSec : 0,
        rightBefore: drag.rightEndSec - drag.oldBoundarySec,
        rightAfter: drag.rightEndSec - targetSec,
      })
    } else if (drag.moved) {
      drag.moved = false
      applyActiveTiming(drag.beforeTiming)
      setBoundaryDragHud(null)
    }
  }

  const cancelBoundaryDrag = () => {
    const drag = boundaryDragRef.current
    boundaryDragRef.current = null
    boundaryDragCleanupRef.current?.()
    boundaryDragCleanupRef.current = null
    setBoundaryDragHud(null)
    if (drag?.moved) {
      applyActiveTiming(drag.beforeTiming)
    }
  }

  const finishBoundaryDrag = () => {
    const drag = boundaryDragRef.current
    if (!drag) return
    boundaryDragRef.current = null
    boundaryDragCleanupRef.current?.()
    boundaryDragCleanupRef.current = null
    setBoundaryDragHud(null)
    if (!drag.moved) {
      const boundaryTick = contentTickAtSeconds(
        tempoMap,
        timebase,
        drag.oldBoundarySec,
      )
      if (drag.origin === "ruler") {
        seekTo(boundaryTick)
      } else if (drag.origin !== "block") {
        editSelRef.current = { a: boundaryTick, b: boundaryTick }
        activateMeasureForTick(boundaryTick)
      }
      return
    }
    const finalTiming = setMeasureStartSeconds(
      drag.beforeTiming,
      drag.rightMeasure,
      drag.targetSec,
    )
    applyActiveTiming(finalTiming)
    if (coupleBoundaryMidiRef.current) {
      applyBoundaryMidiCoupling(drag, finalTiming)
    }
    pushTimelineHistory("调整小节边界", drag.beforeSnapshot)
  }

  const beginMeasureBoundaryDrag = (
    hit: BoundaryHit,
    origin: "ruler" | "workspace" | "block" = "ruler",
  ) => {
    if (
      isPlaying ||
      boundaryDragRef.current ||
      !data.current.gridDrawPlan.boundaryDragEnabled
    ) {
      return
    }
    const beforeTiming = activeTimingRef.current
    const leftStartSec =
      hit.leftMeasure >= 0
        ? getMeasureStartSeconds(beforeTiming, hit.leftMeasure)
        : 0
    const oldBoundarySec = getMeasureStartSeconds(
      beforeTiming,
      hit.rightMeasure,
    )
    const rightEndSec = getMeasureStartSeconds(
      beforeTiming,
      hit.rightMeasure + 1,
    )
    const minSec =
      hit.leftMeasure >= 0 ? leftStartSec + MIN_MEASURE_DURATION_SECONDS : 0
    const maxSec = rightEndSec - MIN_MEASURE_DURATION_SECONDS
    if (!(maxSec > minSec)) return
    const beforeSnapshot = captureTimelineSnapshot()
    if (!beforeSnapshot) return
    boundaryDragRef.current = {
      origin,
      leftMeasure: hit.leftMeasure,
      rightMeasure: hit.rightMeasure,
      leftStartSec,
      oldBoundarySec,
      rightEndSec,
      minSec,
      maxSec,
      moved: false,
      targetSec: oldBoundarySec,
      beforeTiming,
      beforeSnapshot,
    }
    const activeMeasure = Math.max(0, hit.leftMeasure)
    activeSegmentMeasureRef.current = activeMeasure
    setActiveSegmentMeasure(activeMeasure)
    setEditMenu(null)
    document.body.style.cursor = "col-resize"
    const onMove = (event: globalThis.MouseEvent) => {
      event.preventDefault()
      moveBoundaryDrag(event.clientX)
    }
    const onUp = () => finishBoundaryDrag()
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopImmediatePropagation()
      cancelBoundaryDrag()
    }
    const cleanup = () => {
      window.removeEventListener("mousemove", onMove)
      window.removeEventListener("mouseup", onUp)
      window.removeEventListener("keydown", onKey, true)
      document.body.style.cursor = ""
    }
    boundaryDragCleanupRef.current = cleanup
    window.addEventListener("mousemove", onMove)
    window.addEventListener("mouseup", onUp)
    window.addEventListener("keydown", onKey, true)
  }

  useEffect(
    () => () => {
      boundaryDragCleanupRef.current?.()
      boundaryDragCleanupRef.current = null
    },
    [],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!localMidiEditable || e.isComposing) return
      if (isTypingControlTarget(e.target)) return
      if (
        openMenu !== null ||
        editMenu !== null ||
        ctxMenu !== null ||
        tempoOpen
      ) {
        return
      }
      const mod = e.ctrlKey || e.metaKey
      const key = e.key
      const lower = key.toLowerCase()
      const arrowKey =
        key === "ArrowLeft" ||
        key === "ArrowRight" ||
        key === "ArrowUp" ||
        key === "ArrowDown"
      if (!arrowKey) stopLocalKeyRepeat()
      if (
        leftPanelFocusedRef.current &&
        !mod &&
        !e.altKey &&
        (key === "ArrowUp" || key === "ArrowDown") &&
        ((leftMode === "assets" && selectedAssets.length > 0) ||
          (leftMode === "tracks" && selectedTracks.length > 0))
      ) {
        stopLocalKeyRepeat()
        return
      }
      if (!mod && !e.altKey && !e.shiftKey && lower === "z") {
        e.preventDefault()
        if (!e.repeat) createLocalNoteAtEditPosition(false)
        return
      }
      if (!mod && !e.altKey && !e.shiftKey && lower === "x") {
        e.preventDefault()
        if (!e.repeat) {
          if (selectedPedalIdsRef.current.size > 0) snapSelectedPedalIntervals()
          else snapSelectedLocalNotes()
        }
        return
      }
      if (!mod && !e.altKey && lower === "v") {
        e.preventDefault()
        if (!e.repeat) applyQuickPedalToSelectedMeasures(e.shiftKey)
        return
      }
      if (!mod && !e.altKey && !e.shiftKey && lower === "i") {
        e.preventDefault()
        if (!e.repeat) insertMeasureAtSelection()
        return
      }
      if (!mod && !e.altKey && !e.shiftKey && lower === "o") {
        e.preventDefault()
        if (!e.repeat) deleteSelectedMeasureRightBoundary()
        return
      }
      if (!mod && !e.altKey && !e.shiftKey && lower === "c") {
        e.preventDefault()
        if (!e.repeat) {
          if (selectedPedalIdsRef.current.size > 0) {
            splitSelectedPedalIntervals()
          } else {
            cutSelectedLocalNotes()
          }
        }
        return
      }
      if (!mod && !e.altKey && !e.shiftKey && lower === "t") {
        e.preventDefault()
        if (!e.repeat) {
          if (selectedPedalIdsRef.current.size > 0) {
            mergeSelectedPedalIntervals()
          } else {
            mergeSelectedLocalNotes()
          }
        }
        return
      }
      if (!mod && !e.altKey && !e.shiftKey && lower === "r") {
        e.preventDefault()
        if (!e.repeat) {
          if (selectedPedalIdsRef.current.size > 0) {
            repeatSelectedPedalIntervals()
          } else {
            repeatSelectedLocalNotes()
          }
        }
        return
      }
      if (!mod && !e.altKey && !e.shiftKey && lower === "d") {
        e.preventDefault()
        if (!e.repeat) alignSelectedLocalNoteEnds()
        return
      }
      if (!mod && !e.altKey && !e.shiftKey && lower === "s") {
        e.preventDefault()
        if (!e.repeat) sustainSelectedLocalNotes()
        return
      }
      if (
        mod &&
        !e.altKey &&
        !e.shiftKey &&
        (key === "ArrowUp" || key === "ArrowDown")
      ) {
        e.preventDefault()
        if (e.repeat) return
        const action = () =>
          shiftSelectedLocalNotePitch(key === "ArrowUp" ? 12 : -12)
        action()
        startLocalKeyRepeat(`ctrl-${key}`, action)
        return
      }
      if (
        !mod &&
        !e.altKey &&
        !e.shiftKey &&
        (key === "ArrowLeft" ||
          key === "ArrowRight" ||
          key === "ArrowUp" ||
          key === "ArrowDown")
      ) {
        e.preventDefault()
        if (e.repeat) return
        const action =
          key === "ArrowLeft"
            ? () => {
                if (selectedPedalIdsRef.current.size > 0) {
                  nudgeSelectedPedalIntervals(-1)
                } else {
                  nudgeSelectedLocalNotes(-1)
                }
              }
            : key === "ArrowRight"
              ? () => {
                  if (selectedPedalIdsRef.current.size > 0) {
                    nudgeSelectedPedalIntervals(1)
                  } else {
                    nudgeSelectedLocalNotes(1)
                  }
                }
              : key === "ArrowUp"
                ? () => {
                    if (selectedPedalIdsRef.current.size === 0) {
                      shiftSelectedLocalNotePitch(1)
                    }
                  }
                : () => {
                    if (selectedPedalIdsRef.current.size === 0) {
                      shiftSelectedLocalNotePitch(-1)
                    }
                  }
        action()
        startLocalKeyRepeat(key, action)
        return
      }
      if (
        !mod &&
        !e.altKey &&
        e.shiftKey &&
        (key === "ArrowLeft" || key === "ArrowRight")
      ) {
        e.preventDefault()
        if (e.repeat) return
        const action = () => {
          if (selectedPedalIdsRef.current.size > 0) {
            resizeSelectedPedalIntervals(key === "ArrowLeft" ? -1 : 1)
          } else {
            resizeSelectedLocalNotes(key === "ArrowLeft" ? -1 : 1)
          }
        }
        action()
        startLocalKeyRepeat(key, action)
        return
      }
      if (mod && !e.altKey && !e.shiftKey && lower === "a") {
        e.preventDefault()
        if (!e.repeat) selectAllMeasuresAndNotes()
        return
      }
      if (key === "Delete" || key === "Backspace") {
        e.preventDefault()
        if (selectedPedalIdsRef.current.size > 0) {
          deleteSelectedPedalIntervals()
        } else {
          deleteSelectedLocalNotes()
        }
      } else if (mod && lower === "z") {
        e.preventDefault()
        if (e.shiftKey) redoLocalOrTimeline()
        else undoLocalOrTimeline()
      } else if (mod && lower === "y") {
        e.preventDefault()
        redoLocalOrTimeline()
      } else if (mod && !e.repeat && !e.shiftKey && !e.altKey && lower === "c") {
        if (window.getSelection()?.toString()) return
        e.preventDefault()
        copySelectedLocalNotes()
      } else if (mod && !e.repeat && !e.shiftKey && lower === "v") {
        if (window.getSelection()?.toString()) return
        e.preventDefault()
        const dest = ensureEditPosition(e.altKey)
        activateMeasureForTick(dest)
        pasteLocalNotesAt(dest)
      } else if (mod && !e.repeat && !e.shiftKey && !e.altKey && lower === "d") {
        if (window.getSelection()?.toString()) return
        e.preventDefault()
        duplicateSelectedLocalNotes()
      } else if (key === "Escape") {
        clearLocalNoteSelectionState()
        midiDragRef.current = null
        if (wrapRef.current) wrapRef.current.style.cursor = ""
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift") {
        stopLocalKeyRepeat()
        return
      }
      if (e.key === "Control" || e.key === "Meta") {
        stopLocalKeyRepeat("ctrl-ArrowUp")
        stopLocalKeyRepeat("ctrl-ArrowDown")
        return
      }
      if (
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowDown"
      ) {
        stopLocalKeyRepeat(e.key)
        stopLocalKeyRepeat(`ctrl-${e.key}`)
      }
    }
    const onBlur = () => stopLocalKeyRepeat()
    const onVisibility = () => {
      if (document.hidden) stopLocalKeyRepeat()
    }
    const onFocusIn = (e: FocusEvent) => {
      if (isTypingControlTarget(e.target)) stopLocalKeyRepeat()
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", onBlur)
    window.addEventListener("focusin", onFocusIn)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", onBlur)
      window.removeEventListener("focusin", onFocusIn)
      document.removeEventListener("visibilitychange", onVisibility)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    localMidiEditable,
    activeZone,
    localZone,
    isPlaying,
    activeTab,
    openMenu,
    editMenu,
    ctxMenu,
    tempoOpen,
    timebase,
    tempoMap,
    activeTiming,
    leftMode,
    selectedAssets,
    selectedTracks,
  ])

  useEffect(() => {
    if (!localGroupSelectable) return
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || isTypingControlTarget(e.target)) return
      if (
        openMenu !== null ||
        editMenu !== null ||
        ctxMenu !== null ||
        tempoOpen ||
        memberPaletteOpenId !== null ||
        trackRemovalPending !== null
      ) {
        return
      }
      const key = e.key
      const lower = key.toLowerCase()
      const mod = e.ctrlKey || e.metaKey
      if (
        !mod &&
        !e.altKey &&
        !e.shiftKey &&
        /^[1-9]$/.test(key) &&
        !e.repeat
      ) {
        e.preventDefault()
        assignSelectedMergedNotes(Number(key) - 1)
        return
      }
      if (mod && !e.altKey && !e.shiftKey && lower === "a") {
        e.preventDefault()
        if (e.repeat) return
        mergedNoteSelectionRef.current = new Set(
          activeZone?.notes
            .filter((note) => note.id != null && note.trackId)
            .map((note) =>
              noteSelectionKey(note.trackId!, note.id!),
            ) ?? [],
        )
        return
      }
      if (mod && lower === "z") {
        e.preventDefault()
        if (e.shiftKey) redoLocalOrTimeline()
        else undoLocalOrTimeline()
        return
      }
      if (mod && lower === "y") {
        e.preventDefault()
        redoLocalOrTimeline()
        return
      }
      if (key === "Escape") {
        clearLocalNoteSelectionState()
        midiDragRef.current = null
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    localGroupSelectable,
    activeZone,
    localZone,
    activeTab,
    isPlaying,
    openMenu,
    editMenu,
    ctxMenu,
    tempoOpen,
    memberPaletteOpenId,
    trackRemovalPending,
  ])

  // Repeat timers must survive note edits (which recreate the keydown effect
  // through activeZone) but stop when the editor context or a menu changes.
  useEffect(() => {
    return () => stopLocalKeyRepeat()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    localMidiEditable,
    localZone,
    isPlaying,
    activeTab,
    openMenu,
    editMenu,
    ctxMenu,
    tempoOpen,
  ])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (localZone) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return
      const key = e.key.toLowerCase()
      const hasTextSelection = !!window.getSelection()?.toString()
      const anyMenuOpen =
        openMenu !== null ||
        editMenu !== null ||
        ctxMenu !== null ||
        tempoOpen
      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        (key === "delete" || key === "backspace") &&
        !hasTextSelection &&
        !anyMenuOpen
      ) {
        if (e.isComposing) return
        if (selectedClipsRef.current.length === 0) return
        e.preventDefault()
        if (!e.repeat) deleteSelectedClips()
        return
      }
      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        (key === "i" || key === "o")
      ) {
        if (
          e.isComposing ||
          openMenu !== null ||
          editMenu !== null ||
          ctxMenu !== null ||
          tempoOpen
        ) {
          return
        }
        e.preventDefault()
        if (!e.repeat) {
          if (key === "i") insertMeasureAtSelection()
          else deleteSelectedMeasureRightBoundary()
        }
        return
      }
      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        (key === "c" || key === "t") &&
        !hasTextSelection &&
        !anyMenuOpen
      ) {
        if (key === "c") {
          if (
            !e.repeat &&
            editSelRef.current &&
            selectedClipsRef.current.length > 0
          ) {
            e.preventDefault()
            splitSelectedClipsAt(editSelRef.current.a)
          }
          return
        }
        if (key === "t") {
          if (e.repeat) return
          e.preventDefault()
          mergeSelectedClips()
          return
        }
      }
      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        !hasTextSelection &&
        !anyMenuOpen &&
        selectedClipsRef.current.length > 0
      ) {
        const intervals = selectedClipsRef.current
          .map((clip) => clipIntervalByRef(clip))
          .filter(
            (
              interval,
            ): interval is { start: number; end: number; trackKey: string } =>
              interval !== null,
          )
        if (intervals.length > 0) {
          e.preventDefault()
          if (!e.repeat) {
            const startTick = Math.min(
              ...intervals.map((interval) => interval.start),
            )
            const span = measureTickSpanAt(startTick)
            const direction = e.key === "ArrowLeft" ? -1 : 1
            const desired = direction * span
            const delta = resolveClipMoveDelta(
              desired,
              true,
              selectedClipsRef.current,
            )
            if (Math.abs(delta) >= 0.5) {
              const before = captureTimelineSnapshot()
              if (
                before &&
                applyMoveClips(selectedClipsRef.current, delta)
              ) {
                pushTimelineHistory(
                  direction < 0 ? "左移片段" : "右移片段",
                  before,
                )
              }
            }
          }
          return
        }
      }
      if (!(e.ctrlKey || e.metaKey)) return
      if (key === "a" && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        if (!e.repeat) selectAllMeasuresAndNotes()
      } else if (key === "z" && !e.altKey) {
        if (hasTextSelection) return
        e.preventDefault()
        if (!e.repeat) {
          if (e.shiftKey) redoTimelineEdit()
          else undoTimelineEdit()
        }
      } else if (key === "y" && !e.altKey && !e.shiftKey) {
        if (hasTextSelection) return
        e.preventDefault()
        if (!e.repeat) redoTimelineEdit()
      } else if (key === "c" && !e.altKey && !e.shiftKey) {
        if (hasTextSelection) return
        e.preventDefault()
        if (!e.repeat) copySelectedClips()
      } else if (key === "v" && !e.shiftKey) {
        if (hasTextSelection) return
        e.preventDefault()
        if (!e.repeat) {
          if (editSelRef.current) {
            pasteSelectedClips()
          } else {
            ensureOverviewEditPosition()
            pasteSelectedClips()
          }
        }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    localZone,
    isPlaying,
    activeTab,
    selectedTracks,
    rows,
    openMenu,
    editMenu,
    ctxMenu,
    tempoOpen,
    localMidiEditable,
    activeAudioZone,
    tempoMap,
    selectedClips,
    activeTiming,
  ])

  // ---------------------------------------------------------------- 混音器操作
  const gainToDb = (gain: number | undefined) => {
    const g = gain ?? 1
    if (g <= 0.001) return -60
    return Math.max(-60, Math.min(0, 20 * Math.log10(g)))
  }
  const dbToGain = (db: number) => Math.max(0, Math.min(1, Math.pow(10, db / 20)))
  const updateMixerState = (fn: (prev: MixerState) => MixerState) => {
    if (!tabsRef.current.some((t) => t.id === activeTabRef.current)) return
    setTabs((ts) =>
      ts.map((t) => (t.id === activeTabRef.current ? { ...t, mixer: fn(t.mixer ?? {}) } : t)),
    )
  }
  const patchMixerChannel = (
    kind: "tracks" | "zones",
    id: string,
    patch: Partial<MixerChannelState>,
  ) => {
    updateMixerState((prev) => ({
      ...prev,
      [kind]: {
        ...(prev[kind] ?? {}),
        [id]: { ...(prev[kind]?.[id] ?? {}), ...patch },
      },
    }))
  }
  const findRealTrack = (trackId: string) =>
    ((songStore.song.tracks ?? []) as any[]).find((t) => String(t.id) === trackId)
  const setMidiTrackProgram = (trackId: string, program: number) => {
    const track = findRealTrack(trackId)
    if (!track) return
    const events = ((track.getEvents?.() ?? []) as any[])
      .filter((e) => e.type === "channel" && e.subtype === "programChange")
      .sort((a, b) => a.tick - b.tick)
    if (events.length > 0) track.updateEvent(events[0].id, { value: program })
    else track.addEvent({ type: "channel", subtype: "programChange", tick: 0, value: program })
    if (typeof track.channel === "number") {
      try {
        player.sendEvent(programChangeMidiEvent(0, track.channel, program) as any)
      } catch {}
    }
    const snapshot = songToSnapshot(songStore.song)
    setTabs((ts) => ts.map((t) => (t.id === activeTabRef.current ? { ...t, midi: snapshot } : t)))
    setMidiRev((v) => v + 1)
  }
  const setMidiTrackGain = (trackId: string, gain: number) => {
    patchMixerChannel("tracks", trackId, { gain })
    const track = findRealTrack(trackId)
    if (!track) return
    const cc = Math.max(0, Math.min(127, Math.round(gain * 100)))
    const events = ((track.getEvents?.() ?? []) as any[]).filter(
      (e) => e.type === "channel" && e.subtype === "controller" && e.controllerType === 7,
    )
    const atZero = events.find((e) => e.tick === 0)
    if (atZero) track.updateEvent(atZero.id, { value: cc })
    else track.addEvent({ type: "channel", subtype: "controller", tick: 0, controllerType: 7, value: cc })
    if (typeof track.channel === "number") {
      try {
        player.sendEvent(volumeMidiEvent(0, track.channel, cc) as any)
      } catch {}
    }
    const snapshot = songToSnapshot(songStore.song)
    setTabs((ts) => ts.map((t) => (t.id === activeTabRef.current ? { ...t, midi: snapshot } : t)))
    setMidiRev((v) => v + 1)
  }

  const zoomPercent = Math.round((BASE_BARS / viewBars) * 100)
  const timelineMenuHasClipboard = timelineClipboardRef.current?.tabId === activeTab
  const selectedClipMenuHasClipboard = !!selectedClipClipboardRef.current
  const selectedClipMenuHasSelection = selectedClips.length > 0
  const timelineMenuCanEdit = !localZone && !isPlaying
  const timelineMenuCanUndo = timelineMenuCanEdit && timelineUndoRef.current.length > 0
  const timelineMenuCanRedo = timelineMenuCanEdit && timelineRedoRef.current.length > 0
  const activeSaveStatus: SaveProjectStatus | undefined = activeTab
    ? saveStore.projects[activeTab]
    : undefined
  const saveStatusView = !activeTab
    ? null
    : !activeSaveStatus
      ? { text: "未保存", color: "#c8a35a" }
      : activeSaveStatus.error
        ? {
            text:
              activeSaveStatus.saving || activeSaveStatus.retrying
                ? "自动保存失败，重试中…"
                : "自动保存失败",
            color: "#e08a8a",
            title: activeSaveStatus.error,
          }
        : activeSaveStatus.saving
          ? { text: "保存中…", color: "#c8a35a" }
          : activeSaveStatus.dirty
            ? { text: "有未保存的更改", color: "#c8a35a" }
            : activeSaveStatus.savedAt
              ? {
                  text: `已保存 ${new Date(activeSaveStatus.savedAt).toLocaleTimeString()}`,
                  color: "#6a7488",
                }
              : { text: "已保存", color: "#6a7488" }

  const projectGridDefaults = getProjectGridDefaults(activeTiming)
  const projectDefaultSnapStep = getProjectDefaultSnapStep(activeTiming)
  const activeGridInfo = getMeasureGridInfo(activeTiming, activeSegmentMeasure)
  const activeSnapInfo = getSegmentSnapStep(activeTiming, activeSegmentMeasure)
  const activeTempoDisplay = getMeasureTempoDisplay(
    activeTiming,
    activeSegmentMeasure,
  )
  const activeTempoBpmText =
    activeTempoDisplay.bpm === null
      ? "—"
      : activeTempoDisplay.bpm.toFixed(1)
  const gridCustom = activeGridInfo.overridden && !activeGridInfo.editable
  const snapFollowing = activeSnapInfo.source === "grid"
  const changeGridFraction = (
    numerator: number,
    denominator: GridDenominator,
  ) => {
    const measure = activeSegmentMeasureRef.current
    const timing = activeTimingRef.current
    const next = setMeasureGridFraction(
      timing,
      measure,
      numerator,
      denominator,
    )
    if (next !== timing) applyActiveTiming(next)
  }
  const changeSnapFollow = (follow: boolean) => {
    const measure = activeSegmentMeasureRef.current
    const timing = activeTimingRef.current
    const next = setSegmentSnapStep(
      timing,
      measure,
      follow ? "grid" : activeSnapInfo.step,
    )
    if (next !== timing) applyActiveTiming(next)
  }
  const changeSnapStep = (step: Rational) => {
    const measure = activeSegmentMeasureRef.current
    const timing = activeTimingRef.current
    const next = setSegmentSnapStep(timing, measure, step)
    if (next !== timing) applyActiveTiming(next)
  }
  const applyProjectDefaults = (defaults: {
    gridDensity: number | null
    gridDenominator: GridDenominator
    snapStep: Rational | null
  }) => {
    const timing = activeTimingRef.current
    let next = timing
    if (defaults.gridDensity === null) {
      next = setProjectDefaultGridDenominator(
        next,
        defaults.gridDenominator,
      )
    } else {
      next = setProjectDefaultGridFraction(
        next,
        defaults.gridDensity,
        defaults.gridDenominator,
      )
    }
    next = setProjectDefaultSnapStep(next, defaults.snapStep)
    next = pruneRedundantTimingOverrides(next)
    if (next !== timing) applyActiveTiming(next)
  }
  const boundaryHandles = (() => {
    if (
      !activeTab ||
      isPlaying ||
      !data.current.gridDrawPlan.boundaryDragEnabled
    ) {
      return []
    }
    const ppt = pxPerTick()
    const scrollPx = Math.round(scrollRef.current * ppt)
    const handles: { key: string; x: number; hit: BoundaryHit }[] = []
    for (let index = 0; index < bars.length; index += 1) {
      const hit = measureBoundaryHitForIndex(index)
      if (!hit) continue
      const x = PAD_L + hit.rightBar.tick * ppt - scrollPx
      if (x < -10 || x > size.w + 10) continue
      handles.push({ key: `measure-boundary-${hit.rightMeasure}`, x, hit })
    }
    return handles
  })()
  const measureInterval = (measure: number): { a: number; b: number } | null => {
    const all = data.current.bars
    const index = all.findIndex((bar) => bar.measure === measure)
    if (index < 0) return null
    const bar = all[index]
    const b = all[index + 1]?.tick ?? data.current.totalTicks
    return { a: bar.tick, b: Math.max(bar.tick, b) }
  }
  const syncLocalNoteSelection = () => {
    if (!activeZone) {
      midiSelRef.current = new Set()
      return
    }
    const intervals = [...selectedMeasuresRef.current]
      .map((m) => measureInterval(m))
      .filter((value): value is { a: number; b: number } => value !== null)
    const next = new Set<number>()
    for (const note of activeZone.notes) {
      if (note.id == null) continue
      if (independentNoteSelRef.current.has(note.id)) {
        next.add(note.id)
        continue
      }
      if (excludedMeasureNoteSelRef.current.has(note.id)) continue
      if (
        intervals.some((interval) =>
          noteSoundsInRange(note.tick, note.duration, interval),
        )
      ) {
        next.add(note.id)
      }
    }
    midiSelRef.current = next
  }
  const selectMeasureBlock = (measure: number, additive: boolean) => {
    const current = selectedMeasuresRef.current
    const next = selectMeasureRange(current, measure, additive)
    selectedMeasuresRef.current = next
    setSelectedMeasures(next)
    if (!additive) {
      independentNoteSelRef.current = new Set()
      excludedMeasureNoteSelRef.current = new Set()
    } else if (activeZone) {
      // Ctrl+click extends to a contiguous span. Re-include notes belonging
      // to measures that are newly covered by that span, while preserving
      // individual note exclusions in measures that were already selected.
      const addedMeasures = [...next].filter((m) => !current.has(m))
      const intervals = addedMeasures
        .map((m) => measureInterval(m))
        .filter((value): value is { a: number; b: number } => value !== null)
        .sort((a, b) => a.a - b.a)
      const merged: Array<{ a: number; b: number }> = []
      for (const interval of intervals) {
        const last = merged[merged.length - 1]
        if (last !== undefined && interval.a <= last.b) {
          last.b = Math.max(last.b, interval.b)
        } else {
          merged.push({ ...interval })
        }
      }
      if (merged.length > 0) {
        const excluded = excludedMeasureNoteSelRef.current
        for (const note of activeZone.notes) {
          if (
            note.id != null &&
            merged.some((interval) =>
              noteSoundsInRange(note.tick, note.duration, interval),
            )
          ) {
            excluded.delete(note.id)
          }
        }
      }
    }
    activeSegmentMeasureRef.current = measure
    setActiveSegmentMeasure(measure)
    setEditMenu(null)
    if (!activeZone) return
    syncLocalNoteSelection()
  }
  const insertMeasureAtSelection = () => {
    if (isPlaying || activeAudioZone) return
    if (selectedMeasuresRef.current.size === 0) return
    if (!localMidiEditable) {
      const selectedRows = rows.filter((row) =>
        selectedTracks.includes(row.id),
      )
      if (
        selectedRows.length > 0 &&
        selectedRows.every((row) => row.audioPeaks !== undefined)
      ) {
        return
      }
      const hasMidiTrack = ((songStore.song.tracks ?? []) as any[]).some(
        (track) => !track.isConductorTrack,
      )
      if (!hasMidiTrack) return
    }

    const targetMeasure = Math.max(...selectedMeasuresRef.current)
    const beforeTiming = activeTimingRef.current
    const beforeSnapshot = captureTimelineSnapshot(true)
    if (!beforeSnapshot) return
    const curTab = tabsRef.current.find((t) => t.id === activeTabRef.current)
    if (!curTab) return
    const withTime = coupleBoundaryMidiRef.current
    const result = withTime
      ? insertMeasureWithTime(beforeTiming, targetMeasure)
      : {
          timing: insertMeasureGridOnly(beforeTiming, targetMeasure),
          gapStartSec: 0,
          gapDurationSec: 0,
        }
    const nextTiming = result.timing
    if (!withTime) {
      activeTimingRef.current = nextTiming
      setTabs((ts) =>
        ts.map((t) =>
          t.id === activeTabRef.current ? { ...t, timing: nextTiming } : t,
        ),
      )
      pushTimelineHistory("插入小节", beforeSnapshot)
      return
    }

    const transform = getInsertMeasureContentTransform(
      beforeTiming,
      nextTiming,
      targetMeasure,
      tempoMap,
    )
    if (!transform) return
    const prepared = ensureMidiClipsInTab({
      ...curTab,
      song: songStore.song,
    })
    const clipsMap: MidiClipMap = {}
    const trackList = ((songStore.song.tracks ?? []) as any[]).filter(
      (track) => !track.isConductorTrack,
    )
    for (const track of trackList) {
      const trackId = String(track.id)
      const events = localNoteEvents(track)
      for (const event of events) {
        const start = event.tick
        const end = start + event.duration
        if (end <= transform.boundaryTick) continue
        if (start >= transform.boundaryTick) {
          track.updateEvent(event.id, {
            tick: Math.max(
              0,
              Math.round(start + transform.tickShift),
            ),
          })
        } else {
          const leftDuration = transform.boundaryTick - start
          const rightDuration = end - transform.boundaryTick
          if (leftDuration > 0 && rightDuration > 0) {
            track.updateEvent(event.id, {
              duration: Math.max(1, Math.round(leftDuration)),
            })
            insertLocalNoteData(track, [
              {
                tick: transform.boundaryTick + transform.tickShift,
                duration: Math.max(1, Math.round(rightDuration)),
                noteNumber: event.noteNumber,
                velocity: event.velocity ?? 100,
                ...(event.staccato ? { staccato: true } : {}),
              },
            ])
          }
        }
      }
      for (const event of ((track.getEvents?.() ?? []) as any[]).filter(
        (e) =>
          e.type === "channel" &&
          e.subtype === "controller" &&
          e.controllerType === SUSTAIN_CONTROLLER_TYPE,
      )) {
        if (event.tick >= transform.boundaryTick) {
          track.updateEvent(event.id, {
            tick: Math.max(0, Math.round(event.tick + transform.tickShift)),
          })
        }
      }
      const shiftedClips = transformMidiClipsForInsert(
        prepared.midiClips?.[trackId] ?? [],
        transform.boundaryTick,
        transform.tickShift,
      )
      clipsMap[trackId] = syncClipsFromTrackNotes(
        localNoteData(track),
        shiftedClips,
      )
    }
    const midiSnapshot = songToSnapshot(songStore.song)
    activeTimingRef.current = nextTiming
    setTabs((ts) =>
      ts.map((t) =>
        t.id === activeTabRef.current
          ? {
              ...t,
              timing: nextTiming,
              midiClips: clipsMap,
              midi: midiSnapshot,
            }
          : t,
      ),
    )
    setMidiRev((value) => value + 1)
    pushTimelineHistory("插入小节", beforeSnapshot)
  }
  const deleteSelectedMeasureRightBoundary = () => {
    if (isPlaying || selectedMeasuresRef.current.size === 0) return
    const rightMeasure = Math.max(...selectedMeasuresRef.current) + 1
    const beforeTiming = activeTimingRef.current
    const beforeSnapshot = captureTimelineSnapshot(true)
    if (!beforeSnapshot) return
    let nextTiming: ProjectTiming
    try {
      nextTiming = deleteMeasureBoundary(beforeTiming, rightMeasure)
    } catch {
      return
    }
    activeTimingRef.current = nextTiming
    setTabs((ts) =>
      ts.map((t) =>
        t.id === activeTabRef.current ? { ...t, timing: nextTiming } : t,
      ),
    )
    independentNoteSelRef.current = new Set()
    excludedMeasureNoteSelRef.current = new Set()
    midiSelRef.current = new Set()
    window.setTimeout(() => syncLocalNoteSelection(), 0)
    pushTimelineHistory("删除小节线", beforeSnapshot)
  }
  const selectAllMeasuresAndNotes = () => {
    const all = new Set(data.current.bars.map((bar) => bar.measure))
    selectedMeasuresRef.current = all
    setSelectedMeasures(all)
    independentNoteSelRef.current = new Set()
    excludedMeasureNoteSelRef.current = new Set()
    syncLocalNoteSelection()
  }
  const clearMeasureSelection = () => {
    if (selectedMeasuresRef.current.size === 0) return
    const empty = new Set<number>()
    selectedMeasuresRef.current = empty
    setSelectedMeasures(empty)
  }
  const resetViewZoom = () => {
    setViewBars(BASE_BARS)
    viewBarsRef.current = BASE_BARS
    setViewScaleY(1)
    viewScaleYRef.current = 1
    localPitchExpandedRef.current = false
    setLocalPitchExpanded(false)
    skipLocalReframeRef.current = false
    suppressLocalAutoFrameRef.current = false
    scrollYRef.current = 0
    setScrollY(0)
  }

  useEffect(() => {
    const pending = pendingPlayheadRestoreRef.current
    if (!pending || pending.tabId !== activeTab || isPlaying) return
    if (totalTicks <= 0 && pending.tick > 0) return
    const tick = clamp(pending.tick, 0, totalTicks)
    let cancelled = false
    let attempts = 0
    let timer = 0
    const apply = () => {
      if (cancelled) return
      player.setPosition(tick)
      if (
        Math.abs(playerStore.position - tick) > 1 &&
        attempts < 20
      ) {
        attempts += 1
        timer = window.setTimeout(apply, 50)
        return
      }
      pendingPlayheadRestoreRef.current = null
      const applied = playerStore.position
      clockRef.current = { tick: applied, at: performance.now(), speed: 0 }
      lastPosRef.current = applied
      if (clockTextRef.current) {
        clockTextRef.current.textContent = `${secondsAtTick(applied).toFixed(1)}s`
      }
      audioZoneEngineRef.current?.prepareStreams(applied)
    }
    apply()
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, totalTicks, isPlaying, player, playerStore])

  useEffect(() => {
    const pending = pendingViewRestoreRef.current
    if (!pending) return
    if (pending.tabId !== activeTab || pending.localZone !== localZone) return
    if (size.h <= 0) return
    if (localZone && !activeZone && !activeAudioZone) return
    if (localZone && activeZone && !localLayout) return
    pendingViewRestoreRef.current = null
    const visibleTicksAtRestore = Math.max(
      viewBars * 4 * timebase,
      timebase,
    )
    const nextScrollTicks = clamp(
      pending.scrollTicks,
      0,
      Math.max(0, workspaceTicks - visibleTicksAtRestore),
    )
    scrollRef.current = nextScrollTicks
    setScrollTicks(nextScrollTicks)
    let maxY = 0
    if (localZone && localLayout) {
      maxY = Math.max(
        0,
        localLayout.rowH * (localLayout.hi - localLayout.lo + 1) -
          (localLayout.areaBottom - localLayout.areaTop),
      )
    } else if (!localZone && rows.length > 0) {
      const last = rows[rows.length - 1]
      maxY = Math.max(0, last.top + last.height + 12 - size.h)
    }
    const nextScrollY = clamp(pending.scrollY, 0, maxY)
    scrollYRef.current = nextScrollY
    setScrollY(nextScrollY)
    activeSegmentMeasureRef.current = pending.activeSegmentMeasure
    setActiveSegmentMeasure(pending.activeSegmentMeasure)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    activeTab,
    localZone,
    activeZone,
    activeAudioZone,
    localLayout,
    size.h,
    totalTicks,
    workspaceTicks,
    viewBars,
    timebase,
  ])

  return (
    <HornetErrorBoundary>
    <Overlay
      onPointerDownCapture={(e) => {
        leftPanelFocusedRef.current = !!leftPanelRef.current?.contains(
          e.target as Node,
        )
      }}
    >
      <TopBar data-page-active={pageActive ? "1" : "0"}>
        <MenuRow
          onMouseLeave={() => {
            setOpenMenu(null)
            setFileSub(null)
          }}
        >
          <MenuWrap>
            <MenuLabel
              active={openMenu === "file"}
              onMouseEnter={() => {
                setOpenMenu("file")
                setFileSub(null)
              }}
            >
              文件
            </MenuLabel>
            {openMenu === "file" && (
              <Dropdown>
                <MenuItem
                  onClick={() => {
                    createNewProject()
                    setFileSub(null)
                  }}
                >
                  新建项目
                </MenuItem>
                <div style={{ position: "relative" }} onMouseLeave={() => setFileSub((v) => (v === "open" ? null : v))}>
                  <MenuItem onMouseEnter={() => setFileSub("open")}>
                    打开 <span style={{ color: "#aab5c6" }}>▸</span>
                  </MenuItem>
                  {fileSub === "open" && (
                    <SubDropdown>
                      <MenuItem
                        onMouseEnter={() => setFileSub("open")}
                        onClick={() => {
                          dhfInputRef.current?.click()
                          setOpenMenu(null)
                          setFileSub(null)
                        }}
                      >
                        打开 .dhf（已有项目）
                      </MenuItem>
                      <MenuItem
                        onClick={() => {
                          folderNewInputRef.current?.click()
                          setOpenMenu(null)
                          setFileSub(null)
                        }}
                      >
                        打开文件夹…
                      </MenuItem>
                      <MenuItem
                        onClick={() => {
                          openProjectInputRef.current?.click()
                          setOpenMenu(null)
                          setFileSub(null)
                        }}
                      >
                        打开文件（音频 / MIDI）…
                      </MenuItem>
                    </SubDropdown>
                  )}
                </div>
                <div style={{ position: "relative" }} onMouseLeave={() => setFileSub((v) => (v === "import" ? null : v))}>
                  <MenuItem onMouseEnter={() => setFileSub("import")}>
                    导入 <span style={{ color: "#aab5c6" }}>▸</span>
                  </MenuItem>
                  {fileSub === "import" && (
                    <SubDropdown>
                      <MenuItem
                        onMouseEnter={() => setFileSub("import")}
                        onClick={() => {
                          openInputRef.current?.click()
                          setOpenMenu(null)
                          setFileSub(null)
                        }}
                      >
                        导入文件（音频 / MIDI）…
                      </MenuItem>
                      <MenuItem
                        onClick={() => {
                          folderInputRef.current?.click()
                          setOpenMenu(null)
                          setFileSub(null)
                        }}
                      >
                        导入文件夹…
                      </MenuItem>
                    </SubDropdown>
                  )}
                </div>
                <div style={{ position: "relative" }} onMouseLeave={() => setFileSub((v) => (v === "recent" ? null : v))}>
                  <MenuItem onMouseEnter={() => setFileSub("recent")}>
                    打开最近的文件 <span style={{ color: "#aab5c6" }}>▸</span>
                  </MenuItem>
                  {fileSub === "recent" && (
                    <SubDropdown style={{ minWidth: 260 }}>
                      {dhfProjects.length === 0 ? (
                        <MenuItem style={{ color: "#aab5c6", cursor: "default" }}>（暂无 .dhf 文件）</MenuItem>
                      ) : (
                        dhfProjects.slice(0, 10).map((p) => (
                          <MenuItem
                            key={p.path}
                            title={p.path}
                            onClick={() => void openDhfFromDisk(p)}
                          >
                            {p.name}.dhf
                            {p.project ? "" : "（根目录手动保存）"}
                          </MenuItem>
                        ))
                      )}
                    </SubDropdown>
                  )}
                </div>
                <MenuItem onClick={() => void saveDhf()}>另存为 .dhf…</MenuItem>
                <MenuItem onClick={() => void exportMusicXml()}>导出 MusicXML…</MenuItem>
                {tabs.length > 0 && (
                  <>
                    <MenuItem onClick={closeCurrentProject}>关闭当前项目</MenuItem>
                    <MenuItem onClick={requestDeleteCurrentProject}>删除当前项目…</MenuItem>
                  </>
                )}
              </Dropdown>
            )}
          </MenuWrap>
          <MenuWrap>
            <MenuLabel active={openMenu === "edit"} onMouseEnter={() => setOpenMenu("edit")}>
              编辑
            </MenuLabel>
            {openMenu === "edit" && (
              <Dropdown>
                <MenuItem onClick={mergeSelectedTracks}>合并轨道</MenuItem>
                <MenuItem onClick={splitSelectedTracks}>拆分轨道</MenuItem>
                <MenuItem
                  style={!timelineMenuCanUndo ? { opacity: 0.4, cursor: "default" } : undefined}
                  onClick={() => {
                    if (timelineMenuCanUndo) undoTimelineEdit()
                  }}
                >
                  撤销片段编辑
                </MenuItem>
                <MenuItem
                  style={!timelineMenuCanRedo ? { opacity: 0.4, cursor: "default" } : undefined}
                  onClick={() => {
                    if (timelineMenuCanRedo) redoTimelineEdit()
                  }}
                >
                  重做片段编辑
                </MenuItem>
                <MenuItem
                  style={
                    !timelineMenuCanEdit || !selectedClipMenuHasSelection
                      ? { opacity: 0.4, cursor: "default" }
                      : undefined
                  }
                  onClick={() => {
                    if (timelineMenuCanEdit && selectedClipMenuHasSelection) {
                      copySelectedClips()
                    }
                  }}
                >
                  复制片段
                </MenuItem>
                <MenuItem
                  style={
                    !timelineMenuCanEdit || !selectedClipMenuHasClipboard
                      ? { opacity: 0.4, cursor: "default" }
                      : undefined
                  }
                  onClick={() => {
                    if (!timelineMenuCanEdit || !selectedClipMenuHasClipboard) return
                    if (!editSelRef.current) ensureOverviewEditPosition()
                    pasteSelectedClips()
                  }}
                >
                  粘贴片段
                </MenuItem>
              </Dropdown>
            )}
          </MenuWrap>
          <MenuWrap>
            <MenuLabel active={openMenu === "play"} onMouseEnter={() => setOpenMenu("play")}>
              播放
            </MenuLabel>
            {openMenu === "play" && (
              <Dropdown style={{ minWidth: 280 }}>
                <MenuItem
                  onClick={togglePlayback}
                >
                  播放 / 暂停
                </MenuItem>
                <MenuItem onClick={stopAndRewind}>停止</MenuItem>
                <MenuItem onClick={() => cycleLoopAt(Math.round(estimatePosition()))}>
                  循环播放 <span style={{ color: loopOn ? "#f2d08a" : "#aab5c6" }}>{loopOn ? "开" : "关"}</span>
                </MenuItem>
                <MenuItem>
                  速度
                  <input
                    type="range"
                    min={10}
                    max={200}
                    step={5}
                    value={Math.round(rate * 100)}
                    onChange={(e) => {
                      const r = Number(e.target.value) / 100
                      playerStore.playbackRate = r
                      setRate(r)
                    }}
                    style={{ width: 110, accentColor: "#6f9be0" }}
                  />
                </MenuItem>
                <MenuItem>
                  总声音
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(masterVol * 100)}
                    onChange={(e) => setMasterVol(Number(e.target.value) / 100)}
                    style={{ width: 110, accentColor: "#6f9be0" }}
                  />
                </MenuItem>
                <MenuItem>
                  音频 : MIDI
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(audioVol * 100)}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100
                      setAudioVol(v)
                      setMidiVol(1 - v)
                    }}
                    style={{ width: 110, accentColor: "#6f9be0" }}
                  />
                </MenuItem>
              </Dropdown>
            )}
          </MenuWrap>
          <MenuWrap>
            <MenuLabel
              active={openMenu === "views"}
              onMouseEnter={() => setOpenMenu("views")}
            >
              视图
            </MenuLabel>
            {openMenu === "views" && (
              <Dropdown style={{ minWidth: 200 }}>
                <MenuItem
                  onClick={() => {
                    suppressLocalAutoFrameRef.current = false
                    setShowVelocityLane((v) => !v)
                  }}
                >
                  力度栏{" "}
                  <span style={{ color: showVelocityLane ? "#f2d08a" : "#aab5c6" }}>
                    {showVelocityLane ? "显示" : "隐藏"}
                  </span>
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    suppressLocalAutoFrameRef.current = false
                    setShowPedalLane((v) => !v)
                  }}
                >
                  踏板栏{" "}
                  <span style={{ color: showPedalLane ? "#f2d08a" : "#aab5c6" }}>
                    {showPedalLane ? "显示" : "隐藏"}
                  </span>
                </MenuItem>
              </Dropdown>
            )}
          </MenuWrap>
          <MenuWrap>
            <MenuLabel active={openMenu === "view"} onMouseEnter={() => setOpenMenu("view")}>
              显示
            </MenuLabel>
            {openMenu === "view" && (
              <Dropdown style={{ minWidth: 240 }}>
                <MenuItem onClick={() => setShowNames((v) => !v)}>
                  音名 <span style={{ color: showNames ? "#f2d08a" : "#aab5c6" }}>{showNames ? "显示" : "隐藏"}</span>
                </MenuItem>
                <MenuItem onClick={() => setShowWave((v) => !v)}>
                  音频波形 <span style={{ color: showWave ? "#f2d08a" : "#aab5c6" }}>{showWave ? "显示" : "隐藏"}</span>
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    setMode(mode === "page" ? "follow" : "page")
                    setOpenMenu(null)
                  }}
                >
                  播放模式 <span>{mode === "page" ? "分页" : "跟随"}</span>
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    resetViewZoom()
                    setOpenMenu(null)
                  }}
                >
                  缩放 {"→"} 100%
                </MenuItem>
              </Dropdown>
            )}
          </MenuWrap>
          <MenuWrap>
            <MenuLabel active={openMenu === "tools"} onMouseEnter={() => setOpenMenu("tools")}>
              工具
            </MenuLabel>
            {openMenu === "tools" && (
              <Dropdown style={{ minWidth: 240 }}>
                <MenuItem onClick={openInboxFolder}>素材收件箱：{inboxDir}</MenuItem>
              </Dropdown>
            )}
          </MenuWrap>
          <MenuWrap>
            <MenuLabel
              active={mixerOpen}
              style={{ cursor: "pointer" }}
              onMouseEnter={() => setOpenMenu(null)}
              onClick={() => {
                setOpenMenu(null)
                setMixerOpen((v) => !v)
              }}
            >
              混音
            </MenuLabel>
          </MenuWrap>
          <MenuWrap>
            <MenuLabel active={openMenu === "help"} onMouseEnter={() => setOpenMenu("help")}>
              帮助
            </MenuLabel>
            {openMenu === "help" && (
              <Dropdown style={{ minWidth: 360 }}>
                <div
                  data-shortcut-reference="midi"
                  aria-label="分部 MIDI 编辑快捷键"
                  style={{
                    padding: "4px 8px 6px",
                    color: "#c3ccdb",
                    fontSize: 11.5,
                  }}
                >
                  <div
                    style={{
                      marginBottom: 6,
                      color: "#e6efff",
                      fontWeight: 600,
                    }}
                  >
                    分部 MIDI 编辑
                  </div>
                  {MIDI_EDIT_SHORTCUTS.map(([keys, action]) => (
                    <div
                      key={keys}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "104px 1fr",
                        alignItems: "center",
                        gap: 8,
                        lineHeight: 1.9,
                      }}
                    >
                      <span style={shortcutKeyStyle}>{keys}</span>
                      <span>{action}</span>
                    </div>
                  ))}
                  <div
                    style={{
                      marginTop: 7,
                      paddingTop: 6,
                      borderTop: "1px solid rgba(120,140,175,0.12)",
                      color: "#8d98ab",
                      lineHeight: 1.6,
                    }}
                  >
                    细线 = 当前吸附网格；白线 = 小节边界；暖金线 = 播放头；浅蓝带三角头 = 编辑位置。
                  </div>
                  <div style={{ marginTop: 3, color: "#8d98ab" }}>
                    双指捏合 = 围绕指针同时缩放时间轴与纵向行高；双指滑动 = 横向/纵向平移（不修改 MIDI）。
                  </div>
                </div>
              </Dropdown>
            )}
          </MenuWrap>
          <input
            ref={dhfInputRef}
            type="file"
            accept=".dhf"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ""
              if (f) void openDhfFile(f)
              setOpenMenu(null)
            }}
          />
          <input
            ref={(el) => {
              folderNewInputRef.current = el
              if (el) el.setAttribute("webkitdirectory", "")
              if (el) el.setAttribute("multiple", "")
            }}
            type="file"
            style={{ display: "none" }}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              e.target.value = ""
              if (files.length) openFolderNew(files)
              setOpenMenu(null)
            }}
          />
          <input
            ref={(el) => {
              folderInputRef.current = el
              if (el) el.setAttribute("webkitdirectory", "")
              if (el) el.setAttribute("multiple", "")
            }}
            type="file"
            style={{ display: "none" }}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              e.target.value = ""
              if (files.length) onImportFolder(files)
            }}
          />
          <input
            ref={openInputRef}
            type="file"
            accept=".mid,.midi,audio/*"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ""
              if (f) openAnyFile(f)
            }}
          />
          <input
            ref={openProjectInputRef}
            type="file"
            accept=".mid,.midi,audio/*"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ""
              if (f) openFileAsNewProject(f)
            }}
          />
          <Spacer />
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: 0,
              bottom: 0,
              transform: "translateX(-50%)",
              display: "flex",
              alignItems: "center",
              gap: 16,
              maxWidth: "45vw",
              overflow: "hidden",
            }}
          >
            {tabs.map((t) => {
              const tabSave = saveStore.projects[t.id]
              const tabSaveState = tabSave?.error
                ? "error"
                : tabSave?.dirty || tabSave?.saving
                  ? "dirty"
                  : undefined
              return (
                <ProjectTabLabel
                  key={t.id}
                  data-project-tab="1"
                  $active={activeTab === t.id}
                  $saveState={tabSaveState}
                  title={tabSave?.error ?? "双击重命名项目"}
                  onClick={() => switchTab(t.id)}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    void renameProject(t.id)
                  }}
                >
                  {t.name}
                </ProjectTabLabel>
              )
            })}
          </div>
        </MenuRow>

        <QuickRow
          onMouseDown={() => {
            setSelectedTracks([])
            setSelectedAssets([])
          }}
        >
          <Btn
            type="button"
            active={isPlaying}
            onClick={togglePlayback}
          >
            {isPlaying ? "暂停" : "播放"}
          </Btn>
          <Btn type="button" onClick={stopAndRewind}>
            停止
          </Btn>
          <Btn
            type="button"
            active={loopOn}
            disabled={transportStopped}
            onClick={() => cycleLoopAt(Math.round(estimatePosition()))}
            title="在播放头最近的网格线插旗；第二次插旗并启用循环；再次点击关闭"
            style={transportStopped ? { opacity: 0.45, cursor: "default" } : undefined}
          >
            循环
          </Btn>
          {localZone && (
            <Btn type="button" onClick={() => setLocalZone(null)} title="返回总览视图">
              返回总览
            </Btn>
          )}
          <div ref={tempoPanelRef} style={{ position: "relative", zIndex: 100 }}>
            <button
              type="button"
              onClick={() => setTempoOpen((v) => !v)}
              onContextMenu={(e) => {
                e.preventDefault()
                playerStore.playbackRate = 1
                setRate(1)
              }}
              data-measure-bpm={activeTempoBpmText}
              title="单击调整播放速度；右键恢复 1.00×"
              style={{
                height: 28,
                padding: "0 10px",
                borderRadius: 7,
                border: `1px solid ${tempoOpen ? "rgba(120,170,255,0.65)" : "rgba(120,140,175,0.18)"}`,
                background: tempoOpen ? "rgba(111,179,224,0.45)" : "rgba(20,26,38,0.75)",
                color: tempoOpen ? "#f4f8ff" : "#d3dcea",
                fontSize: 13,
                cursor: "pointer",
                fontFamily: "'Roboto Mono', monospace",
              }}
            >
              {TEMPO_BEAT_SYMBOL[activeTempoDisplay.beatUnit]} ={" "}
              {activeTempoBpmText}
            </button>
            <span
              data-playback-speed="1"
              onClick={() => setTempoOpen((v) => !v)}
              onContextMenu={(e) => {
                e.preventDefault()
                playerStore.playbackRate = 1
                setRate(1)
              }}
              title="播放速度；右键恢复 1.00×"
              style={{
                marginLeft: 5,
                color: "#8f99ab",
                fontSize: 12,
                cursor: "pointer",
                fontFamily: "'Roboto Mono', monospace",
              }}
            >
              {rate.toFixed(2)}×
            </span>
            {tempoOpen && (
              <div
                style={{
                  position: "absolute",
                  top: "calc(100% + 8px)",
                  left: 0,
                  width: 360,
                  padding: 14,
                  background: "#121a26",
                  border: "1px solid rgba(120,140,175,0.3)",
                  borderRadius: 10,
                  boxShadow: "0 12px 36px rgba(0,0,0,0.5)",
                  zIndex: 200,
                }}
              >
                <div style={{ fontSize: 12, color: "#e6efff", marginBottom: 10 }}>速度</div>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      height: 32,
                      padding: "0 8px",
                      borderRadius: 6,
                      border: "1px solid rgba(120,140,175,0.3)",
                      background: "rgba(8,11,17,0.6)",
                    }}
                  >
                    <input
                      type="number"
                      min={10}
                      max={200}
                      step={1}
                      value={Math.round(rate * 100)}
                      onChange={(e) => changeRatePercent(Number(e.target.value))}
                      style={{
                        width: 56,
                        background: "transparent",
                        border: "none",
                        outline: "none",
                        color: "#e6efff",
                        fontSize: 13,
                        textAlign: "right",
                        colorScheme: "dark",
                      }}
                    />
                    <span style={{ color: "#8f99ab", fontSize: 12 }}>%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={200}
                    step={1}
                    value={Math.round(rate * 100)}
                    onChange={(e) => changeRatePercent(Number(e.target.value))}
                    style={{ flex: 1, accentColor: "#6f9be0", cursor: "pointer" }}
                  />
                </div>
              </div>
            )}
          </div>
          <Divider />
          <Mono
            ref={clockTextRef}
            style={{ minWidth: 64, textAlign: "right" }}
            title="当前播放位置（秒）"
          >
            0.0s
          </Mono>
          <div
            ref={progressRef}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              seekFromProgress(e.clientX)
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) seekFromProgress(e.clientX)
            }}
            style={{ position: "relative", width: 200, height: 18, cursor: "pointer", display: "flex", alignItems: "center" }}
            title="拖动跳转"
          >
            <div style={{ position: "absolute", left: 0, right: 0, height: 4, borderRadius: 2, background: "rgba(255,255,255,0.12)" }} />
            <div
              ref={progressFillRef}
              style={{
                position: "absolute",
                left: 0,
                width: "100%",
                height: 4,
                borderRadius: 2,
                background: "#F2D08A",
                transform: "scaleX(0)",
                transformOrigin: "left center",
              }}
            />
            <div
              ref={progressDotRef}
              style={{
                position: "absolute",
                left: -5,
                width: 10,
                height: 10,
                borderRadius: 5,
                background: "#FFFFFF",
                willChange: "transform",
              }}
            />
          </div>
          <Divider />
          <Group>
            <Sub style={{ fontSize: 12, color: "#aab5c6" }}>缩放</Sub>
            <input
              type="range"
              data-zoom-slider="1"
              min={0}
              max={100}
              value={zoomToSlider(viewBars)}
              onChange={(e) => setViewBars(sliderToZoom(Number(e.target.value)))}
              onKeyDown={(e) => {
                if (!(e.ctrlKey || e.metaKey)) return
                const lower = e.key.toLowerCase()
                if (lower !== "z" && lower !== "y") return
                e.preventDefault()
                e.stopPropagation()
                if (lower === "y" || e.shiftKey) {
                  if (localZone) redoLocalOrTimeline()
                  else redoTimelineEdit()
                } else if (localZone) {
                  undoLocalOrTimeline()
                } else {
                  undoTimelineEdit()
                }
              }}
              style={{ width: 110, accentColor: "#6f9be0", cursor: "pointer" }}
            />
            <Mono
              style={{ color: "#d3dcea", minWidth: 48, textAlign: "right", cursor: "pointer" }}
              title="右键恢复 100%"
              onContextMenu={(e) => {
                e.preventDefault()
                resetViewZoom()
              }}
            >
              {zoomPercent}%
            </Mono>
          </Group>
          <Spacer />
          {audioUrl && <Sub>♪ {audioName}</Sub>}
          {busy && <Sub style={{ color: "#c8a35a" }}>{busy}</Sub>}
          {saveStatusView && (
            <Sub
              style={{ color: saveStatusView.color }}
              title={"title" in saveStatusView ? saveStatusView.title : undefined}
            >
              {saveStatusView.text}
            </Sub>
          )}
          <Sub
            style={{ color: synthReady ? "#6d8a6d" : "#c8a35a", cursor: synthReady ? "default" : "pointer" }}
            onClick={() => {
              if (!synthReady) void ensureSoundFont()
            }}
          >
            {synthReady ? "音色就绪" : "音色加载中…"}
          </Sub>
        </QuickRow>
        {activeTab && (
          <TimingRow
            data-timing-bar="1"
            title="项目默认可设置所有未单独覆盖小节的网格、吸附；当前小节的时间网格与吸附也可单独覆盖。吸附分数以小节长度为 1。网格分数 A/B：A 为网格细分密度，B 为出谱用的小节时值分母。细线表示当前吸附网格，白线表示小节边界；边界拖动默认只调整网格。"
          >
            <TimingProjectDefaultsPopover
              gridDensity={projectGridDefaults.density}
              gridDenominator={projectGridDefaults.denominator}
              snapStep={projectDefaultSnapStep}
              activeSnapStep={activeSnapInfo.step}
              onApply={applyProjectDefaults}
            />
            <Divider />
            <Mono
              data-timing-active-measure={activeSegmentMeasure + 1}
              style={{ color: "#f2d08a", fontSize: 12, minWidth: 48 }}
            >
              小节 {activeSegmentMeasure + 1}
            </Mono>
            <Divider />
            <Sub title="当前小节网格分数；分子为细分密度，分母用于出谱时值；吸附跟随网格时使用分子密度；细线始终按吸附网格绘制">
              网格
            </Sub>
            {gridCustom ? (
              <Mono
                data-timing-grid-custom="1"
                style={timingInlineValueStyle}
                title="当前小节包含高级局部网格结构；本轮不覆盖"
              >
                自定义结构
              </Mono>
            ) : activeGridInfo.density === null ? (
              <Mono
                data-timing-grid-default-structure="1"
                style={timingInlineValueStyle}
                title="项目默认网格不是简单的等分结构"
              >
                默认结构
              </Mono>
            ) : (
              <TimingGridFractionPopover
                numerator={activeGridInfo.density}
                denominator={activeGridInfo.denominator}
                onChange={changeGridFraction}
                title="点击设置当前小节网格分数（分子 1–16，分母 1/2/4/8/16；分母用于出谱时值）"
              />
            )}
            <Sub title="当前小节的吸附步长；可见细线按此步长重绘，MIDI 编辑也使用该网格">
              吸附
            </Sub>
            <label
              style={timingFollowLabelStyle}
              title="勾选时跟随当前小节网格的分辨率；取消后手动覆盖"
            >
              <input
                type="checkbox"
                data-timing-snap-follow="1"
                checked={snapFollowing}
                onChange={(e) => changeSnapFollow(e.target.checked)}
                style={{ accentColor: "#f2d08a", margin: 0 }}
              />
              跟随网格
            </label>
            <TimingPrecisionPopover
              kind="snap"
              denominator={activeSnapInfo.step.denominator}
              disabled={snapFollowing}
              onChange={(denominator) =>
                changeSnapStep(makeRational(1, denominator))
              }
              title="点击设置当前小节吸附分母（分子固定为 1，分母 1–64）"
            />
            <Divider />
            <Sub>边界</Sub>
            <label
              title="拖动小节边界时只改网格；音频和 MIDI 保持原位"
              style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 11, color: "#aab5c6", cursor: "pointer" }}
            >
              <input
                type="radio"
                name="boundary-midi-mode"
                data-boundary-grid-only="1"
                checked={!coupleBoundaryMidi}
                onChange={() => setCoupleBoundaryMidi(false)}
                style={{ accentColor: "#f2d08a", margin: 0 }}
              />
              仅网格
            </label>
            <label
              title="拖动小节边界时，同时缩放所有轨道中受影响的两个小节里起点位于其中的 MIDI；音频永不移动"
              style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 11, color: "#aab5c6", cursor: "pointer" }}
            >
              <input
                type="radio"
                name="boundary-midi-mode"
                data-boundary-midi-coupling="1"
                checked={coupleBoundaryMidi}
                onChange={() => setCoupleBoundaryMidi(true)}
                style={{ accentColor: "#f2d08a", margin: 0 }}
              />
              网格 + MIDI
            </label>
            <Spacer />
            <Sub
              style={{
                color: "#7f8a9d",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
              title={
                localMidiEditable
                  ? "细线表示当前吸附网格；白线是小节边界。点击金色块选择小节。"
                  : "细线表示当前吸附网格；白线是小节边界。点击金色块选择小节。"
              }
            >
              {localMidiEditable
                ? "细线=当前吸附"
                : !localZone && data.current.gridDrawPlan.boundaryDragEnabled
                  ? "细线=当前吸附 · 点金色块选小节"
                  : !localZone
                    ? "细线=当前吸附 · 放大后可点/拖顶部金色块"
                    : "细线=当前吸附"}
            </Sub>
          </TimingRow>
        )}
      </TopBar>
      {recoveryNotice && (
        <div
          role="status"
          style={{
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            gap: 12,
            padding: "7px 14px",
            background: "rgba(44, 62, 86, 0.72)",
            borderBottom: "1px solid rgba(120, 170, 255, 0.22)",
            color: "#d9e4f5",
            fontSize: 12,
          }}
        >
          <div style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
            {recoveryNotice.title}
          </div>
          {recoveryNotice.detail && (
            <div style={{ flex: 1, color: "#aebdd2", minWidth: 0 }}>
              {recoveryNotice.detail}
            </div>
          )}
          <button
            type="button"
            onClick={() => setRecoveryNotice(null)}
            style={{
              height: 24,
              padding: "0 10px",
              borderRadius: 6,
              border: "1px solid rgba(120, 170, 255, 0.25)",
              background: "rgba(20, 26, 38, 0.75)",
              color: "#d3dcea",
              fontSize: 11,
              cursor: "pointer",
            }}
          >
            关闭
          </button>
        </div>
      )}
      {deleteTarget && (
        <div
          onClick={() => setDeleteTarget(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.55)",
            zIndex: 2000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#121a26",
              border: "1px solid rgba(220,120,120,0.35)",
              borderRadius: 10,
              padding: 20,
              width: 420,
              maxWidth: "90vw",
              color: "#c3ccdb",
              fontSize: 12,
              lineHeight: 1.7,
              boxShadow: "0 16px 50px rgba(0,0,0,0.55)",
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 600, color: "#ffdada", marginBottom: 10 }}>
              删除项目
            </div>
            <div style={{ marginBottom: 14 }}>
              确定要删除项目「{deleteTarget.name}」吗？
              <br />
              这会关闭当前项目，并永久删除
              <code style={{ color: "#f2d08a" }}>{hornetProjectPath(deleteTarget.name)}</code>
              下的 .dhf 和所有素材，操作不可恢复。
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Btn type="button" onClick={() => setDeleteTarget(null)}>
                取消
              </Btn>
              <Btn
                type="button"
                onClick={() => void confirmDeleteProject()}
                style={{
                  background: "rgba(200,70,70,0.35)",
                  borderColor: "rgba(230,120,120,0.5)",
                  color: "#ffdada",
                }}
              >
                删除
              </Btn>
            </div>
          </div>
        </div>
      )}
      {trackRemovalPending && (
        <div
          data-track-removal-dialog="1"
          onClick={() => setTrackRemovalPending(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.55)",
            zIndex: 2000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#121a26",
              border: "1px solid rgba(220,120,120,0.35)",
              borderRadius: 10,
              padding: 20,
              width: 440,
              maxWidth: "90vw",
              color: "#c3ccdb",
              fontSize: 12,
              lineHeight: 1.7,
              boxShadow: "0 16px 50px rgba(0,0,0,0.55)",
            }}
          >
            <div
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: "#ffdada",
                marginBottom: 10,
              }}
            >
              移除轨道
            </div>
            <div style={{ marginBottom: 14 }}>
              {trackRemovalPending.kind === "audio" ? (
                <>
                  确定要移除音频轨道「{trackRemovalPending.name}」吗？
                </>
              ) : (
                <>
                  确定要移除以下 MIDI 轨道吗？
                  <div
                    style={{
                      margin: "6px 0",
                      padding: "6px 8px",
                      borderRadius: 6,
                      background: "rgba(255,255,255,0.04)",
                      color: "#e6ecf6",
                    }}
                  >
                    {trackRemovalPending.names.join("、")}
                  </div>
                  共 {trackRemovalPending.trackIds.length} 条轨道、
                  {trackRemovalPending.noteCount} 个音符。
                </>
              )}
              <br />
              移除后合并组编号会重新排列，只剩一条成员的组会恢复为普通单轨。
              <br />
              可用 Ctrl+Z 撤销。
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Btn
                type="button"
                data-track-removal-cancel="1"
                onClick={() => setTrackRemovalPending(null)}
              >
                取消
              </Btn>
              <Btn
                type="button"
                data-track-removal-confirm="1"
                onClick={confirmTrackRemoval}
                style={{
                  background: "rgba(200,70,70,0.35)",
                  borderColor: "rgba(230,120,120,0.5)",
                  color: "#ffdada",
                }}
              >
                移除
              </Btn>
            </div>
          </div>
        </div>
      )}
      {dragOverFiles && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1800,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "rgba(8,11,17,0.72)",
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              border: "2px dashed rgba(120,170,255,0.6)",
              borderRadius: 14,
              padding: "28px 44px",
              background: "rgba(20,26,38,0.92)",
              color: "#e6efff",
              fontSize: 16,
              textAlign: "center",
              boxShadow: "0 16px 50px rgba(0,0,0,0.5)",
            }}
          >
            松开鼠标，导入素材
            <div style={{ fontSize: 12, color: "#8f99ab", marginTop: 8 }}>
              可一次拖入文件夹或若干音频 / MIDI 文件
            </div>
          </div>
        </div>
      )}
      {trackMenu && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 998 }}
            onClick={() => {
              setTrackMenu(null)
              setSelectedTracks([])
            }}
          />
          <div
            style={{
              position: "fixed",
              left: trackMenu.x,
              top: trackMenu.y,
              zIndex: 999,
              background: "#121a26",
              border: "1px solid rgba(120,140,175,0.2)",
              borderRadius: 8,
              padding: 6,
              minWidth: 140,
            }}
          >
            <div
              onClick={() => {
                renameTrackRow(trackMenu.rowId)
                setTrackMenu(null)
              }}
              style={{ padding: "6px 10px", fontSize: 12, color: "#e6ecf6", cursor: "pointer", borderRadius: 6 }}
            >
              重命名
            </div>
            {!rows.find((row) => row.id === trackMenu.rowId)?.audioPeaks && (
              <div
                data-track-menu-new-member="1"
                title={
                  trackMenu.rowId.includes("+")
                    ? "向这个合并组添加一条成员轨道"
                    : "从这条轨道新建一条成员轨道并合并"
                }
                onClick={() => {
                  const sourceId = trackMenu.rowId.split("+")[0]
                  setTrackMenu(null)
                  createMergedMemberTrack(sourceId)
                }}
                style={{ padding: "6px 10px", fontSize: 12, color: "#e6ecf6", cursor: "pointer", borderRadius: 6 }}
              >
                新建成员轨道
              </div>
            )}
            {rows.find((row) => row.id === trackMenu.rowId)?.audioPeaks && (
              <div
                onClick={() => {
                  exportAudioTrackRow(trackMenu.rowId)
                  setTrackMenu(null)
                }}
                style={{ padding: "6px 10px", fontSize: 12, color: "#e6ecf6", cursor: "pointer", borderRadius: 6 }}
              >
                导出源音频
              </div>
            )}
            <div
              onClick={() => {
                requestRemoveTrackRow(trackMenu.rowId)
              }}
              style={{ padding: "6px 10px", fontSize: 12, color: "#f2a6a6", cursor: "pointer", borderRadius: 6 }}
            >
              从轨道移除
            </div>
          </div>
        </>
      )}
      {ctxMenu && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 998 }}
            onClick={() => {
              setCtxMenu(null)
              setSelectedAssets([])
            }}
          />
          <div
            style={{
              position: "fixed",
              left: ctxMenu.x,
              top: ctxMenu.y,
              zIndex: 999,
              background: "#121a26",
              border: "1px solid rgba(120,140,175,0.2)",
              borderRadius: 8,
              padding: 6,
              minWidth: 150,
            }}
          >
            {ctxMenu.node.type === "file" && (ctxMenu.node as AssetFile).kind === "audio" && (
              <div
                onClick={() => {
                  auditionAsset(ctxMenu.node as AssetFile)
                  setCtxMenu(null)
                }}
                style={{ padding: "6px 10px", fontSize: 12, color: "#e6ecf6", cursor: "pointer", borderRadius: 6 }}
              >
                {auditionId === ctxMenu.node.id ? "停止试听" : "播放"}
              </div>
            )}
            <div
              onClick={() => {
                const node = ctxMenu.node
                const name = window.prompt("重命名", node.name)
                if (name && name.trim()) {
                  if (node.type === "file") {
                    const projectName = tabs.find((t) => t.id === activeTab)?.name
                    if (projectName) {
                      void fetch(
                        `/host/delete?project=${encodeURIComponent(projectName)}&kind=${node.kind}&name=${encodeURIComponent(node.name)}`,
                        { method: "POST" },
                      ).catch(() => {})
                    }
                  }
                  setTabs((ts) =>
                    ts.map((tt) =>
                      tt.id === activeTab
                        ? { ...tt, assets: renameNode(tt.assets ?? [], node.id, name.trim()) }
                        : tt,
                    ),
                  )
                }
                setCtxMenu(null)
              }}
              style={{ padding: "6px 10px", fontSize: 12, color: "#e6ecf6", cursor: "pointer", borderRadius: 6 }}
            >
              重命名
            </div>
            {ctxMenu.node.type === "file" && (
              <div
                onClick={() => {
                  addAssetToTracks(ctxMenu.node as AssetFile)
                  setCtxMenu(null)
                }}
                style={{ padding: "6px 10px", fontSize: 12, color: "#e6ecf6", cursor: "pointer", borderRadius: 6 }}
              >
                加入轨道
              </div>
            )}
            <div
              onClick={() => {
                deleteAsset(ctxMenu.node.id)
                setCtxMenu(null)
              }}
              style={{ padding: "6px 10px", fontSize: 12, color: "#f2a6a6", cursor: "pointer", borderRadius: 6 }}
            >
              删除
            </div>
          </div>
        </>
      )}
      {editMenu && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 998 }}
            onMouseDown={() => setEditMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault()
              setEditMenu(null)
            }}
          />
          <div
            style={{
              position: "fixed",
              left: editMenu.x,
              top: editMenu.y,
              zIndex: 999,
              background: "#121a26",
              border: "1px solid rgba(120,140,175,0.2)",
              borderRadius: 8,
              padding: 6,
              minWidth: 170,
              boxShadow: "0 10px 30px rgba(0,0,0,0.45)",
            }}
          >
            {editMenu.playing && (
              <MenuItem style={{ color: "#aab5c6", cursor: "default" }}>播放中不能编辑，请先暂停</MenuItem>
            )}
            <MenuItem
              style={editMenu.playing || !editMenu.hasSel ? { opacity: 0.4, cursor: "default" } : undefined}
              onClick={() => {
                if (editMenu.playing || !editMenu.hasSel) return
                editCutSelection()
                setEditMenu(null)
              }}
            >
              切割
            </MenuItem>
            <MenuItem
              style={editMenu.playing || !editMenu.hasRange ? { opacity: 0.4, cursor: "default" } : undefined}
              onClick={() => {
                if (editMenu.playing || !editMenu.hasRange) return
                copyTimelineSelection()
                setEditMenu(null)
              }}
            >
              复制片段
            </MenuItem>
            <MenuItem
              style={editMenu.playing || !timelineMenuHasClipboard ? { opacity: 0.4, cursor: "default" } : undefined}
              onClick={() => {
                if (editMenu.playing || !timelineMenuHasClipboard) return
                const dest = ensureEditPosition(false)
                activateMeasureForTick(dest)
                pasteTimelineAt(dest)
                setEditMenu(null)
              }}
            >
              粘贴片段
            </MenuItem>
            <MenuItem
              style={editMenu.playing || !editMenu.hasRange ? { opacity: 0.4, cursor: "default" } : undefined}
              onClick={() => {
                if (editMenu.playing || !editMenu.hasRange) return
                duplicateTimelineSelection()
                setEditMenu(null)
              }}
            >
              创建副本
            </MenuItem>
            <MenuItem
              style={editMenu.playing || !editMenu.hasRange ? { opacity: 0.4, cursor: "default" } : undefined}
              onClick={() => {
                if (editMenu.playing || !editMenu.hasRange) return
                armEditMode("move")
              }}
            >
              移动
            </MenuItem>
            <MenuItem
              style={editMenu.playing || !editMenu.hasRange ? { opacity: 0.4, cursor: "default" } : undefined}
              onClick={() => {
                if (editMenu.playing || !editMenu.hasRange) return
                armEditMode("scale")
              }}
            >
              放缩
            </MenuItem>
            <MenuItem
              onClick={() => {
                editSelRef.current = null
                editModeRef.current = null
                editDragRef.current = null
                hideEditGhost()
                setBusy("")
                setEditMenu(null)
              }}
            >
              取消选区
            </MenuItem>
          </div>
        </>
      )}
      <Body>
        <LeftPanel ref={leftPanelRef}>
          <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 32, display: "flex", gap: 4, padding: "0 8px", alignItems: "center", borderBottom: "1px solid rgba(120,140,175,0.12)", zIndex: 2, background: "rgba(8,11,17,0.9)" }}>
            <Btn
              type="button"
              active={leftMode === "assets"}
              onClick={() => {
                setLeftMode("assets")
                setSelectedTracks([])
                setSelectedAssets([])
              }}
            >
              素材
            </Btn>
            <Btn
              type="button"
              active={leftMode === "tracks"}
              onClick={() => {
                setLeftMode("tracks")
                setSelectedTracks([])
                setSelectedAssets([])
              }}
            >
              轨道
            </Btn>
          </div>
          {leftMode === "tracks" && (
            <div
              onClick={() => setSelectedTracks([])}
              style={{ position: "absolute", inset: 0, top: 32, transform: `translateY(${-scrollY}px)` }}
            >
              {rows.map((row) => (
                <RowBox
                  key={row.id}
                  top={row.top - 32}
                  height={row.height}
                  active={selectedTracks.includes(row.id) || localZone === row.id}
                  onContextMenu={(ev) => {
                    ev.preventDefault()
                    if (!selectedTracks.includes(row.id)) setSelectedTracks([row.id])
                    setTrackMenu({ x: ev.clientX, y: ev.clientY, rowId: row.id })
                  }}
                  onClick={(e) => {
                    e.stopPropagation()
                    selectTrackRow(row, e.ctrlKey || e.metaKey)
                  }}
                  onDoubleClick={() => {
                    leftPanelFocusedRef.current = false
                    setLocalZone((cur) => (cur === row.id ? null : row.id))
                  }}
                >
                  <Dot color={row.color} />
                  <div style={{ minWidth: 0 }}>
                    <ZoneName>{row.name}</ZoneName>
                    <ZoneMeta>
                      {row.audioPeaks
                        ? row.audioPeaks.length > 0
                          ? "音频区"
                          : "音频区（无波形）"
                        : `${row.notes.length} 个音符`}
                    </ZoneMeta>
                  </div>
                </RowBox>
              ))}
            </div>
          )}
          {leftMode === "assets" &&
            (() => {
              const t = tabs.find((x) => x.id === activeTab)
              const tree = t ? normalizeAssets(t.assets ?? []) : []
              const folder = t ? sanitizeProjectFileName(t.name) : ""
              const assetPath = t ? hornetProjectPath(folder) : ""
              return (
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    top: 32,
                    display: "flex",
                    flexDirection: "column",
                    minHeight: 0,
                  }}
                >
                  <div
                    onClick={() => setSelectedAssets([])}
                    style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "6px 0 12px" }}
                  >
                    {!t ? (
                      <div style={{ padding: "12px 14px", fontSize: 11, color: "#5f6a7e" }}>
                        还没有打开项目。用「文件 → 新建项目」或「文件 → 打开」开始。
                      </div>
                    ) : tree.length === 0 ? (
                      <div style={{ padding: "12px 14px", fontSize: 11, color: "#5f6a7e" }}>
                        这个项目还没有素材。把音频 / MIDI 文件或文件夹拖进窗口，或用「文件 → 导入」添加。
                      </div>
                    ) : (
                      <AssetTreeView
                        nodes={tree}
                        depth={0}
                        selectedIds={selectedAssets}
                        auditionId={auditionId}
                        onSelect={(id, ctrl) => {
                          setSelectedAssets((prev) => {
                            if (ctrl) return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                            return [id]
                          })
                        }}
                        onContext={(ev, node) => {
                          ev.preventDefault()
                          if (node.type === "file" && !selectedAssets.includes(node.id)) setSelectedAssets([node.id])
                          setCtxMenu({ x: ev.clientX, y: ev.clientY, node })
                        }}
                      />
                    )}
                  </div>
                  {t && (
                    <div
                      style={{
                        flexShrink: 0,
                        padding: "10px 14px 12px",
                        borderTop: "1px solid rgba(120,140,175,0.14)",
                        background: "rgba(8,11,17,0.6)",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}>
                        <div style={{ flex: 1, fontSize: 11, color: "#98a4b8", letterSpacing: 0.2 }}>
                          素材存放路径
                        </div>
                        <button
                          type="button"
                          onClick={() => void copyAssetPath(assetPath)}
                          title="复制素材存放路径"
                          style={{
                            height: 24,
                            padding: "0 9px",
                            borderRadius: 6,
                            border: "1px solid rgba(120,150,190,0.26)",
                            background:
                              copiedAssetPath === assetPath ? "rgba(111,179,224,0.2)" : "rgba(20,26,38,0.7)",
                            color: copiedAssetPath === assetPath ? "#cfe6ff" : "#aeb8c8",
                            fontSize: 11,
                            cursor: "pointer",
                            flexShrink: 0,
                          }}
                        >
                          {copiedAssetPath === assetPath ? "已复制" : "复制"}
                        </button>
                      </div>
                      <div
                        style={{
                          fontFamily: "'Roboto Mono', monospace",
                          fontSize: 12,
                          lineHeight: 1.5,
                          color: "#c3ccdb",
                          wordBreak: "break-all",
                          userSelect: "text",
                        }}
                      >
                        {assetPath}
                      </div>
                      <div
                        style={{
                          marginTop: 9,
                          paddingTop: 8,
                          borderTop: "1px solid rgba(120,140,175,0.08)",
                          fontSize: 10.5,
                          lineHeight: 1.75,
                          color: "#7b879c",
                        }}
                      >
                        <div>Ctrl+点击多选 · ↑/↓ 同级移动</div>
                        <div>Shift+↑ 移入上一个文件的子类 · Shift+↓ 移出</div>
                      </div>
                    </div>
                  )}
                </div>
              )
            })()}
        </LeftPanel>
        <CanvasWrap
          ref={wrapRef}
          data-view={activeZone || activeAudioZone ? "local" : "global"}
          data-view-bars={viewBars}
          data-view-scale-y={viewScaleY}
          data-scroll-ticks={scrollTicks}
          data-scroll-y={scrollY}
          data-grid-label-stride={data.current.gridDrawPlan.labelStride}
          data-grid-line-stride={data.current.gridDrawPlan.lineStride}
          data-grid-snap="1"
          data-boundary-drag-enabled={
            data.current.gridDrawPlan.boundaryDragEnabled ? "1" : "0"
          }
          aria-keyshortcuts={
            localMidiEditable
              ? "Z X C T R D S I O V Shift+V ArrowLeft ArrowRight ArrowUp ArrowDown Control+ArrowUp Control+ArrowDown Shift+ArrowLeft Shift+ArrowRight Control+A"
              : undefined
          }
          onMouseDownCapture={(e) => {
            if (
              performance.now() - lastTrackpadGestureRef.current <
              TRACKPAD_GESTURE_COOLDOWN_MS
            ) {
              e.preventDefault()
              e.stopPropagation()
              return
            }
            if (e.button === 0) blurActiveTextControl()
          }}
          onMouseDown={(e) => {
            setSelectedAssets([])
            onMouseDown(e)
          }}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={() => {
            localHoverPitchRef.current = null
            pedalHoverRef.current = null
            hoveredClipKeyRef.current = null
            setHoveredClip(null)
            if (wrapRef.current) wrapRef.current.style.cursor = ""
            onMouseUp()
          }}
          onContextMenu={onCanvasContextMenu}
        >
          <TrackLayer ref={layerRef} />
          <canvas ref={hlRef} style={{ position: "absolute", left: 0, top: 0, pointerEvents: "none" }} />
          <Playhead ref={playheadRef} data-playhead="1" />
          {showVelocityLane && activeZone && localLayout && (
            <LocalLanePanel
              data-velocity-controls="1"
              data-velocity-panel="1"
              bottom={LANE_PANEL_BOTTOM}
              height={VELOCITY_LANE_H}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <LocalLaneHeader>
                <LocalLaneTitle>力度</LocalLaneTitle>
              </LocalLaneHeader>
              <LocalLaneCanvas
                ref={velocityCanvasRef}
                data-velocity-canvas="1"
                onMouseDown={(e) => {
                  if (e.button !== 0) return
                  const p = localPoint(e.clientX, e.clientY)
                  onVelocityMouseDown(e, p.x)
                }}
                style={{ cursor: "ns-resize" }}
              />
            </LocalLanePanel>
          )}
          {showPedalLane && activeZone && localLayout && (
            <LocalLanePanel
              ref={pedalPanelRef}
              data-pedal-controls="1"
              data-pedal-panel="1"
              bottom={
                LANE_PANEL_BOTTOM +
                (showVelocityLane ? VELOCITY_LANE_H : 0)
              }
              height={PEDAL_LANE_H}
              onMouseDown={(e) => {
                e.stopPropagation()
                if (e.button !== 0) return
                // 画布上的按下由 canvas 自己处理；标题栏/空白处也能开始框选。
                if (e.target === pedalCanvasRef.current) return
                const p = localPoint(e.clientX, e.clientY)
                onPedalMouseDown(
                  e,
                  { x: p.x },
                  { forceEmpty: true, fromHeader: true },
                )
              }}
              onMouseMove={(e) => {
                if (pedalDragRef.current || pedalMarqueeRef.current) return
                if (e.target !== pedalCanvasRef.current) {
                  pedalHoverRef.current = null
                  if (pedalPanelRef.current) {
                    pedalPanelRef.current.style.cursor = "default"
                  }
                  return
                }
                const p = localPoint(e.clientX, e.clientY)
                const hit = pedalHitAt(p.x)
                pedalHoverRef.current = hit
                if (pedalPanelRef.current) {
                  pedalPanelRef.current.style.cursor = hit
                    ? hit.edge
                      ? "ew-resize"
                      : "pointer"
                    : "default"
                }
              }}
              onMouseLeave={() => {
                if (pedalDragRef.current || pedalMarqueeRef.current) return
                pedalHoverRef.current = null
                if (pedalPanelRef.current) {
                  pedalPanelRef.current.style.cursor = "default"
                }
              }}
            >
              <LocalLaneHeader>
                <LocalLaneTitle>延音踏板</LocalLaneTitle>
                <span style={{ flex: 1 }} />
                <button
                  type="button"
                  data-pedal-apply="continuous"
                  disabled={
                    !localMidiEditable || isPlaying || selectedMeasures.size === 0
                  }
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => applyQuickPedalToSelectedMeasures(false)}
                  title="为选中小节生成一个连续踏板区间（V）"
                  style={{
                    ...pedalButtonStyle,
                    opacity:
                      !localMidiEditable ||
                      isPlaying ||
                      selectedMeasures.size === 0
                        ? 0.45
                        : 1,
                    cursor:
                      !localMidiEditable ||
                      isPlaying ||
                      selectedMeasures.size === 0
                        ? "default"
                        : "pointer",
                  }}
                >
                  连续踏板
                </button>
                <button
                  type="button"
                  data-pedal-apply="per-measure"
                  disabled={
                    !localMidiEditable || isPlaying || selectedMeasures.size === 0
                  }
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => applyQuickPedalToSelectedMeasures(true)}
                  title="为每个选中小节生成独立踏板区间（Shift+V）"
                  style={{
                    ...pedalButtonStyle,
                    opacity:
                      !localMidiEditable ||
                      isPlaying ||
                      selectedMeasures.size === 0
                        ? 0.45
                        : 1,
                    cursor:
                      !localMidiEditable ||
                      isPlaying ||
                      selectedMeasures.size === 0
                        ? "default"
                        : "pointer",
                  }}
                >
                  每小节
                </button>
              </LocalLaneHeader>
              <LocalLaneCanvas
                ref={pedalCanvasRef}
                data-pedal-canvas="1"
                onMouseDown={(e) => {
                  if (e.button !== 0) return
                  const p = localPoint(e.clientX, e.clientY)
                  onPedalMouseDown(e, { x: p.x })
                }}
              />
            </LocalLanePanel>
          )}
          {boundaryHandles.map(({ key, x, hit }) => {
            const minPx = data.current.gridDrawPlan.minMeasurePx
            const blockW = Math.max(
              6,
              Math.min(10, (Number.isFinite(minPx) ? minPx : 10) * 0.7),
            )
            const selected = selectedMeasures.has(hit.rightMeasure)
            return (
              <div
                key={key}
                data-measure-boundary={hit.rightMeasure}
                data-measure-boundary-handle="1"
                title={
                  "点击选中该小节；Ctrl+点击选择到该小节的连续区间；Shift+拖动调整边界"
                }
                onMouseDown={(e) => {
                  e.stopPropagation()
                  e.preventDefault()
                  if (e.shiftKey) {
                    beginMeasureBoundaryDrag(hit, "block")
                  } else {
                    selectMeasureBlock(
                      hit.rightMeasure,
                      e.ctrlKey || e.metaKey,
                    )
                  }
                }}
                style={{
                  position: "absolute",
                  top: RULER_H,
                  left: x - blockW / 2,
                  width: blockW,
                  height: 14,
                  borderRadius: 3,
                  background: selected
                    ? "rgba(255,235,175,0.98)"
                    : "rgba(242,208,138,0.92)",
                  boxShadow: selected
                    ? "0 0 0 1px rgba(255,255,255,0.8), 0 0 10px rgba(242,208,138,0.75)"
                    : "0 0 6px rgba(242,208,138,0.35)",
                  cursor: "pointer",
                  zIndex: 6,
                  touchAction: "none",
                }}
              />
            )
          })}
          {activeZone && localLayout && activeZone.id.includes("+") && (
            <div
              data-group-member-bar="1"
              style={groupMemberBarStyle}
              onMouseDown={(e) => e.stopPropagation()}
            >
              {activeGroupMemberIds.map((id, index) => {
                const zone = trackZones.find((item) => item.id === id)
                const active = id === resolvedActiveGroupMemberId
                return (
                  <div
                    key={id}
                    data-group-member={id}
                    data-group-member-index={index + 1}
                    data-group-member-active={active ? "1" : "0"}
                    title={`${index + 1}. ${zone?.name ?? id} — 点击进入分部视图`}
                    onClick={() => enterMemberLocalView(id)}
                    style={{
                      ...groupMemberChipStyle,
                      ...(active
                        ? {
                            background: "rgba(242,208,138,0.14)",
                            border: "1px solid rgba(242,208,138,0.7)",
                          }
                        : {}),
                    }}
                  >
                    <button
                      type="button"
                      data-group-member-select={index + 1}
                      title={`设为当前轨道 ${index + 1}（不离开合并视图）`}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        setActiveGroupMemberId(id)
                      }}
                      style={{
                        ...groupMemberButtonStyle,
                        height: 22,
                        minWidth: 22,
                        padding: "0 4px",
                        color: active ? "#0b1018" : "#dbe8ff",
                        background: active
                          ? "#f2d08a"
                          : "rgba(20,30,48,0.9)",
                      }}
                    >
                      {index + 1}
                    </button>
                    <button
                      type="button"
                      data-group-member-color={id}
                      title="更改轨道颜色"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        setActiveGroupMemberId(id)
                        setMemberPaletteOpenId((open) =>
                          open === id ? null : id,
                        )
                      }}
                      style={{
                        ...groupMemberSwatchStyle,
                        background: zone?.color ?? PALETTE[0],
                      }}
                    />
                    <span
                      data-group-member-enter={id}
                      title="进入该轨道的分部视图"
                      onClick={(e) => {
                        e.stopPropagation()
                        enterMemberLocalView(id)
                      }}
                      style={{
                        maxWidth: 88,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        cursor: "pointer",
                      }}
                    >
                      {zone?.name ?? id}
                    </span>
                    <button
                      type="button"
                      data-group-member-remove={id}
                      title="移除该轨道"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        requestRemoveMember(id)
                      }}
                      style={{
                        width: 17,
                        height: 20,
                        padding: 0,
                        border: "none",
                        background: "transparent",
                        color: "#8e9ab0",
                        cursor: "pointer",
                        fontSize: 14,
                        lineHeight: "18px",
                      }}
                    >
                      ×
                    </button>
                    {memberPaletteOpenId === id && (
                      <div
                        data-group-member-palette={id}
                        style={groupMemberPaletteStyle}
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        {PALETTE.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            data-group-member-palette-color={hex}
                            title={hex}
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation()
                              setTrackDisplayColor(id, hex)
                            }}
                            style={{
                              width: 20,
                              height: 20,
                              padding: 0,
                              borderRadius: 4,
                              border:
                                hex.toLowerCase() === zone?.color?.toLowerCase()
                                  ? "2px solid rgba(255,255,255,0.95)"
                                  : "1px solid rgba(255,255,255,0.25)",
                              background: hex,
                              cursor: "pointer",
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
              <button
                type="button"
                data-group-member-add="1"
                title={
                  activeGroupMemberIds.length >= 9
                    ? "一个合并组最多支持 9 条轨道"
                    : "新建一条成员轨道"
                }
                disabled={activeGroupMemberIds.length >= 9}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => createMergedMemberTrack()}
                style={{
                  ...groupMemberButtonStyle,
                  opacity: activeGroupMemberIds.length >= 9 ? 0.45 : 1,
                  cursor:
                    activeGroupMemberIds.length >= 9
                      ? "default"
                      : "pointer",
                }}
              >
                ＋ 添加成员
              </button>
              <button
                type="button"
                data-group-member-split="1"
                title="拆分为独立轨道"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={splitActiveGroup}
                style={groupMemberButtonStyle}
              >
                拆分
              </button>
              <span
                style={{
                  color: "#8f9bb0",
                  whiteSpace: "nowrap",
                  cursor: "default",
                }}
              >
                点成员名进入单轨；选中音符后按 1–{activeGroupMemberIds.length} 归类
              </span>
            </div>
          )}
          {activeZone && localLayout && !activeZone.id.includes("+") && (
            <div
              data-group-member-bar="single"
              style={{
                ...groupMemberBarStyle,
                padding: "3px 4px",
              }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              {localMemberGroupId && localMemberGroup && (
                <button
                  type="button"
                  data-group-return="1"
                  title={`返回 ${localMemberGroup.length} 条轨道的合并视图`}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={returnToMergedGroup}
                  style={groupMemberButtonStyle}
                >
                  ← 返回合并视图
                </button>
              )}
              <button
                type="button"
                data-group-member-add="1"
                title="新建一条共享显示颜色的成员轨道，并将当前轨道变为合并轨道"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => createMergedMemberTrack()}
                style={groupMemberButtonStyle}
              >
                ＋ 新建成员轨道
              </button>
            </div>
          )}
          {/* 独立小节区：点击/拖动只移动播放头，不参与工作区选区 */}
          <div
            ref={rulerRef}
            data-ruler-area="1"
            onMouseDown={(e) => {
              e.stopPropagation()
              e.preventDefault()
              beginRulerSeek(e.clientX)
            }}
            onContextMenu={(e) => e.preventDefault()}
            title="点击/拖动移动播放头；点击金色块选中小节，Shift+拖动改边界"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: RULER_H,
              zIndex: 4,
              cursor: "pointer",
              borderBottom: "1px solid rgba(120,140,175,0.16)",
              boxSizing: "border-box",
            }}
          />
          {boundaryDragHud && (
            <div
              data-timing-boundary-hud="1"
              style={{
                position: "absolute",
                top: RULER_H + 8,
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 6,
                pointerEvents: "none",
                padding: "6px 12px",
                borderRadius: 8,
                background: "rgba(8,11,17,0.92)",
                border: "1px solid rgba(242,208,138,0.35)",
                boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
                color: "#e6ecf6",
                fontSize: 11,
                fontFamily: "'Roboto Mono', monospace",
                whiteSpace: "nowrap",
              }}
            >
              <div>
                {boundaryDragHud.leftMeasure >= 0 ? (
                  <>
                    小节 {boundaryDragHud.leftMeasure + 1}:{" "}
                    {boundaryDragHud.leftBefore.toFixed(2)}s →{" "}
                    {boundaryDragHud.leftAfter.toFixed(2)}s
                    {"  ·  "}
                    小节 {boundaryDragHud.rightMeasure + 1}:{" "}
                    {boundaryDragHud.rightBefore.toFixed(2)}s →{" "}
                    {boundaryDragHud.rightAfter.toFixed(2)}s
                  </>
                ) : (
                  <>
                    小节 {boundaryDragHud.rightMeasure + 1}:{" "}
                    {boundaryDragHud.rightBefore.toFixed(2)}s →{" "}
                    {boundaryDragHud.rightAfter.toFixed(2)}s
                  </>
                )}
              </div>
              <div style={{ marginTop: 3, color: "#9da9bb" }}>
                {boundaryDragHud.leftMeasure >= 0
                  ? `自由拖动 · ${coupleBoundaryMidi ? "网格 + MIDI" : "仅网格"}`
                  : "首小节边界 · 自由拖动"}
              </div>
            </div>
          )}
          <div
            ref={selShadeRef}
            style={{
              position: "absolute",
              top: RULER_H,
              left: 0,
              height: 2000,
              background: "rgba(168,200,255,0.17)",
              borderLeft: "1px solid rgba(176,206,255,0.72)",
              borderRight: "1px solid rgba(176,206,255,0.72)",
              boxSizing: "border-box",
              pointerEvents: "none",
              display: "none",
              zIndex: 2,
            }}
          />
          <div
            ref={selCursorRef}
            data-edit-position="1"
            style={{
              position: "absolute",
              top: RULER_H,
              left: 0,
              width: 1.5,
              height: 2000,
              background: "rgba(122,190,255,0.92)",
              pointerEvents: "none",
              display: "none",
              zIndex: 2,
            }}
          >
            <div
              style={{
                position: "absolute",
                top: -1,
                left: -3,
                width: 7,
                height: 5,
                background: "rgba(138,201,255,0.98)",
                clipPath: "polygon(50% 100%, 0 0, 100% 0)",
              }}
            />
          </div>
          <div
            ref={editGhostRef}
            style={{
              position: "absolute",
              top: RULER_H,
              left: 0,
              height: 2000,
              border: "1px dashed rgba(176,206,255,0.85)",
              background: "rgba(168,200,255,0.09)",
              boxSizing: "border-box",
              pointerEvents: "none",
              display: "none",
              zIndex: 2,
            }}
          />
          <div
            ref={clipGhostRef}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              border: "1px dashed rgba(210,229,255,0.85)",
              background: "rgba(168,200,255,0.12)",
              borderRadius: 8,
              boxSizing: "border-box",
              pointerEvents: "none",
              display: "none",
              zIndex: 3,
            }}
          />
          <div
            ref={loopShadeRef}
            data-loop-shade="1"
            style={{
              position: "absolute",
              top: RULER_H,
              left: 0,
              height: 2000,
              background: "rgba(255,255,255,0.08)",
              pointerEvents: "none",
              display: "none",
            }}
          />
          <div
            ref={flagARef}
            data-loop-flag="a"
            style={{
              position: "absolute",
              top: RULER_H - 16,
              left: 0,
              width: 0,
              height: 0,
              pointerEvents: "none",
              display: "none",
              zIndex: 6,
            }}
          >
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: 2,
                height: 16,
                borderRadius: 1,
                background: "#f2d08a",
              }}
            />
            <div
              style={{
                position: "absolute",
                left: 2,
                top: 1,
                width: 13,
                height: 10,
                background: "#f2d08a",
                clipPath: "polygon(0 0, 100% 0, 78% 50%, 100% 100%, 0 100%)",
              }}
            />
          </div>
          <div
            ref={flagBRef}
            data-loop-flag="b"
            style={{
              position: "absolute",
              top: RULER_H - 16,
              left: 0,
              width: 0,
              height: 0,
              pointerEvents: "none",
              display: "none",
              zIndex: 6,
            }}
          >
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: 2,
                height: 16,
                borderRadius: 1,
                background: "#f2d08a",
              }}
            />
            <div
              style={{
                position: "absolute",
                right: 2,
                top: 1,
                width: 13,
                height: 10,
                background: "#f2d08a",
                clipPath: "polygon(100% 0, 0 0, 22% 50%, 0 100%, 100% 100%)",
              }}
            />
          </div>
          <div
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              scrollYFromBar(e.clientY)
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) scrollYFromBar(e.clientY)
            }}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: "absolute",
              right: 0,
              top: 0,
              bottom: 0,
              width: 14,
              cursor: "pointer",
              zIndex: 5,
            }}
            title="上下滚动"
          />
          <div
            ref={hScrollRef}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              scrollFromBar(e.clientX)
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) scrollFromBar(e.clientX)
            }}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: "absolute",
              left: 8,
              right: 18,
              bottom: 2,
              height: 8,
              borderRadius: 4,
              background: "rgba(255,255,255,0.08)",
              cursor: "pointer",
              zIndex: 5,
            }}
          >
            <div
              ref={hThumbRef}
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                height: 8,
                borderRadius: 4,
                background: "rgba(200,214,235,0.4)",
                willChange: "transform",
              }}
            />
          </div>
        </CanvasWrap>
      </Body>
      {mixerOpen && (
        <div
          data-mixer-panel="1"
          style={{
            flexShrink: 0,
            height: 236,
            display: "flex",
            flexDirection: "column",
            background: "rgba(8,11,17,0.94)",
            borderTop: "1px solid rgba(120,140,175,0.18)",
            zIndex: 15,
          }}
        >
          <div
            style={{
              height: 30,
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "0 12px",
              borderBottom: "1px solid rgba(120,140,175,0.10)",
            }}
          >
            <div style={{ fontSize: 12, color: "#e6ecf6" }}>混音器</div>
            <div style={{ fontSize: 10.5, color: "#7b879c" }}>
              M 静音 · S 独放 · 推子按 dB（0 dB 为原音量）
            </div>
            <div style={{ flex: 1 }} />
            <button
              type="button"
              onClick={() => setMixerOpen(false)}
              style={{
                height: 22,
                padding: "0 8px",
                borderRadius: 5,
                border: "1px solid rgba(120,140,175,0.2)",
                background: "rgba(20,26,38,0.75)",
                color: "#d3dcea",
                fontSize: 11,
                cursor: "pointer",
              }}
            >
              收起
            </button>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: "flex", overflowX: "auto", overflowY: "hidden" }}>
            {mixerTracks.length === 0 && mixerZones.length === 0 && (
              <div style={{ padding: "16px 14px", fontSize: 11, color: "#7b879c" }}>
                还没有可混音的 MIDI 轨道或音频区。
              </div>
            )}
            {mixerTracks.map((c) => {
              const db = gainToDb(c.state.gain)
              return (
                <div
                  key={`mt-${c.id}`}
                  data-mixer-channel={c.id}
                  data-mixer-kind="track"
                  style={{
                    width: 96,
                    flexShrink: 0,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 6,
                    padding: "8px 6px",
                    boxSizing: "border-box",
                    borderRight: "1px solid rgba(120,140,175,0.08)",
                  }}
                >
                  <div
                    title={`${c.name}（MIDI 轨道）`}
                    style={{
                      width: "100%",
                      textAlign: "center",
                      fontSize: 11,
                      color: "#d3dcea",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {c.name}
                  </div>
                  <select
                    data-mixer-program={c.id}
                    value={c.program}
                    title="音色"
                    onChange={(e) => setMidiTrackProgram(c.id, Number(e.target.value))}
                    style={{
                      width: "100%",
                      height: 22,
                      background: "#0f141c",
                      color: "#d3dcea",
                      border: "1px solid rgba(120,140,175,0.22)",
                      borderRadius: 5,
                      fontSize: 10,
                      padding: "0 2px",
                    }}
                  >
                    {ZH_GM_NAMES.map((n, i) => (
                      <option key={i} value={i}>
                        {i + 1}. {n}
                      </option>
                    ))}
                  </select>
                  <input
                    data-mixer-fader={c.id}
                    data-mixer-kind="track"
                    type="range"
                    min={-60}
                    max={0}
                    step={0.5}
                    value={db}
                    title="音量（dB）"
                    onChange={(e) => setMidiTrackGain(c.id, dbToGain(Number(e.target.value)))}
                    style={{
                      height: 112,
                      width: 26,
                      accentColor: "#6f9be0",
                      cursor: "pointer",
                      writingMode: "vertical-lr",
                      direction: "rtl",
                    }}
                  />
                  <div style={{ fontSize: 10, color: "#aab5c6", fontFamily: "'Roboto Mono', monospace" }}>
                    {db <= -59.5 ? "−∞" : db.toFixed(1)} dB
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      data-mixer-mute={c.id}
                      data-mixer-kind="track"
                      type="button"
                      title="静音"
                      onClick={() => patchMixerChannel("tracks", c.id, { mute: !c.state.mute })}
                      style={{
                        width: 26,
                        height: 22,
                        borderRadius: 5,
                        border: `1px solid ${c.state.mute ? "rgba(230,120,120,0.7)" : "rgba(120,140,175,0.2)"}`,
                        background: c.state.mute ? "rgba(200,80,80,0.45)" : "rgba(20,26,38,0.75)",
                        color: c.state.mute ? "#fff" : "#d3dcea",
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      M
                    </button>
                    <button
                      data-mixer-solo={c.id}
                      data-mixer-kind="track"
                      type="button"
                      title="独放"
                      onClick={() => patchMixerChannel("tracks", c.id, { solo: !c.state.solo })}
                      style={{
                        width: 26,
                        height: 22,
                        borderRadius: 5,
                        border: `1px solid ${c.state.solo ? "rgba(235,200,110,0.7)" : "rgba(120,140,175,0.2)"}`,
                        background: c.state.solo ? "rgba(200,160,60,0.4)" : "rgba(20,26,38,0.75)",
                        color: c.state.solo ? "#fff" : "#d3dcea",
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      S
                    </button>
                  </div>
                </div>
              )
            })}
            {mixerZones.map((c) => {
              const db = gainToDb(c.state.gain)
              return (
                <div
                  key={`mz-${c.id}`}
                  data-mixer-channel={c.id}
                  data-mixer-kind="zone"
                  style={{
                    width: 96,
                    flexShrink: 0,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 6,
                    padding: "8px 6px",
                    boxSizing: "border-box",
                    borderRight: "1px solid rgba(120,140,175,0.08)",
                  }}
                >
                  <div
                    title={`${c.name}（音频区）`}
                    style={{
                      width: "100%",
                      textAlign: "center",
                      fontSize: 11,
                      color: "#d3dcea",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {c.name}
                  </div>
                  <div style={{ height: 22 }} />
                  <input
                    data-mixer-fader={c.id}
                    data-mixer-kind="zone"
                    type="range"
                    min={-60}
                    max={0}
                    step={0.5}
                    value={db}
                    title="音量（dB）"
                    onChange={(e) => patchMixerChannel("zones", c.id, { gain: dbToGain(Number(e.target.value)) })}
                    style={{
                      height: 112,
                      width: 26,
                      accentColor: "#6f9be0",
                      cursor: "pointer",
                      writingMode: "vertical-lr",
                      direction: "rtl",
                    }}
                  />
                  <div style={{ fontSize: 10, color: "#aab5c6", fontFamily: "'Roboto Mono', monospace" }}>
                    {db <= -59.5 ? "−∞" : db.toFixed(1)} dB
                  </div>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      data-mixer-mute={c.id}
                      data-mixer-kind="zone"
                      type="button"
                      title="静音"
                      onClick={() => patchMixerChannel("zones", c.id, { mute: !c.state.mute })}
                      style={{
                        width: 26,
                        height: 22,
                        borderRadius: 5,
                        border: `1px solid ${c.state.mute ? "rgba(230,120,120,0.7)" : "rgba(120,140,175,0.2)"}`,
                        background: c.state.mute ? "rgba(200,80,80,0.45)" : "rgba(20,26,38,0.75)",
                        color: c.state.mute ? "#fff" : "#d3dcea",
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      M
                    </button>
                    <button
                      data-mixer-solo={c.id}
                      data-mixer-kind="zone"
                      type="button"
                      title="独放"
                      onClick={() => patchMixerChannel("zones", c.id, { solo: !c.state.solo })}
                      style={{
                        width: 26,
                        height: 22,
                        borderRadius: 5,
                        border: `1px solid ${c.state.solo ? "rgba(235,200,110,0.7)" : "rgba(120,140,175,0.2)"}`,
                        background: c.state.solo ? "rgba(200,160,60,0.4)" : "rgba(20,26,38,0.75)",
                        color: c.state.solo ? "#fff" : "#d3dcea",
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      S
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </Overlay>
    </HornetErrorBoundary>
  )
}

function sliderToZoom(t: number) {
  return MIN_BARS * Math.pow(MAX_BARS / MIN_BARS, t / 100)
}

function zoomToSlider(bars: number) {
  return clamp((Math.log(bars / MIN_BARS) / Math.log(MAX_BARS / MIN_BARS)) * 100, 0, 100)
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function hexA(hex: string, a: number) {
  const c = hex.replace("#", "")
  return `rgba(${parseInt(c.slice(0, 2), 16)},${parseInt(c.slice(2, 4), 16)},${parseInt(c.slice(4, 6), 16)},${a})`
}
