import { describe, expect, it } from "vitest"
import { selectMeasureRange } from "./measureSelection"

describe("selectMeasureRange", () => {
  it("resets to one measure on a plain click", () => {
    expect([...selectMeasureRange(new Set([1, 2, 3]), 5, false)]).toEqual([5])
  })

  it("selects one measure when the current selection is empty", () => {
    expect([...selectMeasureRange(new Set(), 2, true)]).toEqual([2])
  })

  it("fills every measure between two non-contiguous clicks", () => {
    expect([...selectMeasureRange(new Set([1]), 4, true)]).toEqual([1, 2, 3, 4])
    expect([...selectMeasureRange(new Set([4]), 1, true)]).toEqual([1, 2, 3, 4])
  })

  it("keeps the full span when an already-selected middle measure is clicked", () => {
    expect([...selectMeasureRange(new Set([1, 2, 3, 4]), 2, true)]).toEqual([
      1, 2, 3, 4,
    ])
  })

  it("fills gaps when the existing selection is non-contiguous", () => {
    expect([...selectMeasureRange(new Set([1, 4]), 2, true)]).toEqual([
      1, 2, 3, 4,
    ])
  })
})
