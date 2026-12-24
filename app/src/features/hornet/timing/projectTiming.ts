import {
  approximateRational,
  isRational,
  makeRational,
  rationalCompare,
  rationalDiv,
  rationalMul,
  rationalSub,
  rationalToNumber,
  type Rational,
} from "./rational"
import {
  MAX_LOCAL_DENSITY,
  createEqualSubdivision,
  expandSubdivisionOffsets,
  parseSubdivisionNode,
  splitPartCount,
  type SubdivisionBoundary,
  type SubdivisionNode,
} from "./subdivision"

export const PROJECT_TIMING_VERSION = 1 as const

export type TempoPoint = { tick: number; us: number }

export const GRID_DENOMINATORS = [1, 2, 4, 8, 16] as const
export type GridDenominator = (typeof GRID_DENOMINATORS)[number]
export const DEFAULT_GRID_DENOMINATOR: GridDenominator = 4
export const MAX_GRID_NUMERATOR = 16

/** Global, conventional meter information at the start of a grouped range. */
export type MeterSection = {
  startMeasure: number
  numerator: number
  denominator: number
  /**
   * The conducted beat as a fraction of a whole note. Simple meters omit this
   * and use 1/denominator; 6/8, 9/8 and 12/8 use the conventional 3/8 dotted
   * quarter. The UI can later offer grouping presets instead of a free-form
   * beat-count field.
   */
  beatUnit?: Rational
}

export type MeasureAnchor = {
  measure: number
  /** Start of this measure in real/audio seconds. */
  startSec: number
}

/**
 * A local rhythmic structure for one measure. `start`/`end` are quarter-note
 * offsets from the measure start; they can describe a whole measure, a beat,
 * or any smaller rational range. A region overrides a project-level default
 * tree inside its scope.
 */
export type LocalGridRegion = {
  id: string
  measure: number
  start: Rational
  end: Rational
  tree: SubdivisionNode
}

export type MeasureGridDenominator = {
  measure: number
  denominator: GridDenominator
}

export type LocalGridSettings = {
  /** Project-level local default, e.g. the legacy 1–16 grid converted once. */
  defaultTree?: SubdivisionNode
  /** Measure-specific overrides; scopes within a measure do not overlap. */
  regions?: LocalGridRegion[]
  /** Grid-fraction denominator for measures without an override. */
  defaultDenominator?: GridDenominator
  /** Per-measure grid-fraction denominators, used for future score export. */
  denominators?: MeasureGridDenominator[]
}

/**
 * Manual snap precision for one measure, expressed as a fraction of that
 * measure's length. `followGrid` is an explicit per-measure request to use
 * the grid even when the project default snap is a manual step. Absence of an
 * override means "inherit the project default".
 */
export type SegmentSnapOverride =
  | {
      measure: number
      step: Rational
    }
  | {
      measure: number
      followGrid: true
    }

export type SnapSettings = {
  /** Project-level default manual snap step; absence means follow the grid. */
  defaultStep?: Rational
  overrides?: SegmentSnapOverride[]
}

export type SegmentSnapInfo = {
  step: Rational
  source: "grid" | "default" | "manual"
}

/**
 * UI-facing description of the effective local grid of one measure.
 * `density` is only a simple equal full-measure division count; advanced
 * trees/regions are intentionally reported as non-editable here.
 */
export type MeasureGridInfo = {
  overridden: boolean
  editable: boolean
  density: number | null
  /** Grid-fraction denominator for the measure (score/export metadata). */
  denominator: GridDenominator
  /** Effective grid resolution as a fraction of the measure. */
  resolution: Rational
}

export type ProjectGridDefaults = {
  density: number | null
  denominator: GridDenominator
}

/**
 * Per-project independent measure-grid data. It is deliberately not stored in
 * Song/MIDI notes. Anchors are audio-time measure starts; the global meter
 * supplies beat positions inside each measure. Beyond the last anchor the
 * previous measure spacing repeats until anchors are extended.
 */
export type ProjectTiming = {
  version: typeof PROJECT_TIMING_VERSION
  timebase: number
  meters: MeterSection[]
  anchors: MeasureAnchor[]
  local?: LocalGridSettings
  snap?: SnapSettings
}

export type GridPosition = {
  measure: number
  /** Quarter-note offset from the measure start. */
  offset: Rational
}

export type LocalGridLineSource = "default" | "region"

export type LocalGridLine = SubdivisionBoundary & {
  source: LocalGridLineSource
}

export const DEFAULT_TIME_SIGNATURE = {
  numerator: 4,
  denominator: 4,
} as const

const MAX_BEATS_PER_MEASURE = 256
const MAX_ANCHORS = 1_000_000
const GRID_POSITION_MAX_DENOMINATOR = 1_000_000
const MAX_GENERATE_MEASURES = 1_000_000

const positiveSafeInteger = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0

/**
 * Convert a content-time MIDI tick into audio seconds using the existing
 * conductor tempo map. No rounding is applied: visual projection needs the
 * fractional position, and integer ticks are rounded only at an explicit
 * editing boundary.
 */
export const secondsAtContentTick = (
  tempo: readonly TempoPoint[],
  timebase: number,
  tick: number,
): number => {
  let seconds = 0
  let lastTick = 0
  let usPerBeat = 500_000
  for (const point of tempo) {
    if (point.tick >= tick) break
    seconds += ((point.tick - lastTick) / timebase) * (usPerBeat / 1_000_000)
    lastTick = point.tick
    usPerBeat = point.us
  }
  return (
    seconds +
    ((tick - lastTick) / timebase) * (usPerBeat / 1_000_000)
  )
}

/**
 * Convert audio seconds into an unrounded content-time tick. This mirrors the
 * existing Player tempo math but keeps the fractional tick for rational grid
 * projection; callers that edit MIDI must round once, explicitly.
 */
export const contentTickAtSeconds = (
  tempo: readonly TempoPoint[],
  timebase: number,
  seconds: number,
): number => {
  let accumulated = 0
  let lastTick = 0
  let usPerBeat = 500_000
  for (const point of tempo) {
    const segmentSeconds =
      ((point.tick - lastTick) / timebase) * (usPerBeat / 1_000_000)
    if (accumulated + segmentSeconds >= seconds) break
    accumulated += segmentSeconds
    lastTick = point.tick
    usPerBeat = point.us
  }
  return (
    lastTick +
    ((seconds - accumulated) / (usPerBeat / 1_000_000)) * timebase
  )
}

export const defaultBeatUnitForMeter = (
  numerator: number,
  denominator: number,
): Rational => {
  if (
    denominator === 8 &&
    numerator > 3 &&
    numerator % 3 === 0
  ) {
    // Conventional compound meters: 6/8, 9/8 and 12/8 are counted in dotted
    // quarters. 3/8 remains simple triple.
    return makeRational(3, 8)
  }
  return makeRational(1, denominator)
}

