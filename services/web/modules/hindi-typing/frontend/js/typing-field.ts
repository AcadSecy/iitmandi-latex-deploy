import { hindiDigits, latinDigits, plainNukta } from './letters'
import { choicesFor, ROMAN_LETTER } from './transliterate'

/**
 * The text of the typing field. Every word keeps what was typed for it, so
 * that Backspace takes back one key and another spelling can be chosen later.
 */
export type TypedWord = { from: number; to: number; typed: string }
export type Field = {
  text: string
  /** Where the cursor is */
  at: number
  words: TypedWord[]
}
export type FieldOptions = {
  /** What was chosen before, by what was typed */
  chosen: Record<string, string>
  /** Whether 1 becomes १ */
  digits: boolean
  /** Whether a full stop after Hindi becomes । */
  danda: boolean
}

/** Stands before and after words that stay as they are typed */
export const KEEP_MARK = '*'

export const emptyField: Field = { text: '', at: 0, words: [] }

const HINDI = /[\u0900-\u0963\u0970-\u097f]/
const PIECES = /[A-Za-z][A-Za-z~^]*|[^A-Za-z]/g

// "constructor" is a word too, and every object has one
const write = (typed: string, { chosen }: FieldOptions) =>
  choicesFor(
    typed,
    Object.hasOwn(chosen, typed) ? chosen[typed] : undefined
  )[0] ?? typed

/** Whether the text before is waiting for the second mark */
const isKept = (before: string) => before.split(KEEP_MARK).length % 2 === 0

/** Text that came in at once, by typing or pasting, after `before` */
function convert(
  incoming: string,
  before: string,
  options: FieldOptions
): { text: string; words: TypedWord[] } {
  let text = ''
  let kept = isKept(before)
  const words: TypedWord[] = []
  for (const piece of incoming.match(PIECES) ?? []) {
    const last = (before + text).at(-1) ?? ''
    if (piece === KEEP_MARK) {
      kept = !kept
      text += piece
    } else if (kept) {
      text += piece
    } else if (ROMAN_LETTER.test(piece)) {
      const from = before.length + text.length
      text += write(piece, options)
      words.push({ from, to: before.length + text.length, typed: piece })
    } else if (piece === '|') {
      text = last === '।' && text ? text.slice(0, -1) + '॥' : text + '।'
    } else if (
      piece === '.' &&
      options.danda &&
      HINDI.test(last) &&
      last !== '।'
    ) {
      text += '।'
    } else if (options.digits) {
      text += hindiDigits(piece)
    } else {
      text += piece
    }
  }
  return { text, words }
}

/** The word that the cursor is in or just behind */
export function wordAt(field: Field) {
  return (
    field.words.find(word => word.from < field.at && field.at <= word.to) ??
    null
  )
}

function splice(
  field: Field,
  from: number,
  to: number,
  text: string,
  words: TypedWord[]
): Field {
  const shift = text.length - (to - from)
  return {
    text: field.text.slice(0, from) + text + field.text.slice(to),
    at: from + text.length,
    words: [
      ...field.words.filter(word => word.to <= from),
      ...words,
      ...field.words
        .filter(word => word.from >= to)
        .map(word => ({
          ...word,
          from: word.from + shift,
          to: word.to + shift,
        })),
    ],
  }
}

/** Writes a word again after its letters changed */
function rewrite(
  field: Field,
  word: TypedWord,
  typed: string,
  options: FieldOptions
) {
  const text = typed ? write(typed, options) : ''
  return splice(field, word.from, word.to, text, [
    ...(typed ? [{ from: word.from, to: word.from + text.length, typed }] : []),
  ])
}

/**
 * The field after the browser changed its text to `text` with the cursor at
 * `at`. Works from the texts alone, so it does not matter whether a key, a
 * phone's keyboard or the clipboard made the change.
 */
export function applyEdit(
  field: Field,
  text: string,
  at: number,
  options: FieldOptions
): Field {
  const old = field.text
  if (text === old) return { ...field, at }
  const after = text.slice(at)
  const oldEnd = old.endsWith(after) ? old.length - after.length : old.length
  const newEnd = old.endsWith(after) ? at : text.length
  let start = 0
  const most = Math.min(oldEnd, newEnd)
  while (start < most && old[start] === text[start]) start++
  const removed = old.slice(start, oldEnd)
  let incoming = text.slice(start, newEnd)
  const word = field.words.find(({ to }) => to === oldEnd)

  // Backspace behind a word takes back the last key
  if (
    !incoming &&
    word &&
    start >= word.from &&
    removed.length < 3 &&
    (removed.length === 1 || removed.length < word.to - word.from)
  ) {
    return rewrite(field, word, word.typed.slice(0, -1), options)
  }
  // more letters for the word before the cursor
  const more = /^[A-Za-z~^]+/.exec(incoming)
  if (!removed && word && more && !isKept(old.slice(0, start))) {
    const longer = rewrite(field, word, word.typed + more[0], options)
    incoming = incoming.slice(more[0].length)
    if (!incoming) return longer
    const next = convert(incoming, longer.text.slice(0, longer.at), options)
    return splice(longer, longer.at, longer.at, next.text, next.words)
  }
  // a third | does not make the sign longer, and ... stays what it is
  if (incoming === '|' && !removed && old[start - 1] === '।') {
    return splice(field, start - 1, oldEnd, '॥', [])
  }
  if (incoming === '.' && !removed && old[start - 1] === '।') {
    return splice(field, start - 1, oldEnd, '..', [])
  }
  const next = convert(incoming, old.slice(0, start), options)
  return splice(field, start, oldEnd, next.text, next.words)
}

/** Gives the word at the cursor another spelling */
export function choose(field: Field, word: TypedWord, spelling: string): Field {
  const to = word.from + spelling.length
  return splice(field, word.from, word.to, spelling, [{ ...word, to }])
}

/** Puts the word back as it was typed, between two marks */
export function keepTyped(field: Field, word: TypedWord): Field {
  const text = KEEP_MARK + word.typed + KEEP_MARK
  return splice(field, word.from, word.to, text, [])
}

/** Writes the digits outside the marks in the other script */
export function switchDigits(field: Field, toHindi: boolean): Field {
  const text = field.text
    .split(KEEP_MARK)
    .map((part, i) =>
      i % 2 === 1 ? part : toHindi ? hindiDigits(part) : latinDigits(part)
    )
    .join(KEEP_MARK)
  return { ...field, text }
}

/** The text to print, without the marks; two marks in a row are a star */
export const finishedText = (field: Field) =>
  plainNukta(
    field.text
      .replace(/\*\*/g, '\0')
      .replace(/\*/g, '')
      .replace(/\0/g, '*')
      .normalize('NFC')
  )
