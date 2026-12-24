import { describe, expect, it } from "vitest"
import {
  createEqualSubdivision,
  getInsertMeasureContentTransform,
  getMeasureGridInfo,
  getMeasureStartSeconds,
  getSegmentSnapStep,
  insertMeasureGridOnly,
  insertMeasureWithTime,
  makeRational,
  type ProjectTiming,
  transformInsertMeasureNotes,
} from "./index"

const tempo120 = [{ tick: 0, us: 500_000 }]

const baseTiming = (anchors: number[]): ProjectTiming => ({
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
  ],
  anchors: anchors.map((startSec, measure) => ({ measure, startSec })),
  local: {
    defaultTree: createEqualSubdivision("default", 4),
    defaultDenominator: 4,
    regions: [
      {
        id: "m1",
        measure: 1,
        start: makeRational(0, 1),
        end: makeRational(3, 1),
        tree: createEqualSubdivision("r1", 6),
      },
      {
        id: "m2",
        measure: 2,
        start: makeRational(0, 1),
        end: makeRational(3, 1),
        tree: createEqualSubdivision("r2", 8),
      },
    ],
    denominators: [
      { measure: 1, denominator: 8 },
      { measure: 2, denominator: 16 },
    ],
  },
  snap: {
    overrides: [
      { measure: 1, step: makeRational(1, 16) },
      { measure: 2, step: makeRational(1, 8) },
    ],
  },
})

describe("insert measure timing", () => {
  it("grid-only splits the target measure without moving later anchors", () => {
    const before = baseTiming([0, 2, 4, 6, 8, 10])
    const after = insertMeasureGridOnly(before, 1)
    expect(after.anchors.map((anchor) => anchor.startSec)).toEqual([
      0, 2, 3, 4, 6, 8, 10,
    ])
    expect(after.meters.map((meter) => meter.startMeasure)).toEqual([0, 1, 3])
    expect(getMeasureStartSeconds(after, 1)).toBe(2)
    expect(getMeasureStartSeconds(after, 2)).toBe(3)
    expect(getMeasureStartSeconds(after, 3)).toBe(4)
    expect(getMeasureStartSeconds(after, 4)).toBe(6)

    const first = getMeasureGridInfo(after, 1)
    const inserted = getMeasureGridInfo(after, 2)
    const later = getMeasureGridInfo(after, 3)
    expect(first).toMatchObject({
      overridden: true,
      editable: true,
      density: 6,
      denominator: 8,
    })
    expect(inserted).toMatchObject({
      overridden: true,
      editable: true,
      density: 6,
      denominator: 8,
    })
    expect(later).toMatchObject({
      overridden: true,
      editable: true,
      density: 8,
      denominator: 16,
    })
    expect(getSegmentSnapStep(after, 1)).toEqual({
      step: makeRational(1, 16),
      source: "manual",
    })
    expect(getSegmentSnapStep(after, 2)).toEqual({
      step: makeRational(1, 16),
      source: "manual",
    })
    expect(getSegmentSnapStep(after, 3)).toEqual({
      step: makeRational(1, 8),
      source: "manual",
    })
    expect(after.local?.regions?.map((region) => region.measure)).toEqual([
      1, 2, 3,
    ])
    expect(new Set(after.local?.regions?.map((region) => region.id)).size).toBe(
      3,
    )
  })

  it("grid+MIDI inserts one empty measure and moves later anchors by its duration", () => {
    const before = baseTiming([0, 2, 4, 6, 8, 10])
    const inserted = insertMeasureWithTime(before, 1)
    expect(inserted.gapStartSec).toBe(4)
    expect(inserted.gapDurationSec).toBe(2)
    expect(inserted.timing.anchors.map((anchor) => anchor.startSec)).toEqual([
      0, 2, 4, 6, 8, 10, 12,
    ])
    expect(inserted.timing.meters.map((meter) => meter.startMeasure)).toEqual([
      0, 1, 3,
    ])
    expect(getMeasureStartSeconds(inserted.timing, 2)).toBe(4)
    expect(getMeasureStartSeconds(inserted.timing, 3)).toBe(6)
    expect(getMeasureGridInfo(inserted.timing, 2)).toMatchObject({
      density: 6,
      denominator: 8,
    })
    expect(getMeasureGridInfo(inserted.timing, 3)).toMatchObject({
      density: 8,
      denominator: 16,
    })
  })

  it("extends missing anchors at the tail before inserting", () => {
    const before = baseTiming([0, 2, 4, 6, 8, 10])
    const after = insertMeasureGridOnly(before, 5)
    expect(after.anchors.map((anchor) => anchor.startSec)).toEqual([
      0, 2, 4, 6, 8, 10, 11, 12,
    ])
  })
})

describe("insert measure content transform", () => {
  it("shifts later notes and splits a note crossing the insertion boundary", () => {
    const before = baseTiming([0, 2, 4, 6, 8])
    const after = insertMeasureWithTime(before, 1)
    const transform = getInsertMeasureContentTransform(
      before,
      after.timing,
      1,
      tempo120,
    )
    expect(transform).toEqual({ boundaryTick: 3840, tickShift: 1920 })
    if (!transform) {
      throw new Error("content transform missing")
    }
    const notes = [
      { tick: 1000, duration: 500, label: "before" },
      { tick: 3000, duration: 2000, label: "cross" },
      { tick: 3000, duration: 840, label: "endsAtBoundary" },
      { tick: 3840, duration: 100, label: "atBoundary" },
      { tick: 4000, duration: 480, label: "after" },
    ]
    const transformed = transformInsertMeasureNotes(notes, transform)
    expect(transformed).toEqual([
      { tick: 1000, duration: 500, label: "before" },
      { tick: 3000, duration: 840, label: "cross" },
      { tick: 5760, duration: 1160, label: "cross" },
      { tick: 3000, duration: 840, label: "endsAtBoundary" },
      { tick: 5760, duration: 100, label: "atBoundary" },
      { tick: 5920, duration: 480, label: "after" },
    ])
    expect(
      transformed.every((note) => note.tick < 3840 || note.tick >= 5760),
    ).toBe(true)
  })
})
