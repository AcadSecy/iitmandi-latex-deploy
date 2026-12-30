import {
  BibBlock,
  BibEntry,
  BibParseError,
  BibRawBlock,
  BibValuePart,
  parseBib,
} from './bib-parser'

export type TidyOptions = {
  // sort the entries by citation key (case-insensitive, stable)
  sort?: boolean
}

export type DuplicateKey = {
  key: string // as first written
  count: number
  lines: number[] // where each entry starts
}

export type TidyResult = {
  text: string
  changed: boolean
  entries: number // entries in the tidied file
  duplicatesRemoved: number
  // keys shared by entries that differ: all of them are kept
  duplicateKeys: DuplicateKey[]
}

const INDENT = '  '

export function formatValue(parts: BibValuePart[]) {
  return parts
    .map(part =>
      part.type === 'braced' || part.type === 'quoted'
        ? `{${part.text}}`
        : part.text
    )
    .join(' # ')
}

/**
 * One field per line, indented; field names and the entry type in lower
 * case; quoted values in braces. Comment lines found inside the entry stay
 * before the field that followed them.
 */
export function formatEntry(entry: BibEntry) {
  const lines = [`@${entry.type.toLowerCase()}{${entry.key}`]
  if (entry.fields.length || entry.trailingComments.length) {
    lines[0] += ','
  }
  entry.fields.forEach((field, index) => {
    for (const comment of field.comments) {
      lines.push(INDENT + comment)
    }
    let line = `${INDENT}${field.name.toLowerCase()} = ${formatValue(field.value)}`
    if (index < entry.fields.length - 1) line += ','
    if (field.lineComment) line += ` ${field.lineComment}`
    lines.push(line)
  })
  for (const comment of entry.trailingComments) {
    lines.push(INDENT + comment)
  }
  if (lines.length === 1) return `${lines[0]}}`
  lines.push('}')
  return lines.join('\n')
}

/**
 * Free text without its surrounding blank lines and trailing spaces. The
 * text itself (usually `%` comments) is kept as it is.
 */
export function formatText(text: string) {
  const lines = text.split('\n').map(line => line.trimEnd())
  let start = 0
  while (start < lines.length && lines[start] === '') start++
  let end = lines.length
  while (end > start && lines[end - 1] === '') end--
  const kept = lines.slice(start, end)
  // text that starts on the line where a block ends
  if (start === 0 && kept.length) kept[0] = kept[0].trimStart()
  return kept.join('\n')
}

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim()

function normalisedPart(part: BibValuePart) {
  switch (part.type) {
    case 'braced':
    case 'quoted':
      return `{${collapse(part.text)}}`
    case 'macro':
      return part.text.toLowerCase() // BibTeX ignores the case of macros
    case 'number':
      return part.text
  }
}

/**
 * Entries are exact duplicates when they have the same key and type and the
 * same fields (and comments), in any order, once white space, quotes and the
 * case of names are normalised.
 */
export function duplicateSignature(entry: BibEntry) {
  const fields = entry.fields
    .map(
      field =>
        `${field.name.toLowerCase()}=${field.value.map(normalisedPart).join('#')}`
    )
    .sort()
  const comments = [
    ...entry.fields.flatMap(field => [
      ...field.comments,
      ...(field.lineComment ? [field.lineComment] : []),
    ]),
    ...entry.trailingComments,
  ]
    .map(collapse)
    .sort()
  return JSON.stringify([entry.type.toLowerCase(), entry.key, fields, comments])
}

// Everything the formatter must keep exactly, in order
function exactSignature(entry: BibEntry) {
  return JSON.stringify([
    entry.type.toLowerCase(),
    entry.key,
    entry.fields.map(field => [
      field.name.toLowerCase(),
      field.value.map(part => [
        part.type === 'quoted' ? 'braced' : part.type,
        part.text,
      ]),
      field.comments,
      field.lineComment ?? null,
    ]),
    entry.trailingComments,
  ])
}

function compareKeys(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}

// Two text blocks side by side read back as one, so join them
function mergeText(blocks: BibBlock[]) {
  const merged: BibBlock[] = []
  for (const block of blocks) {
    const previous = merged[merged.length - 1]
    if (block.kind === 'text' && previous?.kind === 'text') {
      merged[merged.length - 1] = {
        ...previous,
        text: `${formatText(previous.text)}\n\n${formatText(block.text)}`,
      }
    } else {
      merged.push(block)
    }
  }
  return merged
}

function formatBlock(block: BibBlock) {
  if (block.kind === 'entry') return formatEntry(block)
  if (block.kind === 'text') return formatText(block.text)
  return block.text // @string, @preamble and @comment stay as written
}

/**
 * Reads the tidied file back and checks that it holds exactly the blocks it
 * was made from, so that a mistake in the formatter can never lose data.
 */
function verify(text: string, expected: BibBlock[]) {
  let actual: BibBlock[]
  try {
    actual = parseBib(text)
  } catch (error) {
    const line = expected[0]?.line ?? 1
    throw new BibParseError(
      line,
      `the tidied file could not be read back (${(error as Error).message}), so nothing was changed`
    )
  }
  const count = Math.max(actual.length, expected.length)
  for (let i = 0; i < count; i++) {
    const want = expected[i]
    const got = actual[i]
    const same =
      want &&
      got &&
      want.kind === got.kind &&
      (want.kind === 'entry'
        ? exactSignature(want) === exactSignature(got as BibEntry)
        : want.kind === 'text'
          ? formatText(want.text) === formatText((got as BibRawBlock).text)
          : want.text === (got as BibRawBlock).text)
    if (!same) {
      throw new BibParseError(
        (want ?? expected[expected.length - 1])?.line ?? 1,
        'the tidied file would not match the original here, so nothing was changed'
      )
    }
  }
}

