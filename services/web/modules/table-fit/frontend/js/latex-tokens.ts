export type Span = { from: number; to: number }

export type TokenType =
  | 'command'
  | 'symbol'
  | 'row'
  | 'verb'
  | 'comment'
  | 'open'
  | 'close'
  | 'ampersand'
  | 'dollar'
  | 'space'
  | 'text'

/** `name` is the name of a command without the backslash, or the symbol */
export type Token = Span & { type: TokenType; name: string }

const TOKEN =
  /\\(?:(verb\*?|lstinline)(?![a-zA-Z@])|([a-zA-Z@]+)|(\\)|([^]))|(%[^\n]*)|(\s+)|([{}&$])|[^\\%{}&$\s]+|\\/g

const SINGLE: Record<string, TokenType> = {
  '{': 'open',
  '}': 'close',
  '&': 'ampersand',
  $: 'dollar',
}

/** The pieces of some LaTeX; \\ comes with its star and its length */
export function* tokens(
  text: string,
  from = 0,
  to = text.length
): Generator<Token> {
  const pattern = new RegExp(TOKEN)
  pattern.lastIndex = from
  for (let match; (match = pattern.exec(text)) && match.index < to; ) {
    const [all, verb, command, line, symbol, comment, space, single] = match
    const start = match.index
    let end = start + all.length
    let type: TokenType = 'text'
    let name = ''
    if (verb) {
      type = 'verb'
      name = verb
      if (verb === 'lstinline') {
        let optStart = end
        while (optStart < text.length && /\s/.test(text[optStart])) optStart++
        if (text[optStart] === '[') {
          let depth = 0
          for (let i = optStart + 1; i < text.length; i++) {
            const ch = text[i]
            if (ch === '\n' && depth === 0) break
            if (ch === '{') depth++
            else if (ch === '}' && --depth < 0) break
            else if (ch === ']' && depth === 0) {
              end = i + 1
              break
            }
          }
        }
        let argStart = end
        while (argStart < text.length && /\s/.test(text[argStart])) argStart++
        if (text[argStart] === '{') {
          let depth = 0
          for (let i = argStart; i < text.length; i++) {
            const ch = text[i]
            if (ch === '{') depth++
            else if (ch === '}' && --depth === 0) {
              end = i + 1
              break
            }
          }
          pattern.lastIndex = end
          yield { type, name, from: start, to: end }
          continue
        }
        end = argStart
      }
      const delimiter = text[end]
      if (delimiter && delimiter !== '\n') {
        const close = text.indexOf(delimiter, end + 1)
        const newline = text.indexOf('\n', end)
        if (close !== -1 && (newline === -1 || close < newline)) end = close + 1
      }
    } else if (command === 'tabularnewline' || line) {
      type = 'row'
      const rest = (
        line ? /^\*?(?:[^\S\n]*\[[^\][\n]*\])?/ : /^[^\S\n]*\[[^\][\n]*\]/
      ).exec(text.slice(end, end + 80))
      if (rest) end += rest[0].length
    } else if (command) {
      type = 'command'
      name = command
    } else if (symbol) {
      type = 'symbol'
      name = symbol
    } else if (comment) {
      type = 'comment'
    } else if (space) {
      type = 'space'
    } else if (single) {
      type = SINGLE[single]
    }
    pattern.lastIndex = end
    yield { type, name, from: start, to: end }
  }
}

/** The position after white space and comments */
export function skipBlank(text: string, pos: number) {
  return pos + /^(?:\s|%[^\n]*(?:\n|$))*/.exec(text.slice(pos))![0].length
}

/** An argument: the text between its brackets, and where it starts and ends */
export type Argument = { start: number; end: number; inside: Span }

/** The {...} that starts at `pos` or after white space */
export function groupAt(text: string, pos: number): Argument | null {
  const start = skipBlank(text, pos)
  if (text[start] !== '{') return null
  let depth = 0
  for (const token of tokens(text, start)) {
    if (token.type === 'open') depth++
    if (token.type === 'close' && --depth === 0) {
      return {
        start,
        end: token.to,
        inside: { from: start + 1, to: token.from },
      }
    }
  }
  return null
}

/** The [...] that starts at `pos` or after white space */
export function optionAt(text: string, pos: number): Argument | null {
  const start = skipBlank(text, pos)
  if (text[start] !== '[') return null
  let depth = 0
  for (const token of tokens(text, start + 1)) {
    if (token.type === 'open') depth++
    if (token.type === 'close' && --depth < 0) return null
    if (depth === 0 && token.type === 'text') {
      const close = text.slice(token.from, token.to).indexOf(']')
      if (close !== -1) {
        const at = token.from + close
        return { start, end: at + 1, inside: { from: start + 1, to: at } }
      }
    }
  }
  return null
}

/** The name in \begin{...} or \end{...} whose command ends at `pos` */
export function environmentAt(text: string, pos: number) {
  const match = /^\s*\{([^{}\\%\n]*)\}/.exec(text.slice(pos, pos + 80))
  return match ? { name: match[1].trim(), end: pos + match[0].length } : null
}

export type Edit = Span & { insert: string }

export function applyEdits(text: string, edits: Edit[]) {
  let result = ''
  let at = 0
  for (const { from, to, insert } of inOrder(edits)) {
    result += text.slice(at, from) + insert
    at = to
  }
  return result + text.slice(at)
}

export const inOrder = (edits: Edit[]) =>
  [...edits].sort((a, b) => a.from - b.from || a.to - b.to)

/** The white space that the line of `pos` starts with */
export function indentAt(text: string, pos: number) {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1
  return /^[^\S\n]*/.exec(text.slice(lineStart, pos))![0]
}

/** Whether nothing but white space comes before `pos` on its line */
export function startsLine(text: string, pos: number) {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1
  return text.slice(lineStart, pos).trim() === ''
}

/** The same changes in order, with those that touch each other as one */
export function mergeEdits(text: string, edits: Edit[]) {
  const merged: Edit[] = []
  for (const edit of inOrder(edits)) {
    const last = merged[merged.length - 1]
    if (last && edit.from <= last.to) {
      last.to = Math.max(last.to, edit.to)
      last.insert += edit.insert
    } else {
      merged.push({ ...edit })
    }
  }
  return merged.filter(
    ({ from, to, insert }) => text.slice(from, to) !== insert
  )
}

/** `near` lines are where something is added in the other version */
export type CodeLine = { text: string; changed: boolean; near: boolean }

/** The lines of the text before and after some changes, for showing them */
export function compareLines(text: string, edits: Edit[]) {
  const merged = mergeEdits(text, edits)
  const marked = (whole: string, spans: Span[]): CodeLine[] => {
    let at = 0
    return whole.split('\n').map(line => {
      const from = at
      const to = (at += line.length + 1) - 1
      const changed = spans.some(
        span =>
          span.from < to &&
          span.to > from &&
          whole
            .slice(Math.max(from, span.from), Math.min(to, span.to))
            .trim() !== ''
      )
      const near = spans.some(
        span => span.from === span.to && from <= span.from && span.from <= to
      )
      return { text: line, changed, near }
    })
  }
  const after: Span[] = []
  let shift = 0
  for (const { from, to, insert } of merged) {
    after.push({ from: from + shift, to: from + shift + insert.length })
    shift += insert.length - (to - from)
  }
  return {
    before: marked(text, merged),
    after: marked(applyEdits(text, edits), after),
  }
}
