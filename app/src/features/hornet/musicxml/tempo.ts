import {
  getMeasureDurationSeconds,
  getMeterAtMeasure,
  makeRational,
  measureLengthQuarters,
  rationalToNumber,
  type ProjectTiming,
  type TempoPoint,
} from "../timing"
import type { ScoreTempoMarking } from "./types"

export type TempoInterpretationContext = {
  timing: ProjectTiming
  tempo: readonly TempoPoint[]
  /** Measures that contain at least one note segment. */
  measuresWithContent: readonly number[]
}

/**
 * Replaceable tempo interpretation boundary. The first version only emits one
 * global marking; future modules can add stable tempo changes, accelerando/
 * ritardando, or fermata detection without touching rhythm generation.
 */
export type TempoInterpreter = (
  context: TempoInterpretationContext,
) => ScoreTempoMarking[]

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((first, second) => first - second)
  if (sorted.length === 0) return 0
  const middle = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[middle]
  return (sorted[middle - 1] + sorted[middle]) / 2
}

const roundTempo = (value: number) => Math.round(value * 100) / 100

/**
 * Default first-version interpretation: one quarter-note tempo for the whole
 * score, taken as the median of the quarter-note BPM derived from each
 * note-bearing measure's native timing duration. Measure-level tempo values
 * are never emitted as individual tempo changes.
 */
export const medianTempoInterpreter: TempoInterpreter = ({
  timing,
  tempo,
  measuresWithContent,
}) => {
  const bpms: number[] = []
  for (const measure of measuresWithContent) {
    const meter = getMeterAtMeasure(timing, measure)
    const durationSec = getMeasureDurationSeconds(timing, measure)
    const quarters = rationalToNumber(measureLengthQuarters(meter))
    if (!(durationSec > 0) || !(quarters > 0)) continue
    const bpm = (quarters * 60) / durationSec
    if (Number.isFinite(bpm) && bpm > 0) bpms.push(bpm)
  }

  let bpm = median(bpms)
  if (!(bpm > 0)) {
    const firstTempo = tempo.find(
      (point) => Number.isFinite(point.us) && point.us > 0,
    )
    bpm = firstTempo ? 60_000_000 / firstTempo.us : 120
  }
  const rounded = roundTempo(bpm)
  return [
    {
      measure: 0,
      offset: makeRational(0, 1),
      beatUnit: "quarter",
      perMinute: rounded > 0 ? rounded : 120,
    },
  ]
}
