import { applyEdits, Edit, indentAt, startsLine } from './latex-tokens'
import {
  cellText,
  Layout,
  layOut,
  MeasuredTable,
  measureCells,
  SIZE_NAMES,
  sizeOf,
} from './measure-table'
import { PageSize, toPoints } from './page-size'
import {
  ARRAY_START,
  Item,
  Table,
  trimSpecification,
  writeSpecification,
} from './read-table'
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'

export const WAY_IDS = [
  'smaller',
  'wrap',
  'span',
  'turn',
  'pages',
  'shrink',
] as const
export type WayId = (typeof WAY_IDS)[number]

/** Why a way can't be used: the end of a translation key */
export type Reason =
  | 'smallest'
  | 'no_text'
  | 'verb'
  | 'beamer'
  | 'two_columns'
  | 'inside'
  | 'narrow'
  | 'not_float'
  | 'one_row'

export type Way = {
  id: WayId
  /** What changes in the text of the table */
  edits: Edit[]
  reason: Reason | null
  needs: PreambleNeeds
  layout: Layout
  /** The width and height that there is for it */
  line: number
  page: number
  size: number
  /** Whether it fits on the line, and on the page unless it may be split */
  fits: boolean
  /** The LaTeX name of the size that the table gets */
  sizeName: string
  /** Whether a cell over several rows may not look right */
  tallCell?: boolean
}

export type Measured = {
  table: Table
  cells: MeasuredTable
  page: PageSize
  /** As the table is now */
  layout: Layout
  line: number
  size: number
  sizeName: string
  columnSpace: number
}

export type Choices = {
  /** The columns whose text may go on over several lines */
  wrapped: number[] | null
  /** How many rows are repeated on each page */
  headRows: number | null
}

const NORMAL_SPACE = 6

const inText = (table: Table, item: Item) =>
  table.text.slice(item.from, item.to)

/** The size and the space between columns that the table has now */
export function measure(table: Table, page: PageSize): Measured {
  const sizeName =
    table.before.filter(({ kind }) => kind === 'size').pop()?.name ??
    'normalsize'
  const spacing = table.before.filter(({ kind }) => kind === 'spacing').pop()
  const columnSpace =
    (spacing &&
      toPoints(/\{([^{}\\]*)\}$/.exec(inText(table, spacing))?.[1] ?? '')) ??
    NORMAL_SPACE
  const wide =
    table.holder?.name === 'table*' || table.holder?.name === 'figure*'
  const line = (wide ? page.textWidth : page.columnWidth) * table.lineShare
  const cells = measureCells(table)
  const size = sizeOf(sizeName, page)
  return {
    table,
    cells,
    page,
    layout: layOut(table, cells, { size, columnSpace, page, line }),
    line,
    size,
    sizeName,
    columnSpace,
  }
}

const NUMBER =
  /^[\s$\\,{}~]*(?:[-+±<>≤≥]|\\pm|\\approx|\\sim)?[\s$]*[\d.,:/\s×-]+[\s\w%°$\\^{}()*./-]{0,12}$/

/** Whether a column can hold text that goes on over several lines */
export const canWrap = (table: Table, index: number) => {
  const { type, before } = table.columns[index]
  return !/[SsDXwW]/.test(type) && !before.includes('$')
}

const atLeast = (measured: Measured, index: number, size: number) => {
  let longest = 0
  for (const row of measured.cells.rows) {
    for (const cell of row) {
      if (cell.column === index && cell.span === 1) {
        longest = Math.max(longest, cell.longestWord)
      }
    }
  }
  return longest * size * measured.page.letters
}

type Wrapping = { columns: number[]; width: number; fits: boolean }

/** Whether a \multirow cell needs more lines than it has rows */
const hasTallCell = (measured: Measured, columns: number[], width: number) =>
  measured.table.rows.some((row, r) =>
    row.cells.some((cell, c) => {
      const { text, rows } = cellText(
        measured.table.text.slice(cell.from, cell.to)
      )
      return (
        rows > 1 &&
        text !== '' &&
        columns.includes(cell.column) &&
        measured.cells.rows[r][c].width * measured.size * 1.06 > width * rows
      )
    })
  )

