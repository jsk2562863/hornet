import {
  extractPedalIntervals,
  pedalIntervalsToDirections,
} from "../pedal"
import {
  beatLengthQuarters,
  contentTickToGridPosition,
  getBeatOffsets,
  getMeterAtMeasure,
  gridPositionToContentTick,
  makeRational,
  measureLengthQuarters,
  rationalAdd,
  rationalCompare,
  rationalDiv,
  rationalIsInteger,
  rationalSub,
  type GridPosition,
  type MeterSection,
  type ProjectTiming,
  type Rational,
  type TempoPoint,
} from "../timing"
import {
  addGridStepToPosition,
  gridStepQuarters,
  measureLengthQuartersAt,
  snapTickToGrid,
} from "./grid"
import {
  beamLevelForType,
  decomposeDuration,
  RhythmSpellingError,
} from "./rhythm"
import { midiNoteToPitch } from "./pitch"
import {
  medianTempoInterpreter,
  type TempoInterpreter,
} from "./tempo"
import type {
  Beam,
  BeamType,
  MusicXmlIssue,
  NativeNoteObservation,
  NativeProjectObservation,
  NativeTrackObservation,
  NotationScore,
  RhythmicValue,
  ScoreChordNote,
  ScoreMeasure,
  ScorePart,
  ScorePartGroup,
  ScorePedalDirection,
  ScoreTempoMarking,
  TimeSignatureChange,
} from "./types"

const ZERO = makeRational(0, 1)
const MAX_ISSUES = 200

export type NotationBuildOptions = {
  tempoInterpreter?: TempoInterpreter
}

export type NotationBuildResult =
  | {
      ok: true
      score: NotationScore
      warnings: string[]
    }
  | {
      ok: false
      issues: MusicXmlIssue[]
      issueCount: number
      warnings: string[]
    }

type ValidatedNote = {
  id: string
  source: NativeNoteObservation
  noteNumber: number
  staccato: boolean
  start: GridPosition
  end: GridPosition
}

type InternalChordNote = {
  note: ValidatedNote
  articulationStaccato: boolean
  tieFrom: boolean
  tieTo: boolean
}

type InternalPiece = {
  start: Rational
  duration: Rational
  isRest: boolean
  measureRest: boolean
  value: RhythmicValue | null
  chord: InternalChordNote[]
  beams: Beam[]
}

type InternalMeasure = {
  pieces: InternalPiece[]
  meter: MeterSection
}

type NoteSegment = {
  note: ValidatedNote
  start: Rational
  end: Rational
}

type PartInput = {
  track: NativeTrackObservation
  notes: ValidatedNote[]
}

type PartBuildResult =
  | { ok: true; part: ScorePart }
  | { ok: false; issue: MusicXmlIssue }

const comparePositions = (first: GridPosition, second: GridPosition) => {
  if (first.measure !== second.measure) return first.measure - second.measure
  return rationalCompare(first.offset, second.offset)
}

const segmentForMeasure = (
  note: ValidatedNote,
  measure: number,
  measureLength: Rational,
): { start: Rational; end: Rational } | null => {
  if (measure < note.start.measure || measure > note.end.measure) return null
  const start = note.start.measure === measure ? note.start.offset : ZERO
  const end =
    note.end.measure === measure ? note.end.offset : measureLength
  if (rationalCompare(end, start) <= 0) return null
  return { start, end }
}

const medianNoteNumber = (notes: readonly ValidatedNote[]) => {
  const values = notes
    .map((note) => note.noteNumber)
    .sort((first, second) => first - second)
  const middle = Math.floor(values.length / 2)
  if (values.length % 2 === 1) return values[middle]
  return (values[middle - 1] + values[middle]) / 2
}

const isBeamable = (piece: InternalPiece) =>
  !piece.isRest &&
  !piece.measureRest &&
  piece.value !== null &&
  beamLevelForType(piece.value.type) > 0

const tupletKey = (value: RhythmicValue) =>
  value.timeModification
    ? `${value.timeModification.actualNotes}:${value.timeModification.normalNotes}`
    : "none"

