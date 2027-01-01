import { EditorState } from '@codemirror/state'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { SyntaxNodeRef } from '@lezer/common'
import { getEnvironmentName } from '@/features/source-editor/utils/tree-operations/environments'
import { groupAt, Span, tokens } from './latex-tokens'
import { toPoints } from './page-size'
import {
  FITTED,
  FLOATS,
  isTabular,
  Problem,
  readTable,
  SHRUNK,
  Table,
  TableProblem,
  TURNED,
} from './read-table'

type Environment = Span & { name: string; around: Environment[] }

/** A table of the file, to choose from */
export type TableInFile = {
  /** A position in the table that finds it again */
  at: number
  line: number
  caption: string
}

export type TableTarget = Span & { table: Table; line: number; caption: string }

export type Found =
  | { kind: 'table'; target: TableTarget }
  | { kind: 'problem'; problem: Problem; line: number }
  | { kind: 'none' }

const PARSE_MS = 500
const CENTRED = new Set(['center', 'flushleft', 'flushright'])
// Holds its content without changing where a table can go
const TRANSPARENT = new Set(['document', 'frame', 'subequations', 'appendices'])

/** Every environment of the file, from the syntax tree */
function environmentsOf(state: EditorState) {
  const tree =
    ensureSyntaxTree(state, state.doc.length, PARSE_MS) ?? syntaxTree(state)
  const all: Environment[] = []
  const open: Environment[] = []
  tree.iterate({
    enter(node: SyntaxNodeRef) {
      if (!node.type.is('$Environment')) return
      const name = getEnvironmentName(node.node, state)
      if (!name) return
      while (open.length > 0 && open[open.length - 1].to <= node.from) {
        open.pop()
      }
      // the white space after an environment may belong to its node
      const text = state.sliceDoc(node.from, node.to)
      const length = text.trimEnd().length
      const environment = {
        name,
        from: node.from,
        to: node.from + length,
        around: [...open],
      }
      if (!text.trimEnd().endsWith('}')) return
      all.push(environment)
      open.push(environment)
    },
  })
  return all
}

