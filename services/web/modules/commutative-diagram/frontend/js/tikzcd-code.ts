// Writes the tikz-cd code for the commutative diagram dialog: a grid of
// objects (math) and labelled arrows between them. Nothing here touches the
// editor.
import { neededPackageChanges } from '@/features/source-editor/utils/needed-packages'
import {
  packageChanges,
  TextChange,
} from '../../../insert-plot/frontend/js/block-insertion'
import {
  documentBodyStart,
  maskComments,
  splitList,
} from '../../../page-setup/frontend/js/preamble'

export type ArrowStyle =
  | 'plain'
  | 'hook'
  | 'two-heads'
  | 'dashed'
  | 'maps-to'
  | 'equal'

export const ARROW_STYLES: ArrowStyle[] = [
  'plain',
  'hook',
  'two-heads',
  'dashed',
  'maps-to',
  'equal',
]

const STYLE_OPTIONS: Record<ArrowStyle, string | null> = {
  plain: null,
  hook: 'hook',
  'two-heads': 'two heads',
  dashed: 'dashed',
  'maps-to': 'maps to',
  equal: 'equal',
}

export type Cell = { row: number; column: number }

/**
 * Where the label goes: above or below the arrow, or for an arrow that goes
 * straight up or down, to its left ('above') or right ('below')
 */
export type LabelPosition = 'above' | 'below'

export type Arrow = {
  from: Cell
  to: Cell
  label: string
  position: LabelPosition
  style: ArrowStyle
}

export type Diagram = {
  /** The objects, row by row */
  cells: string[][]
  arrows: Arrow[]
}

export const MAX_ROWS = 6
export const MAX_COLUMNS = 6

/**
 * Loads tikz-cd in a main file unless it, or TikZ's cd library, is loaded, and
 * what the math in the diagram needs
 */
export function diagramPreambleChanges(doc: string, code = ''): TextChange[] {
  return [
    ...(loadsTikzLibrary(doc, 'cd') ? [] : packageChanges(doc, 'tikz-cd')),
    ...neededPackageChanges(doc, code),
  ]
}

function loadsTikzLibrary(doc: string, library: string) {
  const bodyStart = documentBodyStart(doc)
  if (bodyStart === -1) return false
  const preamble = maskComments(doc.slice(0, bodyStart))
  for (const match of preamble.matchAll(/\\usetikzlibrary\s*\{([^}]*)\}/g)) {
    if (splitList(match[1]).includes(library)) return true
  }
  return false
}

/**
 * Whether math typed in a cell or a label would break the diagram: every {
 * needs a matching } and every \left a matching \right, and it can't contain
 * \\ (a new row) or end with a lone backslash.
 */
export function isInvalidMath(text: string) {
  let depth = 0
  // the \left commands without a \right yet, in each open group
  const lefts = [0]
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') {
      if (i === text.length - 1 || text[i + 1] === '\\') return true
      const command = /^[a-zA-Z]*/.exec(text.slice(i + 1))![0]
      if (command === 'left') lefts[depth]++
      if (command === 'right' && --lefts[depth] < 0) return true
      i++
    } else if (ch === '{') {
      depth++
      lefts.push(0)
    } else if (ch === '}') {
      if (--depth < 0 || lefts.pop() !== 0) return true
    }
  }
  return depth !== 0 || lefts[0] !== 0
}

/**
 * Math as it goes in the diagram: % # $ are escaped, & and \& become
 * \symbol{38} (because \& is the diagram's column separator), and dollar
 * signs around the whole text are dropped (the cells are math already).
 */
export function escapeMath(text: string) {
  let math = text.trim()
  const wrapped = /^\$([^$]+)\$$/.exec(math)
  if (wrapped) math = wrapped[1].trim()
  let result = ''
  for (let i = 0; i < math.length; i++) {
    const ch = math[i]
    if (ch === '\\') {
      result += math[i + 1] === '&' ? '\\symbol{38}' : math.slice(i, i + 2)
      i++
    } else if (ch === '&') {
      result += '\\symbol{38}'
    } else if ('%#$'.includes(ch)) {
      result += '\\' + ch
    } else {
      result += ch
    }
  }
  return result
}

