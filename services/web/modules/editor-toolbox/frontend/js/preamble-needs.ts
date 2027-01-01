import {
  documentBodyStart,
  ensurePackage,
  hasPackage,
  lineChanges,
  maskComments,
  narrowChanges,
  splitList,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'

/** TikZ, and the packages that load it */
const TIKZ = ['tikz', 'pgfplots', 'tikz-cd', 'circuitikz', 'pgfgantt']

export type PreambleNeeds = {
  /** Packages to load, with others that do the same job */
  packages?: { name: string; alternatives?: string[] }[]
  /** Names for \usetikzlibrary; TikZ itself is loaded first */
  tikzLibraries?: string[]
}

/** The libraries that the preamble loads with \usetikzlibrary */
export function loadedTikzLibraries(doc: string) {
  const bodyStart = documentBodyStart(doc)
  if (bodyStart === -1) return []
  const preamble = maskComments(doc.slice(0, bodyStart), true)
  return [
    ...preamble.matchAll(/\\usetikzlibrary\s*[{[]([^}\]]*)[}\]]/g),
  ].flatMap(match => splitList(match[1]))
}

/**
 * The changes that load what a block needs in the preamble of a main file.
 * None when everything is there, or when the text is not a main file.
 */
export function preambleChanges(
  doc: string,
  needs: PreambleNeeds
): TextChange[] {
  const libraries = needs.tikzLibraries ?? []
  const packages = [...(needs.packages ?? [])]
  if (libraries.length > 0 && !packages.some(({ name }) => name === 'tikz')) {
    packages.push({ name: TIKZ[0], alternatives: TIKZ.slice(1) })
  }
  let text = doc
  for (const { name, alternatives } of packages) {
    text = ensurePackage(text, name, alternatives)
  }
  const loaded = loadedTikzLibraries(text)
  const missing = [...new Set(libraries)].filter(
    library => !loaded.includes(library)
  )
  const at = documentBodyStart(text)
  // without \documentclass the text is part of a preamble at most, and TikZ
  // was not loaded above
  if (missing.length > 0 && at !== -1 && hasPackage(text, TIKZ)) {
    // on a line of its own just before \begin{document}, after every package
    const lineStart = text.lastIndexOf('\n', at - 1) + 1
    const alone = text.slice(lineStart, at).trim() === ''
    const line = `\\usetikzlibrary{${missing.join(',')}}\n`
    text = alone
      ? text.slice(0, lineStart) + line + text.slice(lineStart)
      : text.slice(0, at) + '\n' + line + text.slice(at)
  }
  return narrowChanges(doc, lineChanges(doc, text))
}
