import {
  applyEdits,
  Edit,
  environmentAt,
  groupAt,
  optionAt,
  skipBlank,
  Span,
  tokens,
} from './latex-tokens'

/** Environments that already do what this tool offers */
export const FITTED = new Set([
  'tabular*',
  'tabularx',
  'tabulary',
  'longtable',
  'longtable*',
  'xltabular',
  'ltablex',
  'supertabular',
  'supertabular*',
  'mpsupertabular',
  'xtabular',
  'tabu',
  'longtabu',
  'tblr',
  'longtblr',
  'talltblr',
  'NiceTabular',
  'NiceTabular*',
  'NiceTabularX',
])
export const isTabular = (name: string) =>
  name === 'tabular' || FITTED.has(name)
/** Environments that put a table somewhere else on the page */
export const FLOATS = new Set([
  'table',
  'table*',
  'wraptable',
  'figure',
  'figure*',
])
export const TURNED = new Set([
  'landscape',
  'sidewaystable',
  'sidewaystable*',
  'sideways',
])
export const SHRUNK = new Set(['adjustbox', 'resizebox', 'scalebox'])

export type Column = {
  /** The letter of its type */
  type: string
  /** The letter with its arguments, where the type of the whole column is */
  core: string
  /** What >{...} and <{...} hold */
  before: string
  after: string
  /** The width of a p, m, b or w column */
  width: string | null
  /** Where the core and the >{...} are in the specification, unless repeated */
  at: Span | null
  beforeAt: Span[]
}

/** What is between two columns, or at an edge */
export type Gap = { code: string; bars: number; text: string; noSpace: boolean }

export type Specification = {
  columns: Column[]
  /** One more than there are columns */
  gaps: Gap[]
}

export type Cell = Span & {
  /** The column it starts in, and how many it goes over */
  column: number
  span: number
}
export type Rule = Span & { name: string }
export type Row = Span & {
  /** Where the lines and comments before the first cell start */
  start: number
  rules: Rule[]
  cells: Cell[]
}

export type ItemKind =
  | 'centering'
  | 'caption'
  | 'label'
  | 'size'
  | 'spacing'
  | 'setting'
  | 'comment'
  | 'open'
  | 'other'
/** A command or text beside the tabular in its table environment */
export type Item = Span & { kind: ItemKind; name: string }

export type Table = Specification & {
  /** The text that may change: the whole float, or only the tabular */
  text: string
  /** The environment around the tabular that belongs to it, such as table */
  holder: { name: string; body: Span; option: Span | null } | null
  tabular: Span & { body: Span; specification: Span; position: Span | null }
  rows: Row[]
  /** Lines after the last row */
  tail: Row
  /** What the holder has before and after the tabular */
  before: Item[]
  after: Item[]
  /** The environments between the holder and the tabular */
  between: string[]
  /** The environments around the whole, without document */
  around: string[]
  /** How wide a line is there, next to a line of the page */
  lineShare: number
  /** Whether \verb is in it, which can't go into another command */
  verbatim: boolean
  paragraph: Paragraph
}

/** How a tabular without an environment around it stands in the text */
export type Paragraph = {
  /** Whether it is the first and the last thing of its paragraph */
  starts: boolean
  ends: boolean
  /** Whether \noindent or \centering comes before it */
  unindented: boolean
}

export type Problem =
  | { kind: 'nested' }
  | { kind: 'several' }
  | { kind: 'broken' }
  | { kind: 'input' }
  | { kind: 'empty' }
  | { kind: 'column'; letter: string }
  | { kind: 'cells'; row: number; has: number; columns: number }
  | {
      kind: 'fitted'
      how: 'wraps' | 'pages' | 'turned' | 'shrunk' | 'other'
      name: string
    }

export class TableProblem extends Error {
  constructor(public problem: Problem) {
    super(problem.kind)
  }
}
const fail = (problem: Problem): never => {
  throw new TableProblem(problem)
}

