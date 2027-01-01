import {
  documentBodyStart,
  hasPackage,
  lineChanges,
  maskComments,
  narrowChanges,
  readPageSetup,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'
import { packageChanges } from '../../../insert-plot/frontend/js/block-insertion'

/** How a document prints Hindi */
export type HindiSetup = {
  /** What stands around Hindi text, or null when its main font has it */
  wrap: { open: string; close: string } | null
}

export const SERIF = 'Noto Serif Devanagari'
export const SANS = 'Noto Sans Devanagari'
const DEVANAGARI_FONT = /Devanagari|Mangal|Nirmala|Kokila/

export const TEXT_HINDI = { open: '\\texthindi{', close: '}' }

const literal = (text: string) => text.replace(/[\\{}]/g, '\\$&')

/** Reads a preamble, or null when it has nothing to print Hindi with */
export function readHindiSetup(preamble: string): HindiSetup | null {
  const code = maskComments(preamble)
  if (/\\(?:re|provide)?newcommand\*?\s*\{?\\texthindi\b/.test(code)) {
    return { wrap: TEXT_HINDI }
  }
  const mainFont = code.match(
    /\\(?:setmainfont|setromanfont|babelfont\{rm\})\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/
  )
  if (mainFont && DEVANAGARI_FONT.test(mainFont[1])) return { wrap: null }
  const hasFont =
    /\\(?:newfontfamily|newfontface)\s*\{?\\(?:devanagari|hindi)font\b/.test(
      code
    )
  const languages = [
    ...code.matchAll(
      /\\set(default|main|other)languages?\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g
    ),
  ].filter(match => match[2].split(',').some(name => name.trim() === 'hindi'))
  if (languages.length > 0 && hasFont) {
    return languages.some(match => match[1] !== 'other')
      ? { wrap: null }
      : { wrap: TEXT_HINDI }
  }
  if (/\\babelfont\s*\[[^\]]*hindi[^\]]*\]/.test(code)) {
    return { wrap: { open: '\\foreignlanguage{hindi}{', close: '}' } }
  }
  for (const match of code.matchAll(
    /\\(?:newfontfamily|newfontface)\s*\{?\\([A-Za-z]+)\}?\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g
  )) {
    if (DEVANAGARI_FONT.test(match[2]) && !/font(?:sf|tt)$/.test(match[1])) {
      return { wrap: { open: `{\\${match[1]} `, close: '}' } }
    }
  }
  return null
}

/** The lines that make the document of this preamble print Hindi */
export function linesForHindi(preamble: string): string[] {
  const code = maskComments(preamble)
  // slides and posters are set in a sans serif font
  const isSans =
    /\\documentclass\s*(?:\[[^\]]*\])?\s*\{(?:beamer|tikzposter|sciposter)\}/.test(
      code
    ) || /\\familydefault\}?\s*\{?\s*\\sfdefault/.test(code)
  const font = (name: string, family: string) =>
    `\\newfontfamily\\${name}[Script=Devanagari]{${family}}`
  // polyglossia and babel do the same job and do not go together
  if (
    /\\(?:usepackage|RequirePackage)\s*(?:\[(?:[^[\]{}]|\{[^{}]*\})*\])?\s*\{[^{}]*\bbabel\b/.test(
      code
    )
  ) {
    return [
      '\\usepackage{fontspec}',
      font('devanagarifont', isSans ? SANS : SERIF),
      '\\newcommand{\\texthindi}[1]{{\\devanagarifont #1}}',
    ]
  }
  return [
    '\\usepackage{polyglossia}',
    '\\setotherlanguage{hindi}',
    font('devanagarifont', SERIF),
    ...(isSans ? [font('devanagarifontsf', SANS)] : []),
  ]
}

/** The end of the line of \documentclass, or of the command itself */
function afterDocumentClass(doc: string) {
  const code = maskComments(doc)
  const match = /\\documentclass(?![a-zA-Z])/.exec(code)
  if (!match) return -1
  let at = match.index + match[0].length
  for (const [open, close] of ['[]', '{}']) {
    const space = /^\s*/.exec(code.slice(at))![0].length
    if (code[at + space] !== open) continue
    let braces = 0
    for (at += space + 1; at < code.length; at++) {
      if (braces === 0 && code[at] === close) break
      if (code[at] === '{') braces++
      else if (code[at] === '}') braces--
    }
    at++
  }
  const newline = code.indexOf('\n', at)
  const end = newline === -1 ? code.length : newline
  return code.slice(at, end).trim() === '' ? end : at
}

/** The changes that put those lines in the preamble of a main file */
export function hindiSetupChanges(doc: string): TextChange[] {
  const start = documentBodyStart(doc)
  if (start === -1 || readPageSetup(doc) === null) return []
  const preamble = doc.slice(0, start)
  if (readHindiSetup(preamble)) return []
  const [load, ...rest] = linesForHindi(preamble)
  const name = load.slice('\\usepackage{'.length, -1)
  if (!hasPackage(doc, [name])) {
    // polyglossia has to come before biblatex and others that ask for it
    const at = afterDocumentClass(doc)
    if (at === -1) return packageChanges(doc, name, [], rest)
    const tail = at < doc.length && doc[at] !== '\n' ? '\n' : ''
    return [{ from: at, to: at, insert: ['', load, ...rest].join('\n') + tail }]
  }
  // the package is there: what is missing goes to the end of the preamble
  const code = maskComments(preamble)
  const missing = rest.filter(line => {
    const command = /^\\(?:newfontfamily|newcommand\{)(\\[a-zA-Z]+)/.exec(line)
    return !(
      command && new RegExp(`${literal(command[1])}(?![a-zA-Z])`).test(code)
    )
  })
  const lineStart = doc.lastIndexOf('\n', start - 1) + 1
  const alone = doc.slice(lineStart, start).trim() === ''
  const at = alone ? lineStart : start
  return narrowChanges(
    doc,
    lineChanges(
      doc,
      doc.slice(0, at) +
        (alone ? '' : '\n') +
        missing.join('\n') +
        '\n' +
        doc.slice(at)
    )
  )
}

export type Compiler = 'pdflatex' | 'latex' | 'xelatex' | 'lualatex'

/**
 * Whether the compiler can print Hindi: 'yes', 'switches' (the next compile
 * changes it by itself), or 'no'. A line "% !TEX program" decides over the
 * project's setting.
 */
export function compilerState(compiler: string | undefined, mainText: string) {
  const named = mainText
    .match(
      /^[ \t]*%[ \t]*![ \t]*TEX[ \t]+(?:TS-)?program[ \t]*=[ \t]*([a-z]+)/im
    )?.[1]
    .toLowerCase()
  const isUnicode = (name?: string) => name === 'xelatex' || name === 'lualatex'
  if (isUnicode(compiler)) return 'yes'
  if (compiler === 'latex') return 'no'
  if (named && /^(?:pdf)?latex$/.test(named)) return 'named'
  return isUnicode(named) ? 'yes' : 'switches'
}

/** The preamble of the main file with the files of the project that it loads */
export function wholePreamble(
  files: { read: (path: string) => string | null },
  mainPath: string,
  mainText: string
) {
  const folder = mainPath.replace(/[^/]*$/, '')
  const cut = (text: string) => {
    const start = documentBodyStart(text)
    return start === -1 ? text : text.slice(0, start)
  }
  let whole = cut(mainText)
  const seen = new Set<string>()
  let level = [whole]
  for (let depth = 0; depth < 3; depth++) {
    const next: string[] = []
    for (const text of level) {
      for (const [, command, name] of maskComments(text).matchAll(
        /\\(input|include|usepackage|RequirePackage|documentclass)\s*(?:\[(?:[^[\]{}]|\{[^{}]*\})*\])?\s*\{([^{}]*)\}/g
      )) {
        const extension = /package/i.test(command)
          ? '.sty'
          : command === 'documentclass'
            ? '.cls'
            : '.tex'
        for (const part of name.split(',')) {
          const path = folder + part.trim().replace(/^\.\//, '')
          const found =
            files.read(path + extension) ??
            (extension === '.tex' ? files.read(path) : null)
          if (found === null || seen.has(path) || seen.size > 40) continue
          seen.add(path)
          next.push(found)
        }
      }
    }
    whole += next.map(text => '\n' + text).join('')
    level = next
  }
  return whole
}
