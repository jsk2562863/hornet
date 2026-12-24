import { describe, expect, it } from "vitest"
import {
  createTimingFromLegacy,
  getBoundaryContentTransform,
  getMeasureGridInfo,
  getMeasureGridResolution,
  getMeasureStartSeconds,
  getSegmentSnapStep,
  makeRational,
  parseProjectTiming,
  setMeasureGridDensity,
  setMeasureStartSeconds,
  setSegmentSnapStep,
  snapTickToMeasureLattice,
  transformBoundaryNote,
  type ProjectTiming,
} from "./index"

const tempo120 = [{ tick: 0, us: 500_000 }]

const legacyTiming = (
  overrides: Partial<Parameters<typeof createTimingFromLegacy>[0]> = {},
) =>
  createTimingFromLegacy({
    timebase: 480,
    tempo: tempo120,
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
    contentEndTick: 0,
    gridDiv: 4,
    extraMeasures: 4,
    ...overrides,
  })

const anchorsAt = (starts: number[]): ProjectTiming => ({
  version: 1,
  timebase: 480,
  meters: [
    {
      startMeasure: 0,
      numerator: 4,
      denominator: 4,
      beatUnit: makeRational(1, 4),
    },
  ],
  anchors: starts.map((startSec, measure) => ({ measure, startSec })),
})

describe("per-segment snap precision", () => {
  it("inherits snap from the effective local grid resolution", () => {
    const timing = legacyTiming()
    expect(getMeasureGridResolution(timing, 0)).toEqual(makeRational(1, 4))
    expect(getSegmentSnapStep(timing, 0)).toEqual({
      step: makeRational(1, 4),
      source: "grid",
    })
    expect(getMeasureGridInfo(timing, 0)).toMatchObject({
      overridden: false,
      editable: true,
      density: 4,
    })
  })

  it("does not combine unrelated beat and local intervals into a resolution", () => {
    const timing = legacyTiming({
      timeSignatures: [{ tick: 0, numerator: 3, denominator: 4 }],
      gridDiv: 4,
    })
    expect(getMeasureGridResolution(timing, 0)).toEqual(makeRational(1, 4))
  })

  it("falls back to the beat resolution when no local grid exists", () => {
    const d44 = legacyTiming({ gridDiv: 1 })
    expect(getMeasureGridResolution(d44, 0)).toEqual(makeRational(1, 4))
    const d68 = legacyTiming({
      gridDiv: 1,
      timeSignatures: [{ tick: 0, numerator: 6, denominator: 8 }],
    })
    expect(getMeasureGridResolution(d68, 0)).toEqual(makeRational(1, 2))
  })

  it("changes one measure's grid density without changing another measure", () => {
    const timing = legacyTiming()
    const withEight = setMeasureGridDensity(timing, 0, 8)
    expect(getMeasureGridInfo(withEight, 0)).toMatchObject({
      overridden: true,
      editable: true,
      density: 8,
    })
    expect(getMeasureGridResolution(withEight, 0)).toEqual(makeRational(1, 8))
    expect(getMeasureGridInfo(withEight, 1)).toMatchObject({
      overridden: false,
      density: 4,
    })
    expect(getMeasureGridResolution(withEight, 1)).toEqual(makeRational(1, 4))
  })

  it("preserves a manual snap override across later grid changes", () => {
    const base = legacyTiming()
    const manual = setSegmentSnapStep(base, 0, makeRational(1, 16))
    const gridChanged = setMeasureGridDensity(manual, 0, 16)
    expect(getSegmentSnapStep(gridChanged, 0)).toEqual({
      step: makeRational(1, 16),
      source: "manual",
    })
    expect(getSegmentSnapStep(gridChanged, 1)).toEqual({
      step: makeRational(1, 4),
      source: "grid",
    })
  })

  it("restores inheritance and keeps measures independent", () => {
    const base = legacyTiming()
    const manualA = setSegmentSnapStep(base, 0, makeRational(1, 16))
    const manualB = setSegmentSnapStep(manualA, 1, makeRational(1, 32))
    expect(getSegmentSnapStep(manualB, 0)).toEqual({
      step: makeRational(1, 16),
      source: "manual",
    })
    expect(getSegmentSnapStep(manualB, 1)).toEqual({
      step: makeRational(1, 32),
      source: "manual",
    })
    expect(getSegmentSnapStep(manualB, 2)).toEqual({
      step: makeRational(1, 4),
      source: "grid",
    })
    const restored = setSegmentSnapStep(manualB, 0, null)
    expect(getSegmentSnapStep(restored, 0)).toEqual({
      step: makeRational(1, 4),
      source: "grid",
    })
  })

  it("round-trips snap overrides and per-measure grid density through JSON", () => {
    const timing = setSegmentSnapStep(
      setMeasureGridDensity(legacyTiming(), 2, 8),
      2,
      makeRational(1, 32),
    )
    const restored = parseProjectTiming(JSON.parse(JSON.stringify(timing)))
    expect(restored).not.toBeNull()
    expect(getSegmentSnapStep(restored!, 2)).toEqual({
      step: makeRational(1, 32),
      source: "manual",
    })
    expect(getMeasureGridInfo(restored!, 2)).toMatchObject({
      overridden: true,
      density: 8,
    })
  })

  it("rejects malformed manual snap persistence", () => {
    const timing = legacyTiming()
    const badStep = {
      ...timing,
      snap: { overrides: [{ measure: 0, step: makeRational(3, 2) }] },
    }
    expect(parseProjectTiming(badStep)).toBeNull()
    const duplicateMeasure = {
      ...timing,
      snap: {
        overrides: [
          { measure: 0, step: makeRational(1, 8) },
          { measure: 0, step: makeRational(1, 16) },
        ],
      },
    }
    expect(parseProjectTiming(duplicateMeasure)).toBeNull()
  })
})

