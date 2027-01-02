// Finds the words that an abbreviation stands for in the text beside it:
// "magnetic resonance imaging (MRI)" or "MRI (magnetic resonance imaging)".

const SMALL = /^(?:of|the|and|for|in|to|on|by|with|a|an|at|from|per|de|&|or)$/i

const isLetter = (char: string | undefined) =>
  char !== undefined && /[\p{L}\d]/u.test(char)

const shortLetters = (short: string) =>
  short
    .replace(/\\?&/g, '')
    .replace(/[^A-Za-z\d]/g, '')
    .toLowerCase()

/** Whether the first letters of the words spell the short form */
function initialsFit(words: string[], short: string) {
  const parts = words.flatMap(word => word.split(/[-–/]/)).filter(Boolean)
  const fits = (part: number, letter: number): boolean => {
    if (part === parts.length) return letter === short.length
    const word = parts[part].replace(/^[^\p{L}\d]+/u, '').toLowerCase()
    if (letter < short.length && word[0] === short[letter]) {
      // "Extensible" gives one letter, "XML" in full gives three
      for (let n = 1; word[n - 1] === short[letter + n - 1]; n++) {
        if (fits(part + 1, letter + n)) return true
        if (letter + n >= short.length) break
      }
    }
    return part > 0 && SMALL.test(word) && fits(part + 1, letter)
  }
  return fits(0, 0)
}

/** The letters in their order, the first one at the start of a word */
function lettersFit(text: string, short: string): number {
  let at = text.length - 1
  for (let i = short.length - 1; i >= 0; i--) {
    while (
      at >= 0 &&
      (text[at].toLowerCase() !== short[i] ||
        (i === 0 && isLetter(text[at - 1])))
    ) {
      at--
    }
    if (at < 0) return -1
    at--
  }
  return at + 1
}

const tidy = (text: string) =>
  text
    .replace(/["“”‘`]+|''/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/[\s,;:–—-]+$/, '')

const isPlausible = (long: string, short: string) =>
  long.length > short.length + 2 && !long.split(' ').includes(short)

/** The words at the end of `before` that the short form stands for, or null */
export function longFormBefore(before: string, short: string): string | null {
  const key = shortLetters(short)
  // within its sentence, and not past another bracket
  const sentence = before
    .slice(-220)
    .split(/[.!?;:।]\s|[()[\]]|\n\s*\n/)
    .at(-1)!
    .replace(/\s+/g, ' ')
    .trimEnd()
  if (!sentence.trim()) return null
  const words = sentence.trim().split(' ')
  const limit = Math.min(key.length + 5, key.length * 2 + 1)
  for (let count = 1; count <= Math.min(limit, words.length); count++) {
    const last = words.slice(-count)
    if (initialsFit(last, key)) {
      const long = tidy(last.join(' '))
      if (isPlausible(long, short)) return long
    }
  }
  // In another script the letters cannot be compared: one word for each
  const last = words.at(-1)!
  if (/\p{L}/u.test(last) && !/[A-Za-z]/.test(last)) {
    const own: string[] = []
    for (const word of words.slice(-key.length).reverse()) {
      if (/[A-Za-z]/.test(word)) break
      own.unshift(word)
    }
    return tidy(own.join(' '))
  }
  const near = words.slice(-limit).join(' ')
  const at = lettersFit(near, key)
  if (at < 0) return null
  const long = tidy(near.slice(at))
  return isPlausible(long, short) ? long : null
}

/** The same for words that follow: "MRI (magnetic resonance imaging)" */
export function longFormIn(text: string, short: string): string | null {
  const long = tidy(text)
  const words = long.split(' ')
  const key = shortLetters(short)
  if (words.length > key.length + 5) return null
  if (initialsFit(words, key) && isPlausible(long, short)) return long
  if (!/[A-Za-z]/.test(long) && /\p{L}{2}/u.test(long)) return long
  return words.length > 1 &&
    lettersFit(long, key) === 0 &&
    isPlausible(long, short)
    ? long
    : null
}
