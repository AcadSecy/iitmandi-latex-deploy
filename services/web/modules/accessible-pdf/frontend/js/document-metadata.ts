/**
 * The line that asks LaTeX for a tagged (accessible) PDF. It has to come
 * before \documentclass.
 *
 * - lang=en: the document language, which screen readers use to pronounce
 *   the text
 * - pdfversion=2.0 and pdfstandard=ua-2: PDF/UA-2, the accessibility
 *   standard for PDF 2.0
 * - tagging=on: switches on the tagging code that the LaTeX Project
 *   considers ready (LaTeX 2025-06-01 and later, i.e. updated TeX Live 2025
 *   and TeX Live 2026). Older TeX Live needs testphase=latest instead.
 */
export const DOCUMENT_METADATA_LINE =
  '\\DocumentMetadata{lang=en, pdfversion=2.0, pdfstandard=ua-2, tagging=on}'

export type TextChange = { from: number; to: number; insert: string }

export type DocumentMetadataInsertion =
  | { status: 'insert'; change: TextChange }
  | { status: 'present' }
  | { status: 'no-documentclass' }
  | { status: 'beamer' }

/**
 * The text with comments blanked out, keeping every offset the same, so that
 * commands are only found where LaTeX would see them. A % after an even
 * number of backslashes starts a comment.
 */
function maskComments(text: string) {
  return text.replace(
    /(^|[^\\])((?:\\\\)*)(%.*)/gm,
    (_, before: string, backslashes: string, comment: string) =>
      before + backslashes + ' '.repeat(comment.length)
  )
}

// A line like "% !TeX program = lualatex", which editors read from the top
const MAGIC_COMMENT = /^[ \t]*%[ \t]*!TEX\b/i

/**
 * Where to add DOCUMENT_METADATA_LINE: at the very top of the main document,
 * after any "% !TeX" lines. Nothing is added if the preamble already has a
 * \DocumentMetadata, if there is no \documentclass (not a main document), or
 * if the class is beamer, which stops with an error under \DocumentMetadata.
 */
export function documentMetadataInsertion(
  text: string
): DocumentMetadataInsertion {
  const masked = maskComments(text)
  const documentClass = masked.search(/\\documentclass(?![a-zA-Z@])/)
  if (documentClass === -1) {
    return { status: 'no-documentclass' }
  }
  if (
    /^\\documentclass\s*(?:\[[^\]]*\]\s*)?\{\s*beamer\s*\}/.test(
      masked.slice(documentClass)
    )
  ) {
    return { status: 'beamer' }
  }
  // Only the preamble counts: the body may show the command in verbatim text
  const beginDocument = masked.search(/\\begin\s*\{document\}/)
  const preamble =
    beginDocument === -1 ? masked : masked.slice(0, beginDocument)
  if (/\\DocumentMetadata(?![a-zA-Z@])/.test(preamble)) {
    return { status: 'present' }
  }

  // After a byte order mark and "% !TeX" lines, before anything else
  let from = text.startsWith('\uFEFF') ? 1 : 0
  while (from < documentClass) {
    const newline = text.indexOf('\n', from)
    if (newline === -1 || !MAGIC_COMMENT.test(text.slice(from, newline))) {
      break
    }
    from = newline + 1
  }
  return {
    status: 'insert',
    change: { from, to: from, insert: `${DOCUMENT_METADATA_LINE}\n` },
  }
}