export const getMeterAtMeasure = (
  timing: ProjectTiming,
  measure: number,
): MeterSection => {
  let current = timing.meters[0]
  for (const section of timing.meters) {
    if (section.startMeasure > measure) break
    current = section
  }
  if (current === undefined) {
    return {
      startMeasure: 0,
      numerator: DEFAULT_TIME_SIGNATURE.numerator,
      denominator: DEFAULT_TIME_SIGNATURE.denominator,
      beatUnit: defaultBeatUnitForMeter(
        DEFAULT_TIME_SIGNATURE.numerator,
        DEFAULT_TIME_SIGNATURE.denominator,
      ),
    }
  }
  return current
}

export const measureLengthQuarters = (meter: MeterSection): Rational =>
  makeRational(meter.numerator * 4, meter.denominator)

export const beatUnitWholeNotes = (meter: MeterSection): Rational =>
  meter.beatUnit ??
  defaultBeatUnitForMeter(meter.numerator, meter.denominator)

export const beatLengthQuarters = (meter: MeterSection): Rational =>
  rationalMul(beatUnitWholeNotes(meter), makeRational(4, 1))

/** Beat lines strictly inside the measure (the measure line itself is separate). */
export const getBeatOffsets = (meter: MeterSection): Rational[] => {
  const measureLength = measureLengthQuarters(meter)
  const beatLength = beatLengthQuarters(meter)
  if (rationalCompare(beatLength, makeRational(0, 1)) <= 0) return []
  const offsets: Rational[] = []
  for (let beat = 1; beat <= MAX_BEATS_PER_MEASURE; beat += 1) {
    const offset = rationalMul(beatLength, makeRational(beat, 1))
    if (rationalCompare(offset, measureLength) >= 0) break
    offsets.push(offset)
  }
  return offsets
}

const getAnchorMeasureSpan = (timing: ProjectTiming): number => {
  const anchors = timing.anchors
  if (anchors.length < 2) {
    throw new RangeError("a project timing needs at least two measure anchors")
  }
  const last = anchors[anchors.length - 1]
  const previous = anchors[anchors.length - 2]
  const span = last.startSec - previous.startSec
  if (!(span > 0)) {
    throw new RangeError("measure anchor duration must be positive")
  }
  return span
}

/** Audio-time start of any measure, including measures beyond stored anchors. */
export const getMeasureStartSeconds = (
  timing: ProjectTiming,
  measure: number,
): number => {
  if (!Number.isSafeInteger(measure) || measure < 0) {
    throw new RangeError("measure must be a non-negative integer")
  }
  const anchors = timing.anchors
  if (measure < anchors.length) {
    return anchors[measure].startSec
  }
  const lastIndex = anchors.length - 1
  const lastStart = anchors[lastIndex].startSec
  return lastStart + (measure - lastIndex) * getAnchorMeasureSpan(timing)
}

export const getMeasureDurationSeconds = (
  timing: ProjectTiming,
  measure: number,
): number =>
  getMeasureStartSeconds(timing, measure + 1) -
  getMeasureStartSeconds(timing, measure)

/**
 * Append explicit anchors when editing near the grid tail. Existing anchors
 * are never rewritten; new starts continue the previous measure spacing.
 */
export const ensureMeasureAnchors = (
  timing: ProjectTiming,
  throughMeasure: number,
): ProjectTiming => {
  if (!Number.isSafeInteger(throughMeasure) || throughMeasure < 0) {
    throw new RangeError("measure must be a non-negative integer")
  }
  if (throughMeasure >= MAX_ANCHORS) {
    throw new RangeError("too many measure anchors")
  }
  if (timing.anchors.length > throughMeasure) {
    return timing
  }
  const anchors = timing.anchors.slice()
  const span = getAnchorMeasureSpan(timing)
  while (anchors.length <= throughMeasure) {
    const measure = anchors.length
    const previous = anchors[measure - 1]
    anchors.push({
      measure,
      startSec: previous.startSec + span,
    })
  }
  return { ...timing, anchors }
}

/**
 * Move the start of measure N by replacing exactly one anchor. Measure N-1
 * and measure N change duration; every later boundary stays fixed. The
 * caller decides whether MIDI content follows the grid.
 */
export const setMeasureStartSeconds = (
  timing: ProjectTiming,
  measure: number,
  startSec: number,
): ProjectTiming => {
  if (!Number.isSafeInteger(measure) || measure < 0) {
    throw new RangeError("measure must be a non-negative integer")
  }
  if (!Number.isFinite(startSec)) {
    throw new RangeError("measure start must be finite")
  }
  const ensured = ensureMeasureAnchors(timing, measure + 1)
  const previous =
    measure > 0 ? getMeasureStartSeconds(ensured, measure - 1) : null
  const next = getMeasureStartSeconds(ensured, measure + 1)
  if (
    !(
      (measure === 0 ? startSec >= 0 : startSec > (previous as number)) &&
      startSec < next
    )
  ) {
    throw new RangeError("measure boundary would overlap an adjacent measure")
  }
  const current = getMeasureStartSeconds(ensured, measure)
  if (Math.abs(current - startSec) < 1e-12) {
    return ensured
  }
  return {
    ...ensured,
    anchors: ensured.anchors.map((anchor) =>
      anchor.measure === measure ? { ...anchor, startSec } : anchor,
    ),
  }
}

/**
 * Map an exact grid position to audio seconds. Interpolation inside a measure
 * uses one rational division and one final conversion to seconds, so a
 * tuplet line is not corrupted by accumulated floating-point additions.
 */
export const gridPositionToSeconds = (
  timing: ProjectTiming,
  position: GridPosition,
): number => {
  if (!Number.isSafeInteger(position.measure) || position.measure < 0) {
    throw new RangeError("measure must be a non-negative integer")
  }
  const meter = getMeterAtMeasure(timing, position.measure)
  const measureLength = measureLengthQuarters(meter)
  if (
    rationalCompare(position.offset, makeRational(0, 1)) < 0 ||
    rationalCompare(position.offset, measureLength) > 0
  ) {
    throw new RangeError("grid position is outside the measure")
  }
  const start = getMeasureStartSeconds(timing, position.measure)
  const duration = getMeasureDurationSeconds(timing, position.measure)
  const fraction = rationalDiv(position.offset, measureLength)
  return start + rationalToNumber(fraction) * duration
}

export const gridPositionToContentTick = (
  timing: ProjectTiming,
  position: GridPosition,
  tempo: readonly TempoPoint[],
): number =>
  contentTickAtSeconds(
    tempo,
    timing.timebase,
    gridPositionToSeconds(timing, position),
  )

/**
 * Audio seconds -> approximate grid position. A grid-to-audio conversion is
 * exact rational interpolation; the reverse has to approximate because an
 * anchor may be any real number of seconds. The approximation is rounded to a
 * bounded rational denominator, never to a MIDI tick.
 */
