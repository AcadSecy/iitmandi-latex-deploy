import { EditorState } from '@codemirror/state'
import { language } from '@codemirror/language'
import {
  groupAt,
  optionAt,
  Span,
} from '../../../table-fit/frontend/js/latex-tokens'
import { readTable, Table } from '../../../table-fit/frontend/js/read-table'
import {
  findTable,
  findTableAtCursor,
  Found,
  TableTarget,
} from '../../../table-fit/frontend/js/table-target'

export type LooksTarget = TableTarget & {
  /** Where something below the table can go: after a box around the tabular */
  end: number
}
export type FoundTable =
  | { kind: 'table'; target: LooksTarget }
  | Exclude<Found, { kind: 'table' }>

const ARGUMENT = '\\{(?:[^{}]|\\{[^{}]*\\})*\\}'
const blank = (text: string) => text.replace(/[^\n]/g, ' ')
const STRETCHED = '(?:tabularx|tabulary|tabular\\*)'
const AROUND = '(?:landscape|sideways|adjustbox)'

/**
 * The document as if its tables were plain ones: what makes a table as wide as
 * the line, turns it or scales it is blank, and every place stays the same. The
 * looks leave all that as it is.
 */
export function plainTables(doc: string) {
  let text = doc
    .replace(
      new RegExp(`\\\\begin\\{${STRETCHED}\\}\\s*${ARGUMENT}`, 'g'),
      all => '\\begin{tabular}' + blank(all.slice('\\begin{tabular}'.length))
    )
    .replace(new RegExp(`\\\\end\\{${STRETCHED}\\}`, 'g'), all =>
      '\\end{tabular}'.padStart(all.length)
    )
    .replace(/\\begin\{sidewaystable(\*?)\}/g, all =>
      '\\begin{table}'.padEnd(all.length)
    )
    .replace(/\\end\{sidewaystable(\*?)\}/g, all =>
      '\\end{table}'.padStart(all.length)
    )
    .replace(
      new RegExp(
        `\\\\begin\\{${AROUND}\\}(?:[^\\S\\n]*${ARGUMENT})?|\\\\end\\{${AROUND}\\}`,
        'g'
      ),
      blank
    )
  for (const match of doc.matchAll(/\\(resizebox|scalebox|adjustbox)\*?/g)) {
    let at = match.index! + match[0].length
    for (let i = match[1] === 'resizebox' ? 2 : 1; i > 0; i--) {
      at = optionAt(doc, at)?.end ?? at
      at = groupAt(doc, at)?.end ?? at
    }
    at = optionAt(doc, at)?.end ?? at
    const box = groupAt(doc, at)
    if (!box || !/\\begin\{tabular/.test(doc.slice(box.start, box.end))) {
      continue
    }
    text =
      text.slice(0, match.index) +
      blank(text.slice(match.index, box.inside.from)) +
      text.slice(box.inside.from, box.inside.to) +
      ' ' +
      text.slice(box.end)
  }
  return text
}

/** The same for sidewaystable, whose name is longer than table */
function withOwnBody({ holder, text }: Table): Table['holder'] {
  const begin = /^\\begin\s*\{[^{}]*\}/.exec(text)
  const end = /\\end\s*\{[^{}]*\}$/.exec(text)
  if (!holder || !begin || !end) return holder
  const from = Math.max(holder.body.from, begin[0].length)
  return { ...holder, body: { from, to: end.index } }
}

/** The rows end before \end{tabularx}, which is longer than \end{tabular} */
function withOwnEnd(table: Table): Table {
  const { text, tabular, rows, tail } = table
  const own = /\\end\s*\{[^{}]*\}$/.exec(text.slice(0, tabular.to))
  if (!own) return table
  const old = tabular.body.to
  const to = own.index
  const moved = <T extends Span>(span: T): T => ({
    ...span,
    from: span.from === old ? to : span.from,
    to: span.to === old ? to : span.to,
  })
  return {
    ...table,
    holder: withOwnBody(table),
    tabular: { ...tabular, body: { ...tabular.body, to } },
    rows: rows.map(row => ({ ...moved(row), cells: row.cells.map(moved) })),
    tail: { ...moved(tail), start: Math.min(tail.start, to) },
  }
}

/** Takes in the braces that this tool puts around a tabular in the text */
function withOwnGroup(state: EditorState, target: LooksTarget): LooksTarget {
  const { table } = target
  if (table.holder) return target
  const start = Math.max(0, target.from - 400)
  const group =
    /\{(?:\s|%[^\n]*\n|\\renewcommand\{\\arraystretch\}\{[^{}]*\}|\\rowcolors(?:\[[^\]]*\])?\{[^{}]*\}\{[^{}]*\}\{[^{}]*\})+$/.exec(
      state.sliceDoc(start, target.from)
    )
  const close = /^\s*\}/.exec(state.sliceDoc(target.to, target.to + 50))
  if (!group || !close) return target
  const from = target.from - group[0].length
  const to = target.to + close[0].length
  return {
    ...target,
    from,
    to,
    end: to - from,
    table: readTable(state.sliceDoc(from, to), {
      tabular: {
        from: table.tabular.from + group[0].length,
        to: table.tabular.to + group[0].length,
      },
      holder: 'group',
      between: [],
      around: table.around,
      lineShare: table.lineShare,
      paragraph: table.paragraph,
    }),
  }
}

/** The table at a place, or at the cursor */
export function findLooksTable(state: EditorState, at?: number): FoundTable {
  const found =
    at === undefined ? findTableAtCursor(state) : findTable(state, at)
  if (found.kind === 'table') {
    const { target } = found
    return {
      kind: 'table',
      target: withOwnGroup(state, { ...target, end: target.table.tabular.to }),
    }
  }
  if (
    found.kind !== 'problem' ||
    found.problem.kind !== 'fitted' ||
    !/^(?:wraps|turned|shrunk)$/.test(found.problem.how)
  ) {
    return found
  }
  const doc = state.doc.toString()
  const plain = EditorState.create({
    doc: plainTables(doc),
    selection: state.selection,
    extensions: state.facet(language)?.extension ?? [],
  })
  const again =
    at === undefined ? findTableAtCursor(plain) : findTable(plain, at)
  if (again.kind !== 'table') return again
  const { target } = again
  const text = state.sliceDoc(target.from, target.to)
  const masked = target.table.text
  let end = target.table.tabular.to
  for (let i = end; i < text.length; i++) {
    if (text[i] !== masked[i]) end = i + 1
  }
  // the end of the float itself is no longer a part of the table
  const last = target.table.holder?.body.to ?? text.length
  return {
    kind: 'table',
    target: {
      ...target,
      end: Math.min(end, last),
      table: withOwnEnd({ ...target.table, text }),
    },
  }
}
