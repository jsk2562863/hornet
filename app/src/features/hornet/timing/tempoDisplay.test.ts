import { describe, expect, it } from "vitest"
import {
  getMeasureTempoDisplay,
  makeRational,
  type ProjectTiming,
  tempoBeatUnitKindForMeter,
} from "./index"

const timing = (
  anchors: number[],
  meter = { numerator: 4, denominator: 4 },
): ProjectTiming => ({
  version: 1,
  timebase: 480,
  meters: [{ startMeasure: 0, ...meter }],
  anchors: anchors.map((startSec, measure) => ({ measure, startSec })),
})

describe("per-measure tempo display", () => {
  it("derives 4/4 BPM from actual measure duration", () => {
    const value = timing([0, 2, 4.2, 6])
    expect(getMeasureTempoDisplay(value, 0).bpm).toBeCloseTo(120, 8)
    expect(getMeasureTempoDisplay(value, 1).bpm).toBeCloseTo(109.0909, 4)
    expect(getMeasureTempoDisplay(value, 2).bpm).toBeCloseTo(133.3333, 4)
  })

  it("uses the required meter beat units", () => {
    expect(tempoBeatUnitKindForMeter({ numerator: 2, denominator: 4 })).toBe(
      "quarter",
    )
    expect(tempoBeatUnitKindForMeter({ numerator: 3, denominator: 4 })).toBe(
      "quarter",
    )
    expect(tempoBeatUnitKindForMeter({ numerator: 4, denominator: 4 })).toBe(
      "quarter",
    )
    expect(tempoBeatUnitKindForMeter({ numerator: 2, denominator: 2 })).toBe(
      "half",
    )
    expect(tempoBeatUnitKindForMeter({ numerator: 3, denominator: 2 })).toBe(
      "half",
    )
    for (const numerator of [6, 9, 12]) {
      expect(tempoBeatUnitKindForMeter({ numerator, denominator: 8 })).toBe(
        "dotted-quarter",
      )
      expect(tempoBeatUnitKindForMeter({ numerator, denominator: 4 })).toBe(
        "dotted-half",
      )
    }
    expect(tempoBeatUnitKindForMeter({ numerator: 3, denominator: 8 })).toBe(
      "quarter",
    )
    expect(tempoBeatUnitKindForMeter({ numerator: 5, denominator: 8 })).toBe(
      "quarter",
    )
  })

  it("counts compound and half-note meters by their tempo beat unit", () => {
    const sixEight = timing([0, 1.5], { numerator: 6, denominator: 8 })
    expect(getMeasureTempoDisplay(sixEight, 0).beatsPerMeasure).toBe(2)
    expect(getMeasureTempoDisplay(sixEight, 0).bpm).toBeCloseTo(80, 8)

    const sixFour = timing([0, 1.5], { numerator: 6, denominator: 4 })
    expect(getMeasureTempoDisplay(sixFour, 0).beatsPerMeasure).toBe(2)
    expect(getMeasureTempoDisplay(sixFour, 0).bpm).toBeCloseTo(80, 8)

    const twoTwo = timing([0, 2], { numerator: 2, denominator: 2 })
    expect(getMeasureTempoDisplay(twoTwo, 0).beatsPerMeasure).toBe(2)
    expect(getMeasureTempoDisplay(twoTwo, 0).bpm).toBeCloseTo(60, 8)
  })

  it("defaults unlisted meters to quarter-note BPM", () => {
    const threeEight = timing([0, 1], { numerator: 3, denominator: 8 })
    expect(getMeasureTempoDisplay(threeEight, 0).beatUnit).toBe("quarter")
    expect(getMeasureTempoDisplay(threeEight, 0).beatsPerMeasure).toBe(1.5)
    expect(getMeasureTempoDisplay(threeEight, 0).bpm).toBeCloseTo(90, 8)
    expect(
      getMeasureTempoDisplay(
        timing([0, 1], { numerator: 3, denominator: 8 }),
        0,
      ).beatUnitWhole,
    ).toEqual(makeRational(1, 4))
  })
})