export const secondsToGridPosition = (
  timing: ProjectTiming,
  seconds: number,
): GridPosition => {
  if (!Number.isFinite(seconds)) {
    throw new RangeError("seconds must be finite")
  }
  if (seconds <= 0) {
    return { measure: 0, offset: makeRational(0, 1) }
  }
  let measure = 0
  if (seconds < timing.anchors[timing.anchors.length - 1].startSec) {
    let low = 0
    let high = timing.anchors.length - 1
    while (low <= high) {
      const middle = Math.floor((low + high) / 2)
      if (timing.anchors[middle].startSec <= seconds) {
        measure = middle
        low = middle + 1
      } else {
        high = middle - 1
      }
    }
  } else {
    const lastIndex = timing.anchors.length - 1
    const lastStart = timing.anchors[lastIndex].startSec
    measure =
      lastIndex +
      Math.floor((seconds - lastStart) / getAnchorMeasureSpan(timing))
  }

  const meter = getMeterAtMeasure(timing, measure)
  const measureLength = measureLengthQuarters(meter)
  const start = getMeasureStartSeconds(timing, measure)
  const duration = getMeasureDurationSeconds(timing, measure)
  const fraction = approximateRational(
    (seconds - start) / duration,
    GRID_POSITION_MAX_DENOMINATOR,
  )
  return {
    measure,
    offset: rationalMul(fraction, measureLength),
  }
}

export const contentTickToGridPosition = (
  timing: ProjectTiming,
  tick: number,
  tempo: readonly TempoPoint[],
): GridPosition =>
  secondsToGridPosition(
    timing,
    secondsAtContentTick(tempo, timing.timebase, tick),
  )

/**
 * Resolve the local subdivision lines for a measure. A region replaces the
 * default tree strictly inside its scope; its own endpoints remain visible.
 */
export const resolveLocalGridLines = (
  timing: ProjectTiming,
  measure: number,
): LocalGridLine[] => {
  const meter = getMeterAtMeasure(timing, measure)
  const measureLength = measureLengthQuarters(meter)
  const local = timing.local
  if (local === undefined) return []

  const regions = (local.regions ?? [])
    .filter((region) => region.measure === measure)
    .slice()
    .sort((first, second) =>
      rationalCompare(first.start, second.start),
    )

  const lines = new Map<string, LocalGridLine>()
  const keyOf = (offset: Rational) =>
    `${offset.numerator}/${offset.denominator}`
  const add = (
    offset: Rational,
    depth: number,
    source: LocalGridLineSource,
  ) => {
    if (rationalCompare(offset, makeRational(0, 1)) <= 0) return
    if (rationalCompare(offset, measureLength) >= 0) return
    const key = keyOf(offset)
    const existing = lines.get(key)
    if (
      existing === undefined ||
      source === "region" ||
      depth < existing.depth
    ) {
      lines.set(key, { offset, depth, source })
    }
  }

  if (local.defaultTree !== undefined) {
    for (const boundary of expandSubdivisionOffsets(
      local.defaultTree,
      makeRational(0, 1),
      measureLength,
    )) {
      add(boundary.offset, boundary.depth, "default")
    }
  }

  for (const region of regions) {
    // The region owns its interior; remove default lines that would otherwise
    // still be drawn through an explicit local structure.
    for (const [key, line] of lines) {
      if (line.source !== "default") continue
      if (
        rationalCompare(line.offset, region.start) > 0 &&
        rationalCompare(line.offset, region.end) < 0
      ) {
        lines.delete(key)
      }
    }
    add(region.start, 0, "region")
    add(region.end, 0, "region")
    for (const boundary of expandSubdivisionOffsets(
      region.tree,
      region.start,
      region.end,
    )) {
      add(boundary.offset, boundary.depth, "region")
    }
  }

  return [...lines.values()].sort((first, second) =>
    rationalCompare(first.offset, second.offset),
  )
}

const simpleEqualDensity = (tree: SubdivisionNode | undefined): number | null => {
  if (tree === undefined) return null
  if (tree.split.kind !== "equal") return null
  if ((tree.children ?? []).some((child) => child !== null)) return null
  return splitPartCount(tree.split)
}

const gridResolutionFromOffsets = (
  measureLength: Rational,
  offsets: Rational[],
): Rational => {
  const points = [makeRational(0, 1), measureLength, ...offsets].sort(
    rationalCompare,
  )
  let finest: Rational | null = null
  for (let index = 1; index < points.length; index += 1) {
    if (rationalCompare(points[index], points[index - 1]) <= 0) continue
    const gap = rationalSub(points[index], points[index - 1])
    if (finest === null || rationalCompare(gap, finest) < 0) {
      finest = gap
    }
  }
  return rationalDiv(finest ?? measureLength, measureLength)
}

/**
 * Effective visual-grid resolution of one measure as a fraction of that
 * measure. Beat lines are only the fallback when the measure has no local
 * grid: a 3/4 measure with a four-part local grid resolves to 1/4, not to the
 * smaller accidental interval produced by combining beats with local lines.
 */
export const getMeasureGridResolution = (
  timing: ProjectTiming,
  measure: number,
): Rational => {
  const meter = getMeterAtMeasure(timing, measure)
  const measureLength = measureLengthQuarters(meter)
  const hasLocalGrid =
    timing.local?.defaultTree !== undefined ||
    (timing.local?.regions ?? []).some((region) => region.measure === measure)
  if (hasLocalGrid) {
    return gridResolutionFromOffsets(
      measureLength,
      resolveLocalGridLines(timing, measure).map((line) => line.offset),
    )
  }
  return gridResolutionFromOffsets(measureLength, getBeatOffsets(meter))
}

export const isGridDenominator = (value: unknown): value is GridDenominator =>
  GRID_DENOMINATORS.includes(value as GridDenominator)

export const getMeasureGridDenominator = (
  timing: ProjectTiming,
  measure: number,
): GridDenominator =>
  timing.local?.denominators?.find((entry) => entry.measure === measure)
    ?.denominator ??
  timing.local?.defaultDenominator ??
  DEFAULT_GRID_DENOMINATOR

export const getMeasureGridInfo = (
  timing: ProjectTiming,
  measure: number,
): MeasureGridInfo => {
  const meter = getMeterAtMeasure(timing, measure)
  const measureLength = measureLengthQuarters(meter)
  const regions = (timing.local?.regions ?? []).filter(
    (region) => region.measure === measure,
  )
  const fullRegions = regions.filter(
    (region) =>
      rationalCompare(region.start, makeRational(0, 1)) === 0 &&
      rationalCompare(region.end, measureLength) === 0,
  )
  let overridden = false
  let editable = true
  let density: number | null = null
  if (regions.length === 0) {
    density = simpleEqualDensity(timing.local?.defaultTree)
  } else if (regions.length === 1 && fullRegions.length === 1) {
    overridden = true
    density = simpleEqualDensity(regions[0].tree)
    editable = density !== null
  } else {
    overridden = true
    editable = false
  }
  return {
    overridden,
    editable,
    density,
    denominator: getMeasureGridDenominator(timing, measure),
    resolution: getMeasureGridResolution(timing, measure),
  }
}

