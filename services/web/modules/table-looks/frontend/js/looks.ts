import { headRowsOf } from '../../../table-fit/frontend/js/fit-ways'
import {
  applyEdits,
  Edit,
  groupAt,
  indentAt,
  mergeEdits,
  optionAt,
  skipBlank,
  Span,
  startsLine,
  tokens,
} from '../../../table-fit/frontend/js/latex-tokens'
import { cellText } from '../../../table-fit/frontend/js/measure-table'
import {
  Cell,
  FLOATS,
  Item,
  Row,
  Rule,
  Table,
} from '../../../table-fit/frontend/js/read-table'
import { Colour, latexColour } from './colours'
import { contentsOf } from './contents'
import type { LooksTarget } from './find-table'
import { numberColumn, NumberFormat, numberFormat } from './numbers'

export const LOOK_IDS = [
  'clean',
  'head',
  'grid',
  'stripes',
  'colour',
  'modern',
  'bold',
  'numbers',
] as const
export type LookId = (typeof LOOK_IDS)[number]

export const AIR = [1, 1.15, 1.3, 1.5] as const
export type Align = 'l' | 'c' | 'r' | 'S'
export type CaptionPlace = 'above' | 'below'

type Look = {
  /** Lines: of booktabs, only under the head, all, a few plain ones, none */
  rules: 'booktabs' | 'head' | 'grid' | 'plain' | 'none'
  head: 'light' | 'dark' | null
  stripes: boolean
  /** The least space between the rows */
  air: number
}
const LOOKS: Record<LookId, Look> = {
  clean: { rules: 'booktabs', head: null, stripes: false, air: 1 },
  head: { rules: 'head', head: null, stripes: false, air: 1 },
  grid: { rules: 'grid', head: null, stripes: false, air: 1.15 },
  stripes: { rules: 'plain', head: null, stripes: true, air: 1.15 },
  colour: { rules: 'plain', head: 'light', stripes: false, air: 1.15 },
  modern: { rules: 'none', head: 'dark', stripes: true, air: 1.3 },
  bold: { rules: 'booktabs', head: null, stripes: false, air: 1 },
  numbers: { rules: 'booktabs', head: null, stripes: false, air: 1.15 },
}
export const lookOf = (id: LookId) => LOOKS[id]

export type Choices = {
  look: LookId
  colour: Colour
  headRows: number
  bold: boolean
  /** Whether every column of numbers is lined up at the decimal point */
  numbers: boolean
  air: number
  /** Columns that were given another alignment */
  columns: Record<number, Align>
  caption: CaptionPlace | null
}

/** Why a look is no use for a table */
export type Reason = 'multirow' | 'lines' | 'no_numbers' | 'verb'

/** What the table has now */
export type Reading = {
  target: LooksTarget
  table: Table
  headRows: number
  bold: boolean
  air: number
  caption: CaptionPlace | null
  /** Whether the caption can go to the other side */
  canMoveCaption: boolean
}

const arrayStretch = (table: Table) =>
  table.before.filter(
    ({ kind, from, to }) =>
      kind === 'setting' &&
      table.text.slice(from, to).includes('\\arraystretch')
  )
const rowColours = (table: Table) =>
  table.before.filter(({ name }) => name === 'rowcolors')
const captions = (items: Item[]) =>
  items.filter(({ kind }) => kind === 'caption')

const ROW_COLOUR =
  /^\\rowcolor\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}(?:\s*\[[^\]]*\]){0,2}\s*/
const BOLD = /\\bfseries(?![a-zA-Z])\s*/
const COLUMN_COLOUR =
  /\\columncolor\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}(?:\s*\[[^\]]*\]){0,2}\s*/g

/** How many rows at the top have a colour of their own: the head */
function colouredRows(table: Table) {
  const { rows, text } = table
  const end = rows.findIndex(
    row => !ROW_COLOUR.test(text.slice(row.from, row.to))
  )
  return end > 0 && end <= 4 ? end : 0
}