/** How wide each of some columns gets when they share the rest of the line */
function share(measured: Measured, columns: number[], line: number): Wrapping {
  const { table, cells, page, size, columnSpace } = measured
  const fixed = new Map(columns.map(index => [index, 0]))
  const rest = layOut(table, cells, { size, columnSpace, page, line, fixed })
  const width = (line - rest.width) / Math.max(1, columns.length)
  const least = Math.max(
    4 * size,
    ...columns.map(index => atLeast(measured, index, size))
  )
  return { columns, width, fits: columns.length > 0 && width >= least }
}

/**
 * The columns with so much text that it should go on over several lines. Only
 * when that is not enough, also those where only the head is long.
 */
export function textColumns(measured: Measured): number[] {
  const { table, cells, layout, line, size } = measured
  const choose = (rows: MeasuredTable['rows']) => {
    const candidates = table.columns
      .map((_, index) => {
        const words = rows
          .flat()
          .some(
            ({ column, span, text }) =>
              column === index &&
              span === 1 &&
              /[^\s~]\s+[^\s~]/.test(text) &&
              !NUMBER.test(text)
          )
        return { index, width: layout.columns[index], words }
      })
      .filter(
        ({ index, width, words }) =>
          words && width > 6 * size && canWrap(table, index)
      )
      .sort((a, b) => b.width - a.width)
    let chosen: number[] = []
    for (const { index, width } of candidates) {
      const before = share(measured, chosen, line)
      // a column that is narrower than its share would only get wider
      if (before.fits && (before.width > 9 * size || width < before.width)) {
        break
      }
      const next = [...chosen, index]
      const after = share(measured, next, line)
      if (before.fits && (!after.fits || after.width <= before.width)) break
      chosen = next
    }
    return {
      columns: chosen.sort((a, b) => a - b),
      fits: share(measured, chosen, line).fits,
    }
  }
  const body = choose(cells.rows.slice(headRowsOf(table)))
  if (body.fits || layout.width <= line) return body.columns
  const all = choose(cells.rows)
  return all.fits ? all.columns : body.columns
}

const ALIGNED: Record<string, string> = {
  c: '\\centering',
  r: '\\raggedleft',
}
const HAS_ALIGNMENT =
  /\\(?:centering|raggedright|raggedleft|RaggedRight|Centering|justifying|arraybackslash)(?![a-zA-Z])/

function wrappedColumns(
  table: Table,
  columns: number[],
  core: string
): Map<number, { before: string; core: string }> {
  return new Map(
    columns.map(index => {
      const { type, before } = table.columns[index]
      const alignment = (ALIGNED[type] ?? '\\raggedright') + ARRAY_START
      return [
        index,
        {
          before: HAS_ALIGNMENT.test(before) ? before : before + alignment,
          core,
        },
      ]
    })
  )
}

const LONGEST_LINE = 96

/** A specification that is too long for one line gets a line for each column */
function tidySpecification(specification: string, indent: string) {
  if (specification.length + indent.length < LONGEST_LINE - 24) {
    return specification
  }
  return (
    specification.replace(
      /%[^\n]*|\\[^]|\s*(>\{)|(\s+$)/g,
      (part, modifier, end) => {
        if (modifier) return `\n${indent}  ${modifier}`
        return end ? '' : part
      }
    ) + `\n${indent}`
  )
}

/** \multirow{2}{*}{long text} has to follow the width of its new column */
function multirowEdits(measured: Measured, columns: number[], width: number) {
  const { table, cells, size } = measured
  const edits: Edit[] = []
  table.rows.forEach((row, r) =>
    row.cells.forEach((cell, c) => {
      if (!columns.includes(cell.column) || cell.span > 1) return
      if (cells.rows[r][c].width * size <= width) return
      const source = table.text.slice(cell.from, cell.to)
      const match =
        /^\s*\\multirow\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}\s*(?:\[[^\]]*\]\s*)?(\{\s*\*\s*\}|\*)/.exec(
          source
        )
      if (!match) return
      const to = cell.from + match[0].length
      edits.push({ from: to - match[1].length, to, insert: '{=}' })
    })
  )
  return edits
}

