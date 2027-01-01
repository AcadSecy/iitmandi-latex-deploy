import { applyEdits, Edit } from '../../../table-fit/frontend/js/latex-tokens'
import { bracketEdits } from './brackets'
import type { Formula } from './find-formulas'
import {
  alignFromEqnarray,
  Analysis,
  analyse,
  isTooWide,
  Layout,
  layoutsFor,
  Style,
  WidthOf,
  writeLayout,
  writeStyle,
  Written,
} from './layouts'
import { readMath } from './math-tokens'
import { cellsOf, marksOf, meaningOf } from './meaning'
import { findSlips, Slip } from './slips'

/** Slips in what stands around the formula */
export type OuterSlip = 'dollars' | 'eqnarray'

export type Choices = {
  /** The slips to correct, by their place in the list */
  slips: number[]
  outer: boolean
  brackets: boolean
  layout: Layout
  style: Style
  label: string
}

export type Found = {
  formula: Formula
  slips: Slip[]
  outer: OuterSlip | null
}

/** What can be corrected. Throws an UnreadableFormula. */
export function lookAt(formula: Formula): Found {
  const slips = findSlips(formula.body)
  let outer: OuterSlip | null = null
  if (formula.open === '$$') outer = 'dollars'
  else if (/^eqnarray\*?$/.test(formula.environment ?? '')) {
    const analysis = analyse(formula, formula.body, { line: 345, size: 10 })
    if (alignFromEqnarray(analysis, '') !== null) outer = 'eqnarray'
  }
  return { formula, slips, outer }
}

export const correct = (found: Found, slips: number[]) =>
  applyEdits(
    found.formula.body,
    slips.flatMap(index => found.slips[index]?.edits ?? [])
  )

export function firstChoices(found: Found, analysis: Analysis): Choices {
  return {
    slips: found.slips.flatMap(({ sure }, index) => (sure ? [index] : [])),
    outer: true,
    brackets: true,
    layout: 'keep',
    style: analysis.style,
    label: '',
  }
}

/** The layout to offer first, once the widths are known */
export function bestLayout(analysis: Analysis, widthOf: WidthOf): Layout {
  const usable = new Set(
    layoutsFor(analysis, widthOf)
      .filter(({ reason }) => reason === null)
      .map(({ id }) => id)
  )
  if (analysis.style === 'inline') return 'keep'
  const isWide = isTooWide(analysis, widthOf)
  const steps = analysis.pieces.flat().filter(({ step }) => step).length
  if (
    usable.has('steps') &&
    (isWide || steps >= 2 || analysis.rows.length > 1)
  ) {
    return 'steps'
  }
  if (isWide && usable.has('split')) return 'split'
  if (isWide && usable.has('multline')) return 'multline'
  return 'keep'
}

export type Result = Written & {
  /** Everything together, in place of the old formula */
  text: string
}

function write(
  found: Found,
  analysis: Analysis,
  choices: Choices,
  widthOf: WidthOf,
  inline: [string, string]
): Written | null {
  const { formula, outer } = found
  const { environment: name, indent } = formula
  const { layout, style } = choices
  const label = style === 'numbered' ? choices.label : ''
  if (layout !== 'keep') {
    return writeLayout(analysis, layout, style, label, widthOf)
  }
  const same: Written = {
    open: formula.open,
    inner: analysis.body,
    close: formula.close,
    place: formula.place,
    packages: [],
  }
  if (analysis.kind === 'rows') {
    const star = style === 'numbered' ? '' : '*'
    if (outer === 'eqnarray' && choices.outer) {
      const inner = alignFromEqnarray(analysis, `${indent}  `)
      if (inner === null) return null
      return {
        open: `\\begin{align${star}}`,
        inner: `\n${inner}\n${indent}`,
        close: `\\end{align${star}}`,
        place: 'display',
        packages: ['amsmath'],
      }
    }
    const plain = name!.replace('*', '')
    return {
      ...same,
      open: `\\begin{${plain}${star}}`,
      close: `\\end{${plain}${star}}`,
    }
  }
  if (style !== analysis.style) {
    return writeStyle(analysis, style, label, inline)
  }
  if (label) {
    return writeStyle(analysis, 'numbered', label, inline)
  }
  if (outer === 'dollars' && choices.outer) {
    return { ...same, open: '\\[', close: '\\]' }
  }
  return same
}

/**
 * The formula with everything that was chosen, or null when it can't be
 * written without changing what it says.
 */