export function readLooks(target: LooksTarget): Reading {
  const { table } = target
  const stretch = arrayStretch(table).pop()
  const air = stretch
    ? Number(
        /\{\s*([\d.]+)\s*\}\s*$/.exec(
          table.text.slice(stretch.from, stretch.to)
        )?.[1] ?? 1
      )
    : 1
  const above = captions(table.before)
  const below = captions(table.after)
  const all = [...above, ...below]
  return {
    target,
    table,
    headRows: colouredRows(table) || headRowsOf(table),
    bold: BOLD.test(table.columns[0].before),
    air: air > 0 ? air : 1,
    caption: all.length !== 1 ? null : above.length === 1 ? 'above' : 'below',
    canMoveCaption:
      all.length === 1 &&
      all[0].name === 'caption' &&
      FLOATS.has(table.holder?.name ?? '') &&
      ![...table.before, ...table.after].some(({ kind }) => kind === 'open'),
  }
}

/** A cell without the white space and comments after it */
function solidSpan(text: string, { from, to }: Span): Span {
  let end = from
  for (const token of tokens(text, from, to)) {
    if (token.type !== 'space' && token.type !== 'comment') {
      end = Math.min(token.to, to)
    }
  }
  return { from, to: end }
}

/** What a cell holds, without the colour of its row */
function cellSpan(table: Table, row: Row, cell: Cell): Span {
  const span = solidSpan(table.text, cell)
  if (cell !== row.cells[0]) return span
  const colour = ROW_COLOUR.exec(table.text.slice(span.from, span.to))
  const from = span.from + (colour?.[0].length ?? 0)
  return { from, to: Math.max(from, span.to) }
}

/** The code of a cell, for showing it */
export const shownCell = (table: Table, row: Row, cell: Cell) => {
  const code = textAt(table, cellSpan(table, row, cell))
  const white = WHITE.exec(code)
  return white ? code.slice(white[0].length) : code
}

const textAt = (table: Table, { from, to }: Span) => table.text.slice(from, to)

