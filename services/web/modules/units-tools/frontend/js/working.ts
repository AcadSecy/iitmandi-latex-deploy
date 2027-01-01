// Writes the result of an error calculation, or the whole way to it, as LaTeX

import {
  Digits,
  labNumber,
  LabNumber,
} from '../../../line-fit/frontend/js/lab-numbers'
import type { Formula } from './expression'
import { expressionLatex, nameLatex } from './expression-latex'
import type { ReadRow } from './measured-rows'
import type { Propagated } from './propagation'
import { Look, quantityLatex, quantityPreview, Value } from './quantity'
import type { Unit } from './unit-names'

export type ErrorSign = 'Delta' | 'sigma'

export type Work = {
  /** The name of the result */
  name: string
  formula: Formula
  rows: ReadonlyMap<string, ReadRow>
  propagated: Propagated
  unit: Unit
  /** When the result is wanted in another unit than the formula gives */
  change?: { from: Unit; ratio: number }
  digits: Digits
  sign: ErrorSign
  look: Look
}

/** The sentences around the formulas; they may contain __markers__ filled before */
export type Words = {
  measured: string
  working: string
  radians: string
  /** Gets the name and the percentage of the largest share */
  largest: (name: string, percent: string) => string
}

const asValue = ({ value, error, exponent }: LabNumber): Value => ({
  value,
  error,
  exponent: exponent === 0 ? null : exponent,
})

/** The value and the error in the unit of the result */
export const resultOf = ({ propagated, change }: Work) => ({
  value: propagated.value * (change?.ratio ?? 1),
  error: propagated.error * (change?.ratio ?? 1),
})

const result = (work: Work): Value => {
  const { value, error } = resultOf(work)
  return asValue(labNumber(value, error || null, work.digits))
}

const quantity = (number: Value, unit: Unit) =>
  ({ kind: 'single', number, unit }) as const

/** g = (9.80 ± 0.10) m/s², without the dollar signs */
export const resultLatex = (work: Work) =>
  `${nameLatex(work.name)} = ${quantityLatex(quantity(result(work), work.unit), work.look)}`

/** The same for the view in the dialog */
export const resultPreview = (work: Work) =>
  `${nameLatex(work.name)} = ${quantityPreview(quantity(result(work), work.unit), work.look)}`

/** The same before the change of units, for the whole working */
const unchanged = (work: Work): Work | null =>
  work.change ? { ...work, unit: work.change.from, change: undefined } : null

/** A step on the way, with one or two digits more than the result has */
export function stepNumber(value: number, digits = 4) {
  if (Number.isInteger(value) && Math.abs(value) < 1e4) return String(value)
  const { value: text, exponent } = labNumber(value, null)
  const exact = Number(value.toPrecision(digits))
  const plain =
    exponent === 0
      ? exact === 0
        ? '0'
        : exact.toPrecision(digits).includes('e')
          ? text
          : exact.toPrecision(digits)
      : (value / 10 ** exponent).toPrecision(digits)
  return exponent === 0 ? plain : `${plain} \\times 10^{${exponent}}`
}

const errorOf = (name: string, sign: ErrorSign) => {
  const shown = nameLatex(name)
  if (sign === 'sigma') return `\\sigma_{${shown}}`
  return shown.startsWith('\\Delta') ? `\\Delta(${shown})` : `\\Delta ${shown}`
}

/** About how many letters wide a formula is */
export function widthOf(latex: string) {
  let text = latex.replace(/\\(?:left|right|mathrm|text|,|!)/g, '')
  for (let before = ''; before !== text; ) {
    before = text
    text = text
      .replace(/[_^]\{([^{}]*)\}/g, (_, inner) =>
        'x'.repeat(Math.ceil(inner.replace(/\\[a-zA-Z]+/g, 'x').length * 0.7))
      )
      .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a, b) => {
        const size = (part: string) =>
          part.replace(/\\[a-zA-Z]+/g, 'x').replace(/\s/g, '').length
        return size(a) > size(b) ? a : b
      })
      .replace(/\\sqrt\{([^{}]*)\}/g, 'xx$1')
      .replace(/\{([^{}]*)\}/g, '$1')
  }
  return text.replace(/\\[a-zA-Z]+/g, 'x').replace(/\s/g, '').length
}

const WIDEST = 46

/** left &= a = b = c, on as many lines as it takes */
function chain(left: string, parts: string[]) {
  const lines = [`${left} &= ${parts[0]}`]
  let width = widthOf(left) + widthOf(parts[0])
  for (const part of parts.slice(1)) {
    const own = widthOf(part)
    const last = lines[lines.length - 1]
    if (width + own > WIDEST || last.length + part.length > 92) {
      lines.push(`&= ${part}`)
      width = own
    } else {
      lines[lines.length - 1] += ` = ${part}`
      width += own + 1
    }
  }
  return lines
}

