import type { Formula, Place } from './find-formulas'
import {
  isTrivia,
  MathToken,
  Placed,
  placeTokens,
  readMath,
  relationAt,
  trimTokens,
} from './math-tokens'
import { breakLines, cutPieces, Piece, pieceLatex } from './pieces'

export const LAYOUTS = ['keep', 'steps', 'split', 'multline'] as const
export type Layout = (typeof LAYOUTS)[number]
/** In the line, on a line of its own, or that with a number */
export type Style = 'inline' | 'display' | 'numbered'

/** Why something can't be done */
export type Reason =
  | 'fits'
  | 'one_step'
  | 'no_place'
  | 'long_start'
  | 'rows'
  | 'argument'
  | 'label'
  | 'numbers'
  | 'unknown_width'

/** How wide some LaTeX is on the page, in points; unknown until measured */
export type WidthOf = (latex: string) => number | undefined

// One expression without rows of its own
const SINGLE = /^(?:equation\*?|displaymath\*?|math\*?)$/
const WITH_ROWS = /^(?:align\*?|eqnarray\*?)$/

const MARK = /^(?:label|tag)$/
// They work on everything up to the end of the cell: a + b \over c, \bf, \color
const ON_THE_REST =
  /^(?:over|atop|above|choose|brace|brack|overwithdelims|atopwithdelims|eqno|leqno|bf|rm|it|sf|tt|cal|color)$/
const isMark = ({ type, name, depth }: Placed) =>
  depth === 0 &&
  ((type === 'atom' && MARK.test(name)) ||
    (type === 'command' && /^(?:nonumber|notag)$/.test(name)))

export type Analysis = {
  formula: Formula
  /** The body with the slips corrected */
  body: string
  tokens: Placed[]
  kind: 'single' | 'rows' | 'other'
  style: Style
  /** Labels, tags and \nonumber of a formula with one number */
  marks: string[]
  /** The rows between \\, with their cells between & */
  rows: { cells: Placed[][]; end: string }[]
  /** The pieces of each row, without its & */
  pieces: Piece[][]
  /** How wide the line is, in points */
  line: number
  /** The size of the letters, in points */
  size: number
}

export function splitRows(tokens: Placed[]) {
  const rows: { cells: Placed[][]; end: string }[] = [{ cells: [[]], end: '' }]
  for (const token of tokens) {
    const row = rows[rows.length - 1]
    if (token.depth === 0 && token.type === 'row') {
      row.end = token.text
      rows.push({ cells: [[]], end: '' })
    } else if (token.depth === 0 && token.type === 'ampersand') {
      row.cells.push([])
    } else {
      row.cells[row.cells.length - 1].push(token)
    }
  }
  // a comment after the \\ still belongs to the row before it
  for (let i = 1; i < rows.length; i++) {
    const cell = rows[i].cells[0]
    const end = cell.findIndex(
      ({ type, text }) => type === 'space' && text.includes('\n')
    )
    const first = cell.slice(0, end === -1 ? cell.length : end)
    if (first.some(({ type }) => type === 'comment') && first.every(isTrivia)) {
      const before = rows[i - 1].cells
      before[before.length - 1].push(...first)
      rows[i].cells[0] = cell.slice(first.length)
    }
  }
  const last = rows[rows.length - 1]
  const isEmpty = last.cells.flat().every(({ type }) => type === 'space')
  if (rows.length > 1 && isEmpty) rows.pop()
  return rows
}

export function analyse(
  formula: Formula,
  body: string,
  { line, size }: { line: number; size: number }
): Analysis {
  const tokens = placeTokens(readMath(body))
  const { environment, place } = formula
  const kind =
    environment === null || SINGLE.test(environment)
      ? 'single'
      : WITH_ROWS.test(environment)
        ? 'rows'
        : 'other'
  const style: Style =
    place === 'inline'
      ? 'inline'
      : environment !== null &&
          !environment.endsWith('*') &&
          environment !== 'displaymath'
        ? 'numbered'
        : 'display'
  const marks =
    kind === 'single' ? tokens.filter(isMark).map(({ text }) => text) : []
  const rows = splitRows(
    kind === 'single' ? tokens.filter(token => !isMark(token)) : tokens
  )
  return {
    formula,
    body,
    tokens,
    kind,
    style,
    marks,
    rows,
    pieces: rows.map(({ cells }) =>
      cutPieces(cells.flat().filter(token => !isMark(token)))
    ),
    line,
    size,
  }
}