const applyBeams = (pieces: InternalPiece[]) => {
  if (pieces.length < 2) return
  const levels = pieces.map((piece) =>
    piece.value ? beamLevelForType(piece.value.type) : 0,
  )
  const maxLevel = Math.max(...levels)
  for (const piece of pieces) piece.beams = []
  for (let level = 1; level <= maxLevel; level += 1) {
    let index = 0
    while (index < pieces.length) {
      if (levels[index] < level) {
        index += 1
        continue
      }
      let end = index
      while (end < pieces.length && levels[end] >= level) end += 1
      const runLength = end - index
      if (runLength >= 2) {
        for (let k = index; k < end; k += 1) {
          const type: BeamType =
            k === index ? "begin" : k === end - 1 ? "end" : "continue"
          pieces[k].beams.push({ number: level, type })
        }
      } else {
        const type: BeamType =
          end === pieces.length ? "backward hook" : "forward hook"
        pieces[index].beams.push({ number: level, type })
      }
      index = end
    }
  }
}

/**
 * Start a beam group at a beamable piece and keep adding consecutive
 * beamable pieces until a piece ends on a beat boundary (or the barline).
 * This keeps syncopated figures from being broken at every beat while still
 * closing ordinary beat-sized groups at the beat. Rests, quarter-or-longer
 * values, and tuplet-level changes end the group. Higher beam levels use
 * MusicXML hooks for isolated runs.
 */
const assignBeams = (pieces: InternalPiece[], meter: MeterSection) => {
  const boundaries = [
    ZERO,
    ...getBeatOffsets(meter),
    measureLengthQuarters(meter),
  ]
  for (const piece of pieces) piece.beams = []
  type Group = {
    key: string
    pieces: InternalPiece[]
  }
  let current: Group | null = null
  const close = () => {
    if (current !== null && current.pieces.length >= 2) {
      applyBeams(current.pieces)
    }
    current = null
  }
  for (const piece of pieces) {
    if (!isBeamable(piece) || piece.value === null) {
      close()
      continue
    }
    const key = tupletKey(piece.value)
    if (current === null || current.key !== key) {
      close()
      current = { key, pieces: [] }
    }
    current.pieces.push(piece)
    const end = rationalAdd(piece.start, piece.duration)
    if (
      boundaries.some((boundary) => rationalCompare(end, boundary) === 0)
    ) {
      close()
    }
  }
  close()
}

const mapPedalTick = (
  timing: ProjectTiming,
  tempo: readonly TempoPoint[],
  lastMeasure: number,
  tick: number,
  warningState: { beforeStart: boolean; afterEnd: boolean },
  warnings: string[],
): GridPosition => {
  let position = contentTickToGridPosition(timing, tick, tempo)
  if (position.measure < 0) {
    position = { measure: 0, offset: ZERO }
  }
  let guard = 0
  while (
    rationalCompare(
      position.offset,
      measureLengthQuartersAt(timing, position.measure),
    ) >= 0
  ) {
    position = {
      measure: position.measure + 1,
      offset: rationalSub(
        position.offset,
        measureLengthQuartersAt(timing, position.measure),
      ),
    }
    guard += 1
    if (guard > 16) break
  }
  if (rationalCompare(position.offset, ZERO) < 0) {
    if (!warningState.beforeStart) {
      warnings.push("部分踏板事件位于第一小节之前，已放到第 1 小节开头")
      warningState.beforeStart = true
    }
    return { measure: 0, offset: ZERO }
  }
  if (position.measure > lastMeasure) {
    if (
      position.measure === lastMeasure + 1 &&
      rationalCompare(position.offset, ZERO) === 0
    ) {
      return {
        measure: lastMeasure,
        offset: measureLengthQuartersAt(timing, lastMeasure),
      }
    }
    if (!warningState.afterEnd) {
      warnings.push("部分踏板事件位于最后一个小节之后，已放到谱面末尾")
      warningState.afterEnd = true
    }
    return {
      measure: lastMeasure,
      offset: measureLengthQuartersAt(timing, lastMeasure),
    }
  }
  return position
}

