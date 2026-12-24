import { describe, expect, it } from "vitest"
import {
  createTimingFromLegacy,
  getMeasureGridInfo,
  getProjectDefaultSnapStep,
  getProjectGridDefaults,
  getSegmentSnapStep,
  insertMeasureGridOnly,
  makeRational,
  parseProjectTiming,
  pruneRedundantTimingOverrides,
  setMeasureGridDensity,
  setMeasureGridDenominator,
  setProjectDefaultGridDensity,
  setProjectDefaultGridDenominator,
  setProjectDefaultGridFraction,
  setProjectDefaultSnapStep,
  setSegmentSnapStep,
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

describe("project grid defaults", () => {
  it("sets a project grid fraction and applies it to measures without overrides", () => {
    const timing = legacyTiming(4)
    expect(getProjectGridDefaults(timing)).toEqual({
      density: 4,
      denominator: 4,
    })
    const withDefault = setProjectDefaultGridFraction(timing, 8, 16)
    expect(getProjectGridDefaults(withDefault)).toEqual({
      density: 8,
      denominator: 16,
    })
    expect(getMeasureGridInfo(withDefault, 0)).toMatchObject({
      density: 8,
      denominator: 16,
      overridden: false,
    })
    expect(getMeasureGridInfo(withDefault, 1)).toMatchObject({
      density: 8,
      denominator: 16,
      overridden: false,
    })
  })

  it("prunes only redundant full-measure overrides and denominator entries", () => {
    let timing = legacyTiming(4)
    timing = setMeasureGridDensity(timing, 0, 8)
    timing = setMeasureGridDensity(timing, 1, 4)
    timing = setMeasureGridDenominator(timing, 0, 8)
    timing = setProjectDefaultGridFraction(timing, 8, 8)
    const pruned = pruneRedundantTimingOverrides(timing)
    expect(getMeasureGridInfo(pruned, 0)).toMatchObject({
      density: 8,
      denominator: 8,
      overridden: false,
    })
    expect(getMeasureGridInfo(pruned, 1)).toMatchObject({
      density: 4,
      overridden: true,
    })
    expect(pruned.local?.denominators).toBeUndefined()
    expect(pruned.local?.regions).toHaveLength(1)
  })

  it("keeps the effective default when density and denominator are set separately", () => {
    const withDensity = setProjectDefaultGridDensity(legacyTiming(4), 6)
    expect(getProjectGridDefaults(withDensity).density).toBe(6)
    const withDenominator = setProjectDefaultGridDenominator(
      withDensity,
      16,
    )
    expect(getProjectGridDefaults(withDenominator)).toEqual({
      density: 6,
      denominator: 16,
    })
  })
})

describe("project default snap", () => {
  it("uses the project snap default when a measure has no override", () => {
    const timing = setProjectDefaultSnapStep(
      legacyTiming(),
      makeRational(1, 16),
    )
    expect(getProjectDefaultSnapStep(timing)).toEqual(makeRational(1, 16))
    expect(getSegmentSnapStep(timing, 0)).toEqual({
      step: makeRational(1, 16),
      source: "default",
    })
  })

  it("keeps exceptions and removes only settings equal to the new default", () => {
    let timing = setProjectDefaultSnapStep(
      legacyTiming(),
      makeRational(1, 16),
    )
    timing = setSegmentSnapStep(timing, 0, makeRational(1, 32))
    timing = setSegmentSnapStep(timing, 1, "grid")
    timing = setSegmentSnapStep(timing, 2, makeRational(1, 16))
    const pruned = pruneRedundantTimingOverrides(timing)
    expect(getSegmentSnapStep(pruned, 0)).toEqual({
      step: makeRational(1, 32),
      source: "manual",
    })
    expect(getSegmentSnapStep(pruned, 1)).toEqual({
      step: makeRational(1, 4),
      source: "grid",
    })
    expect(getSegmentSnapStep(pruned, 2)).toEqual({
      step: makeRational(1, 16),
      source: "default",
    })
    expect(getSegmentSnapStep(pruned, 3)).toEqual({
      step: makeRational(1, 16),
      source: "default",
    })
  })

  it("removes explicit follow-grid overrides when the default itself follows grid", () => {
    let timing = setSegmentSnapStep(legacyTiming(), 0, "grid")
    expect(timing.snap?.overrides).toEqual([
      { measure: 0, followGrid: true },
    ])
    const pruned = pruneRedundantTimingOverrides(timing)
    expect(pruned.snap).toBeUndefined()
    expect(getSegmentSnapStep(pruned, 0)).toEqual({
      step: makeRational(1, 4),
      source: "grid",
    })
  })

  it("round-trips project snap defaults and explicit follow-grid overrides", () => {
    let timing = setProjectDefaultSnapStep(
      legacyTiming(),
      makeRational(1, 16),
    )
    timing = setSegmentSnapStep(timing, 0, makeRational(1, 32))
    timing = setSegmentSnapStep(timing, 1, "grid")
    const restored = parseProjectTiming(JSON.parse(JSON.stringify(timing)))
    expect(restored).not.toBeNull()
    if (!restored) return
    expect(getProjectDefaultSnapStep(restored)).toEqual(makeRational(1, 16))
    expect(getSegmentSnapStep(restored, 0)).toEqual({
      step: makeRational(1, 32),
      source: "manual",
    })
    expect(getSegmentSnapStep(restored, 1)).toEqual({
      step: makeRational(1, 4),
      source: "grid",
    })
    expect(getSegmentSnapStep(restored, 2)).toEqual({
      step: makeRational(1, 16),
      source: "default",
    })
  })

  it("rejects malformed snap defaults and mixed override modes", () => {
    const timing = legacyTiming()
    expect(
      parseProjectTiming({
        ...timing,
        snap: { defaultStep: makeRational(0, 1) },
      }),
    ).toBeNull()
    expect(
      parseProjectTiming({
        ...timing,
        snap: {
          overrides: [
            {
              measure: 0,
              step: makeRational(1, 16),
              followGrid: true,
            },
          ],
        },
      }),
    ).toBeNull()
    expect(
      parseProjectTiming({
        ...timing,
        snap: {
          overrides: [{ measure: 0 }],
        },
      }),
    ).toBeNull()
  })

  it("preserves project snap defaults and follow-grid overrides when inserting a measure", () => {
    let timing = setProjectDefaultSnapStep(
      legacyTiming(),
      makeRational(1, 16),
    )
    timing = setSegmentSnapStep(timing, 0, "grid")
    const inserted = insertMeasureGridOnly(timing, 0)
    expect(getProjectDefaultSnapStep(inserted)).toEqual(makeRational(1, 16))
    expect(getSegmentSnapStep(inserted, 0)).toEqual({
      step: makeRational(1, 4),
      source: "grid",
    })
    expect(getSegmentSnapStep(inserted, 1)).toEqual({
      step: makeRational(1, 4),
      source: "grid",
    })
    expect(getSegmentSnapStep(inserted, 2)).toEqual({
      step: makeRational(1, 16),
      source: "default",
    })
  })
})
