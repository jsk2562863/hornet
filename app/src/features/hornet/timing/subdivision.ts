import {
  makeRational,
  rationalAdd,
  rationalCompare,
  rationalMul,
  rationalSub,
  type Rational,
} from "./rational"

/**
 * A split describes how one span is partitioned. "equal" and "tuplet" are
 * convenient shorthands; "ratios" keeps irregular groups (2+3+2) explicit.
 * A tuplet's inTimeOf value is musical metadata: the span itself is always the
 * full parent span, and the tuplet's notes divide that span equally.
 */
export type SubdivisionSplit =
  | { kind: "equal"; count: number }
  | { kind: "tuplet"; count: number; inTimeOf: number }
  | { kind: "ratios"; weights: number[] }

/**
 * A hierarchical rational split. Density is just an editing shorthand for
 * creating one of these nodes; it is not the whole representation. Children
 * correspond one-to-one with the parts produced by `split`.
 */
export type SubdivisionNode = {
  id: string
  split: SubdivisionSplit
  /** Undefined means every part is a leaf; otherwise length = parts. */
  children?: (SubdivisionNode | null)[]
}

export type SubdivisionBoundary = {
  offset: Rational
  depth: number
}

export const MAX_LOCAL_DENSITY = 64
export const MAX_SUBDIVISION_DEPTH = 8
/**
 * Rendering guard, not a musical limit. A malformed project must not be able
 * to explode the timeline into millions of lines.
 */
export const MAX_SUBDIVISION_GRID_LINES = 65_536

const isPositiveSafeInteger = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0

export const splitPartCount = (split: SubdivisionSplit): number => {
  switch (split.kind) {
    case "equal":
    case "tuplet":
      return split.count
    case "ratios":
      return split.weights.length
  }
}

const isValidSplit = (split: unknown): split is SubdivisionSplit => {
  if (typeof split !== "object" || split === null) return false
  const candidate = split as {
    kind?: unknown
    count?: unknown
    inTimeOf?: unknown
    weights?: unknown
  }
  switch (candidate.kind) {
    case "equal":
      return (
        isPositiveSafeInteger(candidate.count) &&
        (candidate.count as number) <= MAX_LOCAL_DENSITY
      )
    case "tuplet":
      return (
        isPositiveSafeInteger(candidate.count) &&
        (candidate.count as number) <= MAX_LOCAL_DENSITY &&
        isPositiveSafeInteger(candidate.inTimeOf) &&
        (candidate.inTimeOf as number) <= MAX_LOCAL_DENSITY
      )
    case "ratios": {
      if (!Array.isArray(candidate.weights)) return false
      if (
        candidate.weights.length === 0 ||
        candidate.weights.length > MAX_LOCAL_DENSITY
      ) {
        return false
      }
      let total = 0
      for (const weight of candidate.weights) {
        if (!isPositiveSafeInteger(weight)) return false
        total += weight
        if (!Number.isSafeInteger(total)) return false
      }
      return true
    }
    default:
      return false
  }
}

const countSubdivisionLines = (
  node: SubdivisionNode,
  limit: number,
): number => {
  const parts = splitPartCount(node.split)
  // Internal boundaries of this split plus every nested boundary.
  let total = Math.max(0, parts - 1)
  if (total > limit) return limit + 1
  for (const child of node.children ?? []) {
    if (child === null) continue
    total += countSubdivisionLines(child, limit - total)
    if (total > limit) return limit + 1
  }
  return total
}

const normalizeNode = (
  raw: unknown,
  depth: number,
): SubdivisionNode | null => {
  if (depth > MAX_SUBDIVISION_DEPTH) return null
  if (typeof raw !== "object" || raw === null) return null
  const candidate = raw as {
    id?: unknown
    split?: unknown
    children?: unknown
  }
  if (typeof candidate.id !== "string" || candidate.id.length === 0) {
    return null
  }
  if (!isValidSplit(candidate.split)) return null
  const split = candidate.split
  const parts = splitPartCount(split)

  if (candidate.children !== undefined && !Array.isArray(candidate.children)) {
    return null
  }
  const rawChildren = candidate.children as unknown[] | undefined
  if (rawChildren !== undefined && rawChildren.length !== parts) {
    return null
  }

  const node: SubdivisionNode = {
    id: candidate.id,
    split,
  }
  if (rawChildren !== undefined) {
    const children: (SubdivisionNode | null)[] = []
    for (const child of rawChildren) {
      if (child === null) {
        children.push(null)
        continue
      }
      const parsed = normalizeNode(child, depth + 1)
      if (parsed === null) return null
      children.push(parsed)
    }
    node.children = children
  }

  if (countSubdivisionLines(node, MAX_SUBDIVISION_GRID_LINES) > MAX_SUBDIVISION_GRID_LINES) {
    return null
  }
  return node
}

