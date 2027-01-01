const ENDS = /[.!?।॥…]/
const CLOSERS = /[)\]}"'’”»]/
/** What may begin a sentence: a capital, a number, a script without capitals */
const STARTS = /[\p{Lu}\p{Lt}\p{Lo}\p{N}"'“‘«([]/u
const ABBREVIATION =
  /(?:^|[\s(])(?:\p{Lu}|Dr|Mr|Mrs|Ms|Prof|Shri|Smt|St|Fig|Figs|Eq|Eqs|Eqn|Sec|Secs|Ch|Chap|Ref|Refs|Tab|No|Nos|Vol|pp|p|vs|cf|al|approx|resp|viz|ca|e\.g|i\.e|Ph\.D|M\.Tech|B\.Tech)$/u

/**
 * Where each sentence begins and ends. A new line always ends one. Sentences
 * without a letter or a number are left out.
 */
export function splitSentences(text: string[]): [from: number, to: number][] {
  const found: [number, number][] = []
  let start = 0
  const add = (end: number) => {
    let from = start
    let to = end
    while (from < to && /\s/.test(text[from])) from++
    while (to > from && /\s/.test(text[to - 1])) to--
    if (/[\p{L}\p{N}]/u.test(text.slice(from, to).join(''))) {
      found.push([from, to])
    }
    start = end
  }
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      add(i)
      continue
    }
    if (!ENDS.test(text[i])) continue
    let end = i + 1
    while (
      end < text.length &&
      (ENDS.test(text[end]) || CLOSERS.test(text[end]))
    )
      end++
    if (text[end] !== ' ' || !STARTS.test(text[end + 1] ?? '')) continue
    if (text[i] === '.' && end === i + 1) {
      const before = text.slice(Math.max(start, i - 12), i).join('')
      if (ABBREVIATION.test(before)) continue
    }
    add(end)
    i = end
  }
  add(text.length)
  return found
}

/**
 * Cuts a long sentence into parts, at a comma or the like if there is one, or
 * else between two words. Chrome stops speaking after about 15 seconds.
 */
export function splitForSpeech(text: string, longest: number): string[] {
  const parts: string[] = []
  let rest = text.trim()
  while (rest.length > longest) {
    const head = rest.slice(0, longest + 1)
    const pause = Math.max(
      ...[', ', '; ', ': ', ' – ', ' — ', ') '].map(mark =>
        head.lastIndexOf(mark)
      )
    )
    const space = head.lastIndexOf(' ')
    let cut = pause > longest / 3 ? pause + 1 : space
    if (cut <= 0) {
      cut = longest
      // never between a letter and its vowel sign, or inside a pair
      while (cut > 1 && /[\p{M}\udc00-\udfff]/u.test(rest[cut])) cut--
    }
    parts.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) parts.push(rest)
  return parts
}
