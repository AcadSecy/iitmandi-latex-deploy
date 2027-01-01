import { rationalLatex, neg, isOne, Rational } from './rational'
import type { RowOperation } from './linear-algebra'

export const BRACKETS = [
  'parentheses',
  'square',
  'bars',
  'double_bars',
  'braces',
  'none',
] as const
export type Brackets = (typeof BRACKETS)[number]

const ENVIRONMENTS: Record<Brackets, string> = {
  parentheses: 'pmatrix',
  square: 'bmatrix',
  bars: 'vmatrix',
  double_bars: 'Vmatrix',
  braces: 'Bmatrix',
  none: 'matrix',
}
const DELIMITERS: Record<Brackets, [string, string]> = {
  parentheses: ['\\left(', '\\right)'],
  square: ['\\left[', '\\right]'],
  bars: ['\\left|', '\\right|'],
  double_bars: ['\\left\\|', '\\right\\|'],
  braces: ['\\left\\{', '\\right\\}'],
  none: ['', ''],
}

// \\ takes a [ or * after it as its own option
const cellLatex = (cell: string) => (/^[[*]/.test(cell) ? `{${cell}}` : cell)

/**
 * A matrix of LaTeX entries, with an upright line after column `bar` if that
 * is given. Short ones come on one line.
 */
export function matrixLatex(
  cells: string[][],
  brackets: Brackets,
  bar?: number
) {
  const columns = cells[0].length
  const hasBar = bar !== undefined && bar > 0 && bar < columns
  const tall = cells.map(row => row.some(cell => cell.includes('\\frac')))
  const rows = cells.map((row, r) => {
    const text = row.map(cellLatex).join(' & ')
    if (r === cells.length - 1) return text
    return `${text} \\\\${tall[r] || tall[r + 1] ? '[3pt]' : ''}`
  })
  const [open, close] = hasBar ? DELIMITERS[brackets] : ['', '']
  const name = hasBar ? 'array' : ENVIRONMENTS[brackets]
  const format = hasBar
    ? `{${'c'.repeat(bar)}|${'c'.repeat(columns - bar)}}`
    : ''
  const begin = `${open}\\begin{${name}}${format}`
  const end = `\\end{${name}}${close}`
  const oneLine = `${begin} ${rows.join(' ')} ${end}`
  if (columns === 1 && oneLine.length <= 78) return oneLine
  return [begin, ...rows.map(row => `  ${row}`), end].join('\n')
}

const NAMES_WITH_WIDTH: Record<string, number> = {
  sin: 1.3,
  cos: 1.4,
  tan: 1.5,
  cdot: 0.7,
  times: 1.2,
  to: 1.6,
  leftrightarrow: 1.6,
  sim: 1.3,
  equiv: 1.4,
  land: 1.15,
  lor: 1.15,
  oplus: 1.25,
  uparrow: 1.1,
  downarrow: 1.1,
  lnot: 0.7,
  overline: 0,
  det: 1.5,
  operatorname: 0,
  left: 0,
  right: 0,
  text: 0,
  quad: 1,
  qquad: 2,
}

/**
 * About how wide a formula is, in em of the normal text size. Good enough to
 * choose where a line breaks, not more.
 */
export function mathWidth(latex: string): number {
  const matrix =
    /\\begin\{(array|[pbvVB]?matrix)\}(?:\{([^{}]*)\})?([^]*?)\\end\{\1\}/.exec(
      latex
    )
  if (matrix) {
    const rows = matrix[3]
      .split(/\\\\(?:\[3pt\])?/)
      .map(row => row.split('&').map(cell => mathWidth(cell.trim())))
    const columns = Math.max(...rows.map(row => row.length))
    let width = columns + 0.6
    for (let c = 0; c < columns; c++) {
      width += Math.max(...rows.map(row => row[c] ?? 0))
    }
    const before = latex.slice(0, matrix.index)
    const after = latex.slice(matrix.index + matrix[0].length)
    return mathWidth(before) + width + mathWidth(after)
  }
  const arrow = /\\xrightarrow/.exec(latex)
  if (arrow) {
    const rest = latex.slice(arrow.index + 12)
    const labels = rest.split(/\\\\/)
    const width = Math.max(
      ...labels.map(label => mathWidth(label.replace(/\\substack/g, '')))
    )
    return mathWidth(latex.slice(0, arrow.index)) + width * 0.72 + 1
  }
  const fraction = /\\frac\{([^{}]*)\}\{([^{}]*)\}/.exec(latex)
  if (fraction) {
    return (
      mathWidth(latex.slice(0, fraction.index)) +
      Math.max(mathWidth(fraction[1]), mathWidth(fraction[2])) * 0.72 +
      0.3 +
      mathWidth(latex.slice(fraction.index + fraction[0].length))
    )
  }
  let width = 0
  const small = latex.replace(
    /[_^](?:\{([^{}]*)\}|(\\[a-zA-Z]+|.))/g,
    (_, group, one) => {
      width += mathWidth(group ?? one) * 0.72
      return ' '
    }
  )
  for (const token of small.match(/\\[a-zA-Z]+|\\.|[^\s{}&]/g) ?? []) {
    if (token.startsWith('\\')) {
      width += NAMES_WITH_WIDTH[token.slice(1)] ?? 0.6
    } else if (/[+=-]/.test(token)) width += 1.1
    else if (/[(),.|[\]]/.test(token)) width += 0.35
    else if (/\d/.test(token)) width += 0.5
    else width += 0.55
  }
  return width
}

const rowName = (index: number) => `R_{${index + 1}}`.replace(/\{(\d)\}/, '$1')

const times = (value: Rational, row: number) =>
  `${isOne(value) ? '' : rationalLatex(value)}${rowName(row)}`

export function operationLatex(operation: RowOperation) {
  const row = rowName(operation.row)
  switch (operation.kind) {
    case 'swap':
      return `${row} \\leftrightarrow ${rowName(operation.with)}`
    case 'scale':
      return isOne(neg(operation.by))
        ? `${row} \\to -${row}`
        : `${row} \\to ${times(operation.by, operation.row)}`
    case 'add':
      return operation.times.n < 0n
        ? `${row} \\to ${row} - ${times(neg(operation.times), operation.from)}`
        : `${row} \\to ${row} + ${times(operation.times, operation.from)}`
  }
}

const stack = (lines: string[]) =>
  lines.length === 1 ? lines[0] : `\\substack{${lines.join(' \\\\ ')}}`

/** An arrow with the row operations over it, and below it when there are many */
export function arrowLatex(operations: RowOperation[]) {
  const lines = operations.map(operationLatex)
  if (lines.length <= 3) return `\\xrightarrow{${stack(lines)}}`
  const half = Math.ceil(lines.length / 2)
  return `\\xrightarrow[${stack(lines.slice(half))}]{${stack(lines.slice(0, half))}}`
}

/** A line of a derivation: what stands left and right of the alignment */
export type Row = { left: string; right: string }

// the text width of beamer, the narrowest of the usual classes, is 28em
const LINE = 27
const PAGE_LINES = 24

/**
 * One derivation: `left`, then the parts, as many on a line as fit. Each part
 * starts with its = sign or arrow.
 */
export function chain(left: string, parts: string[], glue = '\n'): Row[] {
  const rows: Row[] = []
  let width = 0
  const indent = mathWidth(left)
  for (const part of parts) {
    const own = mathWidth(part) + 0.4
    if (rows.length > 0 && width + own <= LINE - indent) {
      rows[rows.length - 1].right += glue + part
      width += own
    } else {
      // {} gives a sign at the start of a line its usual space
      const goesOn = rows.length > 0 && /^(?:\+|\\lor)/.test(part)
      rows.push({
        left: rows.length === 0 ? left : '',
        right: goesOn ? `\\quad {}${part}` : part,
      })
      width = own + (goesOn ? 1 : 0)
    }
  }
  return rows
}

export type Display = {
  /** For the preview: the formula alone */
  math: string
  /** What goes in the document */
  code: string
  /** Wider than a page even in small type */
  tooWide: boolean
}

const indentLines = (text: string) => text.replace(/^(?=.)/gm, '  ')

const SIZES: [string, number][] = [
  ['\\small', 0.92],
  ['\\footnotesize', 0.84],
  ['\\scriptsize', 0.74],
]

/** Display math for the rows, in smaller type when a line is too wide */
export function displayLatex(rows: Row[]): Display {
  const left = Math.max(...rows.map(row => mathWidth(row.left)))
  const width = left + Math.max(...rows.map(row => mathWidth(row.right)))
  const lines = rows.reduce(
    (total, { right }) =>
      total +
      Math.max(
        1.3,
        ...(right.match(/\\begin\{[^]*?\\end\{/g) ?? []).map(
          matrix => (matrix.match(/\\\\/g)?.length ?? 0) + 1
        )
      ),
    0
  )
  let math: string
  if (rows.length === 1) {
    const { left, right } = rows[0]
    math = `\\[\n${indentLines(left ? `${left} ${right}` : right)}\n\\]`
  } else {
    const body = rows.map(
      ({ left, right }) => `${left ? `${left} ` : ''}&${right}`
    )
    math = `\\begin{align*}\n${indentLines(body.join(' \\\\\n'))}\n\\end{align*}`
  }
  const columns = Math.max(
    ...rows.map(
      ({ right }) => (right.split('\\\\')[0].match(/&/g) ?? []).length
    )
  )
  const before: string[] = []
  let tooWide = false
  if (width > LINE + 2) {
    // narrower gaps between the columns come with the smaller type
    const narrow = width - columns * 0.4
    const size = SIZES.find(([, factor]) => narrow * factor <= LINE + 2)
    tooWide = !size && narrow * SIZES[2][1] > LINE + 6
    // a new paragraph, as the size would change the lines of the one before
    before.push(
      `\\par${(size ?? SIZES[2])[0]}`,
      '\\setlength{\\arraycolsep}{3pt}'
    )
  }
  if (rows.length > 1 && lines > PAGE_LINES) before.push('\\allowdisplaybreaks')
  const code =
    before.length > 0
      ? ['\\begingroup', ...before, math, '\\endgroup'].join('\n')
      : math
  // MathJax takes the formula of \[ \] without the brackets
  return {
    math: rows.length === 1 ? math.slice(3, -3).trim() : math,
    code,
    tooWide,
  }
}
