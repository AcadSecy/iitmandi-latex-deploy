import {
  documentBodyStart,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'
import { maskLatex } from '../../../submit-check/frontend/js/document-text'
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'
import { preambleFor } from '../../../text-converter/frontend/js/insertion'

const AFTER =
  /\\(?:appendix|bibliographystyle|bibliography|printbibliography|begin\s*\{thebibliography\}|end\s*\{document\})(?![a-zA-Z])/

/**
 * The change that reads the new parts at the end of the text of a main file,
 * before its references and appendices, and loads the packages for them.
 * Null when the file has no body, or reads the parts already.
 */
export function putInReport(
  doc: string,
  input: string,
  needs: PreambleNeeds
): TextChange[] | null {
  const start = documentBodyStart(doc)
  if (start === -1) return null
  const code = maskLatex(doc).text
  if (code.includes(input)) return null
  const body = doc.indexOf('}', start) + 1
  const match = AFTER.exec(code.slice(body))
  if (!match) return null
  const at = body + match.index
  const lineStart = doc.lastIndexOf('\n', at - 1) + 1
  const isAlone = lineStart > body && doc.slice(lineStart, at).trim() === ''
  const place = isAlone ? lineStart : at
  return [
    ...preambleFor(doc, needs, false),
    { from: place, to: place, insert: `${isAlone ? '' : '\n'}${input}\n\n` },
  ]
}
