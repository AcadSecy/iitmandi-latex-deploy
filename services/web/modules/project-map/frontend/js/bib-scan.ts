// A small, tolerant reader for .bib files: key, authors, year and title
import { plainText } from './latex-scan'

export type BibEntry = {
  key: string
  authors: string
  year: string
  title: string
  pos: number
}

const ENTRY = /@([a-zA-Z]+)\s*[{(]\s*([^\s,{}()"]+)\s*,/g
const NOT_ENTRIES = new Set(['comment', 'string', 'preamble'])

function valueAt(text: string, at: number, limit: number) {
  let value = ''
  let i = at
  for (;;) {
    while (i < limit && /[\s#]/.test(text[i])) i++
    const open = text[i]
    if (open === '{' || open === '"') {
      let depth = open === '{' ? 1 : 0
      const start = ++i
      for (; i < limit; i++) {
        const char = text[i]
        if (char === '\\') i++
        else if (char === '{') depth++
        else if (char === '}' && --depth <= 0 && open === '{') break
        else if (char === '"' && open === '"' && depth <= 0) break
      }
      value += text.slice(start, i)
      i++
    } else {
      const bare = /^[^\s,#{}"]+/.exec(text.slice(i, i + 100))
      if (!bare) break
      value += bare[0]
      i += bare[0].length
    }
    while (i < limit && /\s/.test(text[i])) i++
    if (text[i] !== '#') break
  }
  return { value, end: i }
}

const lastName = (name: string) => {
  const plain = plainText(name, 80)
  // {World Health Organization}: the name of a group
  if (/^\s*\{.*\}\s*$/s.test(name)) return plain
  if (name.includes(',')) return plainText(name.split(',')[0], 80)
  const parts = plain.split(' ')
  const small = parts.findIndex((part, i) => i > 0 && /^\p{Ll}/u.test(part))
  return small > 0 ? parts.slice(small).join(' ') : (parts.at(-1) ?? '')
}

/** "Rao", "Rao and Iyer" or "Rao et al." */
export function shortAuthors(field: string) {
  const names = field
    .split(/\s+and\s+/i)
    .map(name => name.trim())
    .filter(Boolean)
  const others = names.at(-1)?.toLowerCase() === 'others'
  if (names.length === 0) return ''
  const first = lastName(names[0])
  if (names.length === 1) return first
  if (names.length === 2 && !others) return `${first} and ${lastName(names[1])}`
  return `${first} et al.`
}

export function scanBib(text: string): BibEntry[] {
  const starts: { type: string; key: string; pos: number; body: number }[] = []
  for (const match of text.matchAll(ENTRY)) {
    if (NOT_ENTRIES.has(match[1].toLowerCase())) continue
    // An address such as name@example{ in the middle of a line is no entry
    const line = text.lastIndexOf('\n', match.index) + 1
    if (/[^\s}]/.test(text.slice(line, match.index))) continue
    starts.push({
      type: match[1].toLowerCase(),
      key: match[2],
      pos: match.index,
      body: match.index + match[0].length,
    })
  }
  return starts.map(({ key, pos, body }, index) => {
    const limit = starts[index + 1]?.pos ?? text.length
    const fields: Record<string, string> = {}
    const field = /([a-zA-Z][\w-]*)\s*=\s*/y
    let at = body
    while (at < limit) {
      while (at < limit && /[\s,]/.test(text[at])) at++
      field.lastIndex = at
      const name = field.exec(text)
      if (!name || field.lastIndex > limit) break
      const { value, end } = valueAt(text, field.lastIndex, limit)
      fields[name[1].toLowerCase()] ??= value
      at = Math.max(end, field.lastIndex)
    }
    return {
      key,
      authors: shortAuthors(
        (fields.author ?? fields.editor ?? '').replace(/\s+/g, ' ')
      ),
      year:
        /\d{4}/.exec(fields.year ?? fields.date ?? '')?.[0] ??
        plainText(fields.year ?? '', 12),
      title: plainText(fields.title ?? ''),
      pos,
    }
  })
}
