// Writes the pgfplots code for the "Insert plot" dialog: a figure with one
// axis that plots either a function of x or two columns of a data file in
// the project. Nothing here touches the editor.
import { packageChanges, TextChange } from './block-insertion'

// pgfplots 1.18 is the current release in TeX Live 2025 and 2026; asking for
// it, rather than "newest", keeps old documents drawing the same way.
export const PGFPLOTS_COMPAT = '1.18'

/** Loads pgfplots in a main file unless it is loaded already */
export function plotPreambleChanges(doc: string): TextChange[] {
  return packageChanges(
    doc,
    'pgfplots',
    // pgfplotstable loads pgfplots itself
    ['pgfplotstable'],
    [`\\pgfplotsset{compat=${PGFPLOTS_COMPAT}}`]
  )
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
}

/** Text with every character that is special to LaTeX escaped */
export function escapeText(text: string) {
  return text.replace(/[\\{}$&#%_^~]/g, ch => TEXT_ESCAPES[ch])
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

// Functions and constants of the PGF math parser
const PGF_NAMES = new Set([
  'abs',
  'acos',
  'add',
  'and',
  'asin',
  'atan',
  'atan2',
  'ceil',
  'cos',
  'cosec',
  'cosh',
  'cot',
  'deg',
  'divide',
  'e',
  'equal',
  'exp',
  'factorial',
  'false',
  'floor',
  'frac',
  'greater',
  'ifthenelse',
  'int',
  'iseven',
  'isodd',
  'isprime',
  'less',
  'ln',
  'log10',
  'log2',
  'max',
  'min',
  'mod',
  'Mod',
  'multiply',
  'neg',
  'not',
  'notequal',
  'notgreater',
  'notless',
  'or',
  'pi',
  'pow',
  'rad',
  'rand',
  'real',
  'rnd',
  'round',
  'sec',
  'sign',
  'sin',
  'sinh',
  'sqrt',
  'subtract',
  'tan',
  'tanh',
  'true',
  'veclen',
  'x',
])

export type ExpressionProblem =
  | { kind: 'empty' }
  | { kind: 'character'; character: string }
  | { kind: 'brackets' }
  | { kind: 'name'; name: string }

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
  // a number's exponent, as in 1e-3, is part of the number
  const names = expression.replace(/\d+(?:\.\d*)?[eE][+-]?\d+/g, '0')
  for (const [name] of names.matchAll(/[A-Za-z][A-Za-z0-9]*/g)) {
    if (!PGF_NAMES.has(name)) return { kind: 'name', name }
  }
  return null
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

const TRIG = /\b(?:a?(?:sin|cos|tan)|atan2|sec|cosec|cot)\s*\(/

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
    // people write sin(x) meaning radians; pgfplots uses degrees by default
    TRIG.test(expression) ? ['trig format plots=rad'] : [],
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
}

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$|^[+-]?(?:nan|inf)$/i
// Column names that are safe to give pgfplots as they are
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_.-]*$/

/**
 * The columns of a data file, from its first row. Like pgfplots, the first
 * row is a header when any of its cells is not a number, and lines starting
 * with % or # are comments.
 */
export function readDataTable(text: string, path: string): DataTable | null {
  const bom = text.startsWith('﻿')
  const lines = (bom ? text.slice(1) : text).split(/\r?\n/)
  const first = lines.find(line => {
    const trimmed = line.trim()
    return (
      trimmed !== '' && !trimmed.startsWith('%') && !trimmed.startsWith('#')
    )
  })
  if (first === undefined) return null
  let separator: Separator = 'comma'
  if (/\.tsv$/i.test(path) || (first.includes('\t') && !first.includes(','))) {
    separator = 'tab'
  } else if (first.includes(';') && !first.includes(',')) {
    separator = 'semicolon'
  }
  const cells = first.split(SEPARATOR_CHARACTERS[separator])
  const header = cells.some(cell => !NUMBER.test(cell.trim()))
  return {
    separator,
    columns: cells.map((cell, index) => ({
      index,
      name: header ? cell.trim().replace(/^"(.*)"$/, '$1') : null,
      // a byte order mark would become part of the first column's name
      key: header && SAFE_KEY.test(cell) && !(bom && index === 0) ? cell : null,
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
