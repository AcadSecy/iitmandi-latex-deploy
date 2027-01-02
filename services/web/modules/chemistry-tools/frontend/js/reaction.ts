// Reads a reaction as students type it:
// MnO4- + Fe2+ + H+ -> Mn2+ + Fe3+ + H2O, CuSO4.5H2O (s), Fe + O2 ->[heat] Fe2O3

import {
  add,
  isOne,
  isZero,
  mul,
  ONE,
  parseRational,
  rational,
  Rational,
  ZERO,
} from '../../../matrix-tools/frontend/js/rational'
import { isCommon, isElement } from './elements'

export type Substance = {
  /** As typed, without the number before it, the state and the arrow after it */
  formula: string
  coefficient: Rational
  hasCoefficient: boolean
  /** How often each element is in it; empty for an electron */
  atoms: Map<string, Rational>
  charge: number
  /** The formula without its charge, for \ce */
  core: string
  state: 's' | 'l' | 'g' | 'aq' | null
  /** An arrow down for a solid that falls out, or up for a gas */
  mark: 'v' | '^' | null
  /** How a charge that can be read in two ways was read */
  unclear: { read: string; other: string } | null
}
/** Heat or light, which stands in a reaction but has no atoms */
export type Energy = { word: string }
export type Member = Substance | Energy

export const isSubstance = (member: Member): member is Substance =>
  'atoms' in member

export type ArrowKind = '->' | '<=>' | '<->' | '<-'
export type Arrow = { kind: ArrowKind; above: string; below: string }

export type Problem =
  | { kind: 'empty' | 'gap' | 'electron' }
  | { kind: 'lower' | 'unknown'; symbol: string; formula: string }
  | { kind: 'brackets' | 'number' | 'charge' | 'sign'; formula: string }

export type Reaction = { sides: Member[][]; arrows: Arrow[] }
export type Reading =
  | { reaction: Reaction }
  | {
      problem: Problem
      /** Whole texts that may have been meant, with what changes in them */
      suggestions: { text: string; formula: string }[]
    }

const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'
const PLAIN = '0123456789+-'