/** tikz-cd's direction for an arrow, such as r, d or rrd */
export function arrowDirection(from: Cell, to: Cell) {
  const rows = to.row - from.row
  const columns = to.column - from.column
  return (
    (columns > 0 ? 'r' : 'l').repeat(Math.abs(columns)) +
    (rows > 0 ? 'd' : 'u').repeat(Math.abs(rows))
  )
}

/** Whether an arrow goes straight up or down */
export function isVertical(arrow: Pick<Arrow, 'from' | 'to'>) {
  return arrow.from.column === arrow.to.column
}

// tikz-cd puts a label on the left of the arrow's direction of travel; a
// swapped label (with ') goes on its right
function isSwapped({ from, to, position }: Arrow) {
  const rows = to.row - from.row
  const columns = to.column - from.column
  if (columns === 0) {
    // the left of an arrow going down is on the right of the page
    return position === 'above' ? rows > 0 : rows < 0
  }
  // the left of an arrow going right is above it
  return position === 'above' ? columns < 0 : columns > 0
}

function arrowCode(arrow: Arrow) {
  const options = [arrowDirection(arrow.from, arrow.to)]
  const style = STYLE_OPTIONS[arrow.style]
  if (style) options.push(style)
  const label = escapeMath(arrow.label)
  if (label) {
    // braces keep commas, brackets, quotes and = from ending the label
    const text = /[,[\]"=]/.test(label) ? `{${label}}` : label
    options.push(`"${text}"${isSwapped(arrow) ? "'" : ''}`)
  }
  return `\\arrow[${options.join(', ')}]`
}

const sameCell = (a: Cell, b: Cell) => a.row === b.row && a.column === b.column

/** Whether the diagram can be written: some object, nothing invalid */
export function canWriteDiagram({ cells, arrows }: Diagram) {
  return (
    cells.some(row => row.some(cell => cell.trim() !== '')) &&
    !cells.some(row => row.some(isInvalidMath)) &&
    !arrows.some(
      arrow => isInvalidMath(arrow.label) || sameCell(arrow.from, arrow.to)
    )
  )
}

const INDENT = '    '

// TikZ reads a [ or | at the start of a cell as options for that cell, and a
// [ after \\ as extra space between the rows
function cellCode(cell: string) {
  const math = escapeMath(cell)
  return /^[[|]/.test(math) ? `{${math}}` : math
}

/**
 * A tikzcd environment for the diagram, in display math unless `inMath`.
 * Null when the diagram has no objects or something in it is invalid.
 */
export function tikzcdCode(diagram: Diagram, inMath = false) {
  if (!canWriteDiagram(diagram)) return null
  const rows = diagram.cells.map((row, r) => {
    const cells = row.map((cell, c) =>
      [
        cellCode(cell),
        ...diagram.arrows
          .filter(arrow => sameCell(arrow.from, { row: r, column: c }))
          .map(arrowCode),
      ]
        .filter(Boolean)
        .join(' ')
    )
    // empty cells at the end of a row are left out
    while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop()
    return cells.join(' \\& ')
  })
  while (rows.length > 0 && rows[rows.length - 1] === '') rows.pop()
  const environment = [
    // with a plain & the diagram stops the compile in a slide (beamer) and in
    // an accessible PDF, which both read it as the argument of a command
    '\\begin{tikzcd}[ampersand replacement=\\&]',
    ...rows.map(
      (row, i) =>
        INDENT +
        [row, i < rows.length - 1 ? '\\\\' : ''].filter(Boolean).join(' ')
    ),
    '\\end{tikzcd}',
  ]
  return (inMath ? environment : ['\\[', ...environment, '\\]']).join('\n')
}
