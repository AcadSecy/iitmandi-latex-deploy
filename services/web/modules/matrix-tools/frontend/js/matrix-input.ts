import { inLiteralBlock } from '../../../iitmandi-logo/frontend/js/logo-insertion'
import type { Brackets } from './matrix-latex'
import { MAX_SIZE } from './calculate'

export type Table = {
  cells: string[][]
  /** Rows or columns were left out because there were too many */
  cut: boolean
}

export type LatexMatrix = Table & {
  brackets: Brackets
  bar?: number
  /** Where it stands in the text, with \left and \right */
  from: number
  to: number
  /** Whether the dialog can write it again without losing anything */
  exact: boolean
}

const ENVIRONMENT =
  /\\begin\{(array|smallmatrix|([pbvVB]?)matrix(\*?))\}(?:\[[^\]]*\])?/g

const STYLES: Record<string, Brackets> = {
  '': 'none',
  p: 'parentheses',
  b: 'square',
  v: 'bars',
  V: 'double_bars',
  B: 'braces',
}
const AFTER_LEFT: Record<string, Brackets> = {
  '(': 'parentheses',
  '[': 'square',
  '|': 'bars',
  '\\|': 'double_bars',
  '\\{': 'braces',
}
const LEFT = /\\left\s*(\(|\[|\\\||\||\\\{)\s*$/
const RIGHT = /^\s*\\right\s*(\)|\]|\\\||\||\\\})/
const PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '|': '|',
  '\\|': '\\|',
  '\\{': '\\}',
}
// cells over several columns, and lines or rows in old spellings
const MORE_THAN_A_GRID =
  /\\(?:begin|multicolumn|multirow|hdotsfor|cline|noalign|cr)(?![a-zA-Z])/

// splits at a separator outside {groups}
function split(text: string, separator: RegExp) {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; ) {
    const match = depth === 0 && separator.exec(text.slice(i))
    if (match && match.index === 0 && match[0]) {
      parts.push(text.slice(start, i))
      i += match[0].length
      start = i
      continue
    }
    if (text[i] === '\\') i++
    else if (text[i] === '{') depth++
    else if (text[i] === '}') depth--
    i++
  }
  parts.push(text.slice(start))
  return parts.map(part => part.trim())
}

function squareOff(rows: string[][]): Table | null {
  const columns = Math.max(0, ...rows.map(row => row.length))
  if (columns === 0) return null
  return {
    cells: rows
      .slice(0, MAX_SIZE)
      .map(row =>
        Array.from(
          { length: Math.min(columns, MAX_SIZE) },
          (_, c) => row[c] ?? ''
        )
      ),
    cut: rows.length > MAX_SIZE || columns > MAX_SIZE,
  }
}

function latexRows(body: string) {
  const rows = split(body, /^\\\\(?:\*|\s*\[[^\]]*\])?/).map(row =>
    split(row.replace(/\\hline\b/g, ' '), /^&/)
  )
  while (rows.length > 0 && rows[rows.length - 1].every(cell => cell === '')) {
    rows.pop()
  }
  return rows
}

/** The matrices written in a piece of LaTeX, in their order */
export function readLatexMatrices(source: string): LatexMatrix[] {
  // comments become spaces, so that the places stay the same
  const text = source.replace(/((?:^|[^\\])(?:\\\\)*)%.*$/gm, (all, before) =>
    before.padEnd(all.length)
  )
  const matrices: LatexMatrix[] = []
  let end = 0
  for (const match of text.matchAll(ENVIRONMENT)) {
    if (match.index < end) continue
    const [whole, name, letter, star] = match
    const close = `\\end{${name}}`
    let bodyStart = match.index + whole.length
    const bodyEnd = text.indexOf(close, bodyStart)
    if (bodyEnd === -1) continue
    let from = match.index
    let to = bodyEnd + close.length
    end = to
    let brackets: Brackets = STYLES[letter ?? '']
    let bar: number | undefined
    let exact =
      name !== 'smallmatrix' &&
      !star &&
      !whole.endsWith(']') &&
      // comments and spaces between rows that the dialog would leave out
      text.slice(bodyStart, bodyEnd) === source.slice(bodyStart, bodyEnd) &&
      !/\\\\(?:\*|\s*\[(?!3pt\]))/.test(text.slice(bodyStart, bodyEnd))
    if (name === 'array') {
      const format = /^\s*\{([^{}]*)\}/.exec(text.slice(bodyStart, bodyEnd))
      if (!format) continue
      bodyStart += format[0].length
      const columns = format[1].replace(/\s/g, '')
      const bars = columns.match(/\|/g)?.length ?? 0
      if (!/^[clr|]*$/.test(columns)) exact = false
      if (/[lr]/.test(columns) || bars > 1) exact = false
      const place = columns.indexOf('|')
      if (place > 0 && place < columns.length - 1) bar = place
      else if (place !== -1) exact = false
      const left = LEFT.exec(text.slice(0, from))
      const right = RIGHT.exec(text.slice(to))
      if (left && right) {
        brackets = AFTER_LEFT[left[1]]
        if (right[1] !== PAIRS[left[1]]) exact = false
        from = left.index
        to += right[0].length
        end = to
      }
    }
    const body = text.slice(bodyStart, bodyEnd)
    // a matrix of matrices is more than the grid can show
    if (MORE_THAN_A_GRID.test(body)) continue
    if (body.includes('\\hline')) exact = false
    const table = squareOff(latexRows(body))
    if (!table) continue
    matrices.push({
      ...table,
      brackets,
      bar: bar !== undefined && bar < table.cells[0].length ? bar : undefined,
      from,
      to,
      exact: exact && !table.cut,
    })
  }
  return matrices
}