/** What was typed for the commands that reaction-latex.ts writes */
const withoutCommands = (text: string) =>
  text
    .replace(/\\ce\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g, '$1')
    .replace(/\$\\ce\{([^{}$]*)\}\$/g, '$1')
    .replace(/(?:\\,)?\$\^\{\\circ\}\$\s*C/g, ' °C')
    .replace(/\$\^\{\\circ\}\$/g, '°')
    .replace(/\\Delta\b/g, 'Δ')
    .replace(/\\nu\b/g, 'ν')
    .replace(/\\bond\{3\}/g, '#')
    .replace(/\\text\{((?:[^{}\\]|\\[a-z]+\{\}|\\[^a-z])*)\}/g, (_, words) =>
      words.replace(/\\textasciitilde\{\}/g, '~').replace(/\\([%#&_{}])/g, '$1')
    )

/** The text with the signs of a keyboard: → becomes ->, H₂O becomes H2O */
export function plainText(text: string) {
  return (
    withoutCommands(text)
      .replace(/\$/g, '')
      .replace(/\\(?:long)?rightarrow\b|\\to\b/g, ' -> ')
      .replace(/\\(?:right)?leftharpoons\b|\\rightleftharpoons\b/g, ' <=> ')
      .replace(/_\{(\d+)\}|_(\d)/g, '$1$2')
      .replace(/[₀-₉]/g, digit => String(digit.charCodeAt(0) - 0x2080))
      .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+/g, digits =>
        digits
          .replace(/^/, '^')
          .replace(/[^^]/g, d => PLAIN[SUPERSCRIPTS.indexOf(d)])
      )
      .replace(/[−–—]/g, '-')
      .replace(/½/g, '1/2')
      .replace(/[⇌⇄⇋⇆]|<[-=]{2,}>/g, '<=>')
      .replace(/↔/g, '<->')
      .replace(/[→⟶➝➔]/g, '->')
      .replace(/←/g, '<-')
      // the first minus of Cl--> is a charge
      .replace(/(^|\s)-{2,}>/g, '$1->')
      .replace(/([^\s-])-{2,}>/g, '$1- ->')
      .replace(/(^|[^<=])=+>/g, '$1->')
      .replace(/[·•∙⋅*]/g, '.')
      .replace(/↓/g, ' v')
      .replace(/↑/g, ' ^')
      .replace(/\s+/g, ' ')
  )
}

/** The end of the brackets that open at `from`, or -1 */
function closing(text: string, from: number) {
  let depth = 0
  for (let i = from; i < text.length; i++) {
    if (text[i] === '[') depth++
    else if (text[i] === ']' && --depth === 0) return i
  }
  return -1
}

type ArrowPlace = Arrow & { from: number; to: number }

function arrowsOf(text: string): ArrowPlace[] {
  const hasArrow = /<=>|<->|->|<-/.test(text)
  const pattern = hasArrow ? /<=>|<->|->|<-/g : /=+/g
  // in CH2=CH2 + H2 = C2H6 only the one with spaces is an arrow
  const needsSpace = !hasArrow && /\s=+\s/.test(text)
  const arrows: ArrowPlace[] = []
  for (let match; (match = pattern.exec(text)); ) {
    if (needsSpace && !/\s/.test(text[match.index - 1] ?? '')) continue
    const conditions: string[] = []
    let to = pattern.lastIndex
    while (text[to] === '[' && conditions.length < 2) {
      const end = closing(text, to)
      // ->[Cu(NH3)4]2+ goes on after the bracket: no condition
      if (end === -1 || /^(?:\^|\d*[+-](?!>))/.test(text.slice(end + 1))) break
      conditions.push(text.slice(to + 1, end))
      to = end + 1
    }
    arrows.push({
      kind: match[0][0] === '=' ? '->' : (match[0] as ArrowKind),
      above: conditions[0] ?? '',
      below: conditions[1] ?? '',
      from: match.index,
      to,
    })
    pattern.lastIndex = to
  }
  return arrows
}

// What may follow a plus that stands between two substances
const NEXT =
  /^\s*(?!\s)(?!\((?:s|l|g|aq)\)|[v^](?:\s|$))(?:\d+\/\d+|\d*\.?\d+)?\s*[\p{L}([]/u

type Piece = { text: string; from: number; to: number }

function piecesOf(text: string, offset: number): Piece[] {
  const pieces: Piece[] = []
  let start = 0
  const add = (end: number) => {
    const part = text.slice(start, end)
    const from = offset + start + (part.length - part.trimStart().length)
    pieces.push({ text: part.trim(), from, to: from + part.trim().length })
  }
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '+') continue
    const rest = text.slice(i + 1)
    const isLoose = rest.trim() === '' && /(?:^|\s)$/.test(text.slice(0, i))
    if (isLoose || NEXT.test(rest)) {
      add(i)
      start = i + 1
    }
  }
  add(text.length)
  return pieces
}

const ENERGY = /^(?:heat|energy|light|h[vνυ]|electricity)$/i
// In these the digit before the sign counts atoms: I3-, Br3-, N3-, H2+
const COUNTS = /^(?:F|Cl|Br|I|N|H|He|C)$/

/** Takes the charge from the end of a formula */
function chargeOf(text: string): {
  core: string
  charge: number
  unclear: Substance['unclear']
} | null {
  const clear = (core: string, digits: string, signs: string) => {
    if (digits && signs.length > 1) return null
    if (/\+-|-\+/.test(signs) || Number(digits) > 9) return null
    const size = digits ? Number(digits) : signs.length
    return {
      core: core.trim(),
      charge: signs[0] === '-' ? -size : size,
      unclear: null,
    }
  }
  let match =
    /^(.+?)\s*\^\s*\{?\s*(\d*)\s*([+-]+)\s*\}?$/.exec(text) ??
    /^(.+?)\s+(\d*)([+-]+)$/.exec(text) ??
    /^(.+?)\((\d*)([+-]+)\)$/.exec(text)
  if (match) return clear(match[1], match[2], match[3])
  match =
    /^(.+?)\s*\^\s*\{?\s*([+-])(\d+)\s*\}?$/.exec(text) ??
    /^(.*[^\s+-])\s?([+-])(\d)$/.exec(text)
  if (match) return clear(match[1], match[3], match[2])
  match = /^(.*?[^\d+-])(\d*)([+-]+)$/.exec(text)
  if (!match) return { core: text, charge: 0, unclear: null }
  const [, before, digits, signs] = match
  if (digits === '' || signs.length > 1)
    return clear(before + digits, '', signs)
  const sign = signs === '-' ? -1 : 1
  const atoms = { core: before + digits, charge: sign }
  const write = (core: string, size: string) => `${core}^${size}${signs}`
  const split = {
    core: before + digits.slice(0, -1),
    charge: sign * Number(digits.slice(-1)),
  }
  // [Fe(CN)6]3- : nothing counts a whole ion
  if (before.endsWith(']')) return clear(before, digits, signs)
  if (isElement(before)) {
    if (digits.length > 1) {
      return before === 'C'
        ? { ...atoms, unclear: null }
        : { ...split, unclear: null }
    }
    const read = write(before, digits)
    const other = write(atoms.core, '')
    return COUNTS.test(before)
      ? { ...atoms, unclear: { read: other, other: read } }
      : { ...split, unclear: before === 'O' ? { read, other } : null }
  }
  // FeSCN2+ and VO2+ can be meant in both ways
  if (sign === 1 && /^[23]$/.test(digits) && !/[CH]$/.test(before)) {
    const [read, other] = [write(atoms.core, ''), write(before, digits)]
    return { ...atoms, unclear: { read, other } }
  }
  // SO42- is SO4 with 2-, and C10H15+ has 15 atoms of H
  if (digits.length > 1 && !/[CH]$/.test(before) && /[1-7]$/.test(digits)) {
    return { ...split, unclear: null }
  }
  return { ...atoms, unclear: null }
}

class FormulaError extends Error {
  constructor(public problem: Problem) {
    super(problem.kind)
  }
}

/** Counts the atoms of a formula such as Ca(OH)2, [Cu(NH3)4] or CuSO4.5H2O */
function countAtoms(core: string, formula: string) {
  const atoms = new Map<string, Rational>()
  const fail = (kind: 'brackets' | 'number' | 'sign') => {
    throw new FormulaError({ kind, formula })
  }
  const parts = core.split('.')
  for (let i = 0; i < parts.length; i++) {
    let text = parts[i].trim()
    let times = ONE
    if (i > 0) {
      // keep a decimal hydrate multiplier such as CaSO4.0.5H2O together
      if (/^\d+$/.test(text) && /^\d/.test(parts[i + 1] ?? '')) {
        text = `${text}.${parts[++i].trim()}`
      }
      const number = /^(\d+\/\d+|\d*\.\d+|\d+)\s*/.exec(text)
      if (number) {
        text = text.slice(number[0].length)
        const value = parseRational(number[1])
        times = value ?? ZERO
      }
    }
    if (!text || isZero(times)) fail('number')
    const stack = [new Map<string, bigint>()]
    const open: string[] = []
    const addCount = (to: Map<string, bigint>, symbol: string, count: bigint) =>
      to.set(symbol, (to.get(symbol) ?? 0n) + count)
    let at = 0
    const count = () => {
      const digits = /^\d+/.exec(text.slice(at))?.[0]
      if (!digits) return 1n
      at += digits.length
      if (/^0/.test(digits) || digits.length > 5) fail('number')
      return BigInt(digits)
    }
    while (at < text.length) {
      const ch = text[at]
      if (ch === '(' || ch === '[') {
        open.push(ch)
        stack.push(new Map())
        at++
      } else if (ch === ')' || ch === ']') {
        if (open.pop() !== (ch === ')' ? '(' : '[')) fail('brackets')
        at++
        const inner = stack.pop()!
        if (inner.size === 0) fail('brackets')
        const size = count()
        for (const [symbol, n] of inner)
          addCount(stack.at(-1)!, symbol, n * size)
      } else if (/[-=#]/.test(ch) && at > 0 && /^[A-Z([]/.test(text[at + 1])) {
        // a bond, as in CH3-CH3
        at++
      } else if (/[A-Z]/.test(ch)) {
        const two = text.slice(at, at + 2)
        const symbol = /^[A-Z][a-z]$/.test(two) ? two : ch
        if (
          !isElement(symbol) ||
          /^[a-z]/.test(text.slice(at + symbol.length))
        ) {
          const letters = /^[A-Z][a-z]*/.exec(text.slice(at))![0]
          throw new FormulaError({ kind: 'unknown', symbol: letters, formula })
        }
        at += symbol.length
        addCount(stack.at(-1)!, symbol, count())
      } else if (/\p{L}/u.test(ch)) {
        const symbol = /^\p{L}+/u.exec(text.slice(at))![0]
        throw new FormulaError({ kind: 'lower', symbol, formula })
      } else {
        fail(/\d/.test(ch) ? 'number' : 'sign')
      }
    }
    if (open.length > 0) fail('brackets')
    for (const [symbol, n] of stack[0]) {
      atoms.set(symbol, add(atoms.get(symbol) ?? ZERO, mul(rational(n), times)))
    }
  }
  return atoms
}

export function readMember(text: string): Member {
  const word = text.replace(/[.,]$/, '')
  if (ENERGY.test(word)) return { word: word.replace(/^h[vνυ]$/i, 'hν') }

  let rest = text
  let state: Substance['state'] = null
  let mark: Substance['mark'] = null
  for (let match; (match = /\s*\((s|l|g|aq)\)$|\s([v^])$/.exec(rest)); ) {
    if (match[1] ? state : mark) break
    if (match[1]) state = match[1] as Substance['state']
    else mark = match[2] as Substance['mark']
    rest = rest.slice(0, match.index)
  }
  let coefficient = ONE
  const before = /^\(?(\d+\/\d+|\d*\.\d+|\d+)\)?\s*(?=[^\s\d/])/.exec(rest)
  const hasCoefficient = before !== null
  if (before) {
    const value = parseRational(before[1])
    rest = rest.slice(before[0].length)
    if (!value || value.n === 0n) {
      throw new FormulaError({ kind: 'number', formula: text })
    }
    coefficient = value
  }
  const common = { coefficient, hasCoefficient, state, mark }
  if (/^e\s*\^?\s*\{?-\}?$/.test(rest)) {
    return {
      ...common,
      formula: rest,
      core: 'e',
      atoms: new Map(),
      charge: -1,
      unclear: null,
    }
  }
  if (rest === 'e') throw new FormulaError({ kind: 'electron' })
  const charged = chargeOf(rest)
  if (!charged) throw new FormulaError({ kind: 'charge', formula: rest })
  return {
    ...common,
    ...charged,
    formula: rest,
    atoms: countAtoms(charged.core, rest),
  }
}

/** Readings of a formula with other capitals: co as Co and CO */
export function recased(core: string) {
  type Way = { text: string; cost: number }
  const read = (letters: string, next: string): Way[] => {
    if (letters === '') return [{ text: '', cost: 0 }]
    const ways: Way[] = []
    for (const length of [1, 2]) {
      if (letters.length < length) continue
      const typed = letters.slice(0, length)
      const symbol = typed[0].toUpperCase() + typed.slice(1).toLowerCase()
      if (!isElement(symbol)) continue
      // CO2 and CaCO3 are more likely than Co2 and CaCo3
      const isLast = letters.length === length && /\d/.test(next)
      const cost =
        (isCommon(symbol) ? 1 : 4) +
        [...typed].filter((letter, i) => letter !== symbol[i]).length * 0.6 +
        (symbol === 'Co' && isLast ? 2 : 0)
      for (const way of read(letters.slice(length), next)) {
        ways.push({ text: symbol + way.text, cost: cost + way.cost })
      }
    }
    return ways.sort((a, b) => a.cost - b.cost).slice(0, 4)
  }
  let ways: Way[] = [{ text: '', cost: 0 }]
  const parts = core.match(/[a-zA-Z]{1,24}|[^a-zA-Z]+/g) ?? []
  for (const [i, part] of parts.entries()) {
    const readings = /^[a-zA-Z]/.test(part)
      ? read(part, parts[i + 1] ?? '')
      : [{ text: part, cost: 0 }]
    ways = ways
      .flatMap(way =>
        readings.map(next => ({
          text: way.text + next.text,
          cost: way.cost + next.cost,
        }))
      )
      .sort((a, b) => a.cost - b.cost)
      .slice(0, 6)
  }
  const best = ways[0]?.cost ?? 0
  return ways
    .filter(({ text, cost }) => text !== core && cost <= best + 3)
    .slice(0, 3)
    .map(({ text }) => text)
}

const MOST = 2000

export function readReaction(typed: string): Reading {
  const text = plainText(typed.slice(0, MOST))
  const none = { suggestions: [] }
  if (!text.trim()) return { problem: { kind: 'empty' }, ...none }
  const arrows = arrowsOf(text)
  const sides: Member[][] = []
  let from = 0
  for (const end of [...arrows.map(arrow => arrow.from), text.length]) {
    const members: Member[] = []
    for (const piece of piecesOf(text.slice(from, end), from)) {
      if (!piece.text) return { problem: { kind: 'gap' }, ...none }
      try {
        members.push(readMember(piece.text))
      } catch (error) {
        if (!(error instanceof FormulaError)) throw error
        const { problem } = error
        const suggestions =
          problem.kind === 'lower' || problem.kind === 'unknown'
            ? recased(piece.text.replace(/\s*\((?:s|l|g|aq)\)$/, ''))
                .filter(isReadable)
                .map(formula => ({
                  formula,
                  text:
                    text.slice(0, piece.from) +
                    formula +
                    (/\s*\((?:s|l|g|aq)\)$/.exec(piece.text)?.[0] ?? '') +
                    text.slice(piece.to),
                }))
            : []
        return { problem, suggestions }
      }
    }
    sides.push(members)
    from = arrows[sides.length - 1]?.to ?? text.length
  }
  return {
    reaction: {
      sides,
      arrows: arrows.map(({ kind, above, below }) => ({ kind, above, below })),
    },
  }
}

function isReadable(formula: string) {
  try {
    readMember(formula)
    return true
  } catch {
    return false
  }
}

export const writtenNumber = ({ n, d }: Rational) =>
  d === 1n ? `${n}` : `${n}/${d}`

/** The reaction in the easy way, for the field that it is typed in */
export function typedReaction({ sides, arrows }: Reaction) {
  const member = (one: Member) =>
    isSubstance(one)
      ? [
          isOne(one.coefficient) ? '' : `${writtenNumber(one.coefficient)} `,
          one.formula,
          one.state ? `(${one.state})` : '',
          one.mark ? ` ${one.mark}` : '',
        ].join('')
      : one.word
  return sides
    .map((side, i) => {
      const arrow = arrows[i]
      const conditions = arrow?.below
        ? `[${arrow.above}][${arrow.below}]`
        : arrow?.above
          ? `[${arrow.above}]`
          : ''
      return (
        side.map(member).join(' + ') +
        (arrow ? ` ${arrow.kind}${conditions} ` : '')
      )
    })
    .join('')
}

export const withCoefficients = (
  { sides, arrows }: Reaction,
  coefficients: (bigint | number)[]
): Reaction => {
  let i = 0
  return {
    arrows,
    sides: sides.map(side =>
      side.map(member =>
        isSubstance(member)
          ? { ...member, coefficient: rational(coefficients[i++]) }
          : member
      )
    ),
  }
}

/** The first arrow, also while the rest can't be read yet */
export const readArrow = (typed: string): Arrow | null =>
  arrowsOf(plainText(typed))[0] ?? null

/** The text with another first arrow, or other conditions on it */
export function withArrow(typed: string, change: Partial<Arrow>) {
  const text = plainText(typed)
  const [arrow] = arrowsOf(text)
  if (!arrow) return typed
  // a bracket would end the condition
  const condition = (value: string) => value.replace(/[[\]]/g, '')
  const { kind } = { ...arrow, ...change }
  const above =
    change.above === undefined ? arrow.above : condition(change.above)
  const below =
    change.below === undefined ? arrow.below : condition(change.below)
  const conditions = below ? `[${above}][${below}]` : above ? `[${above}]` : ''
  const before = text.slice(0, arrow.from).trimEnd()
  const after = text.slice(arrow.to).trimStart()
  return `${before && `${before} `}${kind}${conditions} ${after}`
}
