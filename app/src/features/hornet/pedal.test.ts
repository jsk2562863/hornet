import { describe, expect, it } from "vitest"
import {
  buildPedalEventsForRanges,
  extractPedalIntervals,
  isPedalDownValue,
  pedalIntervalEventIds,
  pedalIntervalsToDirections,
  type PedalEvent,
} from "./pedal"

const ev = (id: number, tick: number, value: number): PedalEvent => ({
  id,
  tick,
  value,
})

describe("sustain pedal CC64 helpers", () => {
  it("treats values 0-63 as released and 64-127 as pressed", () => {
    expect(isPedalDownValue(0)).toBe(false)
    expect(isPedalDownValue(63)).toBe(false)
    expect(isPedalDownValue(64)).toBe(true)
    expect(isPedalDownValue(127)).toBe(true)
  })

  it("derives intervals while preserving original values and interior events", () => {
    const intervals = extractPedalIntervals([
      ev(1, 100, 127),
      ev(2, 200, 80), // repeated press while already down
      ev(3, 300, 0),
      ev(4, 300, 0), // redundant release while already released
      ev(5, 400, 64),
      ev(6, 500, 30),
    ])
    expect(intervals).toEqual([
      {
        startEventId: 1,
        endEventId: 3,
        startTick: 100,
        endTick: 300,
        startValue: 127,
        endValue: 0,
        interiorEventIds: [2],
      },
      {
        startEventId: 5,
        endEventId: 6,
        startTick: 400,
        endTick: 500,
        startValue: 64,
        endValue: 30,
        interiorEventIds: [],
      },
    ])
    expect(pedalIntervalEventIds(intervals[0])).toEqual([1, 2, 3])
  })

  it("keeps an open interval when the pedal is never released", () => {
    const intervals = extractPedalIntervals([ev(1, 10, 100)])
    expect(intervals[0]).toMatchObject({
      startEventId: 1,
      endEventId: null,
      startTick: 10,
      endTick: null,
    })
  })

  it("orders releases before presses at the same tick", () => {
    const intervals = extractPedalIntervals([
      ev(1, 0, 127),
      ev(2, 960, 0),
      ev(3, 960, 127),
      ev(4, 1920, 0),
    ])
    expect(
      intervals.map((interval) => [interval.startTick, interval.endTick]),
    ).toEqual([
      [0, 960],
      [960, 1920],
    ])
  })

  it("builds separate per-measure pairs with up-before-down at shared boundaries", () => {
    expect(
      buildPedalEventsForRanges([
        { startTick: 0, endTick: 1920 },
        { startTick: 1920, endTick: 3840 },
      ]),
    ).toEqual([
      { tick: 0, value: 127 },
      { tick: 1920, value: 0 },
      { tick: 1920, value: 127 },
      { tick: 3840, value: 0 },
    ])
    expect(
      buildPedalEventsForRanges([{ startTick: 100, endTick: 100 }]),
    ).toEqual([])
  })

  it("generates shared start/stop directions", () => {
    const intervals = extractPedalIntervals([
      ev(1, 0, 127),
      ev(2, 480, 0),
      ev(3, 960, 127),
    ])
    expect(pedalIntervalsToDirections(intervals, 1920)).toEqual([
      { type: "start", tick: 0, value: 127 },
      { type: "stop", tick: 480, value: 0 },
      { type: "start", tick: 960, value: 127 },
      { type: "stop", tick: 1920, value: 0 },
    ])
  })
})
