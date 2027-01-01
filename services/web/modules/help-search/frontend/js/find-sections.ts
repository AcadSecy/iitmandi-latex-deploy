import {
  oneSlip,
  search,
  tokens,
} from '../../../editor-toolbox/frontend/js/search'
import type { Section } from './guide'

const SMALL =
  /^(?:a|an|the|to|in|on|of|my|is|it|do|does|i|how|can|we|me|for|with|and|or|into|from|add|use|using|latex|what|why|when|where|which|get|want)$/
/** What nearly every section is about, so it only helps alone */
const EVERYWHERE = /^(?:projects?|documents?)$/

const useful = (query: string) => {
  const all = tokens(query)
  const own = all.filter(word => !SMALL.test(word))
  const rare = own.filter(word => !EVERYWHERE.test(word))
  return [rare, own, all].find(words => words.length > 0) ?? []
}

/** The same for "share", "shared" and "sharing" */
const stem = (word: string) => {
  if (word.length < 5) return word
  const short = word.replace(/(?<!s)s$/, '').replace(/(?:ing|ed|e)$/, '')
  return short.length >= 4 ? short : word
}

/** The words to look for, without those that say nothing */
export const queryWords = (query: string) => useful(query).map(stem)

/** The sections that fit what somebody typed, best first */
export function findSections(sections: Section[], query: string) {
  const items = sections.map(section => ({
    id: section.id,
    name: section.title,
    text: section.text,
    // a hit in the name of the part counts less than one in the heading
    words: `${section.parent}, ${section.id.replace(/^faq-/, '').replaceAll('-', ' ')}`,
    section,
  }))
  const stems = search(items, queryWords(query).join(' '))
  // a slip is only forgiven in whole words
  const found =
    stems.length > 0 ? stems : search(items, useful(query).join(' '))
  return found.map(({ section }) => section)
}

/** Whether a word of the text is one that was looked for, as the search sees it */
export function isHit(word: string, words: string[]) {
  const [plain = ''] = tokens(word)
  return words.some(
    query =>
      plain === query ||
      (query.length > 1 && plain.startsWith(query)) ||
      (query.length >= 4 && plain.includes(query)) ||
      (query.length >= 5 && oneSlip(query, plain.replace(/(?<!s)s$/, '')))
  )
}

export type Mark = { text: string; hit: boolean }

export function marks(text: string, words: string[]): Mark[] {
  if (words.length === 0) return [{ text, hit: false }]
  const result: Mark[] = []
  for (const piece of text.split(/([\p{L}\p{M}\p{N}]+)/u)) {
    if (!piece) continue
    const hit = /^[\p{L}\p{N}]/u.test(piece) && isHit(piece, words)
    const last = result.at(-1)
    if (last && last.hit === hit) last.text += piece
    else result.push({ text: piece, hit })
  }
  return result
}

/** About two lines of a section, from the place with the most words in it */
export function excerpt(text: string, words: string[], most = 150) {
  if (text.length <= most) return text
  const starts = [0]
  for (const end of text.matchAll(/[.!?:]\s+(?=\S)/g)) {
    starts.push(end.index + end[0].length)
  }
  const hitsAt = (start: number) => {
    const part =
      text.slice(start, start + most).match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
    return words.filter(word => part.some(one => isHit(one, [word]))).length
  }
  const hits = starts.map(hitsAt)
  let best = hits.indexOf(Math.max(...hits))
  const firstHit = (start: number) => {
    for (const { 0: one, index } of text
      .slice(start)
      .matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
      if (isHit(one, words)) return index
    }
    return 0
  }
  // on to the sentence that has them, without losing one
  while (
    hits[best] > 0 &&
    hits[best + 1] === hits[best] &&
    firstHit(starts[best]) > most / 4
  ) {
    best++
  }
  const from = starts[best]
  const piece = text.slice(from, from + most)
  const isEnd = from + most >= text.length
  return isEnd ? piece : `${piece.replace(/\s\S*$/, '')}…`
}
