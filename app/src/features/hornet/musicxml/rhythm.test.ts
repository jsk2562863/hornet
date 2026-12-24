import { describe, expect, it } from "vitest"
import { makeRational, rationalAdd } from "../timing"
import { decomposeDuration } from "./rhythm"

const r = (numerator: number, denominator = 1) =>
  makeRational(numerator, denominator)

describe("MusicXML rhythm spelling", () => {
  it("prefers dotted and double-dotted values when they fit", () => {
    expect(decomposeDuration(r(0), r(3, 2), r(4), r(1, 4))).toEqual([
      { type: "quarter", dots: 1, duration: r(3, 2) },
    ])
    expect(decomposeDuration(r(0), r(7, 4), r(4), r(1, 4))).toEqual([
      { type: "quarter", dots: 2, duration: r(7, 4) },
    ])
  })

  it("splits off-beat durations for the caller to tie", () => {
    expect(decomposeDuration(r(1), r(3, 2), r(4), r(1, 4))).toEqual([
      { type: "quarter", dots: 0, duration: r(1) },
      { type: "eighth", dots: 0, duration: r(1, 2) },
    ])
    expect(decomposeDuration(r(5, 4), r(3, 4), r(4), r(1, 4))).toEqual([
      { type: "16th", dots: 0, duration: r(1, 4) },
      { type: "eighth", dots: 0, duration: r(1, 2) },
    ])
  })

  it("keeps triplet durations exact", () => {
    expect(decomposeDuration(r(1, 6), r(1, 6), r(4), r(1, 6))).toEqual([
      {
        type: "16th",
        dots: 0,
        duration: r(1, 6),
        timeModification: { actualNotes: 3, normalNotes: 2 },
      },
    ])
  })

  it("returns pieces that sum to the exact requested duration", () => {
    const values = decomposeDuration(r(5, 4), r(3, 4), r(4), r(1, 4))
    const sum = values.reduce(
      (total, value) => rationalAdd(total, value.duration),
      r(0),
    )
    expect(sum).toEqual(r(3, 4))
  })

  it("stays on the source grid instead of leaving a tiny residual", () => {
    // A dotted 16th would be 3/8 of a quarter and would leave 1/8 to tie;
    // two 16ths are the conventional spelling for a 16th-grid slice.
    expect(decomposeDuration(r(3, 4), r(1, 2), r(4), r(1, 4))).toEqual([
      { type: "16th", dots: 0, duration: r(1, 4) },
      { type: "16th", dots: 0, duration: r(1, 4) },
    ])
  })

  it("uses only the grid's own tuplet level on a triplet grid", () => {
    const values = decomposeDuration(r(0), r(2, 3), r(4), r(1, 6))
    expect(values).toEqual([
      {
        type: "16th",
        dots: 0,
        duration: r(1, 6),
        timeModification: { actualNotes: 3, normalNotes: 2 },
      },
      {
        type: "16th",
        dots: 0,
        duration: r(1, 6),
        timeModification: { actualNotes: 3, normalNotes: 2 },
      },
      {
        type: "16th",
        dots: 0,
        duration: r(1, 6),
        timeModification: { actualNotes: 3, normalNotes: 2 },
      },
      {
        type: "16th",
        dots: 0,
        duration: r(1, 6),
        timeModification: { actualNotes: 3, normalNotes: 2 },
      },
    ])
  })
})