describe("measure boundary edit", () => {
  it("moves only the chosen anchor and keeps later boundaries fixed", () => {
    const before = anchorsAt([0, 2, 4, 6, 8])
    const after = setMeasureStartSeconds(before, 2, 4.5)
    expect(getMeasureStartSeconds(after, 0)).toBe(0)
    expect(getMeasureStartSeconds(after, 1)).toBe(2)
    expect(getMeasureStartSeconds(after, 2)).toBe(4.5)
    expect(getMeasureStartSeconds(after, 3)).toBe(6)
    expect(getMeasureStartSeconds(after, 4)).toBe(8)
    expect(getMeasureStartSeconds(after, 3) - getMeasureStartSeconds(after, 2)).toBeCloseTo(1.5, 12)
    expect(getMeasureStartSeconds(after, 2) - getMeasureStartSeconds(after, 1)).toBeCloseTo(2.5, 12)
  })

  it("extends stored anchors when editing near the tail", () => {
    const before: ProjectTiming = {
      ...anchorsAt([0, 2]),
    }
    const after = setMeasureStartSeconds(before, 1, 2.5)
    expect(after.anchors.length).toBeGreaterThanOrEqual(3)
    expect(getMeasureStartSeconds(after, 2)).toBeCloseTo(4, 12)
  })

  it("refuses to overlap an adjacent measure", () => {
    const before = anchorsAt([0, 2, 4])
    expect(() => setMeasureStartSeconds(before, 1, 4)).toThrow(RangeError)
    expect(() => setMeasureStartSeconds(before, 1, 0)).toThrow(RangeError)
    expect(getMeasureStartSeconds(setMeasureStartSeconds(before, 0, 1), 0)).toBe(1)
  })
})

describe("MIDI content coupling", () => {
  const before = anchorsAt([0, 2, 4, 6, 8])
  const after = setMeasureStartSeconds(before, 2, 4.5)
  const transform = getBoundaryContentTransform(before, after, 2, tempo120)

  it("builds per-measure scales for the two adjacent measures only", () => {
    expect(transform).not.toBeNull()
    expect(transform!.leftMeasure).toBe(1)
    expect(transform!.rightMeasure).toBe(2)
    expect(transform!.leftStartTick).toBeCloseTo(1920, 8)
    expect(transform!.oldBoundaryTick).toBeCloseTo(3840, 8)
    expect(transform!.newBoundaryTick).toBeCloseTo(4320, 8)
    expect(transform!.rightEndTick).toBeCloseTo(5760, 8)
    expect(transform!.leftScale).toBeCloseTo(1.25, 12)
    expect(transform!.rightScale).toBeCloseTo(0.75, 12)
  })

  it("scales notes by start-measure and leaves untouched ranges alone", () => {
    expect(transformBoundaryNote({ tick: 480, duration: 240 }, transform!)).toBeNull()
    expect(transformBoundaryNote({ tick: 6000, duration: 240 }, transform!)).toBeNull()
    expect(transformBoundaryNote({ tick: 2400, duration: 240 }, transform!)).toEqual({
      tick: 2520,
      duration: 300,
    })
    expect(transformBoundaryNote({ tick: 4800, duration: 480 }, transform!)).toEqual({
      tick: 5040,
      duration: 360,
    })
    expect(transformBoundaryNote({ tick: 3840, duration: 480 }, transform!)).toEqual({
      tick: 4320,
      duration: 360,
    })
  })

  it("does not alter a note that starts in the preceding measure and crosses in", () => {
    expect(transformBoundaryNote({ tick: 1900, duration: 400 }, transform!)).toBeNull()
  })

  it("rejects a mapping when the outside boundaries changed too", () => {
    const wider = anchorsAt([0, 2, 4.5, 7, 9])
    const mismatched = getBoundaryContentTransform(before, wider, 2, tempo120)
    expect(mismatched).toBeNull()
  })
})

describe("content-tick snap lattice", () => {
  it("snaps a raw note tick to the segment's audio-time increment", () => {
    expect(snapTickToMeasureLattice(300, 0, 0.5, tempo120, 480)).toBe(480)
    expect(snapTickToMeasureLattice(700, 0, 0.5, tempo120, 480)).toBe(480)
    expect(snapTickToMeasureLattice(1300, 0, 0.5, tempo120, 480)).toBe(1440)
  })

  it("uses a finer manual increment without changing the mapping formula", () => {
    expect(snapTickToMeasureLattice(280, 0, 0.125, tempo120, 480)).toBe(240)
    expect(snapTickToMeasureLattice(1400, 0, 0.125, tempo120, 480)).toBe(1440)
  })

  it("keeps a lattice anchored at a non-zero measure start", () => {
    expect(snapTickToMeasureLattice(2500, 2, 0.5, tempo120, 480)).toBe(2400)
    expect(snapTickToMeasureLattice(3000, 2, 0.5, tempo120, 480)).toBe(2880)
    expect(snapTickToMeasureLattice(3500, 2, 0.5, tempo120, 480)).toBe(3360)
  })
})