function lineEnding(text: string) {
  let crlf = 0
  let lf = 0
  let cr = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\r') {
      if (text[i + 1] === '\n') {
        crlf++
        i++
      } else {
        cr++
      }
    } else if (text[i] === '\n') {
      lf++
    }
  }
  if (crlf > lf && crlf >= cr) return '\r\n'
  if (cr > lf && cr > crlf) return '\r'
  return '\n'
}

/**
 * Moves each entry that others name in `crossref` to the end. BibTeX fills
 * in the fields of such an entry only when it comes after the entries that
 * refer to it, and drops them without a word when it comes before.
 */
function parentsLast(entries: BibEntry[]) {
  const parentOf = new Map<string, string>()
  for (const entry of entries) {
    const crossref = entry.fields.find(
      field => field.name.toLowerCase() === 'crossref'
    )
    if (crossref) {
      const parent = crossref.value.map(part => part.text).join('')
      parentOf.set(entry.key.toLowerCase(), parent.trim().toLowerCase())
    }
  }
  // a parent can have a parent of its own, which then goes after it
  const inDegree = new Map<string, number>()
  for (const parent of parentOf.values()) {
    inDegree.set(parent, (inDegree.get(parent) ?? 0) + 1)
  }
  const depth = new Map<string, number>()
  const queue: string[] = []
  for (const key of parentOf.keys()) {
    if (!inDegree.has(key)) queue.push(key)
  }
  for (let i = 0; i < queue.length; i++) {
    const key = queue[i]
    const parent = parentOf.get(key)
    if (parent === undefined || parent === key) continue
    depth.set(
      parent,
      Math.max(depth.get(parent) ?? 0, (depth.get(key) ?? 0) + 1)
    )
    const remaining = (inDegree.get(parent) ?? 0) - 1
    if (remaining === 0) {
      inDegree.delete(parent)
      if (parentOf.has(parent)) queue.push(parent)
    } else {
      inDegree.set(parent, remaining)
    }
  }
  const depthOf = (entry: BibEntry) => depth.get(entry.key.toLowerCase()) ?? 0
  return [...entries].sort((a, b) => depthOf(a) - depthOf(b)) // stable
}

/**
 * Tidies a .bib file. Throws a BibParseError, naming the line, if any part
 * of it cannot be read: then nothing should be changed.
 */
export function tidyBib(input: string, options: TidyOptions = {}): TidyResult {
  const { sort = true } = options
  const bom = input.startsWith('﻿') ? '﻿' : ''
  const body = input.slice(bom.length)
  const eol = lineEnding(body)
  // A single \r is a line end only in a file that has no other kind
  const blocks = parseBib(
    body.replace(eol === '\r' ? /\r\n|\r/g : /\r\n/g, '\n')
  )

  // remove exact duplicates, keeping the first
  const seen = new Set<string>()
  let duplicatesRemoved = 0
  const kept = blocks.filter(block => {
    if (block.kind !== 'entry') return true
    const signature = duplicateSignature(block)
    if (seen.has(signature)) {
      duplicatesRemoved++
      return false
    }
    seen.add(signature)
    return true
  })
  const entries = kept.filter(
    (block): block is BibEntry => block.kind === 'entry'
  )

  // report keys used by entries that differ; BibTeX compares keys without
  // case, so "Smith2020" and "smith2020" count as the same key
  const byKey = new Map<string, BibEntry[]>()
  for (const entry of entries) {
    const key = entry.key.toLowerCase()
    const group = byKey.get(key)
    if (group) {
      group.push(entry)
    } else {
      byKey.set(key, [entry])
    }
  }
  const duplicateKeys = [...byKey.values()]
    .filter(group => group.length > 1)
    .map(group => ({
      key: group[0].key,
      count: group.length,
      lines: group.map(entry => entry.line),
    }))

  let ordered: BibBlock[]
  if (sort) {
    // The @string, @preamble and @comment blocks and the free text go first,
    // in their original order, then the entries sorted by key. Moving them
    // before every entry keeps them in place relative to one another, and
    // keeps each @string ahead of the entries that use it.
    const sorted = entries
      .map(entry => ({ entry, key: entry.key.toLowerCase() }))
      .sort((a, b) => compareKeys(a.key, b.key)) // stable
      .map(({ entry }) => entry)
    ordered = [
      ...kept.filter(block => block.kind !== 'entry'),
      ...parentsLast(sorted),
    ]
  } else {
    ordered = kept
  }
  ordered = mergeText(ordered)

  const tidied = ordered.length
    ? `${ordered.map(formatBlock).join('\n\n')}\n`
    : ''
  verify(tidied, ordered)

  const text = bom + (eol === '\n' ? tidied : tidied.replace(/\n/g, eol))
  return {
    text,
    changed: text !== input,
    entries: entries.length,
    duplicatesRemoved,
    duplicateKeys,
  }
}
