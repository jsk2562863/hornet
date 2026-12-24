/**
 * Exact rational arithmetic for musical grid positions.
 *
 * The MIDI layer keeps integer ticks. Hornet's measure grid deliberately does
 * not: beat and local subdivision positions are rational, so tuplets and
 * nested splits never have to be rounded into 480-PPQ ticks until they are
 * projected onto the existing content timeline.
 */
export type Rational = Readonly<{
  numerator: number
  denominator: number
}>

export const ZERO: Rational = { numerator: 0, denominator: 1 }
export const ONE: Rational = { numerator: 1, denominator: 1 }

const gcd = (a: number, b: number): number => {
  let x = Math.abs(a)
  let y = Math.abs(b)
  while (y !== 0) {
    const t = x % y
    x = y
    y = t
  }
  return x
}

const requireSafeInteger = (value: number, name: string) => {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer`)
  }
}

/** Create a normalized rational. The denominator must be non-zero. */
export const makeRational = (numerator: number, denominator = 1): Rational => {
  requireSafeInteger(numerator, "numerator")
  requireSafeInteger(denominator, "denominator")
  if (denominator === 0) {
    throw new RangeError("denominator must not be zero")
  }
  if (denominator < 0) {
    numerator = -numerator
    denominator = -denominator
  }
  const divisor = gcd(numerator, denominator)
  return {
    numerator: numerator / divisor,
    denominator: denominator / divisor,
  }
}

export const isRational = (value: unknown): value is Rational => {
  if (typeof value !== "object" || value === null) return false
  const candidate = value as {
    numerator?: unknown
    denominator?: unknown
  }
  return (
    Number.isSafeInteger(candidate.numerator) &&
    Number.isSafeInteger(candidate.denominator) &&
    (candidate.denominator as number) > 0
  )
}

export const rationalAdd = (a: Rational, b: Rational): Rational => {
  // Reduce before multiplying so ordinary grid arithmetic stays well inside
  // Number.MAX_SAFE_INTEGER even for densely nested tuplets.
  const shared = gcd(a.denominator, b.denominator)
  const aScale = b.denominator / shared
  const bScale = a.denominator / shared
  const numerator = a.numerator * aScale + b.numerator * bScale
  const denominator = a.denominator * aScale
  return makeRational(numerator, denominator)
}

export const rationalSub = (a: Rational, b: Rational): Rational =>
  rationalAdd(a, { numerator: -b.numerator, denominator: b.denominator })

export const rationalMul = (a: Rational, b: Rational): Rational => {
  const first = gcd(Math.abs(a.numerator), b.denominator)
  const second = gcd(Math.abs(b.numerator), a.denominator)
  const numerator = (a.numerator / first) * (b.numerator / second)
  const denominator = (a.denominator / second) * (b.denominator / first)
  return makeRational(numerator, denominator)
}

export const rationalDiv = (a: Rational, b: Rational): Rational => {
  if (b.numerator === 0) {
    throw new RangeError("cannot divide by zero")
  }
  return rationalMul(a, { numerator: b.denominator, denominator: b.numerator })
}

/** multiply by a safe integer without going through a temporary rational. */
export const rationalScale = (value: Rational, factor: number): Rational => {
  requireSafeInteger(factor, "factor")
  return rationalMul(value, { numerator: factor, denominator: 1 })
}

export const rationalCompare = (a: Rational, b: Rational): -1 | 0 | 1 => {
  const left = a.numerator * b.denominator
  const right = b.numerator * a.denominator
  if (Number.isSafeInteger(left) && Number.isSafeInteger(right)) {
    return left === right ? 0 : left < right ? -1 : 1
  }
  // Extreme rationals have no exact representation in a Number cross-product.
  // Falling back to division keeps comparisons usable instead of overflowing.
  const leftValue = a.numerator / a.denominator
  const rightValue = b.numerator / b.denominator
  return leftValue === rightValue ? 0 : leftValue < rightValue ? -1 : 1
}

export const rationalEqual = (a: Rational, b: Rational): boolean =>
  a.numerator === b.numerator && a.denominator === b.denominator

export const rationalMin = (a: Rational, b: Rational): Rational =>
  rationalCompare(a, b) <= 0 ? a : b

export const rationalMax = (a: Rational, b: Rational): Rational =>
  rationalCompare(a, b) >= 0 ? a : b

export const rationalToNumber = (value: Rational): number =>
  value.numerator / value.denominator

export const rationalIsInteger = (value: Rational): boolean =>
  value.denominator === 1

export const rationalToString = (value: Rational): string =>
  value.denominator === 1
    ? String(value.numerator)
    : `${value.numerator}/${value.denominator}`

/**
 * Best rational approximation with a bounded denominator used when an audio
 * second value is converted back into grid space. Grid -> audio is exact
 * rational interpolation; audio -> grid is necessarily an approximation
 * because anchors are stored as seconds.
 */
export const approximateRational = (
  value: number,
  maxDenominator = 1_000_000,
): Rational => {
  if (!Number.isFinite(value)) {
    throw new RangeError("cannot approximate a non-finite value")
  }
  if (value === 0) return ZERO
  if (!Number.isSafeInteger(maxDenominator) || maxDenominator < 1) {
    throw new RangeError("maxDenominator must be a positive safe integer")
  }

  const sign = value < 0 ? -1 : 1
  let remaining = Math.abs(value)
  let previousNumerator = 0
  let currentNumerator = 1
  let previousDenominator = 1
  let currentDenominator = 0

  for (let i = 0; i < 64; i += 1) {
    const whole = Math.floor(remaining)
    const nextNumerator = whole * currentNumerator + previousNumerator
    const nextDenominator = whole * currentDenominator + previousDenominator
    if (
      !Number.isSafeInteger(nextNumerator) ||
      !Number.isSafeInteger(nextDenominator) ||
      nextDenominator > maxDenominator
    ) {
      break
    }
    previousNumerator = currentNumerator
    currentNumerator = nextNumerator
    previousDenominator = currentDenominator
    currentDenominator = nextDenominator
    const fraction = remaining - whole
    if (fraction < 1e-12) break
    remaining = 1 / fraction
  }

  if (currentDenominator === 0) {
    return makeRational(sign, 1)
  }
  return makeRational(sign * currentNumerator, currentDenominator)
}