const WITH_WIDTH = /[pmb]/
const PLAIN = /[lcrXsS]/

/** Reads the column specification of a tabular, such as l|c@{ }p{3cm} */
export function readSpecification(source: string): Specification {
  const columns: Column[] = []
  const gaps: Gap[] = [{ code: '', bars: 0, text: '', noSpace: false }]
  let before = ''
  let beforeAt: Span[] = []
  let count = 0

  const read = (text: string, offset: number | null) => {
    let pos = 0
    const argument = () => {
      const group = groupAt(text, pos)
      if (group) {
        pos = group.end
        return text.slice(group.inside.from, group.inside.to)
      }
      // one letter does not need braces
      const at = skipBlank(text, pos)
      if (at >= text.length) fail({ kind: 'broken' })
      pos = at + 1
      return text[at]
    }
    while ((pos = skipBlank(text, pos)) < text.length) {
      if (++count > 2000 || columns.length > 200) fail({ kind: 'broken' })
      const start = pos
      const letter = text[pos++]
      const gap = gaps[gaps.length - 1]
      const addColumn = (width: string | null) => {
        columns.push({
          type: letter,
          core: text.slice(start, pos),
          before,
          after: '',
          width,
          at:
            offset === null ? null : { from: offset + start, to: offset + pos },
          beforeAt,
        })
        gaps.push({ code: '', bars: 0, text: '', noSpace: false })
        before = ''
        beforeAt = []
      }
      if (letter === '|' || letter === ':') {
        gap.code += letter
        gap.bars++
      } else if (letter === ';') {
        argument()
        gap.code += text.slice(start, pos)
        gap.bars++
      } else if (letter === '@' || letter === '!') {
        gap.text += argument()
        gap.code += text.slice(start, pos)
        gap.noSpace ||= letter === '@'
      } else if (letter === '>') {
        before = argument() + before
        if (offset !== null) {
          beforeAt.push({ from: offset + start, to: offset + pos })
        }
      } else if (letter === '<') {
        if (columns.length === 0) fail({ kind: 'broken' })
        columns[columns.length - 1].after += argument()
      } else if (letter === '*') {
        const times = Number(argument())
        const body = argument()
        if (!Number.isInteger(times) || times < 1 || times > 100) {
          fail({ kind: 'broken' })
        }
        for (let i = 0; i < times; i++) read(body, null)
      } else if (WITH_WIDTH.test(letter)) {
        addColumn(argument())
      } else if (letter === 'w' || letter === 'W') {
        argument()
        addColumn(argument())
      } else if (letter === 'D') {
        argument()
        argument()
        argument()
        addColumn(null)
      } else if (PLAIN.test(letter)) {
        if (letter === 'S' || letter === 's') {
          const option = optionAt(text, pos)
          if (option) pos = option.end
        }
        addColumn(null)
      } else {
        fail({
          kind: 'column',
          letter: letter === '\\' ? text.slice(start) : letter,
        })
      }
    }
  }
  read(source, 0)
  if (columns.length === 0) fail({ kind: 'empty' })
  return { columns, gaps }
}

export const ARRAY_START = '\\arraybackslash'

/** Without the white space around it, but with the end of a last comment */
export const trimSpecification = (source: string) => {
  const trimmed = source.trim()
  if (!trimmed.includes('%')) return trimmed
  const start = source.trimStart()
  for (const token of tokens(start)) {
    if (token.to >= trimmed.length) {
      return token.type === 'comment'
        ? start.slice(0, token.to) + '\n'
        : trimmed
    }
  }
  return trimmed
}

