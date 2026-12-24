import {
  makeRational,
  rationalAdd,
  rationalCompare,
  rationalDiv,
  rationalEqual,
  rationalIsInteger,
  rationalMul,
  rationalSub,
  type Rational,
} from "../timing"
import type {
  NoteType,
  RhythmicValue,
  TimeModification,
} from "./types"

export class RhythmSpellingError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "RhythmSpellingError"
  }
}

type Candidate = {
  value: RhythmicValue
  beamLevel: number
}

const BASE_VALUES: readonly { type: NoteType; quarters: Rational; beamLevel: number }[] = [
  { type: "whole", quarters: makeRational(4, 1), beamLevel: 0 },
  { type: "half", quarters: makeRational(2, 1), beamLevel: 0 },
  { type: "quarter", quarters: makeRational(1, 1), beamLevel: 0 },
  { type: "eighth", quarters: makeRational(1, 2), beamLevel: 1 },
  { type: "16th", quarters: makeRational(1, 4), beamLevel: 2 },
  { type: "32nd", quarters: makeRational(1, 8), beamLevel: 3 },
  { type: "64th", quarters: makeRational(1, 16), beamLevel: 4 },
  { type: "128th", quarters: makeRational(1, 32), beamLevel: 5 },
]

const DOT_FACTORS: readonly Rational[] = [
  makeRational(1, 1),
  makeRational(3, 2),
  makeRational(7, 4),
]

const TRIPLET: TimeModification = { actualNotes: 3, normalNotes: 2 }

const buildCandidates = (): Candidate[] => {
  const out: Candidate[] = []
  for (const base of BASE_VALUES) {
    for (let dots = 0; dots <= 2; dots += 1) {
      out.push({
        value: {
          type: base.type,
          dots: dots as 0 | 1 | 2,
          duration: rationalMul(base.quarters, DOT_FACTORS[dots]),
        },
        beamLevel: base.beamLevel,
      })
    }
    out.push({
      value: {
        type: base.type,
        dots: 0,
        duration: rationalMul(base.quarters, makeRational(2, 3)),
        timeModification: TRIPLET,
      },
      beamLevel: base.beamLevel,
    })
  }
  return out.sort((first, second) => {
    const durationDiff =
      rationalCompare(second.value.duration, first.value.duration)
    if (durationDiff !== 0) return durationDiff
    // Prefer an undotted value if two candidates ever have the same duration.
    return first.value.dots - second.value.dots
  })
}

const CANDIDATES = buildCandidates()

export const beamLevelForType = (type: NoteType): number =>
  BASE_VALUES.find((base) => base.type === type)?.beamLevel ?? 0

const isIntegerPosition = (position: Rational, duration: Rational) =>
  rationalIsInteger(rationalDiv(position, duration))

/**
 * Spell an exact rational duration starting at an exact measure-relative
 * quarter position. The greedy choice uses conventional note values (including
 * one/two dots) and 3:2 triplets; ties for the remaining duration are the
 * caller's responsibility. Positions and durations are never rounded here.
 */
export const decomposeDuration = (
  startQuarters: Rational,
  duration: Rational,
  measureLengthQuarters: Rational,
  quantumQuarters: Rational,
): RhythmicValue[] => {
  if (rationalCompare(duration, makeRational(0, 1)) <= 0) return []
  if (rationalCompare(quantumQuarters, makeRational(0, 1)) <= 0) {
    throw new RhythmSpellingError("notation grid quantum must be positive")
  }
  const quantumCandidate = CANDIDATES.find((candidate) =>
    rationalEqual(candidate.value.duration, quantumQuarters),
  )
  const tupletGrid = quantumCandidate?.value.timeModification
  const allowed = CANDIDATES.filter((candidate) => {
    if (
      !rationalIsInteger(
        rationalDiv(candidate.value.duration, quantumQuarters),
      )
    ) {
      return false
    }
    if (tupletGrid) {
      // On a tuplet grid, stick to the grid's own tuplet level. Mixing
      // different tuplet note values in one measure is ambiguous and
      // MuseScore's automatic tuplet grouping cannot reliably import it.
      return (
        candidate.value.timeModification !== undefined &&
        candidate.value.type === quantumCandidate?.value.type &&
        candidate.value.timeModification.actualNotes ===
          tupletGrid.actualNotes &&
        candidate.value.timeModification.normalNotes ===
          tupletGrid.normalNotes
      )
    }
    return true
  })
  const measureEnd = rationalAdd(startQuarters, duration)
  if (rationalCompare(measureEnd, measureLengthQuarters) > 0) {
    throw new RhythmSpellingError("notation span crosses a measure boundary")
  }

  const values: RhythmicValue[] = []
  let position = startQuarters
  let remaining = duration
  let guard = 0
  while (rationalCompare(remaining, makeRational(0, 1)) > 0) {
    guard += 1
    if (guard > 1024) {
      throw new RhythmSpellingError("rhythm decomposition did not converge")
    }
    let chosen: Candidate | null = null
    for (const candidate of allowed) {
      if (rationalCompare(candidate.value.duration, remaining) > 0) continue
      const end = rationalAdd(position, candidate.value.duration)
      if (rationalCompare(end, measureLengthQuarters) > 0) continue
      if (!isIntegerPosition(position, candidate.value.duration)) continue
      chosen = candidate
      break
    }
    if (chosen === null) {
      throw new RhythmSpellingError(
        `no conventional note value fits position ${position.numerator}/${position.denominator} and remaining ${remaining.numerator}/${remaining.denominator} quarters`,
      )
    }
    values.push(chosen.value)
    position = rationalAdd(position, chosen.value.duration)
    remaining = rationalSub(remaining, chosen.value.duration)
  }
  return values
}
