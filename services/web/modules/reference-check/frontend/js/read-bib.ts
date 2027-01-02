// A tolerant reader for .bib files that knows where everything stands, so that
// one value can be corrected without touching the rest of the file.

export type BibField = {
  name: string
  /** the text, with the words of @string in place */
  value: string
  /** the text between the braces or quotes; null for 2020 or jan # " 3" */
  inner: { from: number; to: number } | null
}

export type BibEntry = {
  type: string
  key: string
  fields: Map<string, BibField>
  path: string
  /** in the file, and the line, which starts at 1 */
  pos: number
  line: number
  /** the closing brace is missing */
  isOpen: boolean
}

const MONTHS: Record<string, string> = Object.fromEntries(
  [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ].map(month => [month.slice(0, 3).toLowerCase(), month])
)

const ENTRY = /@([a-zA-Z]+)\s*([{(])\s*/y

/** The position after the value that starts at `at`, and what it says */
function readValue(
  text: string,
  at: number,
  limit: number,
  strings: Map<string, string>
) {
  let value = ''
  let inner: BibField['inner'] = null
  let pieces = 0
  for (;;) {
    while (at < limit && /\s/.test(text[at])) at++
    const open = text[at]
    if (open === '{' || open === '"') {
      let depth = 0
      const from = at + 1
      let to = -1
      for (let i = from; i < limit; i++) {
        const char = text[i]
        if (char === '{') depth++
        else if (char === '}') {
          if (depth === 0) {
            if (open === '{') to = i
            break
          }
          depth--
        } else if (char === '"' && open === '"' && depth === 0) {
          to = i
          break
        }
      }
      if (to < 0) return null
      value += text.slice(from, to)
      inner = pieces === 0 ? { from, to } : null
      at = to + 1
    } else {
      const bare = /^[^\s,#{}()"=]+/.exec(
        text.slice(at, Math.min(limit, at + 200))
      )
      if (!bare) return pieces ? { value, inner, end: at } : null
      value += strings.get(bare[0].toLowerCase()) ?? bare[0]
      inner = null
      at += bare[0].length
    }
    pieces++
    let next = at
    while (next < limit && /\s/.test(text[next])) next++
    if (text[next] !== '#') return { value, inner, end: at }
    inner = null
    at = next + 1
    pieces++
  }
}

/** All entries of one file */
export function readBib(text: string, path: string): BibEntry[] {
  const entries: BibEntry[] = []
  const strings = new Map(Object.entries(MONTHS))
  let line = 1
  let counted = 0
  const lineAt = (pos: number) => {
    for (; counted < pos; counted++) if (text[counted] === '\n') line++
    return line
  }
  // where a next entry starts, for one that is never closed
  const starts = [...text.matchAll(/^[ \t}]*@[a-zA-Z]+\s*[{(]/gm)].map(
    match => match.index + match[0].indexOf('@')
  )
  let at = 0
  let start = 0
  let commentScanLeft = text.length * 2
  let lastLineStart = -1
  let lineCommentAt = -1
  while (at < text.length) {
    const next = text.indexOf('@', at)
    if (next < 0) break
    at = next + 1
    const lineStart = text.lastIndexOf('\n', next) + 1
    if (lineStart !== lastLineStart) {
      lastLineStart = lineStart
      lineCommentAt = text.indexOf('%', lineStart)
    }
    if (lineCommentAt >= 0 && lineCommentAt < next) continue
    ENTRY.lastIndex = next
    const head = ENTRY.exec(text)
    if (!head) continue
    const type = head[1].toLowerCase()
    const close = head[2] === '{' ? '}' : ')'
    let pos = ENTRY.lastIndex
    while (starts[start] <= next) start++
    const limit = starts[start] ?? text.length
    if (type === 'comment' || type === 'preamble') {
      if (commentScanLeft <= 0) {
        at = pos
        continue
      }
      const value = readValue(
        text,
        next + head[0].trimEnd().length - 1,
        text.length,
        strings
      )
      if (!value) commentScanLeft -= text.length - pos
      at = value?.end ?? pos
      continue
    }
    if (type === 'string') {
      const name = /^([^\s="#%'(),{}]+)\s*=\s*/.exec(text.slice(pos, pos + 200))
      if (!name) continue
      const value = readValue(text, pos + name[0].length, limit, strings)
      if (value) strings.set(name[1].toLowerCase(), value.value)
      at = value?.end ?? pos
      continue
    }
    const key = /^[^\s,{}()"=%]+/.exec(text.slice(pos, pos + 300))?.[0] ?? ''
    // an address such as name@example(x) is no entry
    if (!key && !/^\s*,/.test(text.slice(pos, pos + 20))) continue
    pos += key.length
    const fields = new Map<string, BibField>()
    let isOpen = true
    while (pos < limit) {
      const char = text[pos]
      if (/[\s,]/.test(char)) pos++
      else if (char === '%') {
        const end = text.indexOf('\n', pos)
        pos = end < 0 ? limit : end
      } else if (char === close) {
        isOpen = false
        pos++
        break
      } else {
        const name = /^([a-zA-Z][\w:.+/-]*)\s*=\s*/.exec(
          text.slice(pos, pos + 200)
        )
        const value =
          name && readValue(text, pos + name[0].length, limit, strings)
        if (!name || !value) break
        const lower = name[1].toLowerCase()
        // BibTeX uses the first of two fields with the same name
        if (!fields.has(lower)) {
          fields.set(lower, { name: lower, ...value })
        }
        pos = value.end
      }
    }
    entries.push({
      type,
      key,
      fields,
      path,
      pos: next,
      line: lineAt(next),
      isOpen,
    })
    at = Math.max(at, isOpen ? Math.min(limit, pos + 1) : pos)
  }
  return entries
}

export const valueOf = (entry: BibEntry, ...names: string[]) => {
  for (const name of names) {
    const value = entry.fields.get(name)?.value.trim()
    if (value) return value
  }
  return ''
}

/** A new text for one field of one entry */
export type Fix = { key: string; field: string; before: string; after: string }

/**
 * The change that makes the fix in the file as it is now, or null when the
 * entry no longer says what was shown.
 */
export function changeFor(text: string, fix: Fix) {
  for (const entry of readBib(text, '')) {
    if (entry.key !== fix.key) continue
    const field = entry.fields.get(fix.field)
    if (!field?.inner || field.value !== fix.before) continue
    return { ...field.inner, insert: fix.after }
  }
  return null
}
