import {
  contentTickAtSeconds,
  getMeasureStartSeconds,
  secondsAtContentTick,
  type ProjectTiming,
  type TempoPoint,
} from "./projectTiming"

const CONTENT_EPSILON = 1e-6

/**
 * Linear content-tick mapping for the two measures adjacent to a moved
 * boundary. The left measure is [leftStartTick, oldBoundaryTick), the right
 * measure is [oldBoundaryTick, rightEndTick). Boundaries after the right
 * measure are not part of this transform.
 */
export type BoundaryContentTransform = {
  leftMeasure: number
  rightMeasure: number
  leftStartTick: number
  oldBoundaryTick: number
  newBoundaryTick: number
  rightEndTick: number
  leftScale: number
  rightScale: number
}

export type BoundaryContentNote = {
  tick: number
  duration: number
}

export const getBoundaryContentTransform = (
  before: ProjectTiming,
  after: ProjectTiming,
  rightMeasure: number,
  tempo: readonly TempoPoint[],
): BoundaryContentTransform | null => {
  if (
    !Number.isSafeInteger(rightMeasure) ||
    rightMeasure < 1 ||
    before.timebase !== after.timebase
  ) {
    return null
  }
  const leftMeasure = rightMeasure - 1
  const leftStartBefore = getMeasureStartSeconds(before, leftMeasure)
  const boundaryBefore = getMeasureStartSeconds(before, rightMeasure)
  const rightEndBefore = getMeasureStartSeconds(before, rightMeasure + 1)
  const leftStartAfter = getMeasureStartSeconds(after, leftMeasure)
  const boundaryAfter = getMeasureStartSeconds(after, rightMeasure)
  const rightEndAfter = getMeasureStartSeconds(after, rightMeasure + 1)
  if (
    Math.abs(leftStartBefore - leftStartAfter) > 1e-9 ||
    Math.abs(rightEndBefore - rightEndAfter) > 1e-9
  ) {
    return null
  }

  const timebase = before.timebase
  const leftStartTick = contentTickAtSeconds(
    tempo,
    timebase,
    leftStartBefore,
  )
  const oldBoundaryTick = contentTickAtSeconds(
    tempo,
    timebase,
    boundaryBefore,
  )
  const newBoundaryTick = contentTickAtSeconds(
    tempo,
    timebase,
    boundaryAfter,
  )
  const rightEndTick = contentTickAtSeconds(
    tempo,
    timebase,
    rightEndBefore,
  )
  const oldLeftSpan = oldBoundaryTick - leftStartTick
  const oldRightSpan = rightEndTick - oldBoundaryTick
  if (!(oldLeftSpan > CONTENT_EPSILON) || !(oldRightSpan > CONTENT_EPSILON)) {
    return null
  }
  return {
    leftMeasure,
    rightMeasure,
    leftStartTick,
    oldBoundaryTick,
    newBoundaryTick,
    rightEndTick,
    leftScale: (newBoundaryTick - leftStartTick) / oldLeftSpan,
    rightScale: (rightEndTick - newBoundaryTick) / oldRightSpan,
  }
}

/**
 * Transform one MIDI note when content coupling is enabled. A note belongs to
 * the affected range by its start tick:
 *
 *   [leftStartTick, oldBoundaryTick) -> left scale
 *   [oldBoundaryTick, rightEndTick)  -> right scale
 *   outside                           -> unchanged (return null)
 *
 * A note crossing a measure boundary is not split; it follows the scale of
 * the measure in which it starts. This keeps note identity and articulation
 * stable for the narrow prototype.
 */
export const transformBoundaryNote = (
  note: BoundaryContentNote,
  transform: BoundaryContentTransform,
): BoundaryContentNote | null => {
  const tick = note.tick
  let newTick: number
  let scale: number
  if (
    tick >= transform.leftStartTick - CONTENT_EPSILON &&
    tick < transform.oldBoundaryTick - CONTENT_EPSILON
  ) {
    newTick =
      transform.leftStartTick +
      (tick - transform.leftStartTick) * transform.leftScale
    scale = transform.leftScale
  } else if (
    tick >= transform.oldBoundaryTick - CONTENT_EPSILON &&
    tick < transform.rightEndTick - CONTENT_EPSILON
  ) {
    newTick =
      transform.newBoundaryTick +
      (tick - transform.oldBoundaryTick) * transform.rightScale
    scale = transform.rightScale
  } else {
    return null
  }
  return {
    tick: Math.max(0, Math.round(newTick)),
    duration: Math.max(1, Math.round(note.duration * scale)),
  }
}