export const getProjectGridDefaults = (
  timing: ProjectTiming,
): ProjectGridDefaults => ({
  density: simpleEqualDensity(timing.local?.defaultTree),
  denominator:
    timing.local?.defaultDenominator ?? DEFAULT_GRID_DENOMINATOR,
})

export const getSegmentSnapStep = (
  timing: ProjectTiming,
  measure: number,
): SegmentSnapInfo => {
  const override = timing.snap?.overrides?.find(
    (entry) => entry.measure === measure,
  )
  if (override !== undefined) {
    if ("followGrid" in override) {
      return { step: getMeasureGridResolution(timing, measure), source: "grid" }
    }
    return { step: override.step, source: "manual" }
  }
  if (timing.snap?.defaultStep !== undefined) {
    return { step: timing.snap.defaultStep, source: "default" }
  }
  return { step: getMeasureGridResolution(timing, measure), source: "grid" }
}

export const getProjectDefaultSnapStep = (
  timing: ProjectTiming,
): Rational | null => timing.snap?.defaultStep ?? null

export const setSegmentSnapStep = (
  timing: ProjectTiming,
  measure: number,
  step: Rational | "grid" | null,
): ProjectTiming => {
  if (!Number.isSafeInteger(measure) || measure < 0) {
    throw new RangeError("measure must be a non-negative integer")
  }
  let candidate: SegmentSnapOverride | null = null
  if (step === "grid") {
    candidate = { measure, followGrid: true }
  } else if (step !== null) {
    const normalized = makeRational(step.numerator, step.denominator)
    if (
      rationalCompare(normalized, makeRational(0, 1)) <= 0 ||
      rationalCompare(normalized, makeRational(1, 1)) > 0
    ) {
      throw new RangeError("snap step must be within (0, 1] of the measure")
    }
    candidate = { measure, step: normalized }
  }
  const existing = timing.snap?.overrides ?? []
  const overrides = existing
    .filter((entry) => entry.measure !== measure)
    .concat(candidate === null ? [] : [candidate])
    .sort((first, second) => first.measure - second.measure)
  const unchanged =
    existing.length === overrides.length &&
    overrides.every((entry, index) => {
      const previous = existing[index]
      if (previous === undefined || previous.measure !== entry.measure) {
        return false
      }
      if ("followGrid" in previous) return "followGrid" in entry
      if ("followGrid" in entry) return false
      return rationalCompare(previous.step, entry.step) === 0
    })
  if (unchanged) return timing

  const next: ProjectTiming = { ...timing }
  const nextSnap: SnapSettings = { ...(timing.snap ?? {}) }
  if (overrides.length > 0) nextSnap.overrides = overrides
  else delete nextSnap.overrides
  if (Object.keys(nextSnap).length > 0) next.snap = nextSnap
  else delete next.snap
  return next
}

export const setProjectDefaultSnapStep = (
  timing: ProjectTiming,
  step: Rational | null,
): ProjectTiming => {
  let normalized: Rational | null = null
  if (step !== null) {
    normalized = makeRational(step.numerator, step.denominator)
    if (
      rationalCompare(normalized, makeRational(0, 1)) <= 0 ||
      rationalCompare(normalized, makeRational(1, 1)) > 0
    ) {
      throw new RangeError("snap step must be within (0, 1] of the measure")
    }
  }
  const existing = timing.snap?.defaultStep ?? null
  if (
    (existing === null && normalized === null) ||
    (existing !== null &&
      normalized !== null &&
      rationalCompare(existing, normalized) === 0)
  ) {
    return timing
  }
  const next: ProjectTiming = { ...timing }
  const nextSnap: SnapSettings = { ...(timing.snap ?? {}) }
  if (normalized === null) delete nextSnap.defaultStep
  else nextSnap.defaultStep = normalized
  if (Object.keys(nextSnap).length > 0) next.snap = nextSnap
  else delete next.snap
  return next
}

/**
 * Change one measure's simple visual-grid density. The project-level default
 * and manual snap overrides survive. Advanced/nested trees are never
 * overwritten through this compact control; `getMeasureGridInfo` reports them
 * as non-editable instead.
 */
export const setMeasureGridDensity = (
  timing: ProjectTiming,
  measure: number,
  density: number | null,
): ProjectTiming => {
  if (!Number.isSafeInteger(measure) || measure < 0) {
    throw new RangeError("measure must be a non-negative integer")
  }
  if (
    density !== null &&
    (!Number.isSafeInteger(density) || density < 1 || density > MAX_LOCAL_DENSITY)
  ) {
    throw new RangeError(`density must be 1–${MAX_LOCAL_DENSITY}`)
  }
  const info = getMeasureGridInfo(timing, measure)
  if (!info.editable) return timing
  const meter = getMeterAtMeasure(timing, measure)
  const measureLength = measureLengthQuarters(meter)
  const regions = (timing.local?.regions ?? []).filter(
    (region) =>
      region.measure !== measure ||
      rationalCompare(region.start, makeRational(0, 1)) !== 0 ||
      rationalCompare(region.end, measureLength) !== 0,
  )
  if (density !== null) {
    const id = `measure-grid-${measure}`
    regions.push({
      id,
      measure,
      start: makeRational(0, 1),
      end: measureLength,
      tree: createEqualSubdivision(id, density),
    })
  }
  regions.sort(
    (first, second) =>
      first.measure - second.measure ||
      rationalCompare(first.start, second.start),
  )
  return {
    ...timing,
    local: {
      ...(timing.local ?? {}),
      regions,
    },
  }
}

export const setMeasureGridDenominator = (
  timing: ProjectTiming,
  measure: number,
  denominator: GridDenominator,
): ProjectTiming => {
  if (!Number.isSafeInteger(measure) || measure < 0) {
    throw new RangeError("measure must be a non-negative integer")
  }
  if (!isGridDenominator(denominator)) {
    throw new RangeError("grid denominator must be one of 1, 2, 4, 8, 16")
  }
  const defaultDenominator =
    timing.local?.defaultDenominator ?? DEFAULT_GRID_DENOMINATOR
  const existing = timing.local?.denominators ?? []
  const previous = existing.find((entry) => entry.measure === measure)
  if (
    (previous?.denominator ?? defaultDenominator) === denominator
  ) {
    return timing
  }
  const nextEntries = existing
    .filter((entry) => entry.measure !== measure)
    .concat(
      denominator === defaultDenominator ? [] : [{ measure, denominator }],
    )
    .sort((first, second) => first.measure - second.measure)
  return {
    ...timing,
    local: {
      ...(timing.local ?? {}),
      denominators: nextEntries,
    },
  }
}

/**
 * Set one measure's grid fraction. The numerator is the equal division
 * density used by the grid; the denominator is score/export metadata only
 * and never changes the rendered grid resolution or snap.
 */