const important = (items: Item[]) =>
  items.some(({ kind }) => kind !== 'label' && kind !== 'comment')

/** Writes commands just before the tabular that reach only the tabular */
function settingEdits(table: Table, commands: string[]): Edit[] {
  const { text, tabular, holder, after } = table
  const indent = indentAt(text, tabular.from)
  if (holder && !important(after)) {
    const alone = startsLine(text, tabular.from)
    const before = alone ? '' : '\n' + indent
    return [
      {
        from: tabular.from,
        to: tabular.from,
        insert: before + commands.map(line => line + '\n' + indent).join(''),
      },
    ]
  }
  return [
    {
      from: tabular.from,
      to: tabular.from,
      insert: `{${commands.join('')}%\n${indent}`,
    },
    { from: tabular.to, to: tabular.to, insert: '}' },
  ]
}

/**
 * A table in the middle of a paragraph shares its first line with the text
 * before it, and that line is indented. A table as wide as the line needs a
 * paragraph of its own.
 */
function inParagraph(table: Table, edits: Edit[]): Edit[] {
  const { text, holder, paragraph } = table
  if (holder && holder.name !== 'group') return edits
  const { starts, ends, unindented } = paragraph
  const at = (position: number, insert: string) =>
    insert ? [{ from: position, to: position, insert }] : []
  return [
    ...at(0, (starts ? '' : '\n') + (unindented ? '' : '\\noindent\n')),
    ...edits,
    ...at(text.length, ends ? '' : '\n'),
  ]
}

const INSIDE = (table: Table) =>
  table.holder?.name === 'wraptable' ||
  table.around.length > 0 ||
  table.between.some(name => !/^(?:center|flushleft|flushright)$/.test(name)) ||
  table.before.some(({ kind }) => kind === 'open')

const none = (
  measured: Measured,
  id: WayId,
  reason: Reason,
  extra: Partial<Way> = {}
): Way => ({
  id,
  edits: [],
  reason,
  needs: {},
  layout: measured.layout,
  line: measured.line,
  page: measured.page.textHeight,
  size: measured.size,
  sizeName: measured.sizeName,
  fits: false,
  ...extra,
})

/** Room for what can't be measured exactly */
const CLOSE = 0.985

const fitsIn = (layout: Layout, line: number, page: number) =>
  layout.width <= line * CLOSE && layout.height <= page * 0.93

/** The largest type that lets the table fit on a line, and how to write it */
function smallerType(measured: Measured, line: number) {
  const { table, cells, page, sizeName, columnSpace } = measured
  const now = SIZE_NAMES.indexOf(sizeName)
  const tried = (
    [
      ['small', 4],
      ['footnotesize', 4],
      ['footnotesize', 3],
      ['scriptsize', 3],
    ] as const
  )
    .filter(
      ([name, space]) =>
        SIZE_NAMES.indexOf(name) <= now &&
        space <= columnSpace &&
        (name !== sizeName || space < columnSpace)
    )
    .map(([name, space]) => {
      const size = sizeOf(name, page)
      const layout = layOut(table, cells, {
        size,
        columnSpace: space,
        page,
        line,
      })
      return { name, space, size, layout }
    })
  if (tried.length === 0) return null
  const best =
    tried.find(({ layout }) => layout.width <= line * CLOSE) ??
    tried[tried.length - 1]

  const sizeItem = table.before.filter(({ kind }) => kind === 'size').pop()
  const spaceItem = table.before.filter(({ kind }) => kind === 'spacing').pop()
  const edits: Edit[] = []
  const commands: string[] = []
  const size = `\\${best.name}`
  const space = `\\setlength{\\tabcolsep}{${best.space}pt}`
  if (!sizeItem) commands.push(size)
  else if (sizeItem.name !== best.name) {
    edits.push({ from: sizeItem.from, to: sizeItem.to, insert: size })
  }
  if (!spaceItem) commands.push(space)
  else if (best.space < columnSpace) {
    edits.push({ from: spaceItem.from, to: spaceItem.to, insert: space })
  }
  if (commands.length > 0) edits.push(...settingEdits(table, commands))
  return { ...best, edits }
}

