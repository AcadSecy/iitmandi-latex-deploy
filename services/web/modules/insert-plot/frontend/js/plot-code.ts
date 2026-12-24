// Writes the pgfplots code for the "Insert plot" dialog: a figure with one
// axis that plots either a function of x or two columns of a data file in
// the project. Nothing here touches the editor.
import { neededPackageChanges } from '@/features/source-editor/utils/needed-packages'
import { packageChanges, TextChange } from './block-insertion'

// pgfplots 1.18 is the current release in TeX Live 2025 and 2026; asking for
// it, rather than "newest", keeps old documents drawing the same way.
export const PGFPLOTS_COMPAT = '1.18'

/**
 * Loads pgfplots in a main file unless it is loaded already, and what the math
 * in the labels needs
 */
export function plotPreambleChanges(doc: string, code = ''): TextChange[] {
  return [
    ...packageChanges(
      doc,
      'pgfplots',
      // pgfplotstable loads pgfplots itself
      ['pgfplotstable'],
      [`\\pgfplotsset{compat=${PGFPLOTS_COMPAT}}`]
    ),
    ...neededPackageChanges(doc, code),
  ]
}

const TEXT_ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  $: '\\$',
  '&': '\\&',
  '#': '\\#',
  '%': '\\%',
  _: '\\_',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
  // the default font has other characters in place of these three
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
}

