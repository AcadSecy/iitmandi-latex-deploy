import { BibLogEntry } from './bib-log-parser'

const MISSING_BIB_FILES_REGEX =
  /^Bib file\(s\) not found in search path:\n((?: {2}.+\n?)+)/gm

/**
 * Finds the .bib files that latexmk could not find. When one is missing,
 * latexmk runs neither BibTeX nor Biber, so only its own output (the file
 * output.stdout) says why there are no references.
 */
export function parseMissingBibFiles(output: string): BibLogEntry[] {
  // latexmk looks again after each run: the last list is the current one
  const list = [
    ...output.replace(/\r\n?/g, '\n').matchAll(MISSING_BIB_FILES_REGEX),
  ].pop()?.[1]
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