function smaller(measured: Measured): Way {
  const { page, line } = measured
  const type = smallerType(measured, line)
  if (!type) return none(measured, 'smaller', 'smallest')
  return {
    id: 'smaller',
    edits: inParagraph(measured.table, type.edits),
    reason: null,
    needs: {},
    layout: type.layout,
    line,
    page: page.textHeight,
    size: type.size,
    sizeName: type.name,
    fits: fitsIn(type.layout, line, page.textHeight),
  }
}

/** On a longer line: as the table is, or in smaller type when it has to be */
function onLine(measured: Measured, line: number, page: number) {
  const { layout, size, sizeName } = measured
  const as = { layout, size, sizeName, edits: [] as Edit[] }
  const type = layout.width > line * CLOSE ? smallerType(measured, line) : null
  const used = type ? { ...type, sizeName: type.name as string } : as
  return {
    edits: used.edits,
    layout: used.layout,
    size: used.size,
    sizeName: used.sizeName,
    line,
    page,
    fits: fitsIn(used.layout, line, page),
  }
}

function wrap(measured: Measured, columns: number[]): Way {
  const { table, cells, page, line, size, columnSpace } = measured
  if (table.verbatim) return none(measured, 'wrap', 'verb')
  if (columns.length === 0) return none(measured, 'wrap', 'no_text')
  const shared = share(measured, columns, line)
  const width = Math.max(shared.width, 10)
  const layout = layOut(table, cells, {
    size,
    columnSpace,
    page,
    line,
    fixed: new Map(columns.map(index => [index, width])),
  })
  const { text, tabular } = table
  const specification = writeSpecification(
    text.slice(tabular.specification.from, tabular.specification.to),
    table,
    wrappedColumns(table, columns, 'X')
  )
  const nameEnd = text.indexOf('}', tabular.from) + 1
  return {
    id: 'wrap',
    edits: inParagraph(table, [
      {
        from: tabular.from,
        to: nameEnd,
        insert: '\\begin{tabularx}{\\linewidth}',
      },
      {
        ...tabular.specification,
        insert: tidySpecification(specification, indentAt(text, tabular.from)),
      },
      ...multirowEdits(measured, columns, width),
      {
        from: tabular.body.to,
        to: tabular.to,
        insert: '\\end{tabularx}',
      },
    ]),
    reason: null,
    needs: {
      packages: [{ name: 'tabularx', alternatives: ['xltabular', 'ltablex'] }],
    },
    layout,
    line,
    page: page.textHeight,
    size,
    sizeName: measured.sizeName,
    fits: shared.fits && layout.height <= page.textHeight * 0.93,
    tallCell: hasTallCell(measured, columns, width),
  }
}

function span(measured: Measured): Way {
  const { table, page } = measured
  const line = page.textWidth
  if (table.holder?.name !== 'table') {
    return none(measured, 'span', 'not_float', { line })
  }
  if (table.around.length > 0) return none(measured, 'span', 'inside', { line })
  const { text, holder } = table
  const nameEnd = text.indexOf('}') + 1
  const way = onLine(measured, line, page.textHeight)
  const edits: Edit[] = [
    ...way.edits,
    { from: 0, to: nameEnd, insert: '\\begin{table*}' },
    {
      from: text.lastIndexOf('\\end'),
      to: text.length,
      insert: '\\end{table*}',
    },
  ]
  // a table over both columns only goes to the top of a page or on its own
  const option = holder.option
  if (option && !/[tp]/.test(text.slice(option.from, option.to))) {
    edits.push({ ...option, insert: 'tp' })
  }
  return { ...way, id: 'span', edits, reason: null, needs: {} }
}

function turn(measured: Measured): Way {
  const { table, page } = measured
  const room = { line: page.textHeight, page: page.textWidth }
  if (page.beamer) return none(measured, 'turn', 'beamer', room)
  if (INSIDE(table)) return none(measured, 'turn', 'inside', room)
  const { text } = table
  const way = onLine(measured, room.line, room.page)
  const edits: Edit[] = [
    { from: 0, to: 0, insert: '\\begin{landscape}\n' },
    ...way.edits,
    { from: text.length, to: text.length, insert: '\n\\end{landscape}' },
  ]
  return {
    ...way,
    id: 'turn',
    edits,
    reason: null,
    needs: { packages: [{ name: 'pdflscape', alternatives: ['lscape'] }] },
  }
}

