import { Text } from '@codemirror/state'
import type { ClickedText } from '@/features/pdf-preview/util/clicked-text'

// SyncTeX may give another line of the paragraph than the one with the word
const MAX_DISTANCE = 20
const CONTEXT_WORDS = 4

const WORD = /[\p{L}\p{M}\p{N}]+/gu
// A hyphenated line break in the PDF splits one word into two halves
const HYPHEN_BREAK_BEFORE = /[\p{L}\p{M}\p{N}][-\u2010\u00ad][ \t]*\n$/u
const HYPHEN_BREAK_AFTER = /^[-\u2010\u00ad][ \t]*\n[\p{L}\p{M}\p{N}]/u
const HYPHEN_BREAK_TEXT = /[\p{L}\p{M}\p{N}][-\u2010\u00ad]$/u
const LINE_BREAK_WORD = /^\n[\p{L}\p{M}\p{N}]/u

type Word = { text: string; from: number; to: number }

// Ligatures such as "ﬁ" are one character in a PDF
const normalize = (text: string) => text.normalize('NFKC')

const wordsOf = (text: string): string[] => normalize(text).match(WORD) ?? []

function addWords(words: Word[], text: string, offset: number) {
  for (const match of text.matchAll(WORD)) {
    const from = offset + match.index
    words.push({
      text: normalize(match[0]),
      from,
      to: from + match[0].length,
    })
  }
}

// The words of the paragraph around a line, and where the ones of the line are
function paragraphWords(doc: Text, lineNumber: number) {
  const isBlank = (number: number) => !doc.line(number).text.trim()
  let first = lineNumber
  let last = lineNumber
  if (!isBlank(lineNumber)) {
    while (
      first > 1 &&
      lineNumber - first < MAX_DISTANCE &&
      !isBlank(first - 1)
    ) {
      first--
    }
    while (
      last < doc.lines &&
      last - lineNumber < MAX_DISTANCE &&
      !isBlank(last + 1)
    ) {
      last++
    }
  }

  const words: Word[] = []
  for (let number = first; number <= last; number++) {
    const line = doc.line(number)
    addWords(words, line.text, line.from)
  }
  return words
}

// Where the text that somebody double-clicked in the PDF is in the source, near
// the line that SyncTeX found, or null if that is not certain.
export function findClickedText(
  doc: Text,
  lineNumber: number,
  { text, before, after }: ClickedText
): { from: number; to: number } | null {
  if (
    HYPHEN_BREAK_BEFORE.test(before) ||
    HYPHEN_BREAK_AFTER.test(after) ||
    (HYPHEN_BREAK_TEXT.test(text) && LINE_BREAK_WORD.test(after))
  ) {
    return null
  }
  const wanted = wordsOf(text)
  if (wanted.length === 0) {
    return null
  }
  const wordsBefore = wordsOf(before).slice(-CONTEXT_WORDS).reverse()
  const wordsAfter = wordsOf(after).slice(0, CONTEXT_WORDS)
  const words = paragraphWords(doc, lineNumber)
  const line = doc.line(lineNumber)

  let best: { from: number; to: number } | null = null
  let bestScore = -1
  let certain = false

  for (let index = 0; index + wanted.length <= words.length; index++) {
    if (!wanted.every((word, i) => words[index + i].text === word)) {
      continue
    }
    const end = index + wanted.length
    const from = words[index].from

    // Commands such as \emph are words in the source only, so the neighbours
    // count wherever they are close by
    const near = words.slice(Math.max(0, index - 2 * CONTEXT_WORDS), index)
    const next = words.slice(end, end + 2 * CONTEXT_WORDS)
    let score = from >= line.from && from <= line.to ? 0.5 : 0
    wordsBefore.forEach((word, i) => {
      if (near.some(other => other.text === word)) {
        score += CONTEXT_WORDS - i
      }
    })
    wordsAfter.forEach((word, i) => {
      if (next.some(other => other.text === word)) {
        score += CONTEXT_WORDS - i
      }
    })

    if (score > bestScore) {
      best = { from, to: words[end - 1].to }
      bestScore = score
      certain = true
    } else if (score === bestScore) {
      certain = false
    }
  }

  return certain && bestScore > 0 ? best : null
}