// 1,234 and 12,34,567, but not 1,5
const GROUPED = /^[+-]?\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d+)?$/
const unquote = (cell: string) => cell.replace(/^"([^]*)"$/, '$1').trim()
const NUMBER = /^[+-−]?[\d.]+(?:\/\d+|[eE][+-]?\d+)?$/

// a comma in "quotes" or in brackets, as in f(x, y), does not end the cell
function csvCells(line: string) {
  const cells = ['']
  let quoted = false
  let depth = 0
  for (const ch of line) {
    if (ch === '"') quoted = !quoted
    if ('{(['.includes(ch)) depth++
    if ('})]'.includes(ch)) depth--
    if (ch === ',' && !quoted && depth === 0) cells.push('')
    else cells[cells.length - 1] += ch
  }
  return cells.map(cell => cell.trim())
}

/**
 * The cells of a table that was copied from a spreadsheet, a .csv file, a
 * LaTeX matrix, or from Python or MATLAB. Null when the text is one entry.
 */
export function readTable(source: string): Table | null {
  const text = source.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  if (text.trim() === '') return null
  const [matrix] = readLatexMatrices(text)
  if (matrix) return { cells: matrix.cells, cut: matrix.cut }

  // [1 2; 3 4], A = [1 2; 3 4]; and np.array([[1, 2], [3, 4]])
  const list = text
    .replace(/^\s*(?:[\w.]+\s*=\s*)?(?=\[)/, '')
    .replace(
      /^\s*(?:[\w.]+\s*=\s*)?[a-zA-Z][\w.]*\(\s*(\[[^]*\])[^\]]*\)\s*;?\s*$/,
      '$1'
    )
  const inBrackets = /^\s*\[([^]*)\]\s*;?\s*$/.exec(list)
  if (inBrackets) {
    const inner = inBrackets[1]
    const lists = [...inner.matchAll(/[[(]([^[\]()]*)[\])]/g)].map(m => m[1])
    const rows = lists.length > 0 ? lists : inner.split(/;|\n/)
    return squareOff(
      rows
        .filter(row => row.trim() !== '')
        .map(row =>
          row
            .trim()
            .replace(/,\s*$/, '')
            .split(/\s*,\s*|\s+/)
        )
    )
  }

  let rows: string[][]
  const lines = text.split('\n')
  if (text.includes('\t')) {
    rows = lines.map(line => line.split('\t').map(unquote))
  } else if (/(^|[^\\])&/.test(text)) {
    rows = latexRows(text)
  } else {
    const filled = lines.filter(line => line.trim() !== '')
    if (filled.every(line => split(line, /^;/).length > 1)) {
      rows = filled.map(line => split(line, /^;/).map(unquote))
    } else if (filled.some(line => csvCells(line).length > 1)) {
      rows = filled.map(line => csvCells(line).map(unquote))
    } else {
      rows = filled.map(line => split(line.trim(), /^\s+/))
      const plain = rows.every(row => row.every(cell => NUMBER.test(cell)))
      // "x + 1" is one entry, "1 2 3" is a row
      if (!plain) rows = filled.map(line => [line.trim()])
    }
  }
  const table = squareOff(
    rows.map(row =>
      row.map(cell => (GROUPED.test(cell) ? cell.replace(/,/g, '') : cell))
    )
  )
  if (!table) return null
  return table.cells.length === 1 && table.cells[0].length === 1 && !table.cut
    ? null
    : table
}

const AROUND = 6000

/**
 * Where `text` from findSource stands now, when others may have typed before
 * it. Null when it is no longer there as it was.
 */
export function findSourceAgain(
  doc: string,
  from: number,
  to: number,
  text: string
) {
  const now = findSource(doc, from, to)
  return now?.text === text ? now.from : null
}

/**
 * The text that holds the matrices to load: the selection, or the matrix that
 * the cursor or the selection is in. Null when there is none.
 */
export function findSource(
  doc: string,
  from: number,
  to: number
): { from: number; text: string } | null {
  if (inLiteralBlock(doc, from)) return null
  const selection = doc.slice(from, to)
  if (readLatexMatrices(selection).length > 0) return { from, text: selection }
  const start = Math.max(0, from - AROUND)
  const near = doc.slice(start, to + AROUND)
  const around = readLatexMatrices(near).find(
    matrix =>
      start + matrix.from <= from &&
      start + matrix.to >= to &&
      !inLiteralBlock(doc, start + matrix.from)
  )
  return around
    ? { from: start + around.from, text: near.slice(around.from, around.to) }
    : null
}