const buildPedalDirections = (
  track: NativeTrackObservation,
  timing: ProjectTiming,
  tempo: readonly TempoPoint[],
  lastMeasure: number,
  warnings: string[],
): ScorePedalDirection[] => {
  if (track.pedalEvents.length === 0) return []
  const intervals = extractPedalIntervals(
    track.pedalEvents.map((event) => ({
      id: event.id,
      tick: event.tick,
      value: event.value,
    })),
  )
  const openEndTick = gridPositionToContentTick(
    timing,
    { measure: lastMeasure + 1, offset: ZERO },
    tempo,
  )
  const rawDirections = pedalIntervalsToDirections(intervals, openEndTick)
  const warningState = { beforeStart: false, afterEnd: false }
  const directions: ScorePedalDirection[] = rawDirections.map((direction) => {
    const position = mapPedalTick(
      timing,
      tempo,
      lastMeasure,
      direction.tick,
      warningState,
      warnings,
    )
    return {
      measure: position.measure,
      offset: position.offset,
      type: direction.type,
    }
  })
  return directions.sort((first, second) => {
    if (first.measure !== second.measure) return first.measure - second.measure
    const offsetDiff = rationalCompare(first.offset, second.offset)
    if (offsetDiff !== 0) return offsetDiff
    if (first.type === second.type) return 0
    return first.type === "stop" ? -1 : 1
  })
}