/** Everything whose width has to be known */
export const toMeasure = ({ pieces }: Analysis) => [
  ...new Set(pieces.flat().map(pieceLatex)),
]

const widthOfPieces = (pieces: Piece[], widthOf: WidthOf) => {
  let sum = 0
  for (const piece of pieces) {
    const width = widthOf(pieceLatex(piece))
    if (width === undefined) return undefined
    sum += width
  }
  return sum
}

// The room for (1) and the space before it, in em
const NUMBER = 1.8

/** How much of the line a formula may take */
export const lineFor = (
  { line, size }: { line: number; size: number },
  style: Style
) => (style === 'numbered' ? line - NUMBER * size : line)

/** How wide the widest row is, or undefined while it is not known */
export function widthNow(analysis: Analysis, widthOf: WidthOf) {
  const { pieces, rows, kind } = analysis
  if (kind === 'other') return undefined
  // \\ does nothing in \[ \]
  if (kind === 'single') return widthOfPieces(pieces.flat(), widthOf)
  const sides = rows.map(row => sidesOf(row.cells))
  if (sides.some(side => side === null)) return undefined
  let left = 0
  let right = 0
  for (const side of sides) {
    const a = widthOfPieces(cutPieces(side!.left), widthOf)
    const b = widthOfPieces(cutPieces(side!.right), widthOf)
    if (a === undefined || b === undefined) return undefined
    left = Math.max(left, a)
    right = Math.max(right, b)
  }
  return left + right
}

export const isTooWide = (analysis: Analysis, widthOf: WidthOf) => {
  const width = widthNow(analysis, widthOf)
  return (
    analysis.style !== 'inline' &&
    width !== undefined &&
    width > lineFor(analysis, analysis.style) + 1
  )
}

/** The left and the right side of a row of align or eqnarray */
function sidesOf(cells: Placed[][]) {
  if (cells.length > 3) return null
  const solid = (cell: Placed[] = []) => !cell.every(isTrivia)
  if (cells.length === 3 && solid(cells[1]) && !relationOnly(cells[1])) {
    return null
  }
  const [left, ...rest] = cells
  return {
    left,
    right: rest.flat().filter(token => !isMark(token)),
    relation: cells.length < 3 || solid(cells[1]),
  }
}

const relationOnly = (cell: Placed[]) => {
  const tokens = trimTokens(cell).filter(token => !isTrivia(token))
  return tokens.length > 0 && relationAt(tokens, 0)?.to === tokens.length
}

/** The layouts for a formula, each with why it is no use, or null */
export function layoutsFor(
  analysis: Analysis,
  widthOf: WidthOf
): { id: Layout; reason: Reason | null }[] {
  const { formula, kind, pieces, rows, style } = analysis
  const all = pieces.flat()
  const reasons: Record<Layout, Reason | null> = {
    keep: null,
    steps: null,
    split: null,
    multline: null,
  }
  const result = () => LAYOUTS.map(id => ({ id, reason: reasons[id] }))
  const everywhere = (reason: Reason) => {
    reasons.steps = reasons.split = reasons.multline = reason
    return result()
  }
  if (formula.onlyInline) return everywhere('argument')
  if (kind === 'other') return everywhere('rows')
  if (
    kind === 'single' &&
    analysis.tokens.some(
      ({ type, name, depth }) =>
        depth === 0 &&
        (type === 'command' || type === 'atom') &&
        ON_THE_REST.test(name)
    )
  ) {
    return everywhere('no_place')
  }
  const width = widthNow(analysis, widthOf)
  const isWide =
    width !== undefined &&
    width > lineFor(analysis, style === 'inline' ? 'display' : style) + 1
  const narrow: Reason | null =
    width === undefined ? 'unknown_width' : isWide ? null : 'fits'
  if (kind === 'rows') {
    reasons.steps = 'rows'
    reasons.multline = 'rows'
    reasons.split = narrow
    if (!narrow && !splitLongRows(analysis, widthOf)) {
      reasons.split = 'no_place'
    }
    return result()
  }
  const steps = all.filter(({ step }) => step).length
  const connections = all.filter(({ starts }) => starts === 'connection').length
  const isChain =
    steps + connections >= 2 ||
    connections > 0 ||
    all.filter(
      ({ starts, tokens }) =>
        starts === 'relation' &&
        /^(?:=|:|\\(?:approx|equiv|cong|simeq|overset|stackrel))/.test(
          tokens[0].text
        )
    ).length >= 2
  if (rows.length === 1 && (steps + connections === 0 || !isChain)) {
    reasons.steps = 'one_step'
  }
  if (rows.length > 1) {
    reasons.split = reasons.multline = 'rows'
    return result()
  }
  reasons.split = reasons.multline = narrow
  if (!narrow) {
    if (all.length < 2) reasons.split = reasons.multline = 'no_place'
    else reasons.split = splitReason(analysis, widthOf)
  }
  return result()
}

