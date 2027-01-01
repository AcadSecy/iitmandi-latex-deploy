import { maskLatex } from '../../../submit-check/frontend/js/document-text'

const PREAMBLE =
  /\\(?:documentclass|usepackage)\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}|\\(?:title|author|date)\s*\{[^{}]*\}/g
const BODY =
  /\\maketitle(?![a-zA-Z])|\\begin\{center\}\s*\\includegraphics(?:\[[^\]]*\])?\{[^{}]*\}\s*\\end\{center\}|\\section\s*\{\s*Introduction\s*\}|\\(?:begin|end)\{document\}/g

/** Whether nothing was written in a file: no text, or only a blank project */
export function isEmptyFile(source: string) {
  if (source.trim() === '') return true
  const { text, comments } = maskLatex(source)
  if (!/\\documentclass/.test(text)) return false
  // notes that somebody left in comments count as text
  if (
    comments.some(
      ({ text }) => !/^\s*(?:Required for inserting images)?\s*$/.test(text)
    )
  ) {
    return false
  }
  return text.replace(PREAMBLE, '').replace(BODY, '').trim() === ''
}