export const setMeasureGridFraction = (
  timing: ProjectTiming,
  measure: number,
  numerator: number,
  denominator: GridDenominator,
): ProjectTiming => {
  if (!Number.isSafeInteger(measure) || measure < 0) {
    throw new RangeError("measure must be a non-negative integer")
  }
  if (
    !Number.isSafeInteger(numerator) ||
    numerator < 1 ||
    numerator > MAX_GRID_NUMERATOR
  ) {
    throw new RangeError(
      `grid numerator must be 1–${MAX_GRID_NUMERATOR}`,
    )
  }
  if (!isGridDenominator(denominator)) {
    throw new RangeError("grid denominator must be one of 1, 2, 4, 8, 16")
  }
  const info = getMeasureGridInfo(timing, measure)
  if (!info.editable) return timing
  const withNumerator = setMeasureGridDensity(timing, measure, numerator)
  return setMeasureGridDenominator(withNumerator, measure, denominator)
}

export const setProjectDefaultGridDensity = (
  timing: ProjectTiming,
  density: number,
): ProjectTiming => {
  if (
    !Number.isSafeInteger(density) ||
    density < 1 ||
    density > MAX_GRID_NUMERATOR
  ) {
    throw new RangeError(`grid density must be 1–${MAX_GRID_NUMERATOR}`)
  }
  if (simpleEqualDensity(timing.local?.defaultTree) === density) {
    return timing
  }
  return {
    ...timing,
    local: {
      ...(timing.local ?? {}),
      defaultTree: createEqualSubdivision(
        "project-default-grid",
        density,
      ),
    },
  }
}

export const setProjectDefaultGridDenominator = (
  timing: ProjectTiming,
  denominator: GridDenominator,
): ProjectTiming => {
  if (!isGridDenominator(denominator)) {
    throw new RangeError("grid denominator must be one of 1, 2, 4, 8, 16")
  }
  const existing =
    timing.local?.defaultDenominator ?? DEFAULT_GRID_DENOMINATOR
  if (existing === denominator) return timing
  return {
    ...timing,
    local: {
      ...(timing.local ?? {}),
      defaultDenominator: denominator,
    },
  }
}

export const setProjectDefaultGridFraction = (
  timing: ProjectTiming,
  numerator: number,
  denominator: GridDenominator,
): ProjectTiming => {
  if (
    !Number.isSafeInteger(numerator) ||
    numerator < 1 ||
    numerator > MAX_GRID_NUMERATOR
  ) {
    throw new RangeError(`grid numerator must be 1–${MAX_GRID_NUMERATOR}`)
  }
  if (!isGridDenominator(denominator)) {
    throw new RangeError("grid denominator must be one of 1, 2, 4, 8, 16")
  }
  const withDensity = setProjectDefaultGridDensity(timing, numerator)
  return setProjectDefaultGridDenominator(withDensity, denominator)
}

/**
 * Remove per-measure settings that no longer differ from the project
 * defaults. This is used after applying project defaults so a project that
 * previously repeated the same override in every measure collapses back to
 * the default, while genuine exceptions remain.
 */
export const pruneRedundantTimingOverrides = (
  timing: ProjectTiming,
): ProjectTiming => {
  let changed = false
  let local =
    timing.local === undefined ? undefined : { ...timing.local }

  if (local !== undefined) {
    const gridDefaults = getProjectGridDefaults(timing)
    if (local.regions !== undefined && gridDefaults.density !== null) {
      const regions = local.regions.filter((region) => {
        if (simpleEqualDensity(region.tree) !== gridDefaults.density) {
          return true
        }
        const meter = getMeterAtMeasure(timing, region.measure)
        const length = measureLengthQuarters(meter)
        return !(
          rationalCompare(region.start, makeRational(0, 1)) === 0 &&
          rationalCompare(region.end, length) === 0
        )
      })
      if (regions.length !== local.regions.length) {
        changed = true
        if (regions.length > 0) local.regions = regions
        else delete local.regions
      }
    }
    if (local.denominators !== undefined) {
      const denominators = local.denominators.filter(
        (entry) => entry.denominator !== gridDefaults.denominator,
      )
      if (denominators.length !== local.denominators.length) {
        changed = true
        if (denominators.length > 0) local.denominators = denominators
        else delete local.denominators
      }
    }
    if (Object.keys(local).length === 0) local = undefined
  }

  let snap =
    timing.snap === undefined ? undefined : { ...timing.snap }
  if (
    snap?.overrides !== undefined &&
    snap.overrides.length > 0
  ) {
    const defaultStep = timing.snap?.defaultStep
    const overrides = snap.overrides.filter((entry) => {
      if (defaultStep === undefined) {
        return !("followGrid" in entry)
      }
      if ("followGrid" in entry) return true
      return rationalCompare(entry.step, defaultStep) !== 0
    })
    if (overrides.length !== snap.overrides.length) {
      changed = true
      if (overrides.length > 0) snap.overrides = overrides
      else delete snap.overrides
    }
  }
  if (snap !== undefined && Object.keys(snap).length === 0) snap = undefined

  if (!changed) return timing
  const next: ProjectTiming = { ...timing }
  if (local === undefined) delete next.local
  else next.local = local
  if (snap === undefined) delete next.snap
  else next.snap = snap
  return next
}

const shiftMeasureIndexAfterInsert = (measure: number, target: number): number =>
  measure > target ? measure + 1 : measure

const duplicateTargetMeasureSettings = (
  timing: ProjectTiming,
  target: number,
): { local?: LocalGridSettings; snap?: SnapSettings } => {
  const sourceLocal = timing.local
  let local: LocalGridSettings | undefined = sourceLocal
  if (sourceLocal !== undefined) {
    const regions = sourceLocal.regions ?? []
    const shiftedRegions = regions.map((region) => ({
      ...region,
      measure: shiftMeasureIndexAfterInsert(region.measure, target),
    }))
    const usedIds = new Set(shiftedRegions.map((region) => region.id))
    const clones = regions
      .filter((region) => region.measure === target)
      .map((region) => {
        const baseId = `${region.id}-insert-${target + 1}`
        let id = baseId
        let suffix = 1
        while (usedIds.has(id)) {
          id = `${baseId}-${suffix}`
          suffix += 1
        }
        usedIds.add(id)
        return {
          ...region,
          id,
          measure: target + 1,
          start: { ...region.start },
          end: { ...region.end },
        }
      })
    local = {
      ...sourceLocal,
      ...(sourceLocal.regions !== undefined || clones.length > 0
        ? { regions: [...shiftedRegions, ...clones] }
        : {}),
    }
    if (sourceLocal.regions !== undefined) {
      local.regions = [...shiftedRegions, ...clones].sort(
        (first, second) =>
          first.measure - second.measure ||
          rationalCompare(first.start, second.start),
      )
    }

    const denominators = sourceLocal.denominators ?? []
    const shiftedDenominators = denominators.map((entry) => ({
      ...entry,
      measure: shiftMeasureIndexAfterInsert(entry.measure, target),
    }))
    const targetDenominator = denominators.find(
      (entry) => entry.measure === target,
    )
    if (targetDenominator !== undefined) {
      shiftedDenominators.push({
        measure: target + 1,
        denominator: targetDenominator.denominator,
      })
    }
    if (sourceLocal.denominators !== undefined) {
      local.denominators = shiftedDenominators.sort(
        (first, second) => first.measure - second.measure,
      )
    }
  }

  let snap = timing.snap
  if (timing.snap !== undefined) {
    const overrides = (timing.snap.overrides ?? []).map((entry) => ({
      ...entry,
      measure: shiftMeasureIndexAfterInsert(entry.measure, target),
    }))
    const targetOverride = timing.snap.overrides?.find(
      (entry) => entry.measure === target,
    )
    if (targetOverride !== undefined) {
      overrides.push(
        "followGrid" in targetOverride
          ? { measure: target + 1, followGrid: true }
          : { measure: target + 1, step: { ...targetOverride.step } },
      )
    }
    snap = {
      ...timing.snap,
      ...(timing.snap.overrides !== undefined
        ? {
            overrides: overrides.sort(
              (first, second) => first.measure - second.measure,
            ),
          }
        : {}),
    }
  }
  return {
    ...(local !== undefined ? { local } : {}),
    ...(snap !== undefined ? { snap } : {}),
  }
}