function firstRelation(pieces: Piece[]) {
  return pieces.findIndex(
    ({ starts, tokens }) => starts === 'relation' && tokens[0].brackets === 0
  )
}

function splitReason(analysis: Analysis, widthOf: WidthOf): Reason | null {
  const pieces = analysis.pieces[0]
  const at = firstRelation(pieces)
  if (at === -1) return 'one_step'
  const lead = widthOfPieces(pieces.slice(0, at), widthOf) ?? 0
  if (lead > analysis.line * 0.4) return 'long_start'
  return pieces.length - at < 2 ? 'no_place' : null
}

const INDENT = '  '
const LONGEST = 92

/** Some tokens on one line, and the comments after them */
export function rowText(tokens: MathToken[], indent: string) {
  const all = trimTokens(tokens)
  let end = all.length
  while (end > 0 && isTrivia(all[end - 1])) end--
  const comments = all
    .slice(end)
    .filter(({ type }) => type === 'comment')
    .map(({ text }) => text)
  let text = ''
  for (const token of all.slice(0, end)) {
    if (token.type === 'space') {
      if (!/\s$/.test(text)) text += ' '
    } else if (token.type === 'comment') {
      text += `${token.text}\n${indent}`
    } else {
      text += token.text
    }
  }
  return { text, comments }
}

/** Long lines of code go on on the next one, where there is a space */
export function foldLine(line: string) {
  if (line.length <= LONGEST + 8 || /(^|[^\\])%/.test(line)) return line
  const indent = /^\s*/.exec(line)![0] + INDENT + INDENT
  const lines: string[] = []
  let rest = line
  while (rest.length > LONGEST + 8) {
    const start = rest.slice(0, LONGEST)
    const sign = / (?=[+=-] |\\(?:cdot|pm|approx|leq|geq|text)(?![a-zA-Z]))/g
    const signs = [...start.matchAll(sign)].map(({ index }) => index!)
    const last = signs.pop() ?? 0
    const at = last > LONGEST / 2 ? last : start.lastIndexOf(' ')
    if (at <= indent.length + 10 || /\\$/.test(rest.slice(0, at))) break
    lines.push(rest.slice(0, at).trimEnd())
    rest = indent + rest.slice(at).trimStart()
  }
  return [...lines, rest].join('\n')
}

type Line = {
  left: MathToken[]
  /** Spaces or \quad after the & */
  space?: string
  right: MathToken[]
  /** Without & when there is nothing to line up */
  plain?: boolean
  /** What ends the row, such as \\[2pt] */
  end?: string
  extra?: string
}

