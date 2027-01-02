// Finds the commands of a preamble with their options and arguments, so that
// a line can be added to them or an option changed in its place.
import {
  documentBodyStart,
  lineChanges,
  maskComments,
  splitList,
} from '../../../page-setup/frontend/js/preamble'

export type Group = { from: number; to: number; text: string }

export type Command = {
  name: string
  from: number
  to: number
  /** The text in the square brackets before or after the first argument */
  options: Group | null
  args: string[]
  /** The same arguments with their places */
  groups: Group[]
}

const ARGUMENTS = 2
const LITERAL_BEGIN =
  /\\begin\s*\{(verbatim\*?|Verbatim|lstlisting|minted|filecontents\*?)\}/g

/** Blanks comments and literal text; every offset stays the same */
export function readable(text: string) {
  const masked = maskComments(text)
  const noEnd = new Set<string>()
  let result = ''
  let done = 0
  const begin = new RegExp(LITERAL_BEGIN)
  for (let match; (match = begin.exec(masked)); ) {
    const name = match[1]
    if (noEnd.has(name)) continue
    const endRe = new RegExp(
      `\\\\end\\s*\\{${name.replace(/\*/g, '\\*')}\\}`,
      'g'
    )
    endRe.lastIndex = begin.lastIndex
    const end = endRe.exec(masked)
    if (!end) {
      noEnd.add(name)
      continue
    }
    const to = end.index + end[0].length
    result += masked.slice(done, match.index)
    result += masked.slice(match.index, to).replace(/[^\n]/g, ' ')
    done = to
    begin.lastIndex = to
  }
  return done === 0 ? masked : result + masked.slice(done)
}

function groupAt(text: string, at: number, open: string, close: string) {
  if (text[at] !== open) return null
  let braces = 0
  for (let i = at + 1; i < text.length; i++) {
    const char = text[i]
    if (char === '\\') i++
    else if (char === close && braces === 0) {
      return { from: at + 1, to: i, text: text.slice(at + 1, i) }
    } else if (char === '{') braces++
    else if (char === '}' && --braces < 0) return null
  }
  return null
}

const DEFINES =
  /^(?:(?:re)?new|provide|Declare|let$|[gex]?def$|(?:set|addto)length$)/
const COMMAND = /\\([a-zA-Z@]+)|\\[^]|[{}]/g

/**
 * The commands of the preamble that are not inside the braces of another one.
 * Without \begin{document} the whole text counts as preamble.
 */
export function commandsOf(text: string): Command[] {
  const start = documentBodyStart(text)
  const code = readable(start === -1 ? text : text.slice(0, start))
  const found: Command[] = []
  let depth = 0
  COMMAND.lastIndex = 0
  for (let match; (match = COMMAND.exec(code)); ) {
    if (match[0] === '{') depth++
    else if (match[0] === '}') depth = Math.max(0, depth - 1)
    if (!match[1] || depth > 0) continue
    const from = match.index
    let to = from + match[0].length
    if (code[to] === '*') to++
    const command: Command = {
      name: match[1],
      from,
      to,
      options: null,
      args: [],
      groups: [],
    }
    // \newcommand\name and \newfontfamily\name without braces
    if (DEFINES.test(command.name)) {
      const bare = /^\s*(\\[a-zA-Z@]+)/.exec(code.slice(to, to + 200))
      if (bare) {
        to += bare[0].length
        command.args.push(bare[1])
        command.groups.push({
          from: to - bare[1].length,
          to,
          text: bare[1],
        })
      }
    }
    for (;;) {
      const at = to + /^\s*/.exec(code.slice(to, to + 400))![0].length
      const options = groupAt(code, at, '[', ']')
      const arg =
        command.args.length < ARGUMENTS ? groupAt(code, at, '{', '}') : null
      if (options && !command.options) command.options = options
      else if (arg) {
        command.args.push(arg.text)
        command.groups.push(arg)
      } else break
      to = (options ?? arg)!.to + 1
    }
    command.to = to
    found.push(command)
    // what is in its braces is no command of the preamble
    COMMAND.lastIndex = to
  }
  return found
}

const LOADS = /^(?:usepackage|RequirePackage)$/

export const packagesIn = (command: Command) =>
  LOADS.test(command.name)
    ? (command.args[0] ?? '').split(',').map(name => name.trim())
    : []

/** The last command that loads one of the packages */
export const loadOf = (commands: Command[], ...names: string[]) =>
  commands.findLast(command =>
    packagesIn(command).some(name => names.includes(name))
  )

export const classOf = (commands: Command[]) => {
  const command = commands.find(({ name }) => name === 'documentclass')
  return {
    command,
    name: command?.args[0]?.trim() ?? '',
    options: splitList(command?.options?.text ?? ''),
  }
}

