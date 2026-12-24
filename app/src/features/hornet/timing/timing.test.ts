import { describe, expect, it } from "vitest"
import {
  approximateRational,
  beatLengthQuarters,
  contentTickAtSeconds,
  contentTickToGridPosition,
  createEqualSubdivision,
  createRatiosSubdivision,
  createTimingFromLegacy,
  createTupletSubdivision,
  defaultBeatUnitForMeter,
  expandSubdivisionOffsets,
  getBeatOffsets,
  getMeasureStartSeconds,
  getMeterAtMeasure,
  gridPositionToContentTick,
  gridPositionToSeconds,
  makeRational,
  parseProjectTiming,
  rationalAdd,
  rationalCompare,
  rationalDiv,
  rationalMul,
  rationalToNumber,
  resolveLocalGridLines,
  secondsAtContentTick,
  secondsToGridPosition,
  type ProjectTiming,
} from "./index"

const ticksPerQuarter = 480
const tempo120 = [{ tick: 0, us: 500_000 }]
const fourFourAtZero = [{ tick: 0, numerator: 4, denominator: 4 }]

const legacyTiming = (
  overrides: Partial<Parameters<typeof createTimingFromLegacy>[0]> = {},
) =>
  createTimingFromLegacy({
    timebase: ticksPerQuarter,
    tempo: tempo120,
    timeSignatures: fourFourAtZero,
    contentEndTick: 0,
    gridDiv: 4,
    extraMeasures: 4,
    ...overrides,
  })

describe("rational grid arithmetic", () => {
  it("normalizes, adds and divides exact fractions", () => {
    const half = rationalAdd(makeRational(1, 3), makeRational(1, 6))
    expect(half).toEqual({ numerator: 1, denominator: 2 })
    expect(rationalDiv(makeRational(1, 2), makeRational(2, 1))).toEqual({
      numerator: 1,
      denominator: 4,
    })
    expect(rationalCompare(makeRational(2, 4), makeRational(1, 2))).toBe(0)
  })

  it("keeps a 64-way subdivision exact until the final number conversion", () => {
    const step = rationalDiv(makeRational(4, 1), makeRational(64, 1))
    const position = rationalMul(step, makeRational(63, 1))
    expect(position).toEqual({ numerator: 63, denominator: 16 })
    expect(rationalToNumber(position)).toBeCloseTo(3.9375, 12)
  })

  it("approximates an inverse grid fraction without changing the exact forward map", () => {
    const third = approximateRational(1 / 3)
    expect(rationalCompare(third, makeRational(1, 3))).toBe(0)
    expect(approximateRational(0)).toEqual({ numerator: 0, denominator: 1 })
  })
})

describe("local harmonic subdivision trees", () => {
  const measureLength = makeRational(4, 1)

  it("expands an equal split into exact internal boundaries", () => {
    const offsets = expandSubdivisionOffsets(
      createEqualSubdivision("beat", 4),
      makeRational(0, 1),
      measureLength,
    )
    expect(offsets.map((line) => line.offset)).toEqual([
      makeRational(1, 1),
      makeRational(2, 1),
      makeRational(3, 1),
    ])
  })

  it("expands nested subdivisions inside their parent part", () => {
    const tree = createEqualSubdivision("beat", 4)
    tree.children = [
      createEqualSubdivision("nested", 2),
      null,
      null,
      null,
    ]
    const offsets = expandSubdivisionOffsets(
      tree,
      makeRational(0, 1),
      makeRational(1, 1),
    )
    expect(offsets.map((line) => line.offset)).toContainEqual(
      makeRational(1, 4),
    )
    expect(offsets.map((line) => line.offset)).toContainEqual(
      makeRational(1, 8),
    )
  })

  it("represents tuplets and irregular groups explicitly", () => {
    const triplet = expandSubdivisionOffsets(
      createTupletSubdivision("triplet", 3, 2),
      makeRational(0, 1),
      makeRational(1, 1),
    )
    expect(triplet.map((line) => line.offset)).toEqual([
      makeRational(1, 3),
      makeRational(2, 3),
    ])

    const irregular = expandSubdivisionOffsets(
      createRatiosSubdivision("2+3+2", [2, 3, 2]),
      makeRational(0, 1),
      makeRational(1, 1),
    )
    expect(irregular.map((line) => line.offset)).toEqual([
      makeRational(2, 7),
      makeRational(5, 7),
    ])
  })
})