/** The specification with some columns written in another way */
export function writeSpecification(
  source: string,
  { columns, gaps }: Specification,
  replaced: Map<number, { before: string; core: string }>
): string {
  const moved = [...replaced.keys()].some(index => columns[index].at === null)
  const code = (index: number) => {
    const column = columns[index]
    const { before, core } = replaced.get(index) ?? column
    return (
      (before ? `>{${before}}` : '') +
      core +
      (column.after ? `<{${column.after}}` : '')
    )
  }
  let rebuilt: string
  if (moved) {
    rebuilt =
      gaps[0].code + columns.map((_, i) => code(i) + gaps[i + 1].code).join('')
  } else {
    const edits: Edit[] = []
    for (const [index, { before, core }] of replaced) {
      const { at, beforeAt } = columns[index]
      for (const span of beforeAt) edits.push({ ...span, insert: '' })
      edits.push({ ...at!, insert: (before ? `>{${before}}` : '') + core })
    }
    rebuilt = trimSpecification(applyEdits(source, edits))
  }

  const comments = [...tokens(source)]
    .filter(token => token.type === 'comment')
    .map(token => source.slice(token.from, token.to))
  const remaining = new Map<string, number>()
  for (const comment of comments) {
    remaining.set(comment, (remaining.get(comment) ?? 0) + 1)
  }
  const extra: Edit[] = []
  for (const token of tokens(rebuilt)) {
    if (token.type !== 'comment') continue
    const comment = rebuilt.slice(token.from, token.to)
    const count = remaining.get(comment) ?? 0
    if (count > 0) {
      remaining.set(comment, count - 1)
    } else if (moved) {
      // Keep the percent so the repeated column still ignores the line break.
      extra.push({ from: token.from + 1, to: token.to, insert: '' })
    }
  }
  const missing = comments.filter(comment => {
    const count = remaining.get(comment) ?? 0
    if (count === 0) return false
    remaining.set(comment, count - 1)
    return true
  })
  if (extra.length > 0) rebuilt = applyEdits(rebuilt, extra)
  if (missing.length === 0) return rebuilt
  return `${rebuilt}\n${missing.join('\n')}\n`
}

// Commands for lines between rows, with how their arguments go
const RULES =
  /^(?:hline|toprule|midrule|bottomrule|cmidrule|cline|addlinespace|specialrule|hhline|Xhline|hdashline|cdashline|morecmidrules|firsthline|lasthline|noalign|arrayrulecolor)$/

/** The position after the arguments of a command for a line */
function ruleEnd(text: string, name: string, pos: number) {
  let end = pos
  const option = optionAt(text, end)
  if (
    option &&
    /^(?:toprule|midrule|bottomrule|cmidrule|addlinespace|hdashline)$/.test(
      name
    )
  ) {
    end = option.end
  }
  const trim = /^\s*\([lr]*(?:\{[^{}]*\})?[lr]*(?:\{[^{}]*\})?\)/.exec(
    text.slice(end, end + 80)
  )
  if (name === 'cmidrule' && trim) end += trim[0].length
  const groups =
    /^(?:hline|toprule|midrule|bottomrule|addlinespace|hdashline|morecmidrules|firsthline|lasthline)$/.test(
      name
    )
      ? 0
      : name === 'specialrule'
        ? 3
        : 1
  for (let i = 0; i < groups; i++) {
    end = groupAt(text, end)?.end ?? end
  }
  return end
}

