import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { parseBibtex } from '@/features/bibtex/bibtex-parser'
import { BibtexNameList } from '@shared/bibtex/bibtex-name.mts'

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

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const nonEntryTypes = new Set(['string', 'comment', 'preamble'])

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

  // "@type{key," or "@type(key," with optional spaces; the key may also be
  // the whole entry, as in "@misc{key}"
  const entryStart = new RegExp(
    `(@\\s*([A-Za-z]+)\\s*[{(]\\s*)${escapeRegExp(key)}\\s*[,})]`,
    'g'
  )

  for (const path of paths) {
    const content = snapshot.getDocContents(path)
    if (!content || !content.includes(key)) {
      continue
    }

    for (const match of content.matchAll(entryStart)) {
      if (nonEntryTypes.has(match[2].toLowerCase())) {
        continue
      }

      const offset = match.index + match[1].length
      const before = content.substring(0, offset)
      const lineStart = before.lastIndexOf('\n') + 1
      // the entry ends before the next one starts
      const next = content.indexOf('\n@', offset)

      return {
        path,
        line: before.split('\n').length,
        column: offset - lineStart,
        source: content.substring(match.index, next === -1 ? undefined : next),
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
