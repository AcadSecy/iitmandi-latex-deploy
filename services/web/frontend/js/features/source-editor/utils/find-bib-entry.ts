import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { parseBibtex } from '@/features/bibtex/bibtex-parser'
import { BibtexNameList } from '@shared/bibtex/bibtex-name.mts'
import { parser as bibtexParser } from '../lezer-bibtex/bibtex.mjs'
import { CitationKey, Entry, EntryBody } from '../lezer-bibtex/bibtex.terms.mjs'

export type BibSnapshot = Pick<
  ProjectSnapshot,
  'getDocPaths' | 'getDocContents'
>

export type BibEntryLocation = {
  path: string
  line: number // 1-indexed, the line of the citation key
  column: number // 0-indexed, the start of the citation key
  source: string // the text of the entry, from its "@"
}

export type CitationDetails = {
  authors: string
  title: string
  year: string
}

/**
 * The citation key at `offset` in the argument of a \cite command, such as
 * "b" in "a, b, c" when the offset is inside or next to "b". An offset before
 * the argument (on the command name) gives the first key.
 */
export const citeKeyAtOffset = (text: string, offset: number) => {
  if (offset < 0) {
    return (
      text
        .split(',')
        .map(key => key.trim())
        .find(Boolean) ?? null
    )
  }

  let start = 0
  for (const part of text.split(',')) {
    const end = start + part.length
    if (offset <= end) {
      return part.trim() || null
    }
    start = end + 1
  }

  // after the argument: the last key
  return (
    text
      .split(',')
      .map(key => key.trim())
      .filter(Boolean)
      .pop() ?? null
  )
}

function lineAndColumnAt(content: string, offset: number) {
  let line = 1
  let lineStart = 0
  for (let i = 0; i < offset; i++) {
    const ch = content[i]
    if (ch === '\r') {
      if (content[i + 1] === '\n') i++
      line++
      lineStart = i + 1
    } else if (ch === '\n') {
      line++
      lineStart = i + 1
    }
  }
  return { line, column: offset - lineStart }
}

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const nonEntryTypes = new Set(['string', 'comment', 'preamble'])

function entryRangeInTree(content: string, key: string) {
  const tree = bibtexParser.parse(content)
  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
    if (!node.type.is(Entry)) continue
    const keyNode = node.getChild(EntryBody)?.getChild(CitationKey)
    if (keyNode && content.slice(keyNode.from, keyNode.to) === key) {
      return { from: node.from, to: node.to, keyFrom: keyNode.from }
    }
  }
  return null
}

// For what the parser does not read: a key such as o'brien2020, or an entry
// after one with an open quote
function entryRangeInText(content: string, key: string) {
  // "@type{key," or "@type(key," with optional spaces; the key may also be
  // the whole entry, as in "@misc{key}"
  const entryStart = new RegExp(
    `(@\\s*([A-Za-z]+)\\s*[{(]\\s*)${escapeRegExp(key)}\\s*[,})]`,
    'g'
  )
  for (const match of content.matchAll(entryStart)) {
    if (nonEntryTypes.has(match[2].toLowerCase())) continue
    const keyFrom = match.index + match[1].length
    // the entry ends before the next one starts
    const next = content.indexOf('\n@', keyFrom)
    return {
      from: match.index,
      to: next === -1 ? content.length : next,
      keyFrom,
    }
  }
  return null
}

/**
 * Find the entry for a citation key in the .bib documents of the project
 * snapshot, in path order.
 */
export const findBibEntry = (
  snapshot: BibSnapshot,
  key: string
): BibEntryLocation | null => {
  const paths = snapshot
    .getDocPaths()
    .filter(path => /\.bib$/i.test(path))
    .sort()

  for (const findRange of [entryRangeInTree, entryRangeInText]) {
    for (const path of paths) {
      const content = snapshot.getDocContents(path)
      if (!content?.includes(key)) continue

      const range = findRange(content, key)
      if (range) {
        return {
          path,
          ...lineAndColumnAt(content, range.keyFrom),
          source: content.slice(range.from, range.to),
        }
      }
    }
  }

  return null
}

const formatAuthors = (authors: string) =>
  new BibtexNameList(authors).join() || authors

/**
 * The authors, title and year of an entry, from its BibTeX source
 */
export const citationDetailsFromSource = (
  source: string
): CitationDetails | null => {
  const [entry] = parseBibtex(source).entries
  if (!entry) {
    return null
  }

  return {
    authors: entry.getAuthors().join(),
    title: entry.getTitle(),
    year: entry.getYear(),
  }
}

/**
 * The authors, title and year of an entry in the references index
 */
export const citationDetailsFromFields = (fields: {
  author?: string
  title?: string
  year?: string
}): CitationDetails => ({
  authors: fields.author ? formatAuthors(fields.author) : '',
  title: fields.title ?? '',
  year: fields.year ?? '',
})