const FULL_LINE = /^(?:hline|midrule|hhline|Xhline|specialrule|hdashline)$/

/** How many rows at the top are the head of the table */
export function headRowsOf(table: Table) {
  const { rows } = table
  const line = rows.findIndex(
    (row, index) =>
      index > 0 && row.rules.some(({ name }) => FULL_LINE.test(name))
  )
  const head = line > 0 && line <= 4 ? line : 1
  return Math.min(head, rows.length - 1)
}

/** A head that is repeated has no second label and no second footnote */
function repeated(head: string) {
  return head
    .replace(
      /\\verb\*?([^\sa-zA-Z*])[^\n]*?\1|\\lstinline\*?(?:\s*\[[^\]]*\])?\s*(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|([^\sa-zA-Z*{[])[^\n]*?\2)|%[^\n]*|\\(?:footnote|footnotemark|label)(?![a-zA-Z])(?:\[[^\]]*\])?(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})?|\\[^]/g,
      match =>
        match[0] === '%'
          ? '%'
          : /^\\(?:footnotemark|footnote|label)/.test(match)
            ? ''
            : match
    )
    .split('\n')
    .filter(line => !/^\s*%/.test(line))
    .join('\n')
}

const trimLines = (text: string) => text.replace(/^\s*\n/, '').trimEnd()

