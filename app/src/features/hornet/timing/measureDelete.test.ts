import { describe, expect, it } from "vitest"
import {
  createEqualSubdivision,
  deleteMeasureBoundary,
  getMeasureStartSeconds,
  makeRational,
  type ProjectTiming,
} from "./index"

const makeTiming = (): ProjectTiming => ({
  version: 1,
  timebase: 480,
  meters: [
    {
      startMeasure: 0,
      numerator: 4,
      denominator: 4,
      beatUnit: makeRational(1, 4),
    },
    {
      startMeasure: 1,
      numerator: 3,
      denominator: 4,
      beatUnit: makeRational(1, 4),
    },
    {
      startMeasure: 2,
      numerator: 6,
      denominator: 8,
      beatUnit: makeRational(3, 8),
    },
    {
      startMeasure: 3,
      numerator: 2,
      denominator: 4,
      beatUnit: makeRational(1, 4),
    },
  ],
  anchors: [0, 2, 4, 6, 8, 10].map((startSec, measure) => ({
    measure,
    startSec,
  })),
  local: {
    defaultTree: createEqualSubdivision("default", 4),
    defaultDenominator: 4,
    regions: [1, 2, 3].map((measure) => ({
      id: `region-${measure}`,
      measure,
      start: makeRational(0, 1),
      end: makeRational(3, 1),
      tree: createEqualSubdivision(`tree-${measure}`, 4),
    })),
    denominators: [
      { measure: 1, denominator: 8 },
      { measure: 2, denominator: 16 },
      { measure: 3, denominator: 4 },
    ],
  },
  snap: {
    overrides: [
      { measure: 1, step: makeRational(1, 16) },
      { measure: 2, step: makeRational(1, 8) },
      { measure: 3, step: makeRational(1, 4) },
    ],
  },
})

describe("delete measure boundary", () => {
  it("merges the measures on both sides and shifts later indices without moving time", () => {
    const before = makeTiming()
    const after = deleteMeasureBoundary(before, 2)
    expect(after.anchors).toEqual([
      { measure: 0, startSec: 0 },
      { measure: 1, startSec: 2 },
      { measure: 2, startSec: 6 },
      { measure: 3, startSec: 8 },
      { measure: 4, startSec: 10 },
    ])
    expect(getMeasureStartSeconds(after, 1)).toBe(2)
    expect(getMeasureStartSeconds(after, 2)).toBe(6)
    expect(getMeasureStartSeconds(after, 3)).toBe(8)
    // merged measure keeps the left meter; old measure 3's meter moves up
    expect(after.meters.map((meter) => meter.startMeasure)).toEqual([0, 1, 2])
    expect(after.meters.map((meter) => meter.numerator)).toEqual([4, 3, 2])
    // removed right measure's own grid/snap entries are dropped, later ones shift
    expect(after.local?.regions?.map((region) => region.measure)).toEqual([1, 2])
    expect(after.local?.denominators).toEqual([
      { measure: 1, denominator: 8 },
      { measure: 2, denominator: 4 },
    ])
    expect(after.snap?.overrides).toEqual([
      { measure: 1, step: makeRational(1, 16) },
      { measure: 2, step: makeRational(1, 4) },
    ])
    // original timing is not mutated
    expect(before.anchors.length).toBe(6)
    expect(before.meters.map((meter) => meter.startMeasure)).toEqual([0, 1, 2, 3])
  })

  it("keeps a meter section that starts at the removed boundary when it extends further", () => {
    const timing: ProjectTiming = {
      version: 1,
      timebase: 480,
      meters: [
        { startMeasure: 0, numerator: 4, denominator: 4 },
        { startMeasure: 1, numerator: 3, denominator: 4 },
        { startMeasure: 3, numerator: 2, denominator: 4 },
      ],
      anchors: [0, 2, 4, 6, 8].map((startSec, measure) => ({
        measure,
        startSec,
      })),
    }
    const after = deleteMeasureBoundary(timing, 1)
    expect(after.meters.map((meter) => meter.startMeasure)).toEqual([0, 1, 2])
    expect(after.meters.map((meter) => meter.numerator)).toEqual([4, 3, 2])
  })

  it("rejects removing the start boundary of measure zero", () => {
    expect(() => deleteMeasureBoundary(makeTiming(), 0)).toThrow(RangeError)
  })
})
