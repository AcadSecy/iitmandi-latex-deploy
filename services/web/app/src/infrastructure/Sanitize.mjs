// @ts-check

/* eslint-disable no-control-regex, no-misleading-character-class */
const CONTROL_CHARS_RE =
  /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200D\u2060\uFEFF]/g
/* eslint-enable no-control-regex, no-misleading-character-class */

/**
 * @param {string} value
 * @returns {string}
 */
export function sanitizeControlCharacters(value) {
  if (typeof value !== 'string') {
    throw new TypeError(
      `sanitizeControlCharacters expected a string, received ${typeof value}`
    )
  }
  return value.replace(CONTROL_CHARS_RE, char => {
    const code = /** @type {number} */ (char.codePointAt(0))
    return `\\u${code.toString(16).padStart(4, '0')}`
  })
}

// Scripts of India, Sri Lanka and Arabic script need the zero-width joiner and
// non-joiner to write some letters, and emoji such as a family are joined with
// one. Anywhere else these are invisible and may be there to mislead.
const JOINED_SCRIPTS = [
  'Arabic',
  'Bengali',
  'Devanagari',
  'Gujarati',
  'Gurmukhi',
  'Kannada',
  'Malayalam',
  'Oriya',
  'Sinhala',
  'Tamil',
  'Telugu',
]
  .map(script => `\\p{Script=${script}}`)
  .join('')
const JOINER_IN_WORD_RE = new RegExp(
  `(?<=[${JOINED_SCRIPTS}])[\\u200C\\u200D](?=[${JOINED_SCRIPTS}]|\\P{L}|$)|` +
    '(?<=[\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\uFE0F])\\u200D(?=\\p{Extended_Pictographic})',
  'gu'
)

/**
 * Whether a name holds a control or invisible character that it doesn't need
 *
 * @param {string} value
 * @returns {boolean}
 */
export function hasStrayInvisibleCharacters(value) {
  return value.replace(JOINER_IN_WORD_RE, '').search(CONTROL_CHARS_RE) !== -1
}

/**
 * Cleans the name of a person or place: tabs and line breaks become spaces and
 * other invisible characters go, apart from the joiners that a word needs.
 *
 * @param {string} value
 * @returns {string}
 */
export function sanitizeName(value) {
  let result = ''
  let end = 0
  const clean = (/** @type {string} */ text) =>
    text.replace(/[\t\n\r]+/g, ' ').replace(CONTROL_CHARS_RE, '')
  for (const match of value.matchAll(JOINER_IN_WORD_RE)) {
    result += clean(value.slice(end, match.index)) + match[0]
    end = match.index + match[0].length
  }
  return result + clean(value.slice(end))
}
