// Splits LaTeX text into whole sentences. Nothing is rewritten here: every
// sentence is a piece of the text as it is.

/** Stands for a displayed formula; the second one when a full stop ends it */
export const FORMULA = '\uE000'
export const FORMULA_END = '\uE001'

const ABBREVIATIONS = new Set(
  'al approx assoc ca cf ch chap dept dr ed eds eg eq eqn eqns eqs est etc fig figs gen govt hon ie inc jr lt ltd max min mr mrs ms no nos op p pg pp prof ref refs resp sec secs sr st tab univ viz vol vs'.split(
    ' '
  )
)

/** Where the sentence that the character at `at` may end is over, or -1 */
export function endOfSentence(text: string, at: number) {
  let next = at + 1
  while (next < text.length && /['")\]’”]/.test(text[next])) next++
  const rest = text.slice(next, next + 40)
  if (rest.trim() === '') return next
  if (text[at] === '।') return next
  if (!/^\s/.test(rest)) return -1
  const following = rest.trimStart()
  if (/^\p{Ll}/u.test(following)) return -1
  if (text[at] !== '.') return next
  const before = text.slice(Math.max(0, at - 20), at)
  const word = /(?:^|[^\p{L}])(\p{L}+(?:\.\p{L}+)*)$/u.exec(before)?.[1]
  if (!word) return next
  if (ABBREVIATIONS.has(word.toLowerCase())) return -1
  // "A. B. Rao", "e.g." and "i.e."
  return word.length === 1 || word.includes('.') ? -1 : next
}

export function splitSentences(text: string): string[] {
  const sentences: string[] = []
  let depth = 0
  let math = false
  let start = 0
  const cut = (end: number) => {
    const sentence = text.slice(start, end).trim()
    if (sentence) sentences.push(sentence)
    start = end
  }
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (
      char === '[' &&
      /\\[a-zA-Z]+\*?(?:\[[^\]]*\])*$/.test(text.slice(Math.max(0, i - 80), i))
    ) {
      // the option of a command
      const close = text.indexOf(']', i)
      if (close !== -1) i = close
    } else if (char === '\\') {
      if (text[i + 1] === '(') math = true
      else if (text[i + 1] === ')') math = false
      i++
    } else if (char === '{') depth++
    else if (char === '}') depth = Math.max(0, depth - 1)
    else if (char === '$') math = !math
    else if (depth > 0 || math) continue
    else if (char === FORMULA_END) cut(i + 1)
    else if (char === FORMULA) {
      if (/^\s*(?:\p{Lu}|\\(?:section|item)|$)/u.test(text.slice(i + 1))) {
        cut(i + 1)
      }
    } else if (/[.!?।]/.test(char)) {
      const end = endOfSentence(text, i)
      if (end !== -1) {
        cut(end)
        i = end - 1
      }
    }
  }
  cut(text.length)
  return sentences
}

/** Lines of at most `width` characters, broken at spaces */
export function wrap(text: string, indent: string, width = 92) {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && indent.length + line.length + 1 + word.length > width) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) lines.push(line)
  return lines.join(`\n${indent}`)
}
