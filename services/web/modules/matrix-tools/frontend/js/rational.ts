/** An exact fraction in lowest terms with a positive denominator */
export type Rational = { readonly n: bigint; readonly d: bigint }

const abs = (a: bigint) => (a < 0n ? -a : a)

export function gcd(a: bigint, b: bigint): bigint {
  a = abs(a)
  b = abs(b)
  while (b) [a, b] = [b, a % b]
  return a
}

export function rational(n: bigint | number, d: bigint | number = 1n) {
  let num = BigInt(n)
  let den = BigInt(d)
  if (den === 0n) throw new RangeError('division by zero')
  if (den < 0n) {
    num = -num
    den = -den
  }
  const g = gcd(num, den)
  return { n: num / g, d: den / g } as Rational
}

export const ZERO = rational(0)
export const ONE = rational(1)

export const add = (a: Rational, b: Rational) =>
  rational(a.n * b.d + b.n * a.d, a.d * b.d)
export const neg = (a: Rational): Rational => ({ n: -a.n, d: a.d })
export const sub = (a: Rational, b: Rational) => add(a, neg(b))
export const mul = (a: Rational, b: Rational) => rational(a.n * b.n, a.d * b.d)
export const div = (a: Rational, b: Rational) => rational(a.n * b.d, a.d * b.n)
export const isZero = (a: Rational) => a.n === 0n
export const isOne = (a: Rational) => a.n === 1n && a.d === 1n
export const equal = (a: Rational, b: Rational) => a.n === b.n && a.d === b.d
export const sign = (a: Rational) => (a.n > 0n ? 1 : a.n < 0n ? -1 : 0)

export function rationalLatex({ n, d }: Rational) {
  if (d === 1n) return String(n)
  return `${n < 0n ? '-' : ''}\\frac{${abs(n)}}{${d}}`
}

/** For a term after another one: "+ 3" or "- \frac{1}{2}" */
export const signedLatex = (a: Rational, rest = '') => {
  const size =
    isOne(a.n < 0n ? neg(a) : a) && rest
      ? ''
      : rationalLatex(a.n < 0n ? neg(a) : a)
  return `${a.n < 0n ? '-' : '+'} ${size}${rest}`
}

const MAX_DIGITS = 30
const MAX_EXPONENT = 30

function decimal(text: string): Rational | null {
  const match = /^(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d{1,3}))?$/.exec(text)
  if (!match) return null
  const [, whole, fraction = '', power = '0'] = match
  const digits = whole + fraction
  const exponent = Number(power)
  if (!digits || digits.length > MAX_DIGITS) return null
  if (Math.abs(exponent) > MAX_EXPONENT) return null
  const shift = exponent - fraction.length
  const scale = 10n ** BigInt(Math.abs(shift))
  return shift >= 0
    ? rational(BigInt(digits) * scale)
    : rational(BigInt(digits), scale)
}

/**
 * The exact value of an integer, a decimal (0.25, 1.5e-3), or a fraction
 * (3/4, \frac{3}{4}), or null when the text is something else. Decimals
 * become the fraction they stand for: 0.1 is 1/10.
 */
export function parseRational(text: string): Rational | null {
  let rest = text.trim()
  let negative = false
  const signs = /^[+-]/.exec(rest)
  if (signs) {
    negative = signs[0] === '-'
    rest = rest.slice(1).trim()
  }
  const frac =
    /^\\[dt]?frac\s*(?:\{([^{}]*)\}|(\d))\s*(?:\{([^{}]*)\}|(\d))$/.exec(rest)
  let value: Rational | null
  if (frac) {
    const top = parseSigned(frac[1] ?? frac[2])
    const bottom = parseSigned(frac[3] ?? frac[4])
    value = top && bottom && !isZero(bottom) ? div(top, bottom) : null
  } else {
    const parts = rest.split('/').map(part => part.trim())
    if (parts.length > 2) return null
    const top = decimal(parts[0])
    const bottom =
      parts.length === 2
        ? parseSigned(parts[1].replace(/^\((.*)\)$/, '$1'))
        : ONE
    value = top && bottom && !isZero(bottom) ? div(top, bottom) : null
  }
  return value && negative ? neg(value) : value
}

function parseSigned(text: string) {
  const match = /^\s*([+-]?)\s*(\S*)\s*$/.exec(text)
  const value = match && decimal(match[2])
  return value && match[1] === '-' ? neg(value) : value
}