function readRows(text: string, body: Span, columns: number) {
  const rows: Row[] = []
  let depth = 0
  let verbatim = false
  const environments: string[] = []
  const starting = (start: number): Row => ({
    start,
    from: start,
    to: start,
    rules: [],
    cells: [],
  })
  let row = starting(body.from)
  let inContent = false
  let cellFrom = body.from
  let column = 0

  const endCell = (to: number) => {
    const from = skipBlank(text, cellFrom)
    const many =
      from < to &&
      /^\\multicolumn(?![a-zA-Z])/.test(text.slice(from, from + 14))
        ? groupAt(text, from + '\\multicolumn'.length)
        : null
    const span = many
      ? Math.max(1, Number(text.slice(many.inside.from, many.inside.to)) || 1)
      : 1
    row.cells.push({ from: Math.min(from, to), to, column, span })
    column += span
  }
  const begin = (at: number) => {
    if (inContent) return
    inContent = true
    row.from = at
    cellFrom = at
  }
  let pos = body.from
  for (const token of tokens(text, body.from, body.to)) {
    if (token.from < pos) continue
    pos = token.to
    const top = depth === 0 && environments.length === 0
    if (token.type === 'space' || token.type === 'comment') continue
    if (
      top &&
      !inContent &&
      token.type === 'command' &&
      RULES.test(token.name)
    ) {
      pos = ruleEnd(text, token.name, token.to)
      row.rules.push({ name: token.name, from: token.from, to: pos })
      continue
    }
    if (top && token.type === 'row') {
      begin(token.from)
      endCell(token.from)
      if (column > columns) {
        fail({ kind: 'cells', row: rows.length + 1, has: column, columns })
      }
      row.to = token.to
      rows.push(row)
      row = starting(token.to)
      inContent = false
      column = 0
      continue
    }
    begin(token.from)
    if (token.type === 'open') depth++
    else if (token.type === 'close') {
      if (--depth < 0) fail({ kind: 'broken' })
    } else if (token.type === 'ampersand' && top) {
      endCell(token.from)
      cellFrom = token.to
    } else if (token.type === 'verb') verbatim = true
    else if (token.type === 'command') {
      const { name } = token
      if (name === 'begin' || name === 'end') {
        const environment = environmentAt(text, token.to)
        if (!environment) return fail({ kind: 'broken' })
        pos = environment.end
        if (name === 'begin') {
          if (isTabular(environment.name)) fail({ kind: 'nested' })
          if (/^(?:verbatim|lstlisting|minted)/.test(environment.name)) {
            verbatim = true
          }
          environments.push(environment.name)
        } else if (environments.pop() !== environment.name) {
          fail({ kind: 'broken' })
        }
      } else if (/^(?:input|include|csvreader|DTLforeach)$/.test(name)) {
        fail({ kind: 'input' })
      }
    }
  }
  if (depth !== 0 || environments.length > 0) fail({ kind: 'broken' })
  let tail = starting(body.to)
  if (inContent) {
    // the last row does not need its \\
    endCell(body.to)
    if (column > columns) {
      fail({ kind: 'cells', row: rows.length + 1, has: column, columns })
    }
    row.to = body.to
    rows.push(row)
  } else {
    row.from = row.to = body.to
    tail = row
  }
  if (rows.length === 0) fail({ kind: 'empty' })
  return { rows, tail, verbatim }
}

const SIZES =
  /^(?:tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)$/

