import { describe, expect, it } from "vitest"
import { EventScheduler } from "./EventScheduler"

describe("EventScheduler", () => {
  it("readNextEvents", () => {
    const events = [{ tick: 0 }, { tick: 100 }, { tick: 110 }]
    const s = new EventScheduler(
      {
        timebase: 480,
        endOfSong: 999999,
        getEvents: (start, end) => filterEventsWithRange(events, start, end),
        getCurrentStateEvents: () => [],
      },
      () => [],
      () => [],
      0,
      100,
    )

    // The first event is read within the look ahead time
    {
      const { events: result } = s.readNextEvents(120, 0)
      expect(result.length).toBe(1)
      expect(result[0].timestamp).toBe(0)
      expect(result[0].event).toBe(events[0])
    }

    // No events are returned if no time has passed since the last read
    {
      const { events: result } = s.readNextEvents(120, 0)
      expect(result.length).toBe(0)
    }

    // Subsequent events are returned after time has passed
    {
      const { events: result } = s.readNextEvents(120, 120)
      expect(result.length).toBe(2)
      expect(result[0].event).toBe(events[1])
      expect(result[0].timestamp).toBe(120)
      expect(result[1].event).toBe(events[2])
      expect(result[1].timestamp).toBe(120)
    }
  })

  it("exposes the actual playback tick separately from the look-ahead tick", () => {
    const events = [{ tick: 0 }]
    const s = new EventScheduler(
      {
        timebase: 480,
        endOfSong: 999999,
        getEvents: (start, end) => filterEventsWithRange(events, start, end),
        getCurrentStateEvents: () => [],
      },
      () => [],
      () => [],
      0,
      100,
    )

    s.readNextEvents(120, 0)
    expect(s.currentTick).toBe(0)
    expect(s.scheduledTick).toBeGreaterThan(0)

    s.readNextEvents(120, 50)
    expect(s.currentTick).toBeGreaterThan(0)
    expect(s.currentTick).toBeLessThan(s.scheduledTick)
  })

  it("reports the scheduling window and clock tick for a normal read", () => {
    const events = [{ tick: 0 }, { tick: 100 }]
    const s = new EventScheduler(
      {
        timebase: 480,
        endOfSong: 999999,
        getEvents: (start, end) => filterEventsWithRange(events, start, end),
        getCurrentStateEvents: () => [],
      },
      () => [],
      () => [],
      0,
      100,
    )

    const result = s.readNextEvents(120, 0)
    expect(result.windowStartTick).toBe(0)
    expect(result.windowEndTick).toBe(s.scheduledTick)
    expect(result.nowTick).toBe(0)
    expect(result.currentTick).toBe(0)
    expect(result.jump).toBeNull()
  })
})

const filterEventsWithRange = <T extends { tick: number }>(
  events: T[],
  start: number,
  end: number,
): T[] => events.filter((e) => e.tick >= start && e.tick < end)
