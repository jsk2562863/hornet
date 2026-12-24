import { describe, expect, it } from "vitest"
import {
  findAdjacentNoteSnapTick,
  findNearestNoteSnapTick,
  type NoteSnapBar,
} from "./noteSnapGrid"

// Measure 0 uses 100-tick snap lines, measure 1 uses 200-tick lines.
// Measure starts are always snap lines.
const bars: NoteSnapBar[] = [
  { tick: 0, snapStepSec: 1, snapTicks: [100, 200, 300] },
  { tick: 400, snapStepSec: 2, snapTicks: [600] },
  { tick: 800, snapStepSec: 1, snapTicks: [900] },
  { tick: 1000, snapStepSec: 1, snapTicks: [] },
]

describe("findAdjacentNoteSnapTick", () => {
  it("uses the next measure's grid after a measure boundary", () => {
    // Moving right from measure 1's start must use measure 1's 200-tick step,
    // not measure 0's 100-tick step.
    expect(findAdjacentNoteSnapTick(400, 1, bars, 1000)).toBe(600)
    expect(findAdjacentNoteSnapTick(400, -1, bars, 1000)).toBe(300)
  })

  it("finds the next/previous grid line from an off-grid edge", () => {
    expect(findAdjacentNoteSnapTick(350, 1, bars, 1000)).toBe(400)
    expect(findAdjacentNoteSnapTick(350, -1, bars, 1000)).toBe(300)
    expect(findAdjacentNoteSnapTick(700, 1, bars, 1000)).toBe(800)
    expect(findAdjacentNoteSnapTick(700, -1, bars, 1000)).toBe(600)
  })

  it("moves one line in the requested direction when already on a line", () => {
    expect(findAdjacentNoteSnapTick(600, 1, bars, 1000)).toBe(800)
    expect(findAdjacentNoteSnapTick(600, -1, bars, 1000)).toBe(400)
    expect(findAdjacentNoteSnapTick(900, 1, bars, 1000)).toBe(1000)
  })

  it("returns null when there is no grid line in that direction", () => {
    expect(findAdjacentNoteSnapTick(0, -1, bars, 1000)).toBeNull()
    expect(findAdjacentNoteSnapTick(1000, 1, bars, 1000)).toBeNull()
    expect(findAdjacentNoteSnapTick(0, 1, bars, 1000)).toBe(100)
  })

  it("does not move an edge whose measure has no snap step", () => {
    const noSnapBars: NoteSnapBar[] = [
      { tick: 0, snapStepSec: 0, snapTicks: [] },
      { tick: 400, snapStepSec: 1, snapTicks: [] },
    ]
    expect(findAdjacentNoteSnapTick(100, 1, noSnapBars, 1000)).toBeNull()
  })

  it("finds the nearest grid line using the edge's own measure", () => {
    expect(findNearestNoteSnapTick(350, bars, 1000)).toBe(400)
    expect(findNearestNoteSnapTick(500, bars, 1000)).toBe(600)
    expect(findNearestNoteSnapTick(700, bars, 1000)).toBe(800)
    expect(findNearestNoteSnapTick(390, bars, 1000)).toBe(400)
  })
})