function pages(measured: Measured, columns: number[], headRows: number): Way {
  const { table, cells, page, line, size, sizeName, columnSpace } = measured
  const { text, tabular, rows, tail, holder } = table
  if (page.beamer) return none(measured, 'pages', 'beamer')
  if (page.twoColumns) return none(measured, 'pages', 'two_columns')
  if (INSIDE(table)) return none(measured, 'pages', 'inside')
  if (rows.length < 2) return none(measured, 'pages', 'one_row')

  // columns with much text get a width, as the table would be too wide
  const tooWide = measured.layout.width > line * CLOSE
  const shared = tooWide && columns.length > 0 && share(measured, columns, line)
  const part = shared
    ? Math.max(0.05, Math.floor((shared.width / line) * 100) / 100)
    : 0
  const layout = shared
    ? layOut(table, cells, {
        size,
        columnSpace,
        page,
        line,
        fixed: new Map(columns.map(index => [index, part * line])),
      })
    : measured.layout
  const source = text.slice(
    tabular.specification.from,
    tabular.specification.to
  )
  const specification = shared
    ? writeSpecification(
        source,
        table,
        wrappedColumns(table, columns, `p{${part}\\linewidth}`)
      )
    : trimSpecification(source)

  const indent = indentAt(text, tabular.from) || '  '
  const firstBody = rows[headRows]
  const lines = headRows > 0 ? firstBody.rules : []
  const headEnd =
    headRows === 0
      ? tabular.body.from
      : lines.length > 0
        ? lines[lines.length - 1].to
        : rows[headRows - 1].to
  const following = shared ? multirowEdits(measured, columns, part * line) : []
  const slice = (from: number, to: number) =>
    applyEdits(
      text.slice(from, to),
      following
        .filter(edit => from <= edit.from && edit.to <= to)
        .map(edit => ({ ...edit, from: edit.from - from, to: edit.to - from }))
    )
  const head = trimLines(slice(tabular.body.from, headEnd))

  const beside = [...table.before, ...table.after]
  const captions = beside.filter(({ kind }) => kind === 'caption')
  const labels = beside
    .filter(({ kind }) => kind === 'label')
    .map(item => inText(table, item))
    .join('')
  const settings = table.before.filter(({ kind }) =>
    /^(?:size|spacing|setting)$/.test(kind)
  )
  const isKept = ({ kind, name }: Item) =>
    /^(?:other|comment|size|setting|spacing)$/.test(kind) && name !== 'vspace'
  const above = table.before.filter(isKept)
  // what was set in the table environment must not reach the rest of the text
  const isScoped = above.some(({ kind }) => kind === 'other')
  const notes = table.after.filter(isKept)

  const captionText = captions
    .map(caption =>
      inText(table, caption).replace(
        /^\\captionof\s*(\*?)\s*\{[^{}]*\}/,
        '\\caption$1'
      )
    )
    .join('\\\\\n')
  const caption = captions.length > 0
  const unnumbered = captionText.startsWith('\\caption*')
  const first: string[] = []
  if (caption) {
    first.push(captionText + labels + '\\\\')
  }
  if (headRows > 0) {
    if (caption || head !== repeated(head)) {
      first.push(head, '\\endfirsthead')
      if (caption) {
        first.push(
          unnumbered
            ? '\\caption*{(continued)}\\\\'
            : '\\caption[]{(continued)}\\\\'
        )
      }
    }
    first.push(repeated(head), '\\endhead')
  }

  // the line at the end of the table also ends each page
  const linesBetween = rows
    .slice(headRows + 1)
    .some(row => row.rules.some(({ name }) => FULL_LINE.test(name)))
  const tailFrom = rows[rows.length - 1].to
  const lastLines = tail.rules
  const foot =
    !linesBetween && lastLines.length > 0
      ? text.slice(lastLines[0].from, lastLines[lastLines.length - 1].to)
      : null
  if (foot) first.push(foot.trim(), '\\endfoot')

  const texts = (items: Item[]) => items.map(item => inText(table, item).trim())
  const comments = above.filter(({ kind }) => kind === 'comment')
  const grouped = settings.length > 0
  let start = [
    ...(isScoped ? ['{' + texts(above).join('\n')] : texts(comments)),
    // without a caption there is no number that the label could stand for
    ...(labels && !caption ? [labels] : []),
    ...(!isScoped && grouped ? ['{' + texts(settings).join('')] : []),
    `\\begin{longtable}{${tidySpecification(specification, '')}}`,
    ...first.map(line =>
      line
        .split('\n')
        .map((part, index) =>
          index === 0 && !/^\s/.test(part) ? indent + part : part
        )
        .join('\n')
    ),
  ].join('\n')
  // the name of a command must not run into the first cell
  if (/^\S/.test(text.slice(headEnd))) start += '\n'

  const noteText = notes
    .map((item, index) => {
      const between =
        index > 0 ? text.slice(notes[index - 1].to, item.from) : ''
      const space = between.includes('\n') ? '\n' : ' '
      return (index > 0 ? space : '') + inText(table, item).trim()
    })
    .join('')
  const hasNoteText = notes.some(({ kind }) => kind === 'other')
  // a comment must not swallow what comes after it
  const lastNote = notes[notes.length - 1]
  const noteEnd = lastNote?.kind === 'comment' ? '\n\\par' : '\\par'
  const ending = [
    ...(hasNoteText ? [] : texts(notes.filter(n => n.kind === 'comment'))),
    '\\end{longtable}' + (grouped && !isScoped ? '}' : ''),
    // longtable counts every table, also one without a number
    ...(caption && !unnumbered ? [] : ['\\addtocounter{table}{-1}']),
    ...(hasNoteText
      ? [
          !isScoped &&
          notes.some(({ kind }) => /^(?:size|setting|spacing)$/.test(kind))
            ? `{${noteText}${noteEnd}}`
            : noteText +
              (!isScoped && lastNote.kind === 'comment' ? noteEnd : ''),
        ]
      : []),
    ...(isScoped ? ['\\par}'] : []),
  ].join('\n')

  const edits: Edit[] = [
    { from: 0, to: headEnd, insert: start },
    ...following.filter(({ from }) => from >= headEnd),
  ]
  // up to the end of the environment around the tabular
  const endFrom = tabular.body.to
  const closing: Edit = { from: endFrom, to: text.length, insert: ending }
  if (foot) {
    // the line of the last rule goes away with it
    const kept = text.slice(lastLines[lastLines.length - 1].to, endFrom).trim()
    closing.from = tailFrom
    closing.insert =
      text.slice(tailFrom, lastLines[0].from).trimEnd() +
      (kept ? '\n' + indent + kept : '') +
      '\n' +
      ending
  } else if (!startsLine(text, endFrom)) {
    closing.insert = '\n' + ending
  } else {
    closing.from = text.lastIndexOf('\n', endFrom) + 1
  }
  edits.push(closing)
  return {
    id: 'pages',
    edits,
    reason: null,
    needs: {
      packages: [
        { name: 'longtable', alternatives: ['xltabular', 'ltablex'] },
        ...(shared
          ? [
              {
                name: 'array',
                alternatives: ['tabularx', 'xltabular', 'colortbl', 'siunitx'],
              },
            ]
          : []),
      ],
    },
    layout,
    line,
    page: page.textHeight,
    size,
    sizeName,
    fits: shared ? shared.fits : layout.width <= line * CLOSE,
    tallCell: text.slice(headEnd).includes('\\multirow'),
  }
}