const buildPart = ({
  partIndex,
  track,
  notes,
  timing,
  tempo,
  lastMeasure,
  timeSignatureByMeasure,
  warnings,
}: {
  partIndex: number
  track: NativeTrackObservation
  notes: ValidatedNote[]
  timing: ProjectTiming
  tempo: readonly TempoPoint[]
  lastMeasure: number
  timeSignatureByMeasure: ReadonlyMap<
    number,
    { numerator: number; denominator: number }
  >
  warnings: string[]
}): PartBuildResult => {
  const internalMeasures: InternalMeasure[] = []
  for (let measure = 0; measure <= lastMeasure; measure += 1) {
    const measureLength = measureLengthQuartersAt(timing, measure)
    const meter = getMeterAtMeasure(timing, measure)
    const quantum = gridStepQuarters(timing, measure)
    const segments: NoteSegment[] = []
    for (const note of notes) {
      const segment = segmentForMeasure(note, measure, measureLength)
      if (segment !== null) segments.push({ note, ...segment })
    }

    const pieces: InternalPiece[] = []
    if (segments.length === 0) {
      pieces.push({
        start: ZERO,
        duration: measureLength,
        isRest: true,
        measureRest: true,
        value: null,
        chord: [],
        beams: [],
      })
    } else {
      const boundaryMap = new Map<string, Rational>()
      const addBoundary = (offset: Rational) => {
        boundaryMap.set(`${offset.numerator}/${offset.denominator}`, offset)
      }
      addBoundary(ZERO)
      addBoundary(measureLength)
      for (const segment of segments) {
        addBoundary(segment.start)
        addBoundary(segment.end)
      }
      // In meters whose midpoint is a beat boundary (4/4, 2/2, 2/4, 6/8,
      // 12/8, ...), show the middle of the bar. A note crossing it is split
      // and tied there instead of at the first rhythmically convenient
      // subdivision on the far side. A note that occupies the whole measure
      // (a whole note in 4/4) keeps its natural full-measure value and is not
      // forced to split merely to mark the midpoint.
      const half = rationalDiv(measureLength, makeRational(2, 1))
      const beatLength = beatLengthQuarters(meter)
      const halfCrossedByNonFullNote = segments.some(
        (segment) =>
          rationalCompare(segment.start, half) < 0 &&
          rationalCompare(segment.end, half) > 0 &&
          !(
            rationalCompare(segment.start, ZERO) === 0 &&
            rationalCompare(segment.end, measureLength) === 0
          ),
      )
      if (
        halfCrossedByNonFullNote &&
        rationalCompare(beatLength, ZERO) > 0 &&
        rationalIsInteger(rationalDiv(half, beatLength))
      ) {
        addBoundary(half)
      }
      const boundaries = [...boundaryMap.values()].sort(rationalCompare)
      for (let index = 0; index < boundaries.length - 1; index += 1) {
        const start = boundaries[index]
        const end = boundaries[index + 1]
        if (rationalCompare(end, start) <= 0) continue
        const duration = rationalSub(end, start)
        const activeNotes = segments
          .filter(
            (segment) =>
              rationalCompare(segment.start, start) <= 0 &&
              rationalCompare(segment.end, end) >= 0,
          )
          .map((segment) => segment.note)
          .sort(
            (first, second) =>
              first.noteNumber - second.noteNumber ||
              first.id.localeCompare(second.id),
          )
        let values: RhythmicValue[]
        try {
          values = decomposeDuration(start, duration, measureLength, quantum)
        } catch (error) {
          if (error instanceof RhythmSpellingError) {
            return {
              ok: false,
              issue: {
                code: "duration-unrepresentable",
                message: `轨道「${track.name}」第 ${measure + 1} 小节的时值无法用常规音符表示：${error.message}`,
                partName: track.name,
                measure,
              },
            }
          }
          throw error
        }
        let position = start
        for (const value of values) {
          pieces.push({
            start: position,
            duration: value.duration,
            isRest: activeNotes.length === 0,
            measureRest: false,
            value,
            chord: activeNotes.map((note) => ({
              note,
              articulationStaccato: false,
              tieFrom: false,
              tieTo: false,
            })),
            beams: [],
          })
          position = rationalAdd(position, value.duration)
        }
      }
    }
    internalMeasures.push({
      pieces,
      meter,
    })
  }

  // Ties are inferred across every split point: measure boundaries, rhythm
  // decomposition, and extra splits caused by simultaneous notes.
  const lastChordNoteByNoteId = new Map<string, InternalChordNote>()
  for (const measure of internalMeasures) {
    for (const piece of measure.pieces) {
      for (const chordNote of piece.chord) {
        const previous = lastChordNoteByNoteId.get(chordNote.note.id)
        if (previous !== undefined) {
          chordNote.tieFrom = true
          previous.tieTo = true
        } else if (chordNote.note.staccato) {
          chordNote.articulationStaccato = true
        }
        lastChordNoteByNoteId.set(chordNote.note.id, chordNote)
      }
    }
  }

  for (const measure of internalMeasures) {
    assignBeams(measure.pieces, measure.meter)
  }

  const measures: ScoreMeasure[] = internalMeasures.map((internal, index) => {
    const pieces: InternalPiece[] = internal.pieces
    const scorePieces = pieces.map((piece) => {
      const chord: ScoreChordNote[] = piece.chord
        .map((chordNote) => ({
          noteNumber: chordNote.note.noteNumber,
          pitch: midiNoteToPitch(chordNote.note.noteNumber),
          staccato: chordNote.note.staccato,
          articulationStaccato: chordNote.articulationStaccato,
          tieFrom: chordNote.tieFrom,
          tieTo: chordNote.tieTo,
        }))
        .sort((first, second) => first.noteNumber - second.noteNumber)
      return {
        isRest: piece.isRest,
        measureRest: piece.measureRest,
        duration: piece.duration,
        value: piece.value,
        chord,
        beams: piece.beams,
      }
    })
    const timeSignature = timeSignatureByMeasure.get(index)
    return timeSignature
      ? { timeSignature, pieces: scorePieces }
      : { pieces: scorePieces }
  })

  const clef = medianNoteNumber(notes) >= 60 ? "treble" : "bass"
  return {
    ok: true,
    part: {
      id: `P${partIndex + 1}`,
      trackId: track.id,
      name: track.name,
      clef,
      measures,
      pedalDirections: buildPedalDirections(
        track,
        timing,
        tempo,
        lastMeasure,
        warnings,
      ),
    },
  }
}

const computeDivisions = (timebase: number, parts: readonly ScorePart[]) => {
  const gcd = (first: number, second: number): number => {
    let a = Math.abs(first)
    let b = Math.abs(second)
    while (b !== 0) {
      const remainder = a % b
      a = b
      b = remainder
    }
    return a
  }
  const lcm = (first: number, second: number) =>
    (first / gcd(first, second)) * second
  let divisions = Math.max(1, Math.floor(timebase))
  for (const part of parts) {
    for (const measure of part.measures) {
      for (const piece of measure.pieces) {
        divisions = lcm(divisions, piece.duration.denominator)
      }
    }
  }
  if (!Number.isSafeInteger(divisions) || divisions <= 0) {
    throw new Error("MusicXML 导出 divisions 超出安全整数范围")
  }
  return divisions
}

