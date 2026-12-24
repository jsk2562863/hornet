import {
  getMeasureDurationSeconds,
  getMeterAtMeasure,
  type MeterSection,
  type ProjectTiming,
} from "./projectTiming"
import {
  makeRational,
  type Rational,
  rationalDiv,
  rationalToNumber,
} from "./rational"

export type TempoBeatUnitKind =
  | "quarter"
  | "half"
  | "dotted-quarter"
  | "dotted-half"

const DOTTED_QUARTER = makeRational(3, 8)
const DOTTED_HALF = makeRational(3, 4)

export const tempoBeatUnitKindForMeter = (
  meter: Pick<MeterSection, "numerator" | "denominator">,
): TempoBeatUnitKind => {
  const meterKey = `${meter.numerator}/${meter.denominator}`
  if (meterKey === "2/4" || meterKey === "3/4" || meterKey === "4/4") {
    return "quarter"
  }
  if (meterKey === "2/2" || meterKey === "3/2") {
    return "half"
  }
  if (meterKey === "6/8" || meterKey === "9/8" || meterKey === "12/8") {
    return "dotted-quarter"
  }
  if (meterKey === "6/4" || meterKey === "9/4" || meterKey === "12/4") {
    return "dotted-half"
  }
  return "quarter"
}

export const tempoBeatUnitWholeNotes = (kind: TempoBeatUnitKind): Rational => {
  switch (kind) {
    case "half":
      return makeRational(1, 2)
    case "dotted-quarter":
      return DOTTED_QUARTER
    case "dotted-half":
      return DOTTED_HALF
    default:
      return makeRational(1, 4)
  }
}

export type MeasureTempoDisplay = {
  beatUnit: TempoBeatUnitKind
  beatUnitWhole: Rational
  beatsPerMeasure: number
  bpm: number | null
}

/**
 * Derive the local BPM of one measure from its actual performance duration
 * and its meter's tempo beat unit. This is intentionally independent of the
 * standard Song tempo map.
 */
export const getMeasureTempoDisplay = (
  timing: ProjectTiming,
  measure: number,
): MeasureTempoDisplay => {
  const meter = getMeterAtMeasure(timing, measure)
  const beatUnit = tempoBeatUnitKindForMeter(meter)
  const beatUnitWhole = tempoBeatUnitWholeNotes(beatUnit)
  const measureWhole = makeRational(meter.numerator, meter.denominator)
  const beatsPerMeasure = rationalToNumber(
    rationalDiv(measureWhole, beatUnitWhole),
  )
  const durationSec = getMeasureDurationSeconds(timing, measure)
  return {
    beatUnit,
    beatUnitWhole,
    beatsPerMeasure,
    bpm:
      Number.isFinite(durationSec) && durationSec > 0
        ? (beatsPerMeasure * 60) / durationSec
        : null,
  }
}