/** The commands and the text in a part of a table environment */
function readItems(text: string, from: number, to: number): Item[] {
  const items: Item[] = []
  let pos = from
  for (const token of tokens(text, from, to)) {
    if (token.from < pos || token.type === 'space') continue
    pos = token.to
    let kind: ItemKind = 'other'
    if (token.type === 'comment') kind = 'comment'
    else if (token.type === 'command') {
      const star = text[token.to] === '*' ? 1 : 0
      const argument = () => {
        pos = optionAt(text, pos)?.end ?? pos
        pos = groupAt(text, pos)?.end ?? pos
      }
      if (token.name === 'centering') kind = 'centering'
      else if (SIZES.test(token.name)) kind = 'size'
      else if (token.name === 'caption' || token.name === 'captionof') {
        kind = 'caption'
        pos += star
        if (token.name === 'captionof') pos = groupAt(text, pos)?.end ?? pos
        argument()
      } else if (token.name === 'label') {
        kind = 'label'
        argument()
      } else if (token.name === 'setlength' || token.name === 'renewcommand') {
        pos += star
        const name = groupAt(text, pos)
        const plain = /^\s*\\[a-zA-Z@]+/.exec(text.slice(pos))
        const what = name
          ? text.slice(name.inside.from, name.inside.to).trim()
          : plain?.[0].trim()
        kind = what === '\\tabcolsep' ? 'spacing' : 'setting'
        pos = name?.end ?? pos + (plain?.[0].length ?? 0)
        argument()
      } else if (/^(?:rowcolors|captionsetup|sisetup)$/.test(token.name)) {
        kind = 'setting'
        pos += star
        pos = optionAt(text, pos)?.end ?? pos
        const groups = token.name === 'rowcolors' ? 3 : 1
        for (let i = 0; i < groups; i++) pos = groupAt(text, pos)?.end ?? pos
      } else {
        pos += star
        for (let next = pos; ; ) {
          next = optionAt(text, pos)?.end ?? groupAt(text, pos)?.end ?? pos
          if (next === pos) break
          pos = next
        }
      }
    } else if (token.type === 'open') {
      const end = groupAt(text, token.from)?.end
      // a brace that is still open at the tabular
      if (end === undefined || end > to) kind = 'open'
      else pos = end
    }
    const last = items[items.length - 1]
    if (
      kind === 'other' &&
      last?.kind === 'other' &&
      // space that one of the ways leaves out stays apart from the text
      last.name !== 'vspace' &&
      token.name !== 'vspace' &&
      !/\n\s*\n/.test(text.slice(last.to, token.from))
    ) {
      last.to = pos
    } else {
      items.push({
        kind,
        name: token.type === 'command' ? token.name : '',
        from: token.from,
        to: pos,
      })
    }
  }
  return items
}

export type Surroundings = {
  /** Where the tabular is in the text */
  tabular: Span
  /** The name of the environment that the text is, unless it is the tabular */
  holder: string | null
  between: string[]
  around: string[]
  lineShare: number
  paragraph: Paragraph
}

/** Reads a table. Throws a TableProblem when this tool can't change it. */
export function readTable(text: string, place: Surroundings): Table {
  const { tabular, between } = place
  const begin = environmentAt(text, tabular.from + '\\begin'.length)
  if (!begin) return fail({ kind: 'broken' })
  const position = optionAt(text, begin.end)
  const group = groupAt(text, position?.end ?? begin.end)
  const endLength = /\\end\s*\{[^{}]*\}$/.exec(
    text.slice(tabular.from, tabular.to)
  )?.[0].length
  if (!group || !endLength || group.end > tabular.to - endLength) {
    return fail({ kind: 'broken' })
  }
  const body = { from: group.end, to: tabular.to - endLength }
  const specification = readSpecification(
    text.slice(group.inside.from, group.inside.to)
  )
  const { rows, tail, verbatim } = readRows(
    text,
    body,
    specification.columns.length
  )
  let holder: Table['holder'] = null
  let before: Item[] = []
  let after: Item[] = []
  if (place.holder) {
    const start =
      place.holder === 'group'
        ? { end: 1 }
        : environmentAt(text, '\\begin'.length)
    const end =
      place.holder === 'group'
        ? 1
        : /\\end\s*\{[^{}]*\}$/.exec(text)?.[0].length
    if (!start || !end) return fail({ kind: 'broken' })
    const option = place.holder === 'group' ? null : optionAt(text, start.end)
    const from = option && option.end <= tabular.from ? option.end : start.end
    holder = {
      name: place.holder,
      body: { from, to: text.length - end },
      option: option && option.end <= tabular.from ? option.inside : null,
    }
    before = readItems(text, from, tabular.from)
    after = readItems(text, tabular.to, holder.body.to)
  }
  return {
    ...specification,
    text,
    holder,
    tabular: {
      ...tabular,
      body,
      specification: group.inside,
      position: position ? { from: position.start, to: position.end } : null,
    },
    rows,
    tail,
    before,
    after,
    between,
    around: place.around,
    lineShare: place.lineShare,
    verbatim,
    paragraph: place.paragraph,
  }
}