export function tidy(
  found: Found,
  analysis: Analysis,
  choices: Choices,
  widthOf: WidthOf,
  inline: [string, string] = ['$', '$']
): Result | null {
  const { formula } = found
  const written = write(found, analysis, choices, widthOf, inline)
  if (!written) return null
  if (choices.brackets) {
    written.inner = applyEdits(
      written.inner,
      bracketEdits(written.inner, written.place)
    )
  }
  // amsmath has \text, \dfrac and the rest
  if (written.inner.includes('\\text{') && !formula.body.includes('\\text{')) {
    written.packages = ['amsmath']
  }
  if (!isSame(formula.body, analysis.body, written.inner, choices.label)) {
    return null
  }
  return { ...written, text: written.open + written.inner + written.close }
}

const sameList = (a: string[], b: string[]) => a.join('\n') === b.join('\n')

/** Whether the new formula says the same and has every label and comment */
export function isSame(
  before: string,
  corrected: string,
  after: string,
  label = ''
) {
  try {
    const marks = marksOf(before)
    const own = label ? [`\\label{${label}}`] : []
    const now = marksOf(after)
    return (
      meaningOf(before, true) === meaningOf(corrected, true) &&
      meaningOf(corrected) === meaningOf(after) &&
      cellsOf(before) === cellsOf(after) &&
      (sameList(marks, now) || sameList([...marks, ...own].sort(), now))
    )
  } catch {
    return false
  }
}

export type Replacement = { from: number; to: number; insert: string }

/** What is written into the document, with the new lines that it needs */
export function replacementFor(
  formula: Formula,
  result: Result,
  /** What comes right after the formula in the document */
  following: string
): Replacement {
  const { from, to } = formula
  if (result.place === formula.place || result.place === 'inline') {
    return { from, to, insert: result.text }
  }
  // a full stop after the formula goes onto its line
  const mark = following.startsWith(formula.punctuation)
    ? formula.punctuation
    : ''
  let { text } = result
  let end = to
  if (mark) {
    end += mark.length
    text = withPunctuation(result, mark)
  }
  const spaces = /^[^\S\n]*/.exec(following.slice(mark.length))![0].length
  const more = following.slice(mark.length + spaces).split('\n')[0] !== ''
  return {
    from: from - formula.spaceBefore,
    to: more ? end + spaces : end,
    insert:
      (formula.textBefore ? `\n${formula.indent}` : '') +
      text +
      (more ? `\n${formula.indent}` : ''),
  }
}

/** Puts a comma or full stop after the last sign of the formula */
function withPunctuation({ open, inner, close }: Result, mark: string) {
  const tokens = readMath(inner)
  let at = -1
  for (const { type, name, to } of tokens) {
    if (type === 'space' || type === 'comment') continue
    if (type === 'end' && /^(?:aligned|split)$/.test(name)) continue
    if (type === 'atom' && /^(?:label|tag)$/.test(name)) continue
    at = to
  }
  return at === -1
    ? open + inner + close + mark
    : open + inner.slice(0, at) + mark + inner.slice(at) + close
}

const PIECES = /\\[a-zA-Z@]+|\\[^]|\s+|[^]/gu

/** Only what is different, so that the rest of the formula stays untouched */
export function smallEdits(before: string, after: string): Edit[] {
  if (before === after) return []
  const a = before.match(PIECES) ?? []
  const b = after.match(PIECES) ?? []
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail++
  }
  const x = a.slice(head, a.length - tail)
  const y = b.slice(head, b.length - tail)
  let at = a.slice(0, head).join('').length
  if (x.length * y.length > 4e6) {
    return [{ from: at, to: at + x.join('').length, insert: y.join('') }]
  }
  const common = Array.from(
    { length: x.length + 1 },
    () => new Uint16Array(y.length + 1)
  )
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      common[i][j] =
        x[i] === y[j]
          ? common[i + 1][j + 1] + 1
          : Math.max(common[i + 1][j], common[i][j + 1])
    }
  }
  const edits: Edit[] = []
  let open: Edit | null = null
  const change = (removed: string, insert: string) => {
    if (!open) {
      open = { from: at, to: at, insert: '' }
      edits.push(open)
    }
    open.to += removed.length
    open.insert += insert
    at += removed.length
  }
  for (let i = 0, j = 0; i < x.length || j < y.length; ) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      open = null
      at += x[i].length
      i++
      j++
    } else if (
      j < y.length &&
      (i === x.length || common[i][j + 1] >= common[i + 1][j])
    ) {
      change('', y[j++])
    } else {
      change(x[i++], '')
    }
  }
  return edits
}

/** The signs for a formula in the line that the document has */
export const inlineSigns = (doc: string): [string, string] =>
  /\\\(/.test(doc) && !/(?:^|[^\\$])\$[^$]/.test(doc)
    ? ['\\(', '\\)']
    : ['$', '$']

/** What a label may look like */
export const isLabel = (label: string) => /^[\p{L}\d:._/-]+$/u.test(label)
