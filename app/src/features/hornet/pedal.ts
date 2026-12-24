/**
 * Sustain pedal (MIDI CC64) helpers.
 *
 * The single source of truth is the track's controller events. These helpers
 * only derive editable intervals and direction markers; they never keep a
 * separate persisted copy of the pedal state.
 */
export const SUSTAIN_CONTROLLER_TYPE = 64
export const PEDAL_DOWN_VALUE = 127
export const PEDAL_UP_VALUE = 0

export type PedalEvent = {
  id: number
  /** Content tick (not seconds). */
  tick: number
  value: number
}

export type PedalInterval = {
  /** Identity of the interval: the CC64 event that pressed the pedal. */
  startEventId: number
  endEventId: number | null
  startTick: number
  /** null when the pedal is still down at the end of the track. */
  endTick: number | null
  startValue: number
  endValue: number | null
  /** Repeated CC64 events while the pedal is already down. */
  interiorEventIds: number[]
}

export type PedalDirection = {
  type: "start" | "stop"
  tick: number
  value: number
}

export type PedalEventSpec = {
  tick: number
  value: number
}

export const isPedalDownValue = (value: number): boolean => value >= 64

export const extractPedalIntervals = (
  events: readonly PedalEvent[],
): PedalInterval[] => {
  // Releases sort before presses at the same tick so quick "separate per
  // measure" pairs (up at the boundary followed by the next down) stay
  // separate and the sounding state is pressed after the boundary.
  const sorted = [...events].sort((a, b) => {
    if (a.tick !== b.tick) return a.tick - b.tick
    const aDown = isPedalDownValue(a.value) ? 1 : 0
    const bDown = isPedalDownValue(b.value) ? 1 : 0
    if (aDown !== bDown) return aDown - bDown
    return a.id - b.id
  })

  const intervals: PedalInterval[] = []
  let current: {
    startEventId: number
    startTick: number
    startValue: number
    interiorEventIds: number[]
  } | null = null

  for (const event of sorted) {
    if (isPedalDownValue(event.value)) {
      if (current === null) {
        current = {
          startEventId: event.id,
          startTick: event.tick,
          startValue: event.value,
          interiorEventIds: [],
        }
      } else {
        current.interiorEventIds.push(event.id)
      }
      continue
    }
    if (current !== null) {
      intervals.push({
        ...current,
        endEventId: event.id,
        endTick: event.tick,
        endValue: event.value,
      })
      current = null
    }
  }
  if (current !== null) {
    intervals.push({
      ...current,
      endEventId: null,
      endTick: null,
      endValue: null,
    })
  }
  return intervals
}

/** All CC64 events that belong to one interval (boundaries + redundant presses). */
export const pedalIntervalEventIds = (interval: PedalInterval): number[] => {
  const ids = new Set<number>([interval.startEventId])
  for (const id of interval.interiorEventIds) ids.add(id)
  if (interval.endEventId !== null) ids.add(interval.endEventId)
  return [...ids]
}

/**
 * Shared start/stop representation for future MusicXML export. An open
 * interval gets a stop at openEndTick when the caller supplies one.
 */
export const pedalIntervalsToDirections = (
  intervals: readonly PedalInterval[],
  openEndTick?: number,
): PedalDirection[] => {
  const directions: PedalDirection[] = []
  for (const interval of intervals) {
    directions.push({
      type: "start",
      tick: interval.startTick,
      value: interval.startValue,
    })
    if (interval.endTick !== null) {
      directions.push({
        type: "stop",
        tick: interval.endTick,
        value: interval.endValue ?? PEDAL_UP_VALUE,
      })
    } else if (openEndTick !== undefined) {
      directions.push({
        type: "stop",
        tick: openEndTick,
        value: PEDAL_UP_VALUE,
      })
    }
  }
  return directions.sort((a, b) => {
    if (a.tick !== b.tick) return a.tick - b.tick
    // stop before start at the same tick, matching interval extraction
    return a.type === b.type ? 0 : a.type === "stop" ? -1 : 1
  })
}

/**
 * Build canonical down/up event specs for one or more ranges. Events at a
 * shared boundary are emitted up-before-down so each range stays a separate
 * pressed interval in both playback order and the derived lane.
 */
export const buildPedalEventsForRanges = (
  ranges: readonly { startTick: number; endTick: number }[],
): PedalEventSpec[] => {
  const events: PedalEventSpec[] = []
  for (const range of ranges) {
    const startTick = Math.max(0, Math.round(range.startTick))
    const endTick = Math.max(0, Math.round(range.endTick))
    if (!(endTick > startTick)) continue
    events.push({ tick: startTick, value: PEDAL_DOWN_VALUE })
    events.push({ tick: endTick, value: PEDAL_UP_VALUE })
  }
  return events.sort((a, b) => {
    if (a.tick !== b.tick) return a.tick - b.tick
    return a.value - b.value
  })
}
