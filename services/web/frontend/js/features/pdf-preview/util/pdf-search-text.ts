/** Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam */
const INDIC = /[\u0900-\u0d7f]/

export function hasIndicText(text: string) {
  return INDIC.test(text)
}

const WORD_CHARACTER = /[\p{L}\p{M}\p{N}]/u

/** Finds text with its vowel signs, where PDF.js would leave them out */
export function findIndicText(
  query: string,
  content: string,
  { matchCase, wholeWords }: { matchCase: boolean; wholeWords: boolean }
) {
  const pattern = query
    .trim()
    .split(/\s+/)
    .map(word => word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'))
    .join('\\s+')
  const matches: { index: number; length: number }[] = []
  if (!pattern) {
    return matches
  }
  for (const match of content.matchAll(
    new RegExp(pattern, matchCase ? 'gu' : 'giu')
  )) {
    const { index } = match
    const length = match[0].length
    const before = content.slice(Math.max(0, index - 1), index)
    const after = content.slice(index + length, index + length + 1)
    if (
      !wholeWords ||
      !(WORD_CHARACTER.test(before) || WORD_CHARACTER.test(after))
    ) {
      matches.push({ index, length })
    }
  }
  return matches
}