/** The lines of the align* environment */
export function workingLines(work: Work): string[] {
  const { formula, name, propagated, rows, sign } = work
  const shown = nameLatex(name)
  const numbers = (one: string) => {
    const row = rows.get(one)!
    const { value, exponent } = row.number
    const digits = value ?? '1'
    const power = exponent === null ? '' : ` \\times 10^{${exponent}}`
    const degrees = row.isAngle
      ? { '°': '^{\\circ}', '′': "'", '″': "''" }[row.unit[0].symbol]
      : ''
    const text = `${digits}${power}${degrees}`
    return digits.startsWith('-') ? `(${text})` : text
  }
  const inNumbers = expressionLatex(formula.expression, numbers)
  const lines = chain(shown, [
    expressionLatex(formula.expression),
    ...(formula.names.length > 0 ? [inNumbers] : []),
    stepNumber(propagated.value),
  ])
  const { shares } = propagated
  if (shares.length === 0) return lines
  const partial = (one: string) =>
    `\\frac{\\partial ${shown}}{\\partial ${nameLatex(one)}}`
  for (const share of shares) {
    lines.push(
      ...chain(partial(share.name), [
        expressionLatex(share.derivative),
        ...(/^-?[\d.]+$/.test(expressionLatex(share.derivative))
          ? []
          : [stepNumber(share.slope)]),
      ])
    )
  }
  const error = errorOf(name, sign)
  const errors = (one: string) => {
    const { isAngle, error, number } = rows.get(one)!
    if (isAngle || number.error === null) return stepNumber(error, 2)
    const { exponent } = number
    return `${number.error}${exponent === null ? '' : ` \\times 10^{${exponent}}`}`
  }
  const term = ({ name: one }: { name: string }) =>
    `\\left( ${partial(one)} ${errorOf(one, sign)} \\right)^2`
  const product = ({ name: one, slope }: (typeof shares)[number]) => {
    const size = stepNumber(Math.abs(slope))
    return `(${size} \\times ${errors(one)})^2`
  }
  if (shares.length === 1) {
    const [only] = shares
    lines.push(
      ...chain(error, [
        `\\left| ${partial(only.name)} \\right| ${errorOf(only.name, sign)}`,
        `${stepNumber(Math.abs(only.slope))} \\times ${errors(only.name)}`,
        stepNumber(propagated.error, 3),
      ])
    )
  } else if (shares.length === 2) {
    lines.push(
      `${error} &= \\sqrt{${shares.map(term).join(' + ')}}`,
      ...[`&= \\sqrt{${shares.map(product).join(' + ')}}`],
      `&= ${stepNumber(propagated.error, 3)}`
    )
  } else {
    // a root can't go over several lines, its square can
    const left = sign === 'Delta' ? `(${error})^2` : `${error}^2`
    const rows = (parts: string[], count: number) =>
      Array.from({ length: Math.ceil(parts.length / count) }, (_, i) =>
        parts.slice(i * count, (i + 1) * count).join(' + ')
      )
    const [first, ...rest] = rows(shares.map(term), 3)
    const [firstNumbers, ...restNumbers] = rows(shares.map(product), 2)
    lines.push(
      `${left} &= ${first}`,
      ...rest.map(row => `&\\quad + ${row}`),
      `&= ${firstNumbers}`,
      ...restNumbers.map(row => `&\\quad + ${row}`),
      `${error} &= ${stepNumber(propagated.error, 3)}`
    )
  }
  return lines
}

/** Breaks a long line of source before a plus or an equals sign */
function wrapped(line: string) {
  const rows = ['    ']
  for (const part of line.split(/ (?=(?:\+|=|&=) )/)) {
    const last = rows[rows.length - 1]
    if (last.trim() === '') rows[rows.length - 1] += part
    else if (last.length + part.length > 92) rows.push(`        ${part}`)
    else rows[rows.length - 1] += ` ${part}`
  }
  return rows.join('\n')
}

const align = (lines: string[]) =>
  ['\\begin{align*}', lines.map(wrapped).join(' \\\\\n'), '\\end{align*}'].join(
    '\n'
  )

/** Numbers, formulas and derivatives with the sentences between them */
export function workingCode(work: Work, words: Words) {
  const { rows, look, propagated, formula } = work
  const measured = formula.names.map(name => {
    const { number, unit } = rows.get(name)!
    return `$${nameLatex(name)} = ${quantityLatex(quantity(number, unit), look)}$`
  })
  const lines = workingLines(work)
  const [largest] = [...propagated.shares].sort((a, b) => b.share - a.share)
  const hasAngles = [...rows.values()].some(({ isAngle }) => isAngle)
  const first = unchanged(work)
  const last = [
    ...(first ? [resultLatex(first).replace(' = ', ' &= ')] : []),
    first
      ? resultLatex(work).replace(/^.*? = /, '&= ')
      : resultLatex(work).replace(' = ', ' &= '),
  ]
  return [
    ...(measured.length > 0
      ? [words.measured, `${measured.join(',\n')}.`]
      : []),
    words.working,
    ...(hasAngles ? [words.radians] : []),
    align([...lines, ...last]),
    ...(propagated.shares.length > 1
      ? [
          words.largest(
            `$${nameLatex(largest.name)}$`,
            `${Math.round(largest.share * 100)}\\,\\%`
          ),
        ]
      : []),
  ].join('\n')
}

/** The same lines as one formula for the view in the dialog */
export const workingPreview = (work: Work) => {
  const first = unchanged(work)
  return `\\begin{aligned}${[
    ...workingLines(work),
    ...(first ? [resultPreview(first).replace(' = ', ' &= ')] : []),
    first
      ? resultPreview(work).replace(/^.*? = /, '&= ')
      : resultPreview(work).replace(' = ', ' &= '),
  ].join(' \\\\[6pt] ')}\\end{aligned}`
}