describe("legacy timing bootstrap", () => {
  it("derives measure anchors from the existing tempo and meter", () => {
    const timing = legacyTiming()
    expect(timing.anchors[0]).toEqual({ measure: 0, startSec: 0 })
    expect(timing.anchors[1]).toEqual({ measure: 1, startSec: 2 })
    expect(timing.anchors[2]).toEqual({ measure: 2, startSec: 4 })
    expect(getMeterAtMeasure(timing, 0)).toMatchObject({
      numerator: 4,
      denominator: 4,
    })
    expect(beatLengthQuarters(getMeterAtMeasure(timing, 0))).toEqual(
      makeRational(1, 1),
    )
  })

  it("follows tempo changes between measures", () => {
    const timing = legacyTiming({
      tempo: [
        { tick: 0, us: 500_000 },
        { tick: 1920, us: 1_000_000 },
      ],
    })
    expect(timing.anchors[1].startSec).toBeCloseTo(2, 12)
    expect(timing.anchors[2].startSec).toBeCloseTo(6, 12)
  })

  it("moves a non-boundary meter event to the next measure boundary", () => {
    const timing = legacyTiming({
      timeSignatures: [
        { tick: 0, numerator: 4, denominator: 4 },
        { tick: 100, numerator: 3, denominator: 4 },
      ],
    })
    expect(timing.meters).toEqual([
      expect.objectContaining({ startMeasure: 0, numerator: 4, denominator: 4 }),
      expect.objectContaining({ startMeasure: 1, numerator: 3, denominator: 4 }),
    ])
    expect(timing.anchors[2].startSec).toBeCloseTo(3.5, 12)
  })

  it("uses conventional compound beat grouping for 6/8", () => {
    expect(defaultBeatUnitForMeter(6, 8)).toEqual(makeRational(3, 8))
    expect(defaultBeatUnitForMeter(3, 8)).toEqual(makeRational(1, 8))
    const timing = legacyTiming({
      timeSignatures: [{ tick: 0, numerator: 6, denominator: 8 }],
    })
    expect(beatLengthQuarters(getMeterAtMeasure(timing, 0))).toEqual(
      makeRational(3, 2),
    )
    expect(getBeatOffsets(getMeterAtMeasure(timing, 0))).toEqual([
      makeRational(3, 2),
    ])
  })

  it("stores the legacy grid precision as the initial local default", () => {
    const timing = legacyTiming({ gridDiv: 8 })
    expect(timing.local?.regions).toEqual([])
    expect(timing.local?.defaultTree?.split).toEqual({
      kind: "equal",
      count: 8,
    })
  })
})

describe("grid, audio and content mapping", () => {
  const timing: ProjectTiming = {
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
    anchors: [
      { measure: 0, startSec: 0 },
      { measure: 1, startSec: 2.5 },
      { measure: 2, startSec: 4.3 },
    ],
    local: {
      defaultTree: createEqualSubdivision("legacy", 4),
      regions: [],
    },
  }

  it("maps rational grid positions to audio seconds and projects to content ticks", () => {
    const position = {
      measure: 0,
      offset: makeRational(1, 1),
    }
    expect(gridPositionToSeconds(timing, position)).toBeCloseTo(0.625, 12)
    expect(gridPositionToContentTick(timing, position, tempo120)).toBeCloseTo(
      600,
      12,
    )
  })

  it("round-trips a quantized grid position through audio seconds", () => {
    const position = { measure: 1, offset: makeRational(1, 1) }
    const seconds = gridPositionToSeconds(timing, position)
    expect(secondsToGridPosition(timing, seconds)).toEqual(position)
  })

  it("round-trips a content tick through the grid without rounding the tick", () => {
    const position = contentTickToGridPosition(timing, 300, tempo120)
    expect(position.measure).toBe(0)
    expect(position.offset).toEqual(makeRational(1, 2))
    const tick = gridPositionToContentTick(timing, position, tempo120)
    expect(tick).toBeCloseTo(300, 12)
    expect(Math.round(tick)).toBe(300)
  })

  it("extrapolates measures beyond the stored anchors", () => {
    expect(getMeasureStartSeconds(timing, 3)).toBeCloseTo(6.1, 12)
  })

  it("uses the tempo map without the old integer tick rounding", () => {
    expect(
      contentTickAtSeconds(
        [
          { tick: 0, us: 500_000 },
          { tick: 960, us: 1_000_000 },
        ],
        480,
        1.25,
      ),
    ).toBeCloseTo(1080, 12)
    expect(secondsAtContentTick(tempo120, 480, 0)).toBe(0)
  })
})

describe("local resolution and persistence", () => {
  const timing = legacyTiming({ gridDiv: 4 })

  it("lets a region replace the default inside its scope", () => {
    const custom: ProjectTiming = {
      ...timing,
      local: {
        defaultTree: createEqualSubdivision("default", 4),
        regions: [
          {
            id: "measure-0-beat-1",
            measure: 0,
            start: makeRational(1, 1),
            end: makeRational(2, 1),
            tree: createEqualSubdivision("region", 2),
          },
        ],
      },
    }
    const lines = resolveLocalGridLines(custom, 0)
    expect(lines.map((line) => line.offset)).toEqual([
      makeRational(1, 1),
      makeRational(3, 2),
      makeRational(2, 1),
      makeRational(3, 1),
    ])
    expect(lines.find((line) => line.offset.numerator === 3 && line.offset.denominator === 2)?.source)
      .toBe("region")
  })

  it("parses a JSON round-trip and rejects unsupported versions", () => {
    const restored = parseProjectTiming(JSON.parse(JSON.stringify(timing)))
    expect(restored).not.toBeNull()
    expect(restored?.version).toBe(1)
    expect(restored?.anchors).toHaveLength(timing.anchors.length)
    expect(parseProjectTiming({ ...timing, version: 99 })).toBeNull()
    expect(parseProjectTiming(undefined)).toBeNull()
  })

  it("keeps a dragged first measure boundary after a JSON round-trip", () => {
    const raw = JSON.parse(JSON.stringify(timing))
    raw.anchors[0].startSec = 1.25
    const restored = parseProjectTiming(raw)
    expect(restored).not.toBeNull()
    expect(restored?.anchors[0]).toEqual({ measure: 0, startSec: 1.25 })
  })

  it("rejects an out-of-range subdivision density", () => {
    const raw = JSON.parse(JSON.stringify(timing))
    raw.local.defaultTree.split.count = 65
    expect(parseProjectTiming(raw)).toBeNull()
  })

  it("rejects a local region outside its measure", () => {
    const raw = JSON.parse(JSON.stringify(timing))
    raw.local.regions = [
      {
        id: "outside",
        measure: 0,
        start: makeRational(0, 1),
        end: makeRational(5, 1),
        tree: createEqualSubdivision("region", 2),
      },
    ]
    expect(parseProjectTiming(raw)).toBeNull()
  })
})
