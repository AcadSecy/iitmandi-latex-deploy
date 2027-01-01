// Exact partial derivatives, written as short as a person would write them

import type { Expression, FunctionName } from './expression'

const number = (value: number): Expression => ({
  type: 'number',
  text: String(value),
  value,
})
const ZERO = number(0)
const ONE = number(1)

const isNumber = (
  one: Expression
): one is Extract<Expression, { type: 'number' }> => one.type === 'number'
const is = (one: Expression, value: number) =>
  isNumber(one) && one.value === value

// The smallest way to tell whether two parts are the same
const keyOf = (one: Expression): string => {
  switch (one.type) {
    case 'number':
      return String(one.value)
    case 'constant':
      return `#${one.name}`
    case 'name':
      return one.name
    case 'minus':
      return `-(${keyOf(one.of)})`
    case 'function':
      return `${one.name}(${keyOf(one.of)})`
    default:
      return `(${keyOf(one.a)} ${one.type} ${keyOf(one.b)})`
  }
}

/** Number times factors, each with its power */
type Product = {
  /** As a fraction, so that 1/2 stays 1/2 */
  top: number
  bottom: number
  factors: { base: Expression; power: Expression }[]
}

const isWhole = (value: number) => Number.isSafeInteger(value)

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a))

function reduced(top: number, bottom: number) {
  if (bottom < 0) [top, bottom] = [-top, -bottom]
  if (isWhole(top) && isWhole(bottom)) {
    const divisor = gcd(top, bottom) || 1
    return { top: top / divisor, bottom: bottom / divisor }
  }
  // without the noise of multiplying decimals
  return { top: Number(top.toPrecision(12)), bottom }
}

/** a + b for powers, where numbers add up */
function addPowers(a: Expression, b: Expression): Expression {
  const [x, y] = [fraction(a), fraction(b)]
  if (!x || !y) return sum(a, b)
  return written(x.top * y.bottom + y.top * x.bottom, x.bottom * y.bottom)
}

function written(top: number, bottom: number): Expression {
  const value = reduced(top, bottom)
  if (value.bottom === 1) return number(value.top)
  return { type: 'quotient', a: number(value.top), b: number(value.bottom) }
}

/** 2, -3, 1/2 and the power 0.5 as fractions; null for anything else */
function fraction(one: Expression): Pick<Product, 'top' | 'bottom'> | null {
  if (isNumber(one)) {
    const bottom = [1, 2, 4].find(size => isWhole(one.value * size))
    return bottom
      ? reduced(one.value * bottom, bottom)
      : { top: one.value, bottom: 1 }
  }
  if (one.type === 'minus') {
    const inner = fraction(one.of)
    return inner && { top: -inner.top, bottom: inner.bottom }
  }
  if (one.type === 'quotient' && isNumber(one.a) && isNumber(one.b)) {
    return one.b.value === 0 ? null : reduced(one.a.value, one.b.value)
  }
  return null
}

function takeApart(one: Expression): Product {
  const whole = { top: 1, bottom: 1 }
  // a factor such as 2.5 stays a decimal number
  if (isNumber(one)) return { top: one.value, bottom: 1, factors: [] }
  const value = fraction(one)
  if (value) return { ...value, factors: [] }
  switch (one.type) {
    case 'minus': {
      const inner = takeApart(one.of)
      return { ...inner, top: -inner.top }
    }
    case 'product':
      return times(takeApart(one.a), takeApart(one.b))
    case 'quotient':
      return times(takeApart(one.a), inverse(takeApart(one.b)))
    case 'function':
      if (one.name === 'sqrt') {
        return (
          raise(takeApart(one.of), written(1, 2)) ??
          alone(one.of, written(1, 2))
        )
      }
      return { ...whole, factors: [{ base: one, power: ONE }] }
    case 'power':
      return raise(takeApart(one.a), one.b) ?? alone(one.a, one.b)
    default:
      return { ...whole, factors: [{ base: one, power: ONE }] }
  }
}

const alone = (base: Expression, power: Expression): Product => ({
  top: 1,
  bottom: 1,
  factors: [{ base, power }],
})