/** Text with every character that is special to LaTeX escaped */
export function escapeText(text: string) {
  return text.replace(/[\\{}$&#%_^~<>|]/g, ch => TEXT_ESCAPES[ch])
}

// Whether math typed between dollar signs can be written as it is: it must
// not end the line, start an alignment or leave a group open
function isSafeMath(math: string) {
  if (math.trim() === '') return false
  let depth = 0
  for (let i = 0; i < math.length; i++) {
    const ch = math[i]
    if (ch === '\\') {
      if (i === math.length - 1) return false
      i++
    } else if (ch === '{') {
      depth++
    } else if (ch === '}') {
      if (--depth < 0) return false
    } else if (ch === '%' || ch === '#' || ch === '&') {
      return false
    }
  }
  return depth === 0
}

/**
 * A label or caption as LaTeX: text is escaped, and math between a pair of
 * dollar signs (such as $x^2$) is kept when it is safe to write as it is.
 */
export function escapeLabel(text: string) {
  const parts = text.trim().split('$')
  // an odd number of dollar signs: they are all text
  if (parts.length % 2 === 0) return escapeText(text.trim())
  return parts
    .map((part, i) => {
      if (i % 2 === 0) return escapeText(part)
      return isSafeMath(part) ? `$${part}$` : escapeText(`$${part}$`)
    })
    .join('')
}

// Constants of the PGF math parser, and the variable x
const PGF_CONSTANTS = new Set(['e', 'false', 'pi', 'rand', 'rnd', 'true', 'x'])

// Functions of the PGF math parser by how many arguments they take. Those
// that pgfplots can't draw (frac, iseven, isodd, isprime, Mod, real) are left
// out: they stop with an error.
const PGF_FUNCTIONS = new Map<string, number>([
  ...[
    'abs',
    'acos',
    'asin',
    'atan',
    'ceil',
    'cos',
    'cosec',
    'cosh',
    'cot',
    'deg',
    'exp',
    'factorial',
    'floor',
    'int',
    'ln',
    'log10',
    'log2',
    'neg',
    'not',
    'rad',
    'round',
    'sec',
    'sign',
    'sin',
    'sinh',
    'sqrt',
    'tan',
    'tanh',
  ].map((name): [string, number] => [name, 1]),
  ...[
    'add',
    'and',
    'atan2',
    'divide',
    'equal',
    'greater',
    'less',
    'mod',
    'multiply',
    'notequal',
    'notgreater',
    'notless',
    'or',
    'pow',
    'subtract',
    'veclen',
  ].map((name): [string, number] => [name, 2]),
  ['ifthenelse', 3],
  // two or more: with only one, LaTeX never finishes
  ['max', Infinity],
  ['min', Infinity],
])

export type ExpressionProblem =
  | { kind: 'empty' }
  | { kind: 'character'; character: string }
  | { kind: 'brackets' }
  | { kind: 'name'; name: string }
  /** Two values side by side, as in 2x: PGF does not multiply them */
  | { kind: 'multiply'; text: string }
  /** Something is missing next to this part, as in x^ or sin() */
  | { kind: 'incomplete'; text: string }

type Token = { type: 'number' | 'name' | 'symbol'; text: string }

function tokenize(expression: string): Token[] {
  const token =
    /((?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)|([A-Za-z][A-Za-z0-9]*)|[=!<>]=|[^\s]/g
  return [...expression.matchAll(token)].map(match => ({
    type: match[1] ? 'number' : match[2] ? 'name' : 'symbol',
    text: match[0],
  }))
}

const BINARY = new Set([
  '+',
  '-',
  '*',
  '/',
  '^',
  '==',
  '!=',
  '<',
  '>',
  '<=',
  '>=',
])

/** Whether the values and operators follow one another as PGF needs them */
function structureProblem(tokens: Token[]): ExpressionProblem | null {
  // open brackets with the function they belong to, and the ? without a :
  const open: { name: string | null; args: number; choices: number }[] = [
    { name: null, args: 1, choices: 0 },
  ]
  let needsValue = true
  let previous = ''
  for (const [i, { type, text }] of tokens.entries()) {
    const frame = open[open.length - 1]
    const incomplete: ExpressionProblem = {
      kind: 'incomplete',
      text: `${previous}${text}`,
    }
    if (type !== 'symbol' || text === '(') {
      if (!needsValue) {
        return { kind: 'multiply', text: `${previous}${text}` }
      }
      if (text === '(') {
        const called = i > 0 && PGF_FUNCTIONS.has(previous)
        open.push({ name: called ? previous : null, args: 1, choices: 0 })
      } else if (type === 'name' && PGF_FUNCTIONS.has(text)) {
        if (tokens[i + 1]?.text !== '(') return { kind: 'incomplete', text }
      } else {
        needsValue = false
      }
    } else if (needsValue) {
      // a sign or logical not may come before a value
      if (text !== '+' && text !== '-' && text !== '!') return incomplete
    } else if (BINARY.has(text)) {
      needsValue = true
    } else if (text === '?') {
      frame.choices++
      needsValue = true
    } else if (text === ':') {
      if (--frame.choices < 0) return incomplete
      needsValue = true
    } else if (text === ',') {
      if (!frame.name || frame.choices !== 0) return incomplete
      frame.args++
      needsValue = true
    } else if (text === ')') {
      const expected = frame.name ? PGF_FUNCTIONS.get(frame.name)! : 1
      if (
        frame.choices !== 0 ||
        (expected === Infinity ? frame.args < 2 : frame.args !== expected)
      ) {
        return { kind: 'incomplete', text: frame.name ?? text }
      }
      open.pop()
    } else if (text !== '!') {
      return incomplete
    }
    previous = text
  }
  return needsValue || open[0].choices !== 0
    ? { kind: 'incomplete', text: previous }
    : null
}

/** Why a function can't be plotted, or null when it can */
export function expressionProblem(
  expression: string
): ExpressionProblem | null {
  if (expression.trim() === '') return { kind: 'empty' }
  const bad = /[^A-Za-z0-9\s+\-*/^().,<>=!?:]/.exec(expression)
  if (bad) return { kind: 'character', character: bad[0] }
  let depth = 0
  for (const ch of expression) {
    if (ch === '(') depth++
    if (ch === ')' && --depth < 0) return { kind: 'brackets' }
  }
  if (depth !== 0) return { kind: 'brackets' }
  const tokens = tokenize(expression)
  for (const { type, text } of tokens) {
    if (
      type === 'name' &&
      !PGF_CONSTANTS.has(text) &&
      !PGF_FUNCTIONS.has(text)
    ) {
      return { kind: 'name', name: text }
    }
  }
  return structureProblem(tokens)
}

const TRIG = new Set(['sin', 'cos', 'tan', 'sec', 'cosec', 'cot'])
const INVERSE_TRIG = new Set(['asin', 'acos', 'atan', 'atan2'])

/**
 * The unit of the angles in a function. People write sin(x) meaning radians,
 * but one written for PGF, as in sin(deg(x)) or rad(atan(x)), converts from
 * or to PGF's own degrees already.
 */
function angleUnit(expression: string): 'radians' | 'degrees' | null {
  const open: string[] = []
  let previous = ''
  let hasAngles = false
  for (const { text } of tokenize(expression)) {
    if (text === '(') open.push(previous)
    if (text === ')') open.pop()
    if (TRIG.has(text) || INVERSE_TRIG.has(text)) hasAngles = true
    if (text === 'deg' && open.some(name => TRIG.has(name))) return 'degrees'
    if (INVERSE_TRIG.has(text) && open.includes('rad')) return 'degrees'
    previous = text
  }
  return hasAngles ? 'radians' : null
}

/** The number in a domain field, or null when it is not a plain number */
export function parseNumber(text: string): number | null {
  const trimmed = text.trim()
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Math.abs(value) <= 1e6 ? value : null
}

/** The number of samples, or null unless it is a whole number from 2 to 500 */
export function parseSamples(text: string): number | null {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return value >= 2 && value <= 500 ? value : null
}

export type Labels = {
  xlabel: string
  ylabel: string
  caption: string
}

const INDENT = '    '

// A label written by the user, as LaTeX; empty when there is none
const label = (text: string) => (text.trim() ? escapeLabel(text) : '')

/** The figure around a plot; the labels are LaTeX already */
function figure(
  { xlabel, ylabel, caption }: Labels,
  axisOptions: string[],
  plot: string
) {
  const options = [
    ...(xlabel ? [`xlabel={${xlabel}}`] : []),
    ...(ylabel ? [`ylabel={${ylabel}}`] : []),
    ...axisOptions,
  ]
  const axis =
    options.length === 0
      ? [`${INDENT.repeat(2)}\\begin{axis}`]
      : [
          `${INDENT.repeat(2)}\\begin{axis}[`,
          ...options.map(option => `${INDENT.repeat(3)}${option},`),
          `${INDENT.repeat(2)}]`,
        ]
  return [
    '\\begin{figure}[htbp]',
    `${INDENT}\\centering`,
    `${INDENT}\\begin{tikzpicture}`,
    ...axis,
    `${INDENT.repeat(3)}${plot}`,
    `${INDENT.repeat(2)}\\end{axis}`,
    `${INDENT}\\end{tikzpicture}`,
    ...(caption ? [`${INDENT}\\caption{${caption}}`] : []),
    '\\end{figure}',
  ].join('\n')
}

export type FunctionPlot = Labels & {
  expression: string
  from: number
  to: number
  samples: number
}

/** A figure that plots a function of x, which must have no problem */
export function functionPlotCode(plot: FunctionPlot) {
  const expression = plot.expression.trim().replace(/\s+/g, ' ')
  return figure(
    {
      xlabel: label(plot.xlabel),
      ylabel: label(plot.ylabel),
      caption: label(plot.caption),
    },
    // pgfplots uses degrees by default
    angleUnit(expression) === 'radians' ? ['trig format plots=rad'] : [],
    `\\addplot[blue, thick, domain=${plot.from}:${plot.to}, samples=${plot.samples}] {${expression}};`
  )
}

export type Separator = 'comma' | 'semicolon' | 'tab'

const SEPARATOR_CHARACTERS: Record<Separator, string> = {
  comma: ',',
  semicolon: ';',
  tab: '\t',
}

export type Column = {
  index: number
  /** The column's name in the header row; null when the file has no header */
  name: string | null
  /** The name pgfplots can find the column by; null to use its number */
  key: string | null
}

export type DataTable = {
  separator: Separator
  columns: Column[]
  /** How many lines to skip because pgfplots can't read them; often 0 */
  skip: number
}

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$|^[+-]?(?:nan|inf)$/i
// Column names that are safe to give pgfplots as they are
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_.-]*$/

const isTextRow = (cells: string[]) =>
  cells.every(cell => !NUMBER.test(cell.trim()))

/**
 * The columns of a data file, from its first row. Like pgfplots, the first
 * row is a header when any of its cells is not a number, and lines starting
 * with % or # are comments.
 */
export function readDataTable(text: string, path: string): DataTable | null {
  const bom = text.startsWith('﻿')
  const lines = (bom ? text.slice(1) : text).split(/\r?\n/)
  const rows = [...lines.entries()].filter(([, line]) => {
    const trimmed = line.trim()
    return (
      trimmed !== '' && !trimmed.startsWith('%') && !trimmed.startsWith('#')
    )
  })
  if (rows.length === 0) return null
  const [firstLine, first] = rows[0]
  let separator: Separator = 'comma'
  if (/\.tsv$/i.test(path) || (first.includes('\t') && !first.includes(','))) {
    separator = 'tab'
  } else if (first.includes(';') && !first.includes(',')) {
    separator = 'semicolon'
  }
  const split = (line: string) => line.split(SEPARATOR_CHARACTERS[separator])
  const cells = split(first)
  const header = cells.some(cell => !NUMBER.test(cell.trim()))
  // pgfplots stops at a # or % in the header, and at a row of units below it
  let skip = 0
  if (header) {
    const isUnits =
      rows.length > 2 &&
      isTextRow(split(rows[1][1])) &&
      !isTextRow(split(rows[2][1]))
    if (isUnits) skip = rows[1][0] + 1
    else if (/[#%]/.test(first)) skip = firstLine + 1
  }
  return {
    separator,
    skip,
    columns: cells.map((cell, index) => ({
      index,
      name: header ? cell.trim().replace(/^"(.*)"$/, '$1') : null,
      // a byte order mark would become part of the first column's name
      key:
        header && !skip && SAFE_KEY.test(cell) && !(bom && index === 0)
          ? cell
          : null,
    })),
  }
}

// File names that LaTeX reads without trouble
const SAFE_PATH = /^[A-Za-z0-9_./+-]+$/

/** Whether LaTeX can read a file with this path */
export function isSafePath(path: string) {
  return SAFE_PATH.test(path) && !path.split('/').includes('..')
}

export type TablePlot = Labels & {
  path: string
  separator: Separator
  skip: number
  x: Column
  y: Column
}

const columnOption = (axis: 'x' | 'y', column: Column) =>
  column.key === null
    ? `${axis} index=${column.index}`
    : `${axis}=${column.key}`

/** A figure that plots column y of a data file against column x */
export function tablePlotCode(plot: TablePlot) {
  const options = [
    columnOption('x', plot.x),
    columnOption('y', plot.y),
    `col sep=${plot.separator}`,
    ...(plot.skip > 0 ? [`skip first n=${plot.skip}`, 'header=false'] : []),
  ].join(', ')
  return figure(
    {
      // the column names are the axis labels unless others are given
      xlabel: label(plot.xlabel) || escapeText(plot.x.name ?? ''),
      ylabel: label(plot.ylabel) || escapeText(plot.y.name ?? ''),
      caption: label(plot.caption),
    },
    [],
    `\\addplot table[${options}]{${plot.path}};`
  )
}