/** Rows with their & under each other */
export function writeLines(lines: Line[], indent: string) {
  const written = lines.map(
    ({ left, right, space = '', plain, end, extra = '' }) => {
      const a = rowText(left, indent)
      const b = rowText(right, indent)
      return {
        left: [...a.comments.map(text => `${text}\n${indent}`), a.text].join(
          ''
        ),
        right: `${space}${b.text}${extra}`,
        comments: b.comments,
        plain,
        end,
      }
    }
  )
  const widest = Math.max(
    ...written.map(({ left, plain }) =>
      plain || left.includes('\n') ? 0 : left.length
    )
  )
  return written
    .map(({ left, right, comments, plain, end }, index) => {
      const pad =
        widest <= 24 && !left.includes('\n') ? left.padEnd(widest) : left
      // otherwise LaTeX takes a [ for an option of what is before it
      const start = (
        plain ? [left, right].filter(Boolean).join(' ') : pad
      ).replace(/^\[/, '{}[')
      const code = plain ? start : `${start}${start ? ' ' : ''}&${right}`
      const last = index === written.length - 1
      return [
        foldLine(`${indent}${code}${last ? '' : ` ${end || '\\\\'}`}`),
        ...comments,
      ]
        .join(' ')
        .trimEnd()
    })
    .join('\n')
}

const tokensOf = (pieces: Piece[]) => pieces.flatMap(({ tokens }) => tokens)

/** A chain of steps, each on a line of its own */
function stepLines(analysis: Analysis, style: Style, widthOf: WidthOf): Line[] {
  const { rows } = analysis
  if (rows.some(({ cells }) => cells.length > 1)) {
    return rows.map(({ cells, end }) => ({
      left: cells[0],
      right: cells
        .slice(1)
        .flatMap((cell, index) => (index === 0 ? cell : [AMPERSAND, ...cell])),
      plain: cells.length === 1,
      end,
    }))
  }
  type Step = { left: Piece[]; right: Piece[]; end: string }
  const steps: Step[] = []
  analysis.pieces.forEach((pieces, row) => {
    let step: Step = { left: [], right: [], end: '' }
    const next = () => {
      if (step.left.length + step.right.length > 0) steps.push(step)
      step = { left: [], right: [], end: '' }
    }
    let aligned = false
    for (const piece of pieces) {
      const isRelation =
        piece.starts === 'relation' && piece.tokens[0].brackets === 0
      if (piece.starts === 'connection' || (piece.step && aligned)) {
        next()
        aligned = false
      }
      if (isRelation && !aligned) aligned = true
      ;(aligned ? step.right : step.left).push(piece)
    }
    next()
    if (steps.length > 0) steps[steps.length - 1].end = rows[row].end
  })
  return wrapSteps(steps, analysis, style, widthOf)
}

const AMPERSAND: MathToken = {
  type: 'ampersand',
  text: '&',
  name: '',
  from: 0,
  to: 0,
}

/** Steps that are wider than the line go on on the next one */
function wrapSteps(
  all: { left: Piece[]; right: Piece[]; end: string }[],
  analysis: Analysis,
  style: Style,
  widthOf: WidthOf,
  { least = 1, unnumbered = false } = {}
): Line[] {
  // a very long left side would push all the others over the edge, so that it
  // starts where their equals signs are
  const most = lineFor(analysis, style) * 0.4
  const steps = all.map(step =>
    (widthOfPieces(step.left, widthOf) ?? 0) > most
      ? { ...step, left: [], right: [...step.left, ...step.right] }
      : step
  )
  const lead = Math.max(
    ...steps.map(({ left }) => widthOfPieces(left, widthOf) ?? 0)
  )
  // the letters of the page are a little wider here and there
  const room = lineFor(analysis, style) - lead - 0.4 * analysis.size
  const quad = analysis.size
  return steps.flatMap(({ left, right, end }): Line[] => {
    const widths = right.map(piece => widthOf(pieceLatex(piece)))
    const known = widths.every(width => width !== undefined)
    const sum = known ? widths.reduce((sum, width) => sum! + width!, 0)! : 0
    if (right.length === 0)
      return [{ left: tokensOf(left), right: [], plain: true, end }]
    if (!known || (sum <= room && least < 2)) {
      return [{ left: tokensOf(left), right: tokensOf(right), end }]
    }
    const { starts } = breakLines(
      right,
      widths as number[],
      (piece, line) => (line === 0 || isStep(piece) ? room : room - quad),
      Math.min(least, right.length)
    )
    return starts.map((from, index): Line => {
      const to = starts[index + 1] ?? right.length
      const isLast = index === starts.length - 1
      return {
        left: index === 0 ? tokensOf(left) : [],
        space: index === 0 || isStep(right[from]) ? '' : '\\quad ',
        right: tokensOf(right.slice(from, to)),
        end: isLast ? end : '',
        extra: unnumbered && !isLast ? ' \\notag' : '',
      }
    })
  })
}

const isStep = ({ starts, tokens }: Piece) =>
  starts === 'relation' && tokens[0].brackets === 0

function splitLines(analysis: Analysis, style: Style, widthOf: WidthOf) {
  const pieces = analysis.pieces[0]
  const at = firstRelation(pieces)
  return wrapSteps(
    [{ left: pieces.slice(0, at), right: pieces.slice(at), end: '' }],
    analysis,
    style,
    widthOf,
    { least: 2 }
  )
}

/** Breaks the rows of an align that are too wide, or null when it can't */
function splitLongRows(analysis: Analysis, widthOf: WidthOf): Line[] | null {
  const { rows, style, tokens } = analysis
  const marks = tokens.filter(isMark)
  const steps = rows.map(({ cells, end }) => {
    const sides = sidesOf(cells)
    return (
      sides && {
        left: cutPieces(sides.left.filter(token => !isMark(token))),
        right: cutPieces(sides.right),
        end,
        marks: cells.flat().filter(isMark),
      }
    )
  })
  if (steps.some(step => step === null)) return null
  const known = steps.map(step => step!)
  const lead = Math.max(
    ...known.map(({ left }) => widthOfPieces(left, widthOf) ?? 0)
  )
  const room = lineFor(analysis, style) - lead - 0.4 * analysis.size
  const lines: Line[] = []
  let changed = false
  for (const { left, right, end, marks } of known) {
    const isEmpty = left.length === 1 && left[0].tokens.length === 0
    const first = isEmpty ? [] : left
    const width = widthOfPieces(right, widthOf) ?? 0
    const keep = width <= room || right.length < 2
    const written: Line[] = keep
      ? [{ left: tokensOf(first), right: tokensOf(right), end }]
      : wrapSteps(
          [{ left: first, right, end }],
          {
            ...analysis,
            line: analysis.line - lead + (widthOfPieces(first, widthOf) ?? 0),
          },
          style,
          widthOf,
          {
            unnumbered: style === 'numbered',
          }
        )
    if (written.length > 1) changed = true
    const last = written[written.length - 1]
    // the number and its label stay with the end of the row
    last.extra = marks.map(({ text }) => ` ${text}`).join('')
    lines.push(...written)
  }
  return changed && marks.length === known.flatMap(k => k.marks).length
    ? lines
    : null
}

/** eqnarray as align; null when its rows are not of the usual kind */
export function alignFromEqnarray(analysis: Analysis, indent: string) {
  const lines: Line[] = []
  for (const { cells, end } of analysis.rows) {
    const sides = sidesOf(cells)
    if (!sides || cells.flat().some(({ name }) => name === 'lefteqn')) {
      return null
    }
    const marks = cells.flat().filter(isMark)
    lines.push({
      left: sides.left.filter(token => !isMark(token)),
      // without a sign in the middle the row goes on the one before
      space: sides.relation ? '' : '\\quad ',
      right: sides.right,
      plain: cells.length === 1,
      end,
      extra: marks.map(({ text }) => ` ${text}`).join(''),
    })
  }
  return writeLines(lines, indent)
}

export type Written = {
  open: string
  inner: string
  close: string
  place: Place
  /** Packages that it needs */
  packages: string[]
}

const environment = (
  name: string,
  inner: string,
  indent: string,
  marks: string[] = []
): Written => ({
  open: `\\begin{${name}}`,
  inner: `\n${marks.map(mark => `${indent}${INDENT}${mark}\n`).join('')}${inner}\n${indent}`,
  close: `\\end{${name}}`,
  place: 'display',
  packages: /^equation$/.test(name) ? [] : ['amsmath'],
})

const inside = (name: string, inner: string, indent: string) =>
  `${indent}\\begin{${name}}\n${inner}\n${indent}\\end{${name}}`

/** The formula in another layout, or null when that can't be done */
export function writeLayout(
  analysis: Analysis,
  layout: Exclude<Layout, 'keep'>,
  wanted: Style,
  label: string,
  widthOf: WidthOf
): Written | null {
  const { formula, kind } = analysis
  const { indent } = formula
  const style = wanted === 'inline' ? 'display' : wanted
  const star = style === 'numbered' ? '' : '*'
  const one = indent + INDENT
  const two = one + INDENT
  const marks = [
    ...analysis.marks,
    ...(label && style === 'numbered' ? [`\\label{${label}}`] : []),
  ]
  if (kind === 'rows') {
    const lines = splitLongRows(analysis, widthOf)
    if (layout !== 'split' || !lines) return null
    const name = analysis.style === 'numbered' ? 'align' : 'align*'
    return environment(name, writeLines(lines, one), indent)
  }
  if (layout === 'steps') {
    if (style === 'display' && marks.length === 0) {
      return environment(
        'align*',
        writeLines(stepLines(analysis, style, widthOf), one),
        indent
      )
    }
    return environment(
      `equation${star}`,
      inside(
        'aligned',
        writeLines(stepLines(analysis, style, widthOf), two),
        one
      ),
      indent,
      marks
    )
  }
  if (layout === 'split') {
    return environment(
      `equation${star}`,
      inside(
        'split',
        writeLines(splitLines(analysis, style, widthOf), two),
        one
      ),
      indent,
      marks
    )
  }
  const pieces = analysis.pieces[0]
  const widths = pieces.map(piece => widthOf(pieceLatex(piece)) ?? 0)
  const room = lineFor(analysis, style) - analysis.size
  const { starts } = breakLines(pieces, widths, () => room, 2)
  const lines = starts.map(
    (from, index): Line => ({
      left: tokensOf(pieces.slice(from, starts[index + 1] ?? pieces.length)),
      right: [],
      plain: true,
    })
  )
  return environment(`multline${star}`, writeLines(lines, one), indent, marks)
}

/** The formula in another place, otherwise as it is */
export function writeStyle(
  analysis: Analysis,
  wanted: Style,
  label: string,
  /** The signs for a formula in the line, as the document has them */
  inline: [string, string]
): Written {
  const { formula, marks, body, tokens } = analysis
  const { indent } = formula
  if (wanted === 'inline') {
    const { text, comments } = rowText(tokens, indent)
    return {
      open: inline[0],
      inner:
        comments.length > 0
          ? `${text} ${comments.join(`\n${indent}`)}\n${indent}`
          : text,
      close: inline[1],
      place: 'inline',
      packages: [],
    }
  }
  const without = marks.length
    ? tokens
        .filter(token => !isMark(token))
        .map(({ text }) => text)
        .join('')
    : body
  const lines = without.split('\n').map(line => line.trimEnd())
  while (lines.length > 0 && !lines[0].trim()) lines.shift()
  while (lines.length > 0 && !lines[lines.length - 1].trim()) lines.pop()
  const depth = (line: string) => /^\s*/.exec(line)![0].length
  const common = Math.min(
    ...lines
      .slice(formula.body.startsWith('\n') ? 0 : 1)
      .filter(line => line.trim())
      .map(depth),
    80
  )
  const inner = lines
    .map(
      (line, index) =>
        indent +
        INDENT +
        (index === 0
          ? line.trimStart()
          : line.slice(Math.min(common, depth(line))))
    )
    .join('\n')
  if (wanted === 'numbered') {
    return environment('equation', inner, indent, [
      ...marks,
      ...(label ? [`\\label{${label}}`] : []),
    ])
  }
  return {
    open: '\\[',
    inner: `\n${inner}${marks.map(mark => ` ${mark}`).join('')}\n${indent}`,
    close: '\\]',
    place: 'display',
    packages: [],
  }
}

/** Where a formula may go, each with why not, or null */
export function stylesFor(
  analysis: Analysis
): { id: Style; reason: Reason | null }[] {
  const { formula, kind, marks, rows, style, tokens } = analysis
  const hasRows = rows.length > 1 || rows.some(({ cells }) => cells.length > 1)
  const reason = (id: Style): Reason | null => {
    if (id === style) return null
    if (formula.onlyInline && id !== 'inline') return 'argument'
    if (kind !== 'single') {
      if (id === 'inline') return 'rows'
      // one number for each row
      return tokens.some(isMark) || kind === 'other' ? 'numbers' : null
    }
    if (id === 'inline') {
      if (marks.length > 0) return 'label'
      const isBlock = tokens.some(
        ({ type, name }) =>
          type === 'begin' && /^(?:aligned|split|gathered|multlined)/.test(name)
      )
      return hasRows || isBlock ? 'rows' : null
    }
    // without a number a label refers to nothing
    if (id === 'display' && marks.some(mark => mark.startsWith('\\label'))) {
      return 'label'
    }
    return null
  }
  return (['inline', 'display', 'numbered'] as const).map(id => ({
    id,
    reason: reason(id),
  }))
}
