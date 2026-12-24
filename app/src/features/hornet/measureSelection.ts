/**
 * Ctrl+clicking measures selects the whole span between the clicked measure
 * and the current measure selection. Measure selection is intentionally
 * contiguous; use a plain click to reset it to one measure.
 */
export const selectMeasureRange = (
  current: ReadonlySet<number>,
  measure: number,
  additive: boolean,
): Set<number> => {
  if (!additive || current.size === 0) {
    return new Set([measure])
  }
  let first = measure
  let last = measure
  for (const selected of current) {
    if (selected < first) {
      first = selected
    }
    if (selected > last) {
      last = selected
    }
  }
  const next = new Set<number>()
  for (let m = first; m <= last; m += 1) {
    next.add(m)
  }
  return next
}