const inverse = ({ top, bottom, factors }: Product): Product => ({
  ...reduced(bottom, top),
  factors: factors.map(({ base, power }) => ({ base, power: negative(power) })),
})

function times(a: Product, b: Product): Product {
  const factors = a.factors.map(factor => ({ ...factor }))
  for (const { base, power } of b.factors) {
    const same = factors.find(factor => keyOf(factor.base) === keyOf(base))
    if (same) same.power = addPowers(same.power, power)
    else factors.push({ base, power })
  }
  return {
    ...reduced(a.top * b.top, a.bottom * b.bottom),
    factors: factors.filter(({ power }) => !is(power, 0)),
  }
}

/** A product to a whole power goes into its factors; null when it can't */
function raise(product: Product, power: Expression): Product | null {
  const exponent = fraction(power)
  if (!exponent) return null
  const isWholePower = exponent.bottom === 1 && Math.abs(exponent.top) <= 20
  // (x^2)^(1/2) is no x, and (-x)^(1/2) has to stay together
  if (!isWholePower) {
    const isPlain =
      product.top === 1 &&
      product.bottom === 1 &&
      product.factors.length === 1 &&
      is(product.factors[0].power, 1)
    return isPlain
      ? { ...product, factors: [{ base: product.factors[0].base, power }] }
      : null
  }
  const n = exponent.top
  const factors: Product['factors'] = []
  for (const factor of product.factors) {
    const own = fraction(factor.power)
    if (!own) return null
    factors.push({
      base: factor.base,
      power: written(own.top * n, own.bottom),
    })
  }
  const [top, bottom] =
    n < 0 ? [product.bottom, product.top] : [product.top, product.bottom]
  return {
    ...reduced(top ** Math.abs(n), bottom ** Math.abs(n)),
    factors: factors.filter(({ power }) => !is(power, 0)),
  }
}

const negative = (one: Expression): Expression => {
  const value = fraction(one)
  if (value) return written(-value.top, value.bottom)
  return one.type === 'minus' ? one.of : { type: 'minus', of: one }
}

/** One fraction, with what has a negative power below the line */
function putTogether({ top, bottom, factors }: Product): Expression {
  if (top === 0) return ZERO
  const above: Expression[] = []
  const below: Expression[] = []
  // pi, then names, then roots and functions
  const order = ({ base }: Product['factors'][number]) =>
    base.type === 'constant' ? 0 : base.type === 'name' ? 1 : 2
  const sorted = [...factors].sort((a, b) => order(a) - order(b))
  for (const { base, power } of sorted) {
    const value = fraction(power)
    const isBelow = value ? value.top < 0 : power.type === 'minus'
    const size = isBelow ? negative(power) : power
    ;(isBelow ? below : above).push(
      is(size, 1)
        ? base
        : is2(size)
          ? { type: 'function', name: 'sqrt', of: base }
          : { type: 'power', a: base, b: size }
    )
  }
  const size = Math.abs(top)
  const line = (value: number, parts: Expression[]) =>
    (value === 1 && parts.length > 0
      ? parts
      : [number(value), ...parts]
    ).reduce((a, b) => ({ type: 'product', a, b }))
  const isOne = bottom === 1 && below.length === 0
  const whole: Expression = isOne
    ? line(size, above)
    : { type: 'quotient', a: line(size, above), b: line(bottom, below) }
  return top < 0 ? { type: 'minus', of: whole } : whole
}

const is2 = (power: Expression) => {
  const value = fraction(power)
  return value?.top === 1 && value.bottom === 2
}

const multiply = (...parts: Expression[]): Expression =>
  putTogether(parts.map(takeApart).reduce(times))

const divide = (a: Expression, b: Expression): Expression =>
  putTogether(times(takeApart(a), inverse(takeApart(b))))