/** LaTeX as plain text, for a name on the screen */
export const plainText = (text: string) =>
  text
    .replace(/(^|[^\\])%[^\n]*/g, '$1')
    .replace(/\\label\s*\{[^{}]*\}/g, '')
    .replace(/\\([%&#_$])/g, '$1')
    .replace(/\\[a-zA-Z@]+\*?|[{}$~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** The caption in a part of the document, as plain text */
export function captionIn(text: string) {
  for (const token of tokens(text)) {
    if (token.type !== 'command' || !token.name.startsWith('caption')) continue
    if (token.name !== 'caption' && token.name !== 'captionof') continue
    let pos = token.to + (text[token.to] === '*' ? 1 : 0)
    if (token.name === 'captionof') pos = groupAt(text, pos)?.end ?? pos
    const option = /^\s*\[[^\]]*\]/.exec(text.slice(pos))
    if (option) pos += option[0].length
    const caption = groupAt(text, pos)?.inside
    if (caption) return plainText(text.slice(caption.from, caption.to))
  }
  return ''
}

const outermostTabular = (environment: Environment) =>
  environment.around.find(({ name }) => isTabular(name)) ?? environment

/** The environment that a tabular belongs to: a float, or a center */
function holderOf(tabular: Environment): Environment | null {
  const float = [...tabular.around]
    .reverse()
    .find(({ name }) => FLOATS.has(name) || TURNED.has(name))
  if (float && FLOATS.has(float.name)) return float
  const parent = tabular.around[tabular.around.length - 1]
  return parent && CENTRED.has(parent.name) ? parent : null
}

const captionOf = (state: EditorState, tabular: Environment) => {
  const holder = holderOf(tabular) ?? tabular
  return captionIn(state.sliceDoc(holder.from, holder.to))
}

/** The tables of the file, in their order */
export function tablesOf(state: EditorState): TableInFile[] {
  return environmentsOf(state)
    .filter(
      environment =>
        isTabular(environment.name) &&
        outermostTabular(environment) === environment
    )
    .map(environment => ({
      at: environment.from,
      line: state.doc.lineAt(environment.from).number,
      caption: captionOf(state, environment),
    }))
}

const SIZE_GROUP =
  /\{\s*\\(?:tiny|scriptsize|footnotesize|small|normalsize|large)(?![a-zA-Z])(?:\s|%[^\n]*\n|\\(?:setlength|renewcommand)\*?\s*(?:\{\\[a-zA-Z]+\}|\\[a-zA-Z]+)\s*\{[^{}]*\})*$/
const IN_BOX =
  /\\(resizebox|scalebox|adjustbox|rotatebox)\*?\s*(?:(?:\[[^\]]*\]|\{(?:[^{}]|\{[^{}]*\})*\})\s*)*\{\s*(?:%[^\n]*\n\s*)?(?:\{?\s*\\[a-z]+\s*)*$/

const width = (text: string, environment: Environment) => {
  // the last argument that is a length, as in \begin{minipage}[t]{5cm}
  const group = /^\\begin\s*\{[^{}]*\}\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/.exec(
    text
  )
  return /^(?:minipage|subtable|subfigure|column)$/.test(environment.name) &&
    group
    ? group[1]
    : null
}

/** The table at a position */
export function findTable(state: EditorState, position: number): Found {
  const environments = environmentsOf(state)
  const at = environments.filter(
    ({ from, to }) => from <= position && position <= to
  )
  let tabular = at.filter(({ name }) => isTabular(name)).pop()
  if (!tabular) {
    const float = at
      .filter(
        ({ name }) => FLOATS.has(name) || CENTRED.has(name) || TURNED.has(name)
      )
      .pop()
    const inside = environments.filter(
      environment =>
        float &&
        environment.around.includes(float) &&
        isTabular(environment.name) &&
        outermostTabular(environment) === environment
    )
    if (inside.length === 0) return { kind: 'none' }
    tabular = inside[0]
  }
  const line = state.doc.lineAt(tabular.from).number
  const problem = (problem: Problem): Found => ({
    kind: 'problem',
    problem,
    line,
  })
  if (outermostTabular(tabular) !== tabular) return problem({ kind: 'nested' })
  const { name } = tabular
  if (FITTED.has(name)) {
    return problem({
      kind: 'fitted',
      how: /^(?:long|xl|super|mpsuper|xtab|ltab)/.test(name)
        ? 'pages'
        : /^(?:tabularx|tabulary|tabular\*|tabu)$/.test(name)
          ? 'wraps'
          : 'other',
      name,
    })
  }
  const turned = tabular.around.find(({ name }) => TURNED.has(name))
  if (turned) {
    return problem({ kind: 'fitted', how: 'turned', name: turned.name })
  }
  const shrunk = tabular.around.find(({ name }) => SHRUNK.has(name))
  const textBefore = state.sliceDoc(
    Math.max(0, tabular.from - 400),
    tabular.from
  )
  const box = shrunk?.name ?? IN_BOX.exec(textBefore)?.[1]
  if (box) return problem({ kind: 'fitted', how: 'shrunk', name: box })

  const holder = holderOf(tabular)
  if (holder) {
    const others = environments.filter(
      environment =>
        environment !== tabular &&
        environment.around.includes(holder) &&
        isTabular(environment.name) &&
        !environment.around.includes(tabular!)
    )
    if (others.length > 0) return problem({ kind: 'several' })
  }
  let outer: Span = holder ?? tabular
  let holderName = holder?.name ?? null
  if (!holder) {
    const group = SIZE_GROUP.exec(textBefore)
    const close = /^\s*\}/.exec(state.sliceDoc(tabular.to, tabular.to + 100))
    if (group && close) {
      outer = {
        from: tabular.from - group[0].length,
        to: tabular.to + close[0].length,
      }
      holderName = 'group'
    }
  }
  const textAround = {
    before: state.sliceDoc(Math.max(0, outer.from - 200), outer.from),
    after: state.sliceDoc(outer.to, outer.to + 200),
  }
  const unindented = /\\(?:noindent|centering)\s*$/.test(textAround.before)
  const paragraph = {
    starts:
      unindented ||
      /(?:^|\n[^\S\n]*\n|\\par|\\(?:begin|end)\s*\{[^{}]*\}|\\(?:sub)*section\*?\{[^{}]*\})\s*$/.test(
        textAround.before
      ),
    ends: /^[^\S\n]*(?:$|\n[^\S\n]*(?:\n|$)|\n?\s*\\(?:par|end)(?![a-zA-Z]))/.test(
      textAround.after
    ),
    unindented,
  }
  const index = holder ? tabular.around.indexOf(holder) : -1
  const around = tabular.around.filter(({ name }) => !TRANSPARENT.has(name))
  let lineShare = 1
  for (const environment of tabular.around) {
    const length = width(
      state.sliceDoc(environment.from, environment.from + 200),
      environment
    )
    const points = length && toPoints(length, 345)
    if (points && points > 0) lineShare *= Math.min(1, points / 345)
  }
  try {
    const table = readTable(state.sliceDoc(outer.from, outer.to), {
      tabular: {
        from: tabular.from - outer.from,
        to: tabular.to - outer.from,
      },
      holder: holderName,
      between: holder
        ? tabular.around.slice(index + 1).map(({ name }) => name)
        : [],
      around: (holder
        ? around.filter(e => holder.around.includes(e))
        : around
      ).map(({ name }) => name),
      lineShare,
      paragraph,
    })
    return {
      kind: 'table',
      target: {
        from: outer.from,
        to: outer.to,
        table,
        line,
        caption: captionOf(state, tabular),
      },
    }
  } catch (error) {
    if (error instanceof TableProblem) return problem(error.problem)
    throw error
  }
}

/** The table at the cursor, or the one that is selected */
export function findTableAtCursor(state: EditorState): Found {
  const { head, from, to } = state.selection.main
  const atHead = findTable(state, head)
  if (atHead.kind !== 'none' || from === to) return atHead
  const tables = tablesOf(state).filter(({ at }) => from <= at && at <= to)
  return tables.length > 0 ? findTable(state, tables[0].at) : atHead
}