const shiftMeasures = (
  timing: ProjectTiming,
  target: number,
): MeterSection[] =>
  timing.meters.map((meter) => ({
    ...meter,
    startMeasure: shiftMeasureIndexAfterInsert(meter.startMeasure, target),
  }))

const buildInsertedTiming = (
  timing: ProjectTiming,
  target: number,
  includeTimeGap: boolean,
): { timing: ProjectTiming; gapStartSec: number; gapDurationSec: number } => {
  if (!Number.isSafeInteger(target) || target < 0) {
    throw new RangeError("measure must be a non-negative integer")
  }
  const ensured = ensureMeasureAnchors(timing, target + 1)
  const targetStart = ensured.anchors[target].startSec
  const targetEnd = ensured.anchors[target + 1].startSec
  const gapDurationSec = includeTimeGap ? targetEnd - targetStart : 0
  if (!(gapDurationSec >= 0)) {
    throw new RangeError("measure duration must be non-negative")
  }
  const insertedSec = includeTimeGap
    ? targetEnd
    : (targetStart + targetEnd) / 2
  const anchors: MeasureAnchor[] = []
  for (let index = 0; index < ensured.anchors.length; index += 1) {
    if (index <= target) {
      anchors.push({ ...ensured.anchors[index] })
    } else if (index === target + 1) {
      anchors.push({ measure: index, startSec: insertedSec })
      anchors.push({
        measure: index + 1,
        startSec: includeTimeGap
          ? ensured.anchors[index].startSec + gapDurationSec
          : ensured.anchors[index].startSec,
      })
    } else {
      anchors.push({
        measure: index + 1,
        startSec: includeTimeGap
          ? ensured.anchors[index].startSec + gapDurationSec
          : ensured.anchors[index].startSec,
      })
    }
  }
  const { local, snap } = duplicateTargetMeasureSettings(ensured, target)
  return {
    timing: {
      ...ensured,
      anchors,
      meters: shiftMeasures(ensured, target),
      ...(local !== undefined ? { local } : {}),
      ...(snap !== undefined ? { snap } : {}),
    },
    gapStartSec: targetEnd,
    gapDurationSec,
  }
}

/**
 * Insert a measure boundary exactly halfway through the target measure.
 * This preserves all existing anchor times; later measures only change index.
 */
export const insertMeasureGridOnly = (
  timing: ProjectTiming,
  targetMeasure: number,
): ProjectTiming =>
  buildInsertedTiming(timing, targetMeasure, false).timing

/**
 * Insert an empty measure after the target measure. The inserted measure has
 * the target's duration, meter and local-grid settings; all later anchors move
 * forward by that duration.
 */
export const insertMeasureWithTime = (
  timing: ProjectTiming,
  targetMeasure: number,
): { timing: ProjectTiming; gapStartSec: number; gapDurationSec: number } =>
  buildInsertedTiming(timing, targetMeasure, true)

/**
 * Remove the boundary at the start of `rightMeasure`, merging the measure on
 * its left with the one on its right. Later anchors keep their absolute time
 * and their measure index shifts down by one. The merged measure keeps the
 * left measure's meter/grid/snap settings; measure-specific grid/snap entries
 * attached to the removed right measure are dropped, while later entries shift
 * down with their measures. Meter sections that start at the removed boundary
 * stay there so the following (shifted) measures keep their meter.
 */
export const deleteMeasureBoundary = (
  timing: ProjectTiming,
  rightMeasure: number,
): ProjectTiming => {
  if (!Number.isSafeInteger(rightMeasure) || rightMeasure < 1) {
    throw new RangeError("measure boundary must start at measure >= 1")
  }
  const ensured = ensureMeasureAnchors(timing, rightMeasure + 1)
  const anchors: MeasureAnchor[] = []
  for (let index = 0; index < ensured.anchors.length; index += 1) {
    if (index === rightMeasure) continue
    anchors.push({
      measure: anchors.length,
      startSec: ensured.anchors[index].startSec,
    })
  }

  const meters: MeterSection[] = []
  for (let index = 0; index < ensured.meters.length; index += 1) {
    const meter = ensured.meters[index]
    if (meter.startMeasure < rightMeasure) {
      meters.push({ ...meter })
    } else if (meter.startMeasure === rightMeasure) {
      // This section's right measure is merged into the left measure. It is
      // still needed for the following measures only if it extends beyond
      // old measure rightMeasure + 1 (the first surviving right-side measure).
      const nextStart = ensured.meters[index + 1]?.startMeasure ?? Infinity
      if (nextStart > rightMeasure + 1) {
        meters.push({ ...meter })
      }
    } else {
      meters.push({ ...meter, startMeasure: meter.startMeasure - 1 })
    }
  }

  const shiftMeasureSetting = <T extends { measure: number }>(
    entries: readonly T[],
  ): T[] => {
    const out: T[] = []
    for (const entry of entries) {
      if (entry.measure === rightMeasure) continue
      out.push({
        ...entry,
        measure:
          entry.measure > rightMeasure ? entry.measure - 1 : entry.measure,
      })
    }
    return out
  }

  let local = ensured.local
  if (local !== undefined) {
    local = {
      ...local,
      ...(local.regions !== undefined
        ? { regions: shiftMeasureSetting(local.regions) }
        : {}),
      ...(local.denominators !== undefined
        ? { denominators: shiftMeasureSetting(local.denominators) }
        : {}),
    }
  }
  let snap = ensured.snap
  if (snap !== undefined) {
    snap = {
      ...snap,
      ...(snap.overrides !== undefined
        ? { overrides: shiftMeasureSetting(snap.overrides) }
        : {}),
    }
  }

  return {
    ...ensured,
    anchors,
    meters,
    ...(local !== undefined ? { local } : {}),
    ...(snap !== undefined ? { snap } : {}),
  }
}

const readRational = (value: unknown): Rational | null => {
  if (!isRational(value)) return null
  return makeRational(value.numerator, value.denominator)
}