const buildPartGroups = (
  observation: NativeProjectObservation,
  parts: readonly ScorePart[],
  warnings: string[],
): ScorePartGroup[] => {
  const indexByTrackId = new Map<string, number>()
  parts.forEach((part, index) => indexByTrackId.set(part.trackId, index))
  const used = new Set<number>()
  const groups: { indices: number[] }[] = []
  for (const group of observation.groups) {
    const indices = [
      ...new Set(
        group
          .map((trackId) => indexByTrackId.get(trackId))
          .filter((index): index is number => index !== undefined),
      ),
    ].sort((first, second) => first - second)
    if (indices.length < 2) continue
    if (indices.some((index) => used.has(index))) {
      warnings.push(
        `合并组 [${group.join(", ")}] 与其它导出分组重叠，未写入 MusicXML part-group`,
      )
      continue
    }
    const contiguous = indices.every(
      (value, index) => index === 0 || value === indices[index - 1] + 1,
    )
    if (!contiguous) {
      warnings.push(
        `合并组 [${group.join(", ")}] 的成员在导出 part 中不相邻，未写入 MusicXML part-group`,
      )
      continue
    }
    indices.forEach((index) => used.add(index))
    groups.push({ indices })
  }
  groups.sort((first, second) => first.indices[0] - second.indices[0])
  return groups.map((group, index) => ({
    number: index + 1,
    partIds: group.indices.map((partIndex) => parts[partIndex].id),
  }))
}

/**
 * Build the inferred notation model from read-only native observations.
 * Rhythm and tempo reasoning stay separate: the tempo interpreter receives the
 * native timing and note-bearing measures but never changes note values.
 */
