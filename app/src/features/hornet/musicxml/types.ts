import type {
  ProjectTiming,
  Rational,
  TempoPoint,
} from "../timing"

/**
 * Read-only observations taken from Hornet's native project state.
 *
 * The exporter never mutates these objects and never round-trips musical
 * information through an exported MIDI file. Notes and staccato come from the
 * native MIDI clip containers when present; track events are only a fallback
 * for older projects.
 */
export type NativeNoteObservation = {
  tick: number
  duration: number
  noteNumber: number
  velocity: number
  staccato: boolean
  sourceIndex: number
}

export type NativePedalEventObservation = {
  id: number
  tick: number
  value: number
}

export type NativeTrackObservation = {
  id: string
  /** Display name after the same cleanup used by the Hornet track list. */
  name: string
  rawName: string | undefined
  channel: number | null
  program: number
  notes: NativeNoteObservation[]
  pedalEvents: NativePedalEventObservation[]
  notesFromClips: boolean
}

export type NativeProjectObservation = {
  name: string
  timebase: number
  timing: ProjectTiming
  tempo: readonly TempoPoint[]
  tracks: NativeTrackObservation[]
  groups: string[][]
  warnings: string[]
}

export type MusicXmlIssueCode =
  | "no-notes"
  | "timebase-mismatch"
  | "grid-misaligned-start"
  | "grid-misaligned-end"
  | "invalid-grid-position"
  | "duration-unrepresentable"

export type MusicXmlIssue = {
  code: MusicXmlIssueCode
  message: string
  partName?: string
  noteIndex?: number
  tick?: number
  duration?: number
  measure?: number
  errorTicks?: number
}

export type NoteType =
  | "whole"
  | "half"
  | "quarter"
  | "eighth"
  | "16th"
  | "32nd"
  | "64th"
  | "128th"

export type TimeModification = {
  actualNotes: number
  normalNotes: number
}

export type RhythmicValue = {
  type: NoteType
  dots: 0 | 1 | 2
  /** Notated duration in quarter-note units. */
  duration: Rational
  timeModification?: TimeModification
}

export type Pitch = {
  step: "C" | "D" | "E" | "F" | "G" | "A" | "B"
  /** MusicXML alter: semitones from the natural note. */
  alter: number
  octave: number
}

export type BeamType =
  | "begin"
  | "continue"
  | "end"
  | "forward hook"
  | "backward hook"

export type Beam = {
  number: number
  type: BeamType
}

export type ScoreChordNote = {
  noteNumber: number
  pitch: Pitch
  /** Native staccato flag. */
  staccato: boolean
  /**
   * True only on the first notated segment of a staccato note, so ties that
   * result from slicing do not repeat the articulation.
   */
  articulationStaccato: boolean
  tieFrom: boolean
  tieTo: boolean
}

/**
 * One sequential event in a single MusicXML voice. Simultaneous notes are
 * represented as a chord (all chord members share the piece duration); notes
 * that overlap the next event are split and joined with ties. This preserves
 * arbitrary native durations without introducing multiple voices.
 */
export type ScorePiece = {
  isRest: boolean
  measureRest: boolean
  duration: Rational
  /** Null only for a whole-measure rest. */
  value: RhythmicValue | null
  chord: ScoreChordNote[]
  beams: Beam[]
}

export type ScorePedalDirection = {
  measure: number
  offset: Rational
  type: "start" | "stop"
}

export type ScoreMeasure = {
  timeSignature?: {
    numerator: number
    denominator: number
  }
  pieces: ScorePiece[]
}

export type ScorePart = {
  id: string
  trackId: string
  name: string
  clef: "treble" | "bass"
  measures: ScoreMeasure[]
  pedalDirections: ScorePedalDirection[]
}

export type TimeSignatureChange = {
  measure: number
  numerator: number
  denominator: number
}

export type ScoreTempoMarking = {
  measure: number
  offset: Rational
  beatUnit: "quarter"
  perMinute: number
}

export type ScorePartGroup = {
  number: number
  partIds: string[]
}

export type NotationScore = {
  title: string
  parts: ScorePart[]
  timeSignatureChanges: TimeSignatureChange[]
  tempoMarkings: ScoreTempoMarking[]
  partGroups: ScorePartGroup[]
  divisions: number
}

export type MusicXmlExportStats = {
  parts: number
  measures: number
  notes: number
  chords: number
  rests: number
  ties: number
  staccato: number
  pedalDirections: number
  tempoMarkings: number
}

export type MusicXmlExportSuccess = {
  ok: true
  fileName: string
  xml: string
  stats: MusicXmlExportStats
  warnings: string[]
}

export type MusicXmlExportFailure = {
  ok: false
  issues: MusicXmlIssue[]
  issueCount: number
  warnings: string[]
}

export type MusicXmlExportResult =
  | MusicXmlExportSuccess
  | MusicXmlExportFailure