function sum(a: Expression, b: Expression): Expression {
  if (is(a, 0)) return b
  if (is(b, 0)) return a
  const [x, y] = [takeApart(a), takeApart(b)]
  const keys = [x, y].map(product =>
    keyOf(putTogether({ ...product, top: 1, bottom: 1 }))
  )
  if (keys[0] === keys[1]) {
    return putTogether({
      ...reduced(x.top * y.bottom + y.top * x.bottom, x.bottom * y.bottom),
      factors: x.factors,
    })
  }
  if (y.top < 0) {
    return { type: 'difference', a, b: putTogether({ ...y, top: -y.top }) }
  }
  if (x.top < 0) {
    return { type: 'difference', a: b, b: putTogether({ ...x, top: -x.top }) }
  }
  return { type: 'sum', a, b }
}

const call = (name: FunctionName, of: Expression): Expression => ({
  type: 'function',
  name,
  of,
})
const square = (of: Expression): Expression => ({
  type: 'power',
  a: of,
  b: number(2),
})

/** The derivative of each function at u */
const OUTER: Record<FunctionName, (u: Expression) => Expression> = {
  sin: u => call('cos', u),
  cos: u => negative(call('sin', u)),
  tan: u => divide(ONE, square(call('cos', u))),
  asin: u => divide(ONE, call('sqrt', sum(ONE, negative(square(u))))),
  acos: u => negative(divide(ONE, call('sqrt', sum(ONE, negative(square(u)))))),
  atan: u => divide(ONE, sum(ONE, square(u))),
  sinh: u => call('cosh', u),
  cosh: u => call('sinh', u),
  tanh: u => divide(ONE, square(call('cosh', u))),
  exp: u => call('exp', u),
  ln: u => divide(ONE, u),
  log10: u => divide(ONE, multiply(u, call('ln', number(10)))),
  sqrt: u => divide(ONE, multiply(number(2), call('sqrt', u))),
  abs: u => divide(u, call('abs', u)),
}

const uses = (one: Expression, name: string): boolean => {
  switch (one.type) {
    case 'number':
    case 'constant':
      return false
    case 'name':
      return one.name === name
    case 'minus':
    case 'function':
      return uses(one.of, name)
    default:
      return uses(one.a, name) || uses(one.b, name)
  }
}

export function derivative(one: Expression, name: string): Expression {
  if (!uses(one, name)) return ZERO
  switch (one.type) {
    case 'number':
    case 'constant':
      return ZERO
    case 'name':
      return ONE
    case 'minus':
      return negativeOf(derivative(one.of, name))
    case 'sum':
      return sum(derivative(one.a, name), derivative(one.b, name))
    case 'difference':
      return sum(derivative(one.a, name), negativeOf(derivative(one.b, name)))
    case 'product':
      if (!uses(one.a, name)) return multiply(one.a, derivative(one.b, name))
      if (!uses(one.b, name)) return multiply(derivative(one.a, name), one.b)
      return sum(
        multiply(derivative(one.a, name), one.b),
        multiply(one.a, derivative(one.b, name))
      )
    case 'quotient':
      if (!uses(one.b, name)) return divide(derivative(one.a, name), one.b)
      if (!uses(one.a, name)) {
        return multiply(
          number(-1),
          divide(one.a, square(one.b)),
          derivative(one.b, name)
        )
      }
      return divide(
        sum(
          multiply(derivative(one.a, name), one.b),
          negativeOf(multiply(one.a, derivative(one.b, name)))
        ),
        square(one.b)
      )
    case 'function':
      return multiply(OUTER[one.name](one.of), derivative(one.of, name))
    case 'power': {
      const { a, b } = one
      if (!uses(b, name)) {
        const less = addPowers(b, number(-1))
        const rest: Expression = { type: 'power', a, b: less }
        return multiply(b, rest, derivative(a, name))
      }
      const isE = a.type === 'constant' && a.name === 'e'
      const growth = isE
        ? derivative(b, name)
        : multiply(call('ln', a), derivative(b, name))
      if (!uses(a, name)) return multiply(one, growth)
      return multiply(
        one,
        sum(growth, divide(multiply(b, derivative(a, name)), a))
      )
    }
  }
}

const negativeOf = (one: Expression): Expression => {
  const product = takeApart(one)
  return putTogether({ ...product, top: -product.top })
}
