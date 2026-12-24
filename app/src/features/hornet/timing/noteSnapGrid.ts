/**
 * Minimal measure projection needed by keyboard note movement.
 * `tick` and `snapTicks` are content-tick positions derived from the
 * independent measure grid, so keyboard edits must follow the measure that
 * actually contains the edited note edge instead of the editing cursor.
 */
export type NoteSnapBar = {
  tick: number
  snapStepSec: number
  snapTicks: readonly number[]
}

type LocalSnapGrid = {
  edgeBar: NoteSnapBar
  gridTicks: number[]
}

const getLocalSnapGrid = (
  edgeTick: number,
  bars: readonly NoteSnapBar[],
  totalTicks: number,
): LocalSnapGrid | null => {
  if (bars.length === 0) {
    return null
  }

  // Last measure whose start is at or before the edge. If the edge lies
  // before the first measure, use the first measure so a rightward move can
  // reach its start line.
  let edgeBarIndex = 0
  let low = 0
  let high = bars.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (bars[middle].tick <= edgeTick) {
      edgeBarIndex = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }

  const edgeBar = bars[edgeBarIndex]
  if (!(edgeBar.snapStepSec > 0)) {
    return null
  }

  const candidates = new Set<number>()
  const addCandidate = (tick: number) => {
    if (!Number.isFinite(tick)) {
      return
    }
    const rounded = Math.round(tick)
    if (rounded >= 0 && rounded <= totalTicks) {
      candidates.add(rounded)
    }
  }

  const from = Math.max(0, edgeBarIndex - 1)
  const to = Math.min(bars.length - 1, edgeBarIndex + 1)
  for (let index = from; index <= to; index += 1) {
    const bar = bars[index]
    addCandidate(bar.tick)
    for (const snapTick of bar.snapTicks) {
      addCandidate(snapTick)
    }
    const nextBar = bars[index + 1]
    if (nextBar !== undefined) {
      addCandidate(nextBar.tick)
    }
  }

  const gridTicks = [...candidates].sort((a, b) => a - b)
  return { edgeBar, gridTicks }
}

/**
 * Find the next/previous snap line on the project's per-measure grid.
 * Measure boundaries are always grid lines. Only a local neighbourhood of
 * measures is needed, so keyboard nudges do not scan the whole project.
 */
export const findAdjacentNoteSnapTick = (
  edgeTick: number,
  direction: -1 | 1,
  bars: readonly NoteSnapBar[],
  totalTicks: number,
): number | null => {
  const grid = getLocalSnapGrid(edgeTick, bars, totalTicks)
  if (grid === null) {
    return null
  }
  const { gridTicks } = grid
  if (direction > 0) {
    return gridTicks.find((tick) => tick > edgeTick) ?? null
  }
  for (let index = gridTicks.length - 1; index >= 0; index -= 1) {
    if (gridTicks[index] < edgeTick) {
      return gridTicks[index]
    }
  }
  return null
}

/**
 * Nearest snap line on the same per-measure grid, using round-half-up so the
 * explicit X snap and drag snapping choose the same line at a midpoint.
 */
export const findNearestNoteSnapTick = (
  edgeTick: number,
  bars: readonly NoteSnapBar[],
  totalTicks: number,
): number | null => {
  const grid = getLocalSnapGrid(edgeTick, bars, totalTicks)
  if (grid === null || grid.gridTicks.length === 0) {
    return null
  }
  let nearest = grid.gridTicks[0]
  let bestDistance = Infinity
  for (const tick of grid.gridTicks) {
    const distance = Math.abs(tick - edgeTick)
    if (
      distance < bestDistance ||
      (distance === bestDistance && tick > nearest)
    ) {
      nearest = tick
      bestDistance = distance
    }
  }
  return nearest
}