/**
 * Validate and copy a persisted subdivision node. Unknown fields are dropped.
 * Returns null for unsupported depths/densities or malformed structures.
 */
export const parseSubdivisionNode = (raw: unknown): SubdivisionNode | null => {
  const node = normalizeNode(raw, 0)
  if (node === null) return null
  return subdivisionIdsUnique(node) ? node : null
}

export const createEqualSubdivision = (
  id: string,
  count: number,
): SubdivisionNode => {
  if (!isPositiveSafeInteger(count) || count > MAX_LOCAL_DENSITY) {
    throw new RangeError(`subdivision count must be 1–${MAX_LOCAL_DENSITY}`)
  }
  return { id, split: { kind: "equal", count } }
}

export const createTupletSubdivision = (
  id: string,
  count: number,
  inTimeOf: number,
): SubdivisionNode => {
  if (
    !isPositiveSafeInteger(count) ||
    count > MAX_LOCAL_DENSITY ||
    !isPositiveSafeInteger(inTimeOf) ||
    inTimeOf > MAX_LOCAL_DENSITY
  ) {
    throw new RangeError(
      `tuplet values must be 1–${MAX_LOCAL_DENSITY}`,
    )
  }
  return { id, split: { kind: "tuplet", count, inTimeOf } }
}

export const createRatiosSubdivision = (
  id: string,
  weights: number[],
): SubdivisionNode => {
  if (
    weights.length === 0 ||
    weights.length > MAX_LOCAL_DENSITY ||
    weights.some((weight) => !isPositiveSafeInteger(weight))
  ) {
    throw new RangeError(
      `ratios must contain 1–${MAX_LOCAL_DENSITY} positive integers`,
    )
  }
  return { id, split: { kind: "ratios", weights: [...weights] } }
}

/**
 * Produce only the spans needed by the tree walker. The function intentionally
 * builds spans from the parent plus an exact rational scale instead of adding
 * one subdivision width repeatedly; that keeps a 64-way split from drifting
 * even before it reaches MIDI ticks.
 */
const splitSpans = (
  split: SubdivisionSplit,
  start: Rational,
  end: Rational,
): { from: Rational; to: Rational }[] => {
  const span = rationalSub(end, start)
  switch (split.kind) {
    case "equal":
    case "tuplet":
      return Array.from({ length: split.count }, (_, index) => ({
        from: rationalAdd(
          start,
          rationalMul(span, makeRational(index, split.count)),
        ),
        to: rationalAdd(
          start,
          rationalMul(span, makeRational(index + 1, split.count)),
        ),
      }))
    case "ratios": {
      const total = split.weights.reduce((sum, weight) => sum + weight, 0)
      const spans: { from: Rational; to: Rational }[] = []
      let cumulative = 0
      for (const weight of split.weights) {
        const from = rationalAdd(
          start,
          rationalMul(span, makeRational(cumulative, total)),
        )
        cumulative += weight
        const to = rationalAdd(
          start,
          rationalMul(span, makeRational(cumulative, total)),
        )
        spans.push({ from, to })
      }
      return spans
    }
  }
}

/**
 * Expand a subdivision tree into grid-line offsets. Endpoints of the supplied
 * scope are not included: callers already have measure/beat/scope boundaries.
 * Nested boundaries are returned at their actual musical position and include
 * a depth so the renderer can maintain a visual hierarchy.
 */
export const expandSubdivisionOffsets = (
  node: SubdivisionNode,
  start: Rational,
  end: Rational,
  depth = 0,
  output: SubdivisionBoundary[] = [],
): SubdivisionBoundary[] => {
  if (rationalCompare(start, end) >= 0) return output
  if (output.length > MAX_SUBDIVISION_GRID_LINES) return output
  const spans = splitSpans(node.split, start, end)
  for (let i = 1; i < spans.length; i += 1) {
    if (output.length >= MAX_SUBDIVISION_GRID_LINES) return output
    output.push({ offset: spans[i].from, depth })
  }
  for (let i = 0; i < spans.length; i += 1) {
    const child = node.children?.[i] ?? null
    if (child === null) continue
    expandSubdivisionOffsets(
      child,
      spans[i].from,
      spans[i].to,
      depth + 1,
      output,
    )
    if (output.length >= MAX_SUBDIVISION_GRID_LINES) return output
  }
  return output
}

export const subdivisionLineCount = (node: SubdivisionNode): number =>
  countSubdivisionLines(node, MAX_SUBDIVISION_GRID_LINES + 1)

export const subdivisionIdsUnique = (node: SubdivisionNode): boolean => {
  const seen = new Set<string>()
  const visit = (current: SubdivisionNode): boolean => {
    if (seen.has(current.id)) return false
    seen.add(current.id)
    for (const child of current.children ?? []) {
      if (child !== null && !visit(child)) return false
    }
    return true
  }
  return visit(node)
}
