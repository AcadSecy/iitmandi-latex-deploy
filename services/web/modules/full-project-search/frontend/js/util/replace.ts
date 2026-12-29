import { Text } from '@codemirror/state'
import { RegExpCursor, SearchCursor, SearchQuery } from '@codemirror/search'
import { removeUnsupportedCharacters } from '@/features/source-editor/extensions/filter-characters'
import { categorizer, regexpWordTest, stringWordTest } from './search'
import { isWholeMatch } from './whole-match'

export type Replacement = { from: number; to: number; insert: string }

export type ShareJsTextOp = { p: number; i: string } | { p: number; d: string }

const toLowerCase = (string: string) => string.toLowerCase()

/**
 * In regular expression mode the replacement may contain \n, \r, \t and \\,
 * as in the editor's own search panel (@codemirror/search, MIT license).
 */
export const unquoteReplacement = (text: string) =>
  text.replace(/\\([nrt\\])/g, (_match, char: string) =>
    char === 'n' ? '\n' : char === 'r' ? '\r' : char === 't' ? '\t' : '\\'
  )

/**
 * $& is the whole match, $1 to $9 a group and $$ a dollar sign, as in the
 * editor's own search panel, which reads one digit only ($10 is group 1 and
 * a 0). A reference to a group that does not exist is kept as it is.
 */
export const expandReplacement = (replace: string, match: RegExpExecArray) =>
  replace.replace(/\$([$&]|\d)/g, (whole, ref: string) => {
    if (ref === '$') {
      return '$'
    }
    if (ref === '&') {
      return match[0]
    }
    const index = Number(ref)
    if (index > 0 && index < match.length) {
      return match[index] ?? ''
    }
    return whole
  })

/**
 * The text as the editor would take it. A file that is not open in the editor
 * is changed without it, and the server disconnects everyone who has the file
 * open when its copy differs from the sender's.
 */
const toDocumentText = (text: string) =>
  removeUnsupportedCharacters(text.replace(/\r\n?/g, '\n'))

/**
 * Every match of the query in the content, with the text that replaces it.
 * Matching is the same as in the project search results: case, whole word
 * and regular expression options included.
 */
export const findReplacements = (
  content: string,
  query: SearchQuery,
  replace: string
): Replacement[] => {
  if (!query.search) {
    return []
  }

  const text = Text.of(content.split('\n'))
  const replacements: Replacement[] = []

  if (query.regexp) {
    const unquoted = unquoteReplacement(replace)
    // Do not pass `test` to RegExpCursor: its multiline cursor stops searching
    // the rest of the file after the first rejected match
    const cursor = new RegExpCursor(text, query.search, {
      ignoreCase: !query.caseSensitive,
    })
    const wordTest = query.wholeWord ? regexpWordTest(categorizer) : undefined
    while (!cursor.next().done) {
      const { from, to, match } = cursor.value
      if (wordTest && !wordTest(from, to, match)) {
        continue
      }
      const insert = toDocumentText(expandReplacement(unquoted, match))
      if (from === to && insert === '') {
        continue
      }
      replacements.push({ from, to, insert })
    }
    return replacements
  }

  const insert = toDocumentText(replace)
  const cursor = new SearchCursor(
    text,
    query.search,
    undefined,
    undefined,
    query.caseSensitive ? undefined : toLowerCase,
    query.wholeWord ? stringWordTest(text, categorizer) : undefined
  )
  while (!cursor.next().done) {
    const { from, to } = cursor.value
    if (!isWholeMatch(text.sliceString(from, to), query)) {
      continue
    }
    if (from === to && insert === '') {
      continue
    }
    replacements.push({ from, to, insert })
  }
  return replacements
}

/**
 * One ShareJS text operation that makes every replacement. The components
 * run from the end of the document backwards, so each position still refers
 * to the original content.
 */
export const toShareJsOps = (
  content: string,
  replacements: Replacement[]
): ShareJsTextOp[] => {
  const ops: ShareJsTextOp[] = []
  const ordered = [...replacements].sort((a, b) => b.from - a.from)
  for (const { from, to, insert } of ordered) {
    if (to > from) {
      ops.push({ p: from, d: content.slice(from, to) })
    }
    if (insert.length > 0) {
      ops.push({ p: from, i: insert })
    }
  }
  return ops
}

/** The length of the content once the replacements are made */
export const lengthAfter = (content: string, replacements: Replacement[]) =>
  replacements.reduce(
    (length, { from, to, insert }) => length - (to - from) + insert.length,
    content.length
  )

/** Apply replacements to a string, for checking an operation's result. */
export const applyReplacements = (
  content: string,
  replacements: Replacement[]
) => {
  let result = content
  for (const { from, to, insert } of [...replacements].sort(
    (a, b) => b.from - a.from
  )) {
    result = result.slice(0, from) + insert + result.slice(to)
  }
  return result
}