export const buildNotationScore = (
  observation: NativeProjectObservation,
  options?: NotationBuildOptions,
): NotationBuildResult => {
  const warnings = [...observation.warnings]
  const issues: MusicXmlIssue[] = []
  let issueCount = 0
  const addIssue = (issue: MusicXmlIssue) => {
    issueCount += 1
    if (issues.length < MAX_ISSUES) issues.push(issue)
  }
  const failure = (): NotationBuildResult => ({
    ok: false,
    issues,
    issueCount,
    warnings,
  })

  if (observation.timing.timebase !== observation.timebase) {
    addIssue({
      code: "timebase-mismatch",
      message: `导出时间模型 timebase (${observation.timing.timebase}) 与 Song timebase (${observation.timebase}) 不一致`,
    })
    return failure()
  }

  const partInputs: PartInput[] = []
  for (const track of observation.tracks) {
    if (track.notes.length === 0) continue
    const validated: ValidatedNote[] = []
    for (const note of track.notes) {
      const startSnap = snapTickToGrid(
        observation.timing,
        observation.tempo,
        note.tick,
      )
      const endSnap = note.staccato
        ? null
        : snapTickToGrid(
            observation.timing,
            observation.tempo,
            note.tick + note.duration,
          )
      let ok = true
      if (startSnap.position === null) {
        addIssue({
          code: "invalid-grid-position",
          message: `轨道「${track.name}」第 ${note.sourceIndex + 1} 个音符的起点不在有效网格线上`,
          partName: track.name,
          noteIndex: note.sourceIndex,
          tick: note.tick,
          duration: note.duration,
        })
        ok = false
      } else if (!startSnap.ok) {
        addIssue({
          code: "grid-misaligned-start",
          message: `轨道「${track.name}」第 ${note.sourceIndex + 1} 个音符的起点不落在小节吸附网格上（偏差 ${startSnap.errorTicks.toFixed(2)} tick；未量化）`,
          partName: track.name,
          noteIndex: note.sourceIndex,
          tick: note.tick,
          duration: note.duration,
          measure: startSnap.raw.measure,
          ...(Number.isFinite(startSnap.errorTicks)
            ? { errorTicks: startSnap.errorTicks }
            : {}),
        })
        ok = false
      }
      if (endSnap !== null) {
        if (endSnap.position === null) {
          addIssue({
            code: "invalid-grid-position",
            message: `轨道「${track.name}」第 ${note.sourceIndex + 1} 个音符的终点不在有效网格线上`,
            partName: track.name,
            noteIndex: note.sourceIndex,
            tick: note.tick,
            duration: note.duration,
          })
          ok = false
        } else if (!endSnap.ok) {
          addIssue({
            code: "grid-misaligned-end",
            message: `轨道「${track.name}」第 ${note.sourceIndex + 1} 个音符的终点不落在小节吸附网格上（偏差 ${endSnap.errorTicks.toFixed(2)} tick；未量化）`,
            partName: track.name,
            noteIndex: note.sourceIndex,
            tick: note.tick,
            duration: note.duration,
            measure: endSnap.raw.measure,
            ...(Number.isFinite(endSnap.errorTicks)
              ? { errorTicks: endSnap.errorTicks }
              : {}),
          })
          ok = false
        }
      }
      if (
        !ok ||
        startSnap.position === null ||
        (endSnap !== null && endSnap.position === null)
      ) {
        continue
      }
      const endPosition =
        note.staccato
          ? addGridStepToPosition(observation.timing, startSnap.position)
          : (endSnap as NonNullable<typeof endSnap>).position
      if (endPosition === null) continue
      if (comparePositions(endPosition, startSnap.position) <= 0) {
        addIssue({
          code: "invalid-grid-position",
          message: `轨道「${track.name}」第 ${note.sourceIndex + 1} 个音符的起点和终点相同或在终点之后`,
          partName: track.name,
          noteIndex: note.sourceIndex,
          tick: note.tick,
          duration: note.duration,
        })
        continue
      }
      validated.push({
        id: `${track.id}:${note.sourceIndex}`,
        source: note,
        noteNumber: note.noteNumber,
        staccato: note.staccato,
        start: startSnap.position,
        end: endPosition,
      })
    }
    if (validated.length > 0) partInputs.push({ track, notes: validated })
  }

  if (issueCount > 0) return failure()
  if (partInputs.length === 0) {
    addIssue({
      code: "no-notes",
      message: "工程没有可导出的 MIDI 音符（音频轨不参与 MusicXML 记谱）",
    })
    return failure()
  }

  let lastMeasure = 0
  const measuresWithContent = new Set<number>()
  for (const partInput of partInputs) {
    for (const note of partInput.notes) {
      const endInclusive =
        rationalCompare(note.end.offset, ZERO) === 0
          ? note.end.measure - 1
          : note.end.measure
      for (
        let measure = note.start.measure;
        measure <= endInclusive;
        measure += 1
      ) {
        if (measure >= 0) measuresWithContent.add(measure)
      }
      if (endInclusive > lastMeasure) lastMeasure = endInclusive
    }
  }

  const timeSignatureChanges: TimeSignatureChange[] = []
  const timeSignatureByMeasure = new Map<
    number,
    { numerator: number; denominator: number }
  >()
  let previousSignature: string | null = null
  for (let measure = 0; measure <= lastMeasure; measure += 1) {
    const meter = getMeterAtMeasure(observation.timing, measure)
    const key = `${meter.numerator}/${meter.denominator}`
    if (measure === 0 || key !== previousSignature) {
      const signature = {
        numerator: meter.numerator,
        denominator: meter.denominator,
      }
      timeSignatureChanges.push({ measure, ...signature })
      timeSignatureByMeasure.set(measure, signature)
      previousSignature = key
    }
  }

  const tempoInterpreter =
    options?.tempoInterpreter ?? medianTempoInterpreter
  const tempoMarkings: ScoreTempoMarking[] = tempoInterpreter({
    timing: observation.timing,
    tempo: observation.tempo,
    measuresWithContent: [...measuresWithContent].sort(
      (first, second) => first - second,
    ),
  })

  const parts: ScorePart[] = []
  for (let partIndex = 0; partIndex < partInputs.length; partIndex += 1) {
    const partInput = partInputs[partIndex]
    const result = buildPart({
      partIndex,
      track: partInput.track,
      notes: partInput.notes,
      timing: observation.timing,
      tempo: observation.tempo,
      lastMeasure,
      timeSignatureByMeasure,
      warnings,
    })
    if (!result.ok) {
      addIssue(result.issue)
      return failure()
    }
    parts.push(result.part)
  }

  const partGroups = buildPartGroups(observation, parts, warnings)
  const divisions = computeDivisions(observation.timebase, parts)
  return {
    ok: true,
    score: {
      title: observation.name || "未命名工程",
      parts,
      timeSignatureChanges,
      tempoMarkings,
      partGroups,
      divisions,
    },
    warnings,
  }
}
