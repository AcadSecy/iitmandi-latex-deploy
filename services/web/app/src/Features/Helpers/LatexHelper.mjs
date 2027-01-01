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

export default { escapeLatexText }
