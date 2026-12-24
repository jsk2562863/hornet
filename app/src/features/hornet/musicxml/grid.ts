import {
  contentTickToGridPosition,
  getMeterAtMeasure,
  getSegmentSnapStep,
  gridPositionToContentTick,
  makeRational,
  measureLengthQuarters,
  rationalAdd,
  rationalCompare,
  rationalDiv,
  rationalMul,
  rationalScale,
  rationalSub,
  rationalToNumber,
  type GridPosition,
  type ProjectTiming,
  type Rational,
  type TempoPoint,
} from "../timing"

/**
 * Integer MIDI ticks are rounded to the nearest tick when a note is placed on
 * Hornet's rational grid. Anything farther than this from a grid line is a
 * real deviation and is reported instead of silently moved.
 */
export const GRID_ALIGNMENT_TOLERANCE_TICKS = 0.5 + 1e-6

export type GridSnapResult = {
  ok: boolean
  position: GridPosition | null
  raw: GridPosition
  errorTicks: number
}

const ONE = makeRational(1, 1)
const ZERO = makeRational(0, 1)

export const measureLengthQuartersAt = (
  timing: ProjectTiming,
  measure: number,
): Rational =>
  measureLengthQuarters(getMeterAtMeasure(timing, measure))

export const gridStepQuarters = (
  timing: ProjectTiming,
  measure: number,
): Rational =>
  rationalMul(
    getSegmentSnapStep(timing, measure).step,
    measureLengthQuartersAt(timing, measure),
  )

const normalizePosition = (
  timing: ProjectTiming,
  position: GridPosition,
): GridPosition => {
  let measure = position.measure
  let offset = position.offset
  while (rationalCompare(offset, measureLengthQuartersAt(timing, measure)) >= 0) {
    offset = rationalSub(offset, measureLengthQuartersAt(timing, measure))
    measure += 1
  }
  return { measure, offset }
}

/**
 * Snap a content tick to the effective notation/snap grid of its measure.
 * The conversion goes through the native timing anchors and the Song tempo
 * map, not through a nominal meter length in MIDI ticks.
 */
export const snapTickToGrid = (
  timing: ProjectTiming,
  tempo: readonly TempoPoint[],
  tick: number,
): GridSnapResult => {
  let raw = contentTickToGridPosition(timing, tick, tempo)
  if (rationalCompare(raw.offset, measureLengthQuartersAt(timing, raw.measure)) >= 0) {
    raw = normalizePosition(timing, raw)
  }

  const measureLength = measureLengthQuartersAt(timing, raw.measure)
  const step = getSegmentSnapStep(timing, raw.measure).step
  if (
    rationalCompare(step, ZERO) <= 0 ||
    rationalCompare(step, ONE) > 0
  ) {
    return {
      ok: false,
      position: null,
      raw,
      errorTicks: Number.POSITIVE_INFINITY,
    }
  }

  const rawFraction = rationalDiv(raw.offset, measureLength)
  const ratio = rationalToNumber(rationalDiv(rawFraction, step))
  if (!Number.isFinite(ratio)) {
    return {
      ok: false,
      position: null,
      raw,
      errorTicks: Number.POSITIVE_INFINITY,
    }
  }
  const k = Math.round(ratio)
  if (k < 0) {
    return {
      ok: false,
      position: null,
      raw,
      errorTicks: Number.POSITIVE_INFINITY,
    }
  }
  const snappedFraction = rationalScale(step, k)
  if (rationalCompare(snappedFraction, ONE) > 0) {
    return {
      ok: false,
      position: null,
      raw,
      errorTicks: Number.POSITIVE_INFINITY,
    }
  }
  const snappedPosition: GridPosition =
    rationalCompare(snappedFraction, ONE) === 0
      ? { measure: raw.measure + 1, offset: ZERO }
      : {
          measure: raw.measure,
          offset: rationalScale(gridStepQuarters(timing, raw.measure), k),
        }
  const snappedTick = gridPositionToContentTick(timing, snappedPosition, tempo)
  const errorTicks = Math.abs(snappedTick - tick)
  return {
    ok: errorTicks <= GRID_ALIGNMENT_TOLERANCE_TICKS,
    position: snappedPosition,
    raw,
    errorTicks,
  }
}

export const addGridStepToPosition = (
  timing: ProjectTiming,
  position: GridPosition,
): GridPosition => {
  const step = gridStepQuarters(timing, position.measure)
  return normalizePosition(timing, {
    measure: position.measure,
    offset: rationalAdd(position.offset, step),
  })
}