function shrink(measured: Measured): Way {
  const { table, page, line, layout, size, sizeName } = measured
  if (table.verbatim) return none(measured, 'shrink', 'verb')
  if (table.between.includes('threeparttable')) {
    return none(measured, 'shrink', 'inside')
  }
  const scale = line / layout.width
  if (scale > 0.99) return none(measured, 'shrink', 'narrow')
  const { text, tabular } = table
  const indent = indentAt(text, tabular.from)
  return {
    id: 'shrink',
    edits: inParagraph(table, [
      {
        from: tabular.from,
        to: tabular.from,
        insert: `\\resizebox{\\linewidth}{!}{%\n${indent}`,
      },
      { from: tabular.to, to: tabular.to, insert: '}' },
    ]),
    reason: null,
    needs: { packages: [{ name: 'graphicx', alternatives: ['graphbox'] }] },
    layout: {
      columns: layout.columns.map(width => width * scale),
      extra: layout.extra * scale,
      width: line,
      rows: layout.rows.map(height => height * scale),
      height: layout.height * scale,
    },
    line,
    page: page.textHeight,
    size: size * scale,
    sizeName,
    fits: layout.height * scale <= page.textHeight * 0.93,
  }
}

export type Advice = {
  ways: Way[]
  /** The best way, or null when the table fits or none is good */
  best: WayId | null
  /** What is wrong with the table now */
  tooWide: boolean
  tooLong: boolean
  wrapped: number[]
  headRows: number
}

/** All ways for a table, and the one that suits it best */
export function adviseFor(measured: Measured, choices: Choices): Advice {
  const { layout, line, page, table } = measured
  const wrapped = choices.wrapped ?? textColumns(measured)
  const headRows = Math.min(
    choices.headRows ?? headRowsOf(table),
    table.rows.length - 1
  )
  const ways: Way[] = [
    smaller(measured),
    wrap(measured, wrapped),
    ...(page.twoColumns &&
    !/^(?:table|figure)\*$/.test(table.holder?.name ?? '')
      ? [span(measured)]
      : []),
    turn(measured),
    pages(measured, wrapped, headRows),
    shrink(measured),
  ]
  const tooWide = layout.width > line
  const tooLong = layout.height > page.textHeight * 0.95
  const way = (id: WayId) =>
    ways.find(way => way.id === id && way.reason === null && way.fits)
  const small = way('smaller')
  let order: (Way | undefined)[] = []
  if (tooLong) {
    order = [way('pages'), small, way('wrap'), way('shrink')]
  } else if (tooWide) {
    const readable = small && small.size >= 7.8 ? small : undefined
    const over = layout.width / line
    const widestText = Math.max(
      0,
      ...wrapped.map(index => layout.columns[index])
    )
    // sentences are better broken than made small
    const wordy = widestText > line * 0.35
    const wraps = way('wrap')
    const roomy = share(measured, wrapped, line).width >= 7.5 * measured.size
    order = [
      over <= (wordy ? 1.12 : 1.3) ? readable : undefined,
      roomy ? wraps : undefined,
      roomy ? way('pages') : undefined,
      way('span'),
      readable,
      way('turn'),
      wraps,
      small,
      way('shrink'),
    ]
  }
  return {
    ways,
    best: order.find(way => way)?.id ?? null,
    tooWide,
    tooLong,
    wrapped,
    headRows,
  }
}