const validMeterNumber = (value: unknown): value is number =>
  positiveSafeInteger(value) && (value as number) <= 256

export const parseProjectTiming = (raw: unknown): ProjectTiming | null => {
  if (typeof raw !== "object" || raw === null) return null
  const candidate = raw as {
    version?: unknown
    timebase?: unknown
    meters?: unknown
    anchors?: unknown
    local?: unknown
    snap?: unknown
  }
  if (candidate.version !== PROJECT_TIMING_VERSION) return null
  const timebase = candidate.timebase
  if (!positiveSafeInteger(timebase)) return null

  if (!Array.isArray(candidate.meters) || candidate.meters.length === 0) {
    return null
  }
  const meters: MeterSection[] = []
  for (const rawMeter of candidate.meters) {
    if (typeof rawMeter !== "object" || rawMeter === null) return null
    const meter = rawMeter as {
      startMeasure?: unknown
      numerator?: unknown
      denominator?: unknown
      beatUnit?: unknown
    }
    const startMeasure = meter.startMeasure
    const numerator = meter.numerator
    const denominator = meter.denominator
    if (
      !Number.isSafeInteger(startMeasure) ||
      (startMeasure as number) < 0 ||
      !validMeterNumber(numerator) ||
      !validMeterNumber(denominator)
    ) {
      return null
    }
    let beatUnit: Rational | undefined
    if (meter.beatUnit !== undefined) {
      const parsed = readRational(meter.beatUnit)
      if (parsed === null || rationalCompare(parsed, makeRational(0, 1)) <= 0) {
        return null
      }
      beatUnit = parsed
    }
    const section: MeterSection = {
      startMeasure: startMeasure as number,
      numerator,
      denominator,
    }
    if (beatUnit !== undefined) section.beatUnit = beatUnit
    meters.push(section)
  }
  meters.sort((first, second) => first.startMeasure - second.startMeasure)
  if (meters[0].startMeasure !== 0) return null
  for (let index = 1; index < meters.length; index += 1) {
    if (meters[index].startMeasure === meters[index - 1].startMeasure) {
      return null
    }
  }

  if (
    !Array.isArray(candidate.anchors) ||
    candidate.anchors.length < 2 ||
    candidate.anchors.length > MAX_ANCHORS
  ) {
    return null
  }
  const anchors: MeasureAnchor[] = []
  for (let index = 0; index < candidate.anchors.length; index += 1) {
    const rawAnchor = candidate.anchors[index]
    if (typeof rawAnchor !== "object" || rawAnchor === null) return null
    const anchor = rawAnchor as {
      measure?: unknown
      startSec?: unknown
    }
    const startSec = anchor.startSec
    if (
      anchor.measure !== index ||
      typeof startSec !== "number" ||
      !Number.isFinite(startSec) ||
      startSec < 0
    ) {
      return null
    }
    const previousStartSec =
      index > 0 ? anchors[index - 1].startSec : null
    if (
      index > 0 &&
      previousStartSec !== null &&
      startSec <= previousStartSec
    ) {
      return null
    }
    anchors.push({ measure: index, startSec })
  }

  let local: LocalGridSettings | undefined
  if (candidate.local !== undefined) {
    if (typeof candidate.local !== "object" || candidate.local === null) {
      return null
    }
    const rawLocal = candidate.local as {
      defaultTree?: unknown
      regions?: unknown
      defaultDenominator?: unknown
      denominators?: unknown
    }
    local = {}
    if (rawLocal.defaultTree !== undefined) {
      const tree = parseSubdivisionNode(rawLocal.defaultTree)
      if (tree === null) return null
      local.defaultTree = tree
    }
    if (rawLocal.regions !== undefined) {
      if (!Array.isArray(rawLocal.regions)) return null
      const regions: LocalGridRegion[] = []
      for (const rawRegion of rawLocal.regions) {
        if (typeof rawRegion !== "object" || rawRegion === null) return null
        const region = rawRegion as {
          id?: unknown
          measure?: unknown
          start?: unknown
          end?: unknown
          tree?: unknown
        }
        const regionId = region.id
        const regionMeasure = region.measure
        if (
          typeof regionId !== "string" ||
          regionId.length === 0 ||
          !Number.isSafeInteger(regionMeasure) ||
          (regionMeasure as number) < 0
        ) {
          return null
        }
        const start = readRational(region.start)
        const end = readRational(region.end)
        if (
          start === null ||
          end === null ||
          rationalCompare(start, makeRational(0, 1)) < 0 ||
          rationalCompare(start, end) >= 0
        ) {
          return null
        }
        const tree = parseSubdivisionNode(region.tree)
        if (tree === null) return null
        regions.push({
          id: regionId,
          measure: regionMeasure as number,
          start,
          end,
          tree,
        })
      }
      regions.sort(
        (first, second) =>
          first.measure - second.measure ||
          rationalCompare(first.start, second.start),
      )
      let previousMeasure = -1
      let previousEnd: Rational | null = null
      for (const region of regions) {
        if (region.measure !== previousMeasure) {
          previousMeasure = region.measure
          previousEnd = null
        }
        if (
          previousEnd !== null &&
          rationalCompare(previousEnd, region.start) > 0
        ) {
          return null
        }
        previousEnd = region.end
      }
      local.regions = regions
    }
    if (rawLocal.defaultDenominator !== undefined) {
      if (!isGridDenominator(rawLocal.defaultDenominator)) return null
      local.defaultDenominator = rawLocal.defaultDenominator
    }
    if (rawLocal.denominators !== undefined) {
      if (!Array.isArray(rawLocal.denominators)) return null
      const denominators: MeasureGridDenominator[] = []
      const seen = new Set<number>()
      for (const rawEntry of rawLocal.denominators) {
        if (typeof rawEntry !== "object" || rawEntry === null) return null
        const entry = rawEntry as { measure?: unknown; denominator?: unknown }
        if (
          !Number.isSafeInteger(entry.measure) ||
          (entry.measure as number) < 0 ||
          !isGridDenominator(entry.denominator) ||
          seen.has(entry.measure as number)
        ) {
          return null
        }
        seen.add(entry.measure as number)
        denominators.push({
          measure: entry.measure as number,
          denominator: entry.denominator,
        })
      }
      denominators.sort((first, second) => first.measure - second.measure)
      local.denominators = denominators
    }
  }

  let defaultStep: Rational | undefined
  let overrides: SegmentSnapOverride[] | undefined
  if (candidate.snap !== undefined) {
    if (typeof candidate.snap !== "object" || candidate.snap === null) {
      return null
    }
    const rawSnap = candidate.snap as {
      defaultStep?: unknown
      overrides?: unknown
    }
    if (rawSnap.defaultStep !== undefined) {
      const step = readRational(rawSnap.defaultStep)
      if (
        step === null ||
        rationalCompare(step, makeRational(0, 1)) <= 0 ||
        rationalCompare(step, makeRational(1, 1)) > 0
      ) {
        return null
      }
      defaultStep = step
    }
    if (rawSnap.overrides !== undefined) {
      if (!Array.isArray(rawSnap.overrides)) return null
      const parsedOverrides: SegmentSnapOverride[] = []
      for (const rawOverride of rawSnap.overrides) {
        if (typeof rawOverride !== "object" || rawOverride === null) {
          return null
        }
        const override = rawOverride as {
          measure?: unknown
          step?: unknown
          followGrid?: unknown
        }
        const measure = override.measure
        if (!Number.isSafeInteger(measure) || (measure as number) < 0) {
          return null
        }
        const hasStep = override.step !== undefined
        const hasFollowGrid = override.followGrid !== undefined
        if (hasStep === hasFollowGrid) return null
        if (hasFollowGrid) {
          if (override.followGrid !== true) return null
          parsedOverrides.push({
            measure: measure as number,
            followGrid: true,
          })
        } else {
          const step = readRational(override.step)
          if (
            step === null ||
            rationalCompare(step, makeRational(0, 1)) <= 0 ||
            rationalCompare(step, makeRational(1, 1)) > 0
          ) {
            return null
          }
          parsedOverrides.push({
            measure: measure as number,
            step,
          })
        }
      }
      parsedOverrides.sort((first, second) => first.measure - second.measure)
      for (let index = 1; index < parsedOverrides.length; index += 1) {
        if (
          parsedOverrides[index].measure ===
          parsedOverrides[index - 1].measure
        ) {
          return null
        }
      }
      overrides = parsedOverrides
    }
  }

  const timing: ProjectTiming = {
    version: PROJECT_TIMING_VERSION,
    timebase,
    meters,
    anchors,
  }
  if (local !== undefined) timing.local = local
  if (
    defaultStep !== undefined ||
    (overrides !== undefined && overrides.length > 0)
  ) {
    timing.snap = {
      ...(defaultStep !== undefined ? { defaultStep } : {}),
      ...(overrides !== undefined && overrides.length > 0 ? { overrides } : {}),
    }
  }

  // A region may not describe a scope outside its measure's global meter.
  for (const region of timing.local?.regions ?? []) {
    const length = measureLengthQuarters(getMeterAtMeasure(timing, region.measure))
    if (rationalCompare(region.end, length) > 0) return null
  }
  return timing
}