/** Map a point event (e.g. CC64 pedal) inside the two affected measures. */
export const transformBoundaryTick = (
  tick: number,
  transform: BoundaryContentTransform,
): number | null => {
  let newTick: number
  if (
    tick >= transform.leftStartTick - CONTENT_EPSILON &&
    tick < transform.oldBoundaryTick - CONTENT_EPSILON
  ) {
    newTick =
      transform.leftStartTick +
      (tick - transform.leftStartTick) * transform.leftScale
  } else if (
    tick >= transform.oldBoundaryTick - CONTENT_EPSILON &&
    tick < transform.rightEndTick - CONTENT_EPSILON
  ) {
    newTick =
      transform.newBoundaryTick +
      (tick - transform.oldBoundaryTick) * transform.rightScale
  } else {
    return null
  }
  return Math.max(0, Math.round(newTick))
}

/**
 * Snap a content tick to the audio-seconds lattice of one grid segment.
 * `anchorSeconds` is the segment start and `stepSeconds` is that segment's
 * snap step. The lattice may extend beyond the segment so a drag can cross
 * measures without changing its increment; the caller clamps to the project
 * range. Integer tick rounding happens only here, at the edit boundary.
 */
export const snapTickToMeasureLattice = (
  tick: number,
  anchorSeconds: number,
  stepSeconds: number,
  tempo: readonly TempoPoint[],
  timebase: number,
): number => {
  if (
    !Number.isFinite(tick) ||
    !Number.isFinite(anchorSeconds) ||
    !Number.isFinite(stepSeconds) ||
    !(stepSeconds > 0)
  ) {
    return Math.round(tick)
  }
  const seconds = secondsAtContentTick(tempo, timebase, tick)
  const snappedSeconds =
    anchorSeconds +
    Math.round((seconds - anchorSeconds) / stepSeconds) * stepSeconds
  return Math.round(contentTickAtSeconds(tempo, timebase, snappedSeconds))
}

export type InsertMeasureContentTransform = {
  /** Tick position immediately after the target measure. */
  boundaryTick: number
  /** Constant tick shift applied to all content after the boundary. */
  tickShift: number
}

export const getInsertMeasureContentTransform = (
  before: ProjectTiming,
  after: ProjectTiming,
  targetMeasure: number,
  tempo: readonly TempoPoint[],
): InsertMeasureContentTransform | null => {
  if (
    !Number.isSafeInteger(targetMeasure) ||
    targetMeasure < 0 ||
    before.timebase !== after.timebase
  ) {
    return null
  }
  const boundaryBefore = getMeasureStartSeconds(before, targetMeasure + 1)
  const gapEndAfter = getMeasureStartSeconds(after, targetMeasure + 2)
  if (!(gapEndAfter > boundaryBefore)) {
    return null
  }
  const boundaryTick = contentTickAtSeconds(
    tempo,
    before.timebase,
    boundaryBefore,
  )
  const gapEndTick = contentTickAtSeconds(
    tempo,
    before.timebase,
    gapEndAfter,
  )
  const roundedBoundary = Math.round(boundaryTick)
  const tickShift = Math.max(1, Math.round(gapEndTick) - roundedBoundary)
  return {
    boundaryTick: roundedBoundary,
    tickShift,
  }
}

/**
 * Shift notes after an inserted empty measure. A note crossing the insertion
 * boundary is split into two notes: the left part stays, while the right part
 * moves with the following content. Durations are otherwise preserved.
 */
export const transformInsertMeasureNotes = <
  T extends { tick: number; duration: number },
>(
  notes: readonly T[],
  transform: InsertMeasureContentTransform,
): T[] => {
  const out: T[] = []
  const cutTick = transform.boundaryTick
  const shift = transform.tickShift
  for (const note of notes) {
    const start = note.tick
    const end = start + note.duration
    if (end <= cutTick) {
      out.push(note)
    } else if (start >= cutTick) {
      out.push({ ...note, tick: start + shift })
    } else {
      const leftDuration = cutTick - start
      const rightDuration = end - cutTick
      if (leftDuration > 0) {
        out.push({ ...note, duration: leftDuration })
      }
      if (rightDuration > 0) {
        out.push({
          ...note,
          tick: cutTick + shift,
          duration: rightDuration,
        })
      }
    }
  }
  return out
}
