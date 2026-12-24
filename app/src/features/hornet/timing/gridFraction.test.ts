import { describe, expect, it } from "vitest"
import {
  createTimingFromLegacy,
  getMeasureGridDenominator,
  getMeasureGridInfo,
  getMeasureGridResolution,
  getSegmentSnapStep,
  makeRational,
  parseProjectTiming,
  setMeasureGridDenominator,
  setMeasureGridFraction,
} from "./index"

const legacyTiming = (gridDiv = 4) =>
  createTimingFromLegacy({
    timebase: 480,
    tempo: [{ tick: 0, us: 500_000 }],
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
    contentEndTick: 0,
    gridDiv,
    extraMeasures: 4,
  })

describe("grid fraction A/B", () => {
  it("uses the numerator as grid division density and denominator as metadata", () => {
    const timing = legacyTiming(4)
    expect(getMeasureGridInfo(timing, 0)).toMatchObject({
      density: 4,
      denominator: 4,
    })
    const changed = setMeasureGridFraction(timing, 0, 5, 8)
    expect(getMeasureGridInfo(changed, 0)).toMatchObject({
      density: 5,
      denominator: 8,
    })
    expect(getMeasureGridResolution(changed, 0)).toEqual(makeRational(1, 5))
    expect(getSegmentSnapStep(changed, 0)).toEqual({
      step: makeRational(1, 5),
      source: "grid",
    })
    expect(getMeasureGridInfo(changed, 1)).toMatchObject({
      density: 4,
      denominator: 4,
    })
  })

  it("keeps the denominator independent of grid resolution and snap", () => {
    const timing = legacyTiming(4)
    const changed = setMeasureGridDenominator(timing, 0, 16)
    expect(getMeasureGridInfo(changed, 0)).toMatchObject({
      density: 4,
      denominator: 16,
    })
    expect(getMeasureGridResolution(changed, 0)).toEqual(makeRational(1, 4))
    expect(getSegmentSnapStep(changed, 0)).toEqual({
      step: makeRational(1, 4),
      source: "grid",
    })
    expect(getMeasureGridDenominator(changed, 0)).toBe(16)
  })

  it("migrates legacy simple densities as N/4 and defaults new grids to 4/4", () => {
    const timing = legacyTiming(3)
    expect(getMeasureGridInfo(timing, 0)).toMatchObject({
      density: 3,
      denominator: 4,
    })
    expect(getMeasureGridInfo(legacyTiming(4), 0).denominator).toBe(4)
    expect(legacyTiming(4).local?.defaultDenominator).toBe(4)
  })

  it("rejects invalid fractions and keeps snap's 1–64 rules", () => {
    const timing = legacyTiming(4)
    expect(() => setMeasureGridFraction(timing, 0, 17, 4)).toThrow()
    expect(() => setMeasureGridFraction(timing, 0, 4, 3 as never)).toThrow()
    expect(getSegmentSnapStep(timing, 0)).toEqual({
      step: makeRational(1, 4),
      source: "grid",
    })
  })

  it("round-trips denominator metadata through JSON", () => {
    const timing = setMeasureGridFraction(legacyTiming(4), 2, 7, 16)
    const restored = parseProjectTiming(JSON.parse(JSON.stringify(timing)))
    expect(restored).not.toBeNull()
    if (!restored) {
      throw new Error("timing did not parse")
    }
    expect(getMeasureGridInfo(restored, 2)).toMatchObject({
      density: 7,
      denominator: 16,
    })
    expect(restored.local?.defaultDenominator).toBe(4)
    expect(restored.local?.denominators).toEqual([
      { measure: 2, denominator: 16 },
    ])
  })
})