export type LegacyTimingInput = {
  timebase: number
  tempo: readonly TempoPoint[]
  timeSignatures: readonly {
    tick: number
    numerator: number
    denominator: number
  }[]
  /** Highest content tick that must be covered by generated anchors. */
  contentEndTick: number
  /** Legacy single global grid value, retained as the initial local default. */
  gridDiv?: number
  /** Extra measures generated beyond the last measure containing content. */
  extraMeasures?: number
  minimumAnchors?: number
}

/**
 * Create the initial independent timing model from the existing MIDI meter and
 * tempo. This is a one-way bootstrap: after creation, grid anchors no longer
 * depend on note events or tempo edits.
 */
export const createTimingFromLegacy = (
  input: LegacyTimingInput,
): ProjectTiming => {
  if (!positiveSafeInteger(input.timebase)) {
    throw new RangeError("timebase must be a positive integer")
  }
  if (!Number.isFinite(input.contentEndTick) || input.contentEndTick < 0) {
    throw new RangeError("contentEndTick must be non-negative")
  }

  const events = input.timeSignatures
    .filter(
      (event) =>
        Number.isFinite(event.tick) &&
        event.tick >= 0 &&
        positiveSafeInteger(event.numerator) &&
        positiveSafeInteger(event.denominator),
    )
    .slice()
    .sort((first, second) => first.tick - second.tick)

  type EffectiveMeter = {
    numerator: number
    denominator: number
    beatUnit: Rational
  }
  const meterFor = (numerator: number, denominator: number): EffectiveMeter => ({
    numerator,
    denominator,
    beatUnit: defaultBeatUnitForMeter(numerator, denominator),
  })
  const defaultMeter = meterFor(
    DEFAULT_TIME_SIGNATURE.numerator,
    DEFAULT_TIME_SIGNATURE.denominator,
  )

  const anchors: MeasureAnchor[] = []
  const meters: MeterSection[] = []
  let currentMeter = defaultMeter
  let previousRecordedMeter: EffectiveMeter | null = null
  let eventIndex = 0
  let startTick = 0
  let measure = 0
  let requiredAnchors: number | null = null
  const extraMeasures = Math.max(1, Math.floor(input.extraMeasures ?? 8))
  const minimumAnchors = Math.max(2, Math.floor(input.minimumAnchors ?? 2))

  while (true) {
    while (
      eventIndex < events.length &&
      events[eventIndex].tick <= startTick
    ) {
      currentMeter = meterFor(
        events[eventIndex].numerator,
        events[eventIndex].denominator,
      )
      eventIndex += 1
    }

    if (
      previousRecordedMeter === null ||
      previousRecordedMeter.numerator !== currentMeter.numerator ||
      previousRecordedMeter.denominator !== currentMeter.denominator ||
      rationalCompare(
        previousRecordedMeter.beatUnit,
        currentMeter.beatUnit,
      ) !== 0
    ) {
      meters.push({
        startMeasure: measure,
        numerator: currentMeter.numerator,
        denominator: currentMeter.denominator,
        beatUnit: currentMeter.beatUnit,
      })
      previousRecordedMeter = currentMeter
    }

    anchors.push({
      measure,
      startSec: secondsAtContentTick(
        input.tempo,
        input.timebase,
        startTick,
      ),
    })

    const ticksPerBeat = (input.timebase * 4) / currentMeter.denominator
    const ticksPerMeasure = ticksPerBeat * currentMeter.numerator
    if (!(ticksPerMeasure > 0)) {
      throw new RangeError("meter produces an invalid measure length")
    }
    const nextTick = startTick + ticksPerMeasure

    if (requiredAnchors === null && nextTick > input.contentEndTick) {
      // The current measure contains the content end; one further anchor
      // closes it before the extra horizon is appended.
      requiredAnchors = anchors.length + 1
    }
    if (requiredAnchors !== null) {
      const target = Math.max(
        minimumAnchors,
        requiredAnchors + extraMeasures,
      )
      if (anchors.length >= target) break
    }
    if (anchors.length >= MAX_GENERATE_MEASURES) {
      throw new RangeError("project is too long to generate a timing grid")
    }

    startTick = nextTick
    measure += 1
  }

  const gridDiv = Math.floor(input.gridDiv ?? 4)
  const local: LocalGridSettings = {
    regions: [],
    defaultDenominator: DEFAULT_GRID_DENOMINATOR,
  }
  if (gridDiv >= 2) {
    local.defaultTree = createEqualSubdivision(
      "legacy-local-grid",
      Math.min(MAX_GRID_NUMERATOR, Math.max(1, gridDiv)),
    )
  }

  return {
    version: PROJECT_TIMING_VERSION,
    timebase: input.timebase,
    meters,
    anchors,
    local,
  }
}
