import {
  environmentAt,
  groupAt,
  optionAt,
  Token,
  tokens,
} from '../../../table-fit/frontend/js/latex-tokens'
import { maskComments } from '../../../page-setup/frontend/js/preamble'
import { COMMANDS } from './content/commands'
import { ENVIRONMENTS, SIGNS } from './content/environments'
import { ArgumentInfo, Info, mapOf } from './entry'

const commands = mapOf(COMMANDS)
const environments = mapOf(ENVIRONMENTS)
const signs = mapOf(SIGNS)

export type Kind = 'command' | 'environment' | 'sign'

/** An argument as the student wrote it */
export type Value = { info: ArgumentInfo | null; text: string }

/** A command, environment or sign at a place in the text */
export type Found = {
  kind: Kind
  name: string
  from: number
  to: number
  /** As it stands in the text, shortened when it is long */
  source: string
  values: Value[]
}

const LITERAL =
  /^(?:[BL]?[vV]erbatim\*?|lstlisting\*?|minted|comment|filecontents\*?|alltt)$/
const LONGEST = 240

const named = (map: Map<string, Info>, name: string) =>
  map.get(name) ?? (name.endsWith('*') ? map.get(name.slice(0, -1)) : undefined)

export function infoFor(kind: Kind, name: string): Info | undefined {
  return named(
    kind === 'command' ? commands : kind === 'sign' ? signs : environments,
    name
  )
}

export const KNOWN_NAMES = {
  command: [...commands.keys()],
  environment: [...environments.keys()],
}

const short = (text: string) =>
  text.length > LONGEST ? `${text.slice(0, LONGEST).trimEnd()} …` : text

// The end of white space that holds no empty line
function near(text: string, at: number) {
  const blank = /^(?:[^\S\n]|%[^\n]*\n)*(?:\n[^\S\n]*(?!\s))?/.exec(
    text.slice(at, at + 400)
  )
  return at + (blank?.[0].length ?? 0)
}

