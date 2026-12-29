import type { SearchQuery } from '@codemirror/search'

/**
 * The text without the differences that SearchCursor ignores: composed or
 * decomposed letters and, unless the query asks for it, their case.
 */
export const toSearchKey = (string: string, caseSensitive: boolean) => {
  const normalized = string.normalize('NFKD')
  // SearchCursor lowercases one code point at a time, so final Greek sigma
  // becomes σ rather than ς
  return caseSensitive
    ? normalized
    : normalized.toLowerCase().replaceAll('ς', 'σ')
}

/**
 * SearchCursor also finds "file" in a word written with the ligature "ﬃ", and
 * its match then holds the whole ligature: replacing it would delete an "f"
 * that was not searched for.
 */
export const isWholeMatch = (found: string, query: SearchQuery) =>
  toSearchKey(found, query.caseSensitive) ===
  toSearchKey(query.search, query.caseSensitive)
