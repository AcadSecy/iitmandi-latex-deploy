import {
  documentBodyStart,
  ensurePackage,
  hasPackage,
  lineChanges,
  maskComments,
  narrowChanges,
  readPageSetup,
  splitList,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'

const ALTERNATIVES: Record<string, string[]> = {
  array: ['tabularx', 'colortbl', 'dcolumn', 'makecell', 'siunitx'],
}
// Classes that don't load xcolor by themselves
const PLAIN_CLASSES = /^(?:article|report|book|letter)$/
const FIRST_LINE = '\\PassOptionsToPackage{table}{xcolor}'

const preambleOf = (text: string) =>
  maskComments(text).slice(0, Math.max(0, documentBodyStart(text)))

/** Whether xcolor is loaded so that it can colour the rows of a table */
export function hasTableColours(text: string) {
  const preamble = preambleOf(text)
  const lists = [
    ...preamble.matchAll(
      /\\(?:usepackage|RequirePackage)\s*\[([^\]]*)\]\s*\{[^{}]*\bxcolor\b[^{}]*\}/g
    ),
    ...preamble.matchAll(/\\PassOptionsToPackage\s*\{([^{}]*)\}\s*\{xcolor\}/g),
  ].map(match => match[1])
  const ofClass = /\\documentclass\s*\[([^\]]*)\]/.exec(preamble)?.[1] ?? ''
  const options = splitList(ofClass)
  const own = options.find(option => /^xcolor\s*=/.test(option))
  if (own) lists.push(own.replace(/^xcolor\s*=\s*\{?|\}$/g, ''))
  const isLoaded = hasPackage(text, ['xcolor']) || /\{beamer\}/.test(preamble)
  return (
    (isLoaded && options.includes('table')) ||
    lists.some(list => splitList(list).includes('table'))
  )
}

/**
 * Loads xcolor with its option for tables. When something may have loaded it
 * already, the option goes before the class, where it can't clash.
 */
export function addTableColours(text: string) {
  if (hasTableColours(text)) return text
  const preamble = preambleOf(text)
  const documentClass = readPageSetup(text)?.documentClass
  const begin = /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}[^\S\n]*/.exec(
    preamble
  )
  if (!documentClass || !begin) return text
  const end = begin.index + begin[0].length
  const isFirst =
    PLAIN_CLASSES.test(documentClass) &&
    !/\bxcolor\b/.test(preamble) &&
    !/\\RequirePackage/.test(preamble.slice(0, begin.index))
  if (isFirst) {
    const lineEnd = text.indexOf('\n', end)
    // a comment after the class stays on its line
    const isAlone = text.slice(end, lineEnd).replace(/%.*/, '').trim() === ''
    const at = isAlone ? lineEnd : end
    return `${text.slice(0, at)}\n\\usepackage[table]{xcolor}${isAlone ? '' : '\n'}${text.slice(at)}`
  }
  const passed = `${text.slice(0, begin.index)}${FIRST_LINE}\n${text.slice(begin.index)}`
  return documentClass === 'beamer' ? passed : ensurePackage(passed, 'xcolor')
}

/** The changes to the preamble of a main file; none for another file */
export function packageChanges(
  doc: string,
  packages: string[],
  colours: boolean
): TextChange[] {
  if (documentBodyStart(doc) === -1) return []
  let text = colours ? addTableColours(doc) : doc
  for (const name of packages) {
    text = ensurePackage(text, name, ALTERNATIVES[name])
  }
  return narrowChanges(doc, lineChanges(doc, text))
}

/** What the preamble of the main file needs, as lines to show */
export function missingLines(
  main: string | null,
  packages: string[],
  colours: boolean
): string[] {
  const lines = packages
    .filter(
      name =>
        main === null ||
        !hasPackage(main, [name, ...(ALTERNATIVES[name] ?? [])])
    )
    .map(name => `\\usepackage{${name}}`)
  if (!colours || (main !== null && hasTableColours(main))) return lines
  const added = main === null ? null : addTableColours(main)
  if (added?.includes(FIRST_LINE)) {
    return [
      FIRST_LINE,
      ...(hasPackage(main!, ['xcolor']) || /\{beamer\}/.test(preambleOf(main!))
        ? []
        : ['\\usepackage{xcolor}']),
      ...lines,
    ]
  }
  return ['\\usepackage[table]{xcolor}', ...lines]
}