/** The arguments that follow `at`, as the list says or, without one, all */
export function readArguments(
  text: string,
  at: number,
  args?: ArgumentInfo[],
  // \frac12 is right, but the word after \begin{frame} is no title
  takesTokens = true
): { values: Value[]; end: number } {
  const values: Value[] = []
  let end = at
  const bracket = (info: ArgumentInfo | null) => {
    const start = near(text, end)
    if (text[start] !== '[') return false
    const option = optionAt(text, start)
    if (!option) return false
    values.push({
      info,
      text: text.slice(option.inside.from, option.inside.to),
    })
    end = option.end
    return true
  }
  const brace = (info: ArgumentInfo | null, orToken: boolean) => {
    const start = near(text, end)
    if (text[start] === '{') {
      const group = groupAt(text, start)
      if (!group) return false
      values.push({
        info,
        text: text.slice(group.inside.from, group.inside.to),
      })
      end = group.end
      return true
    }
    const token =
      orToken &&
      /^(?:\\[a-zA-Z@]+|[^\s\\{}[\]&%$])/.exec(text.slice(start, start + 60))
    if (!token) return false
    values.push({ info, text: token[0] })
    end = start + token[0].length
    return true
  }

  if (!args) {
    if (text[end] === '*') end++
    // the white space before is only part of it when it is on the same line
    while (/^[^\S\n]*[[{]/.test(text.slice(end, end + 20))) {
      if (!bracket(null) && !brace(null, false)) break
    }
    return { values, end }
  }
  for (const info of args) {
    if (info.kind === 'star') {
      if (text[end] === '*') {
        values.push({ info, text: '*' })
        end++
      }
    } else if (info.kind === 'optional') {
      bracket(info)
    } else if (info.kind === 'angle' || info.kind === 'round') {
      const pattern =
        info.kind === 'angle' ? /^<([^<>\n]*)>/ : /^\(([^()\n]*)\)/
      const match = pattern.exec(text.slice(end, end + 80))
      if (match) {
        values.push({ info, text: match[1] })
        end += match[0].length
      }
    } else if (!brace(info, takesTokens)) break
  }
  return { values, end }
}

function commandAt(text: string, token: Token): Found {
  const info = commands.get(token.name)
  const { values, end } = readArguments(text, token.to, info?.args)
  return {
    kind: 'command',
    name: token.name,
    from: token.from,
    to: end,
    source: short(text.slice(token.from, end)),
    values,
  }
}

/** The environment whose \begin is the token */
function environmentFrom(text: string, token: Token): Found | null {
  const named = environmentAt(text, token.to)
  if (!named) return null
  const info = infoFor('environment', named.name)
  const { values, end } = readArguments(text, named.end, info?.args, false)
  return {
    kind: 'environment',
    name: named.name,
    from: token.from,
    to: end,
    source: short(text.slice(token.from, end)),
    values,
  }
}

const SIGN_TYPES = new Set(['row', 'ampersand', 'dollar', 'comment', 'symbol'])

function signsOf(text: string, token: Token): Found[] {
  const sign = (name: string, from: number, to: number): Found => ({
    kind: 'sign',
    name,
    from,
    to,
    source: short(text.slice(from, to)),
    values: [],
  })
  if (token.type === 'text') {
    return [...text.slice(token.from, token.to).matchAll(/[~^_]/g)].map(match =>
      sign(match[0], token.from + match.index!, token.from + match.index! + 1)
    )
  }
  if (!SIGN_TYPES.has(token.type)) return []
  if (token.type === 'comment') return [sign('%', token.from, token.to)]
  if (token.type === 'row') {
    const info = signs.get('\\\\')
    return text[token.from + 1] === '\\'
      ? [
          {
            ...sign('\\\\', token.from, token.to),
            values: readArguments(text, token.from + 2, info?.args).values,
          },
        ]
      : []
  }
  const name = text.slice(token.from, token.to)
  return signs.has(name) ? [sign(name, token.from, token.to)] : []
}

/** Calls back for each piece of LaTeX that is not in verbatim text */
function walk(
  text: string,
  visit: (token: Token, next: Token | undefined) => boolean | void
) {
  let from = 0
  for (;;) {
    let jump = -1
    for (const token of tokens(text, from)) {
      if (visit(token, undefined) === false) return
      if (token.type !== 'command' || token.name !== 'begin') continue
      const named = environmentAt(text, token.to)
      if (!named || !LITERAL.test(named.name)) continue
      const end = text.indexOf(`\\end{${named.name}}`, named.end)
      jump = end === -1 ? text.length : end
      break
    }
    if (jump === -1) return
    from = jump
  }
}

/**
 * What the cursor is on and in, from the inside to the outside. The document
 * environment is only among them when the cursor is at its \begin or \end.
 */
export function findAtCursor(text: string, cursor: number): Found[] {
  const inner: Found[] = []
  const open: { found: Found; isOn: boolean }[] = []
  const around: Found[] = []
  walk(text, token => {
    if (token.from > cursor && open.every(({ isOn }) => isOn)) return false
    const isAt = token.from <= cursor && cursor <= token.to
    if (token.type === 'command' && token.name === 'begin') {
      const found = environmentFrom(text, token)
      if (found && token.from <= cursor) {
        open.push({ found, isOn: cursor <= found.to })
        if (cursor <= found.to) inner.push(found)
      } else if (found) {
        open.push({ found, isOn: true })
      }
      return
    }
    if (token.type === 'command' && token.name === 'end') {
      const named = environmentAt(text, token.to)
      if (!named) return
      const at = open.findLastIndex(({ found }) => found.name === named.name)
      if (at === -1) return
      const [{ found }] = open.splice(at)
      if (found.from > cursor || inner.includes(found)) return
      if (token.from <= cursor && cursor <= named.end) inner.push(found)
      else if (cursor < token.from) around.push(found)
      return
    }
    if (token.from > cursor) return
    if (token.type === 'command') {
      // only a command near the cursor can reach it
      if (cursor - token.from > 20000) return
      const found = commandAt(text, token)
      if (cursor <= found.to) inner.push(found)
    } else if (isAt || token.type === 'dollar') {
      if (isAt) {
        inner.push(
          ...signsOf(text, token).filter(
            ({ from, to }) => from <= cursor && cursor <= to
          )
        )
      }
    }
  })
  // without an \end the environment goes on to the end of the file
  const rest = open
    .map(({ found }) => found)
    .filter(found => found.from <= cursor && !inner.includes(found))
  const chain = [
    ...inner.sort((a, b) => b.from - a.from || a.to - b.to),
    ...[...around, ...rest]
      .filter(({ name }) => name !== 'document')
      .sort((a, b) => b.from - a.from),
  ]
  return doubleDollars(text, chain)
}

// $$ is one sign
function doubleDollars(text: string, chain: Found[]) {
  const first = chain[0]
  if (first?.kind !== 'sign' || first.name !== '$') return chain
  const isDouble = text[first.to] === '$' || text[first.from - 1] === '$'
  if (!isDouble) return chain
  return [
    { ...first, name: '$$', source: '$$' },
    ...chain
      .slice(1)
      .filter(({ kind, name }) => kind !== 'sign' || name !== '$'),
  ]
}

const MOST = 40

/** Each different command, environment and sign in a selection, in order */
export function findInSelection(
  text: string,
  from: number,
  to: number
): Found[] {
  const result = new Map<string, Found>()
  const add = (found: Found | null) => {
    if (!found || result.size >= MOST) return
    const key = `${found.kind} ${found.name}`
    if (!result.has(key)) result.set(key, found)
  }
  walk(text, token => {
    if (token.from >= to) return false
    if (token.to <= from) return
    if (token.type === 'command') {
      if (token.name === 'begin') add(environmentFrom(text, token))
      else if (token.name !== 'end') add(commandAt(text, token))
    } else {
      signsOf(text, token)
        .filter(sign => sign.from >= from && sign.from < to)
        .forEach(add)
    }
  })
  return [...result.values()]
}

export type OwnDefinition = { source: string; path: string; line: number }

const DEFINES =
  /\\(?:(?:re|provide)?newcommand|(?:re|provide)command|renewcommand|(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand|DeclareMathOperator|DeclareRobustCommand|DeclarePairedDelimiter|(?:re)?newtheorem|(?:re)?newenvironment|(?:New|Renew)DocumentEnvironment|(?:re)?newtcolorbox|newtcbtheorem|newmdtheoremenv|newmdenv|declaretheorem)\*?\s*(?:\[[^\]]*\]\s*)?(?:\{\s*(\\?[a-zA-Z@*]+|\\[^a-zA-Z])\s*\}|(\\[a-zA-Z@]+))|\\def\s*(\\[a-zA-Z@]+)/g

/** The commands (with \) and environments that the project makes itself */
export function ownDefinitions(files: Map<string, string>) {
  const result = new Map<string, OwnDefinition>()
  for (const [path, text] of files) {
    if (!/\.(?:tex|ltx|sty|cls|rnw)$/i.test(path)) continue
    const masked = maskComments(text)
    for (const match of masked.matchAll(DEFINES)) {
      const name = match[1] ?? match[2] ?? match[3]
      if (result.has(name)) continue
      const from = match.index!
      let end = from + match[0].length
      // the rest of the definition, with its parameters after \def
      while (/^(?:#\d)*\s*[[{]/.test(text.slice(end, end + 40))) {
        const start = text.slice(end).search(/[[{]/) + end
        const argument =
          text[start] === '{' ? groupAt(text, start) : optionAt(text, start)
        if (!argument) break
        end = argument.end
      }
      result.set(name, {
        source: short(text.slice(from, end)),
        path,
        line: text.slice(0, from).split('\n').length,
      })
    }
  }
  return result
}
