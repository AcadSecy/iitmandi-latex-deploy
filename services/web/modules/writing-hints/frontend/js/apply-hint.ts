import type { Edit, Hint } from './hints'

const AROUND = 30

export type Context = { before: string; after: string }

/** The text next to a hint, to find it again when others have typed */
export const contextOf = (text: string, { from, to }: Hint): Context => ({
  before: text.slice(Math.max(0, from - AROUND), from),
  after: text.slice(to, to + AROUND),
})

/**
 * The edits of a hint in the text as it is now. Null when what was shown is
 * not there any more, or when it is there twice and nobody can tell which.
 */
export function editsNow(
  text: string,
  hint: Hint,
  { before, after }: Context
): Edit[] | null {
  const whole = before + hint.text + after
  const start = hint.from - before.length
  let found = -1
  if (text.slice(start, start + whole.length) === whole) found = start
  else {
    found = text.indexOf(whole)
    if (found !== -1 && text.indexOf(whole, found + 1) !== -1) return null
  }
  if (found === -1) return null
  const shift = found - start
  return hint.edits.map(({ from, to, insert }) => ({
    from: from + shift,
    to: to + shift,
    insert,
  }))
}

/** What the hint's part of the text becomes */
export function changed(hint: Hint) {
  let result = ''
  let at = hint.from
  for (const { from, to, insert } of hint.edits) {
    result += hint.text.slice(at - hint.from, from - hint.from) + insert
    at = to
  }
  return result + hint.text.slice(at - hint.from)
}

const shorten = (text: string) => text.replace(/\s+/g, ' ')

/** An empty line, or a line that begins with a command such as \\begin */
const EDGE =
  /\n[ \t]*(?:\n|\\(?:begin|end|item|section|sub|chapter|use|title|docu|label|caption|center|include|input)|%)/

/** Some words before and after, on one line, to recognise the place */
export function excerpt(text: string, { from, to }: Hint, most = 48) {
  let before = text.slice(Math.max(0, from - most), from)
  let isCut = from > most
  for (let edge = EDGE.exec(before); edge; edge = EDGE.exec(before)) {
    before = before.slice(edge.index + 1)
    isCut = false
  }
  let after = text.slice(to, to + most)
  const end = EDGE.exec(after)
  const goesOn = !end && to + most < text.length
  if (end) after = after.slice(0, end.index)
  before = shorten(before)
  after = shorten(after)
  // whole words only
  if (isCut) before = `…${before.replace(/^\S*\s/, '')}`
  if (goesOn) after = `${after.replace(/\s\S*$/, '')}…`
  return { before: before.trimStart(), after: after.trimEnd() }
}
