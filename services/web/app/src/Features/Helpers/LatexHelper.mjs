const REPLACEMENTS = {
  '\\': '\\textbackslash{}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
}

/**
 * Plain text, such as the name of a project or a person, as LaTeX prints it.
 * Without this a % or a { in a title stops the first compile.
 */
function escapeLatexText(text) {
  return String(text ?? '')
    .replace(/[\\~^<>|]|[%&_#${}]/g, char => REPLACEMENTS[char] ?? '\\' + char)
    .replace(/\s+/g, ' ')
}

const DEVANAGARI_WORDS =
  /[\p{Script=Devanagari}\u0964\u0965\u200c\u200d]+(?: +[\p{Script=Devanagari}\u0964\u0965\u200c\u200d]+)*/gu
const DEVANAGARI = /[\p{Script=Devanagari}\u0964\u0965]/u
// Pictures, with the signs that join or colour them. Digits, # and * are
// emoji too by the book, and stay.
const EMOJI =
  /(?:(?![©®™])\p{Extended_Pictographic}(?:\uFE0E|[\u{E0020}-\u{E007F}]+)?|\p{Emoji_Modifier}|[\u{1F1E6}-\u{1F1FF}\uFE0F\u20E3])(?:\u200d(?=\p{Extended_Pictographic}))?/gu

/** Whether the text has Hindi letters, which need a font of their own */
function hasDevanagari(text) {
  return DEVANAGARI.test(String(text ?? ''))
}

/**
 * A name for \title or \author: escaped, without emoji, which the fonts of
 * LaTeX do not have, and with Hindi in its own font.
 */
function printedName(text) {
  const words = escapeLatexText(String(text ?? '').replace(EMOJI, '')).trim()
  return words.replace(DEVANAGARI_WORDS, part =>
    DEVANAGARI.test(part) ? '\\texthindi{' + part + '}' : part
  )
}

export default { escapeLatexText, hasDevanagari, printedName }
