import type { Yield } from '../../../project-map/frontend/js/read-document'
import {
  movedTo,
  readWholeDocument,
  type Files,
} from '../../../todo-list/frontend/js/whole-document'
import { textLatex } from './make-lists'
import { findAbbreviations, type Abbreviation } from './abbreviations'
import { readProse } from './prose'
import { findSymbols, type DocumentSymbol } from './symbols'

export type Report = {
  rootPath: string
  files: Files
  abbreviations: Abbreviation[]
  symbols: DocumentSymbol[]
}

/** Null when the project has no main file */
export async function readReport(
  files: Files,
  root: string | null,
  pause: Yield = () => {},
  signal?: AbortSignal
): Promise<Report | null> {
  const document = await readWholeDocument(files, root, pause, signal)
  if (!document) return null
  const step = async () => {
    await pause()
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  }
  const { prose, formulas } = readProse(document.plain, document.bodyStart)
  await step()
  const abbreviations = findAbbreviations(document, prose)
  await step()
  const symbols = findSymbols(document, prose, formulas)
  return { rootPath: document.rootPath, files, abbreviations, symbols }
}

/** "MRI" at its first use becomes "magnetic resonance imaging (MRI)" */
export function explanationOf(
  { short, first }: Abbreviation,
  long: string,
  before: string,
  now: string
) {
  const source = short.replace(/&/g, '\\&')
  const from = movedTo(before, now, first.offset, first.offset + source.length)
  if (from === null || !now.startsWith(source, from)) return null
  return {
    from,
    to: from + source.length,
    insert: `${textLatex(long)} (${source})`,
  }
}
