import { BibLogEntry } from './bib-log-parser'

const FOUND_BIB_HEADER_REGEX = /^Latexmk: Found bibliography file\(s\):$/gm
const MISSING_BIB_FILES_REGEX =
  /^Bib file\(s\) not found in search path:\n((?: {2}.+\n?)+)/gm

/**
 * Finds the .bib files that latexmk could not find. When one is missing,
 * latexmk runs neither BibTeX nor Biber, so only its own output (the file
 * output.stdout) says why there are no references.
 */
export function parseMissingBibFiles(output: string): BibLogEntry[] {
  // latexmk looks again after each run: check only the last bibliography scan
  const normalized = output.replace(/\r\n?/g, '\n')
  const lastHeader = [...normalized.matchAll(FOUND_BIB_HEADER_REGEX)].pop()
  const latest = lastHeader ? normalized.slice(lastHeader.index) : normalized
  const list = [...latest.matchAll(MISSING_BIB_FILES_REGEX)].pop()?.[1]
  const names = new Set(list?.split('\n').map(line => line.trim()))
  names.delete('')
  return [...names].map(name => ({
    file: '',
    level: 'error',
    message: `Bibliography file not found: ${name}. No references are printed until it is in the project under this name (without spaces).`,
    line: '',
    raw: `Bib file(s) not found in search path:\n  ${name}`,
  }))
}