export const splice = (
  text: string,
  from: number,
  to: number,
  insert: string
) => text.slice(0, from) + insert + text.slice(to)

/** Puts lines after a command, on lines of their own */
export function addAfter(text: string, command: Command, lines: string[]) {
  if (lines.length === 0) return text
  const newline = text.indexOf('\n', command.to)
  const end = newline === -1 ? text.length : newline
  const rest = text.slice(command.to, end).trim()
  // a comment behind the command stays with it
  return rest === '' || rest.startsWith('%')
    ? splice(text, end, end, `\n${lines.join('\n')}`)
    : splice(text, command.to, command.to, `\n${lines.join('\n')}\n`)
}

/** Puts lines before a command, on lines of their own */
export function addBefore(text: string, command: Command, lines: string[]) {
  const start = text.lastIndexOf('\n', command.from - 1) + 1
  const own = text.slice(start, command.from).trim() === ''
  const at = own ? start : command.from
  return splice(text, at, at, `${own ? '' : '\n'}${lines.join('\n')}\n`)
}

/** Puts lines at the end of the preamble, or null when there is none */
export function addToEnd(text: string, lines: string[]) {
  const at = documentBodyStart(text)
  if (at === -1) return null
  const start = text.lastIndexOf('\n', at - 1) + 1
  const own = text.slice(start, at).trim() === ''
  const from = own ? start : at
  return splice(text, from, from, `${own ? '' : '\n'}${lines.join('\n')}\n`)
}

/**
 * Writes other options to a command. The list is written in one line; a list
 * with comments in it is left alone (null).
 */
export function setOptions(text: string, command: Command, options: string[]) {
  const list = options.join(',')
  if (!command.options) {
    const at = command.from + 1 + command.name.length
    return list ? splice(text, at, at, `[${list}]`) : text
  }
  const { from, to } = command.options
  const now = text.slice(from, to)
  if (maskComments(now) !== now) return null
  if (!list) return splice(text, from - 1, to + 1, '')
  return splice(text, from, to, /,\s/.test(now) ? options.join(', ') : list)
}

/** The items of an option list with their places and the comma behind them */
function itemsOf(list: string) {
  const code = readable(list)
  const items: { from: number; to: number; comma: number | null }[] = []
  let braces = 0
  let start = 0
  for (let i = 0; i <= code.length; i++) {
    const char = code[i]
    if (char === '\\') i++
    else if (char === '{') braces++
    else if (char === '}') braces--
    else if (i === code.length || (char === ',' && braces === 0)) {
      const part = code.slice(start, i)
      const from = start + part.length - part.trimStart().length
      if (part.trim()) {
        const comma = i === code.length ? null : i
        items.push({ from, to: from + part.trim().length, comma })
      }
      start = i + 1
    }
  }
  return items
}

/**
 * Takes options out of a list and adds others at its end. What stays is not
 * touched, so a list on several lines keeps its lines and comments.
 */
export function changeList(
  list: string,
  drop: (option: string) => boolean,
  add: string[]
) {
  const items = itemsOf(list)
  const cuts: [number, number][] = []
  for (let index = items.length - 1; index >= 0; index--) {
    if (!drop(list.slice(items[index].from, items[index].to))) continue
    const { from, to, comma } = items[index]
    const previous = index > 0 ? items[index - 1].comma : null
    if (comma !== null) {
      let end = comma + 1
      while (end < list.length && (list[end] === ' ' || list[end] === '\t')) {
        end++
      }
      cuts.push([from, end])
    } else {
      let start = from
      while (
        start > 0 &&
        (list[start - 1] === ' ' || list[start - 1] === '\t')
      ) {
        start--
      }
      cuts.push([previous === null ? from : start, to])
      if (previous !== null) {
        cuts.push([previous, previous + 1])
        items[index - 1].comma = null
      }
    }
  }
  if (cuts.length > 0) {
    cuts.sort((a, b) => a[0] - b[0])
    let out = ''
    let done = 0
    for (const [from, to] of cuts) {
      if (from > done) out += list.slice(done, from)
      done = Math.max(done, to)
    }
    // LaTeX stops at an empty line in an option list
    list = (out + list.slice(done)).replace(/\n[^\S\n]*(?=\n)/g, '')
  }
  if (add.length === 0) return list
  const separator = /, /.test(list) && !list.includes('\n') ? ', ' : ','
  const last = itemsOf(list).at(-1)
  return last
    ? splice(list, last.to, last.to, separator + add.join(separator))
    : add.join(separator) + list
}

export const keyOf = (option: string) => option.split('=')[0].trim()

export { documentBodyStart, lineChanges, splitList }