const WHITE = /^\\textcolor\s*\{white\}\s*(?=\{)/

/** Where the text of a cell of the head is, inside \multicolumn and braces */
function innerSpan(text: string, span: Span): Span {
  let { from, to } = span
  for (let i = 0; i < 4; i++) {
    const command = /^\\(multicolumn|multirow)(?![a-zA-Z])\*?/.exec(
      text.slice(from, to)
    )
    let at = from
    let groups = 1
    if (command) {
      at += command[0].length
      groups = 3
    } else if (text[from] !== '{') {
      break
    }
    let inside: Span | null = null
    for (let found = 0; found < groups; found++) {
      at = optionAt(text, at)?.end ?? at
      const group = groupAt(text, at)
      if (!group) return { from, to }
      at = group.end
      inside = group.inside
    }
    // only when nothing comes after it
    if (!inside || skipBlank(text, at) < to) break
    const start = skipBlank(text, inside.from)
    ;({ from, to } = solidSpan(text, {
      from: Math.min(start, inside.to),
      to: inside.to,
    }))
  }
  return { from, to }
}

/** The number of digits of each column that holds only numbers below the head */
export function numberColumns(
  { table }: Reading,
  headRows: number
): (NumberFormat | null)[] {
  return table.columns.map((column, index) => {
    if (!/^[lcrS]$/.test(column.type) || column.after) return null
    if (column.before.replace(COLUMN_COLOUR, '').replace(BOLD, '').trim()) {
      return null
    }
    const cells = table.rows
      .slice(headRows)
      .flatMap(row =>
        row.cells
          .filter(cell => cell.column === index && cell.span === 1)
          .map(cell =>
            textAt(table, cellSpan(table, row, cell)).replace(
              /^\{([^{}]*)\}$/,
              '$1'
            )
          )
      )
    return numberFormat(cells)
  })
}

const multirowRows = (table: Table, rows: Row[]) =>
  rows.some(row =>
    row.cells.some(
      cell => cellText(textAt(table, cellSpan(table, row, cell))).rows > 1
    )
  )

/** Why a look can't be used, or null */
export function reasonFor(
  reading: Reading,
  id: LookId,
  headRows = reading.headRows
): Reason | null {
  const { table } = reading
  const { head, stripes } = LOOKS[id]
  // the colour of the next row would cover the text that goes over both
  if (stripes && multirowRows(table, table.rows.slice(headRows))) {
    return 'multirow'
  }
  if (head && multirowRows(table, table.rows.slice(0, headRows))) {
    return 'multirow'
  }
  // \rowcolors goes on inside such a cell, which is a small table
  if (
    stripes &&
    /\\(?:makecell|thead|makegapedcells|Gape)(?![a-zA-Z])/.test(
      table.text.slice(table.rows[0]?.from ?? 0, table.tabular.to)
    )
  ) {
    return 'lines'
  }
  if (head === 'dark') {
    const isVerbatim = table.rows
      .slice(0, headRows)
      .some(({ from, to }) =>
        /\\(?:verb|lstinline)/.test(table.text.slice(from, to))
      )
    if (isVerbatim) return 'verb'
  }
  if (
    id === 'numbers' &&
    !numberColumns(reading, headRows).some(format => format !== null)
  ) {
    return 'no_numbers'
  }
  return null
}

export function choicesFor(
  reading: Reading,
  look: LookId,
  { colour = 'blue' as Colour, headRows = reading.headRows } = {}
): Choices {
  return {
    look,
    colour,
    headRows,
    bold: reading.bold || look === 'bold',
    numbers: look === 'numbers',
    air: Math.max(reading.air, LOOKS[look].air),
    columns: {},
    caption: reading.caption,
  }
}

/** Which columns of \multicolumn or the table a column is, as a letter */
export function alignOf(reading: Reading, choices: Choices, index: number) {
  const chosen = choices.columns[index]
  if (chosen) return chosen
  const { type } = reading.table.columns[index]
  if (choices.numbers && numberColumns(reading, choices.headRows)[index]) {
    return 'S'
  }
  return type
}

export const canAlign = ({ table }: Reading, index: number) =>
  /^[lcrS]$/.test(table.columns[index].type)

export type Result = {
  edits: Edit[]
  text: string
  /** Packages, without the one for colours */
  packages: string[]
  colours: boolean
}

// Lines over the whole table, and over some of its columns
const PARTIAL = /^(?:cline|cmidrule|cdashline)$/
const KEPT = /^(?:noalign|morecmidrules)$/
const isFull = ({ name }: Rule) =>
  !PARTIAL.test(name) &&
  !KEPT.test(name) &&
  name !== 'addlinespace' &&
  name !== 'arrayrulecolor'

/** Writes the table in another look, or null when something would get lost */
export function applyLook(reading: Reading, choices: Choices): Result | null {
  const { table } = reading
  const { text } = table
  const look = LOOKS[choices.look]
  const edits: Edit[] = [
    ...ruleEdits(table, choices),
    ...specificationEdits(reading, choices),
    ...cellEdits(reading, choices),
    ...settingEdits(table, choices),
    ...captionEdits(reading, choices),
  ]
  const merged = mergeEdits(text, edits)
  const result = applyEdits(text, merged)
  if (contentsOf(result) !== contentsOf(text)) return null
  const has = (command: RegExp) => command.test(result)
  return {
    edits: merged,
    text: result,
    packages: [
      has(
        /\\(?:toprule|midrule|bottomrule|cmidrule|addlinespace)(?![a-zA-Z])/
      ) && 'booktabs',
      has(/\\begin\{tabular[^]*>\s*\{/) && 'array',
      has(/\\multirow(?![a-zA-Z])/) && 'multirow',
      has(/(?:^|[^a-zA-Z\\])S\[table-format/) && 'siunitx',
    ].filter((name): name is string => name !== false),
    colours: look.head !== null || look.stripes,
  }
}

function ruleEdits(table: Table, choices: Choices): Edit[] {
  const { text, rows, tail, tabular } = table
  const { rules, head, stripes } = LOOKS[choices.look]
  const { headRows } = choices
  const count = rows.length
  const isBooktabs = rules === 'booktabs' || rules === 'head'
  const line = isBooktabs ? '\\midrule' : '\\hline'
  const boundaries = [...rows, tail]
  const inside = boundaries.slice(headRows + 1, count)
  // lines between all rows are a grid; a few divide the rows into groups
  const ruled = inside.filter(({ rules }) => rules.length > 0).length
  const isGrid = inside.length > 0 && ruled >= inside.length * 0.6
  const covered = rules === 'grid' ? coveredColumns(table) : []
  const indent =
    rows
      .map(row =>
        startsLine(text, row.from) ? indentAt(text, row.from) : null
      )
      .find(found => found !== null) ?? `${indentAt(text, tabular.from)}  `

  const wanted = (row: Row, index: number): string[] => {
    const partial = row.rules
      .filter(({ name }) => PARTIAL.test(name))
      .map(rule => partialRule(text, rule, isBooktabs))
    const has = row.rules.some(isFull)
    if (rules === 'grid') {
      return covered[index]?.length
        ? covered[index].map(({ from, to }) => `\\cline{${from + 1}-${to + 1}}`)
        : ['\\hline']
    }
    if (index === 0) {
      if (rules === 'booktabs') return ['\\toprule']
      return rules === 'plain' && !head ? ['\\hline'] : []
    }
    if (index === count) {
      if (rules === 'booktabs') return ['\\bottomrule']
      return rules === 'plain' ? ['\\hline'] : []
    }
    if (index < headRows) {
      // a colour would cover the lines between the rows of the head
      if (head) return []
      return has && partial.length === 0 ? [line] : partial
    }
    if (index === headRows) return head ? [] : [line]
    if (rules === 'none' || rules === 'head' || isGrid) return []
    if (has) return [line]
    // \rowcolors would count such a line as a row
    if (partial.length > 0) return stripes ? [] : partial
    return rules === 'booktabs' &&
      row.rules.some(({ name }) => name === 'addlinespace')
      ? ['\\addlinespace']
      : []
  }

  const edits: Edit[] = []
  boundaries.forEach((row, index) => {
    const lines =
      index === 0 && headRows === 0 && rules === 'head'
        ? []
        : wanted(row, index)
    const old = row.rules.filter(({ name }) => !KEPT.test(name))
    const code = lines.join(' ')
    // otherwise \\ or \midrule takes what comes next for its own argument
    const next = index < count ? text[row.from] : ''
    if (
      (next === '[' && (isBooktabs || !code)) ||
      (next === '*' && !code && index > 0)
    ) {
      edits.push({ from: row.from, to: row.from, insert: '{}' })
    }
    if (code && index === count) edits.push(...closeLastRow(table))
    if (old.length > 0) {
      const [first, ...rest] = old
      if (code) edits.push({ from: first.from, to: first.to, insert: code })
      for (const rule of code ? rest : old) {
        edits.push(removal(text, rule, row.start))
      }
    } else if (code) {
      const isLast = index === count
      edits.push(
        newLine(text, row.from, row.start, code, [
          indent,
          isLast ? indentAt(text, tabular.from) : indent,
        ])
      )
    }
  })
  return edits
}

/** \cline{2-3} or \cmidrule(lr){2-3}, whatever it was */
function partialRule(text: string, rule: Rule, isBooktabs: boolean) {
  const columns = /\{\s*([\d\s-]+)\}\s*$/.exec(
    text.slice(rule.from, rule.to)
  )?.[1]
  if (!columns) return ''
  return isBooktabs
    ? `\\cmidrule(lr){${columns.trim()}}`
    : `\\cline{${columns.trim()}}`
}

/** The columns under each row that no \multirow goes over, as ranges */
function coveredColumns(table: Table) {
  const { rows, columns, text } = table
  const over: Set<number>[] = rows.map(() => new Set())
  rows.forEach((row, index) => {
    for (const cell of row.cells) {
      const command = cellText(
        text.slice(...bounds(cellSpan(table, row, cell)))
      )
      for (let i = 1; i < command.rows && index + i < rows.length; i++) {
        for (let c = 0; c < cell.span; c++) over[index + i].add(cell.column + c)
      }
    }
  })
  return over.map(covered => {
    if (covered.size === 0) return []
    const ranges: Span[] = []
    for (let column = 0; column < columns.length; column++) {
      if (covered.has(column)) continue
      const last = ranges[ranges.length - 1]
      if (last?.to === column - 1) last.to = column
      else ranges.push({ from: column, to: column })
    }
    return ranges
  })
}
const bounds = ({ from, to }: Span): [number, number] => [from, to]

/** Takes out a command, with its line when nothing else is on it */
function removal(text: string, { from, to }: Span, least = 0): Edit {
  const lineEnd = text.indexOf('\n', to)
  const after = text.slice(to, lineEnd === -1 ? text.length : lineEnd)
  const lineStart = text.lastIndexOf('\n', from - 1) + 1
  if (
    after.trim() === '' &&
    lineEnd !== -1 &&
    lineStart >= least &&
    text.slice(lineStart, from).trim() === ''
  ) {
    return { from: lineStart, to: lineEnd + 1, insert: '' }
  }
  const before = /[^\S\n]*$/.exec(text.slice(least, from))![0].length
  const isAtEnd = after.trim() === ''
  return {
    from: isAtEnd ? from - before : from,
    to: isAtEnd ? to : to + /^[^\S\n]*/.exec(after)![0].length,
    insert: '',
  }
}

function newLine(
  text: string,
  at: number,
  least: number,
  code: string,
  /** What the line starts with, and the one after it */
  [indent, next]: [string, string]
): Edit {
  const lineStart = text.lastIndexOf('\n', at - 1) + 1
  if (lineStart >= least && startsLine(text, at)) {
    return { from: lineStart, to: lineStart, insert: `${indent}${code}\n` }
  }
  const spaces = /[^\S\n]*$/.exec(text.slice(least, at))![0].length
  return { from: at - spaces, to: at, insert: `\n${indent}${code}\n${next}` }
}

/** The last row does not need its \\, unless a line comes after it */
function closeLastRow({ text, rows }: Table): Edit[] {
  const row = rows[rows.length - 1]
  const { from, to } = solidSpan(text, row)
  let last = null
  for (const token of tokens(text, from, to)) {
    if (token.type !== 'space' && token.type !== 'comment') last = token
  }
  return last?.type === 'row' ? [] : [{ from: to, to, insert: ' \\\\' }]
}

function specificationEdits(reading: Reading, choices: Choices): Edit[] {
  const { table } = reading
  const { text, columns, gaps, tabular } = table
  const isGrid = LOOKS[choices.look].rules === 'grid'
  const formats = numberColumns(reading, choices.headRows)
  const cores = columns.map((column, index) => {
    const align = alignOf(reading, choices, index)
    const isNew = align !== column.type
    let core = column.core
    if (align === 'S' && formats[index]) core = numberColumn(formats[index])
    else if (isNew && canAlign(reading, index)) core = align
    let before = column.before.replace(COLUMN_COLOUR, '')
    if (index === 0) {
      const has = BOLD.test(before)
      if (choices.bold && !has) before = `\\bfseries${before}`
      if (!choices.bold && has) before = before.replace(BOLD, '')
    }
    return (
      (before.trim() ? `>{${before.trim()}}` : '') +
      core +
      (column.after ? `<{${column.after}}` : '')
    )
  })
  const between = gaps.map(gap => {
    // what stands between the columns is a part of the table
    const own = gap.code.replace(/^[|:]+|[|:]+$/g, '')
    if (!isGrid) return own
    return gap.text.trim() ? own : '|'
  })
  const old = text.slice(tabular.specification.from, tabular.specification.to)
  const comments = old.match(/(?<!\\)%[^\n]*/g) ?? []
  const code = writeColumns(cores, between)
  const indent = indentAt(text, tabular.from)
  const plain = (source: string) => source.replace(/\s+/g, '')
  const edits: Edit[] = []
  if (plain(code) !== plain(old)) {
    edits.push({
      ...tabular.specification,
      insert:
        comments.length > 0
          ? `\n${[...comments, code].map(line => `${indent}  ${line}\n`).join('')}${indent}`
          : foldColumns(code, `${indent}  `),
    })
  }
  for (const row of table.rows) {
    for (const cell of row.cells) {
      const span = cellSpan(table, row, cell)
      const many = /^\\multicolumn(?![a-zA-Z])/.exec(textAt(table, span))
      if (!many) continue
      const first = groupAt(text, span.from + many[0].length)
      const second = first && groupAt(text, first.end)
      if (!second) continue
      const own = text.slice(second.inside.from, second.inside.to)
      const bare = own.replace(/(^[|:\s]+)|([|:\s]+$)/g, '')
      if (
        !/^(?:[lcr]|[pmb]\{[^{}]*\}|>\{.*\}[lcrpmb](?:\{[^{}]*\})?)$/.test(bare)
      ) {
        continue
      }
      const wanted = isGrid ? `${cell.column === 0 ? '|' : ''}${bare}|` : bare
      if (wanted !== own) edits.push({ ...second.inside, insert: wanted })
    }
  }
  return edits
}

/** The columns as a student would write them: equal ones together */
function writeColumns(cores: string[], between: string[]) {
  let code = between[0]
  for (let i = 0; i < cores.length; ) {
    let same = 1
    while (
      i + same < cores.length &&
      cores[i + same] === cores[i] &&
      between[i + same + 1] === between[i + 1]
    ) {
      same++
    }
    const part = cores[i] + between[i + 1]
    const isLong = cores[i].length > 1
    if (isLong && same > 2) code += ` *{${same}}{${part}}`
    else
      code += `${isLong ? ' ' : ''}${Array(same)
        .fill(part)
        .join(isLong ? ' ' : '')}`
    if (isLong && i + same < cores.length) code += ' '
    i += same
  }
  return code.replace(/ {2,}/g, ' ').trim()
}

const LONGEST = 80
function foldColumns(code: string, indent: string) {
  if (code.length <= LONGEST) return code
  const lines: string[] = []
  let line = ''
  for (const part of code.split(/ (?=[*>S|lcrpmbX])/)) {
    if (line && line.length + part.length > LONGEST) {
      lines.push(line)
      line = ''
    }
    line += (line ? ' ' : '') + part
  }
  return `\n${[...lines, line].map(text => `${indent}${text}\n`).join('')}${indent.slice(2)}`
}

function cellEdits(reading: Reading, choices: Choices): Edit[] {
  const { table } = reading
  const { text, columns, rows } = table
  const { head } = LOOKS[choices.look]
  const { headRows, colour } = choices
  const becomesNumbers = columns.map(
    ({ type }, index) =>
      type !== 'S' && alignOf(reading, choices, index) === 'S'
  )
  const edits: Edit[] = []
  rows.forEach((row, index) => {
    const isHead = index < headRows
    const [first] = row.cells
    const start = solidSpan(text, first)
    const old = ROW_COLOUR.exec(text.slice(start.from, start.to))
    const code =
      isHead && head
        ? `\\rowcolor{${latexColour(colour, head === 'dark' ? 'dark' : 'head')}}`
        : ''
    if (old && code) {
      edits.push({
        from: start.from,
        to: start.from + old[0].length,
        insert: `${code}${/\s$/.test(old[0]) ? /\s+$/.exec(old[0])![0] : ' '}`,
      })
    } else if (old) {
      edits.push({
        from: start.from,
        to: start.from + old[0].length,
        insert: '',
      })
    } else if (code) {
      edits.push({
        from: start.from,
        to: start.from,
        insert: startsLine(text, start.from)
          ? `${code}\n${indentAt(text, start.from)}`
          : `${code} `,
      })
    }
    for (const cell of row.cells) {
      const span = cellSpan(table, row, cell)
      if (span.from >= span.to) continue
      const inner = innerSpan(text, span)
      const white = WHITE.exec(text.slice(inner.from, inner.to))
      const isWhite =
        white !== null &&
        groupAt(text, inner.from + white[0].length)?.end === inner.to
      const wantsWhite = isHead && head === 'dark' && inner.from < inner.to
      const wantsBraces =
        cell.span === 1 &&
        becomesNumbers[cell.column] &&
        !/^\{[^]*\}$/.test(text.slice(span.from, span.to)) &&
        !/^\\multicolumn(?![a-zA-Z])/.test(text.slice(span.from, span.to)) &&
        (isHead || !/^-?\d/.test(text.slice(span.from, span.to)))
      const insert = (at: number, insert: string) =>
        edits.push({ from: at, to: at, insert })
      if (wantsBraces) insert(span.from, '{')
      if (isWhite && !wantsWhite) {
        const from = inner.from + white[0].length
        edits.push(
          { from: inner.from, to: from + 1, insert: '' },
          { from: inner.to - 1, to: inner.to, insert: '' }
        )
      } else if (wantsWhite && !isWhite) {
        insert(inner.from, '\\textcolor{white}{')
        insert(inner.to, '}')
      }
      if (wantsBraces) insert(span.to, '}')
    }
  })
  return edits
}

/** The space between the rows and the stripes, which stand before the table */
function settingEdits(table: Table, choices: Choices): Edit[] {
  const { text, holder, tabular, before, after } = table
  const { stripes, head } = LOOKS[choices.look]
  const edits: Edit[] = []
  const missing: string[] = []
  const set = (items: Item[], code: string | null) => {
    items.forEach((item, index) => {
      const isLast = index === items.length - 1
      edits.push(
        isLast && code !== null
          ? { from: item.from, to: item.to, insert: code }
          : removal(text, withPercent(text, item))
      )
    })
    if (items.length === 0 && code !== null) missing.push(code)
  }
  const stretches = arrayStretch(table)
  set(
    stretches,
    choices.air === 1 ? null : `\\renewcommand{\\arraystretch}{${choices.air}}`
  )
  const colours = rowColours(table)
  const { headRows, colour } = choices
  const stripe = latexColour(colour, 'stripe')
  // the first of the two colours is for rows with an odd number
  const linesInHead = head
    ? 0
    : table.rows
        .slice(1, headRows)
        .flatMap(({ rules }) => rules)
        .filter(({ name }) => PARTIAL.test(name)).length
  const first = headRows + linesInHead + 1
  set(
    colours,
    stripes
      ? `\\rowcolors{${first}}${first % 2 === 1 ? `{${stripe}}{}` : `{}{${stripe}}`}`
      : null
  )
  const indent = indentAt(text, tabular.from)
  if (missing.length > 0) {
    if (!holder) {
      edits.push(
        {
          from: tabular.from,
          to: tabular.from,
          insert: `{${missing.map(code => `${code}%\n${indent}`).join('')}`,
        },
        { from: tabular.to, to: tabular.to, insert: '}' }
      )
    } else {
      const isOwnLine =
        startsLine(text, tabular.from) && holder.name !== 'group'
      edits.push({
        from: tabular.from,
        to: tabular.from,
        insert: missing
          .map(
            code =>
              code +
              (isOwnLine
                ? `\n${indent}`
                : holder.name === 'group'
                  ? `%\n${indent}`
                  : '')
          )
          .join(''),
      })
    }
  }
  // braces that were only for the settings go with them
  const own = [...stretches, ...colours]
  if (
    holder?.name === 'group' &&
    missing.length === 0 &&
    choices.air === 1 &&
    !stripes &&
    own.length > 0 &&
    after.length === 0 &&
    before.every(
      item =>
        own.includes(item) ||
        (item.kind === 'comment' && text.slice(item.from, item.to) === '%')
    )
  ) {
    return [
      { from: 0, to: tabular.from, insert: '' },
      { from: tabular.to, to: text.length, insert: '' },
    ]
  }
  return edits
}

/** With a lone % after it, which only hides the end of the line */
function withPercent(text: string, { from, to }: Span): Span {
  return { from, to: to + (/^%(?=\n)/.test(text.slice(to)) ? 1 : 0) }
}

function captionEdits(reading: Reading, choices: Choices): Edit[] {
  const { table, caption, canMoveCaption, target } = reading
  const { caption: wanted } = choices
  if (!canMoveCaption || !wanted || wanted === caption) return []
  const { text, before, after, between, tabular } = table
  const holder = table.holder!
  const items = [...before, ...after]
  const moved: Span[] = []
  for (const { kind, from, to } of items) {
    if (kind !== 'caption' && kind !== 'label') continue
    const last = moved[moved.length - 1]
    // a label on the same line stays there
    if (last && /^[^\S\n]*$/.test(text.slice(last.to, from))) last.to = to
    else moved.push({ from, to })
  }
  // a label has to come after its caption
  const first = moved.findIndex(({ from }) => from === captions(items)[0].from)
  if (first > 0) moved.unshift(...moved.splice(first, 1))
  const indent = startsLine(text, tabular.from)
    ? indentAt(text, tabular.from)
    : '  '
  const block = moved.map(({ from, to }) => `${indent}${text.slice(from, to)}`)
  const edits = moved.map(span => removal(text, span, holder.body.from))

  let at: number
  if (wanted === 'above') {
    const centering = before.find(({ kind }) => kind === 'centering')
    at = centering?.to ?? holder.body.from
  } else {
    const end = between.length
      ? new RegExp(`\\\\end\\s*\\{${between[0].replace('*', '\\*')}\\}`).exec(
          text.slice(tabular.to)
        )
      : null
    at = end ? tabular.to + end.index + end[0].length : target.end
  }
  const rest = /^[^\S\n]*(?:%[^\n]*)?(?=\n|$)/.exec(text.slice(at))
  if (rest && at + rest[0].length <= holder.body.to) {
    at += rest[0].length
    edits.push({ from: at, to: at, insert: `\n${block.join('\n')}` })
  } else {
    edits.push({ from: at, to: at, insert: `\n${block.join('\n')}\n` })
  }
  return edits
}
