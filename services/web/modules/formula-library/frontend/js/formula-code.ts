import {
  maskComments,
  readPageSetup,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'
import {
  documentEnd,
  outsideBlocks,
} from '../../../iitmandi-logo/frontend/js/logo-insertion'
import { documentBodyStart } from '../../../page-setup/frontend/js/preamble'
import {
  blockInsertion,
  inLineComment,
} from '../../../insert-plot/frontend/js/block-insertion'
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'
import type { Formula } from './formula'

export type Look = 'inline' | 'display' | 'numbered'

export type Choice = {
  look: Look
  label: string
  /** Whether a sentence says what the letters mean */
  explain: boolean
}

/** Formulas of several lines only fit on lines of their own */
export const fitsInLine = ({ tex }: Formula) => !/\\begin\{aligned\}/.test(tex)

export const isLabel = (label: string) => /^[\w:.+/-]+$/.test(label)

/** The names in \label{...}, outside comments */
export const labelsIn = (text: string) =>
  [...maskComments(text).matchAll(/\\label\s*\{([^{}]*)\}/g)].map(match =>
    match[1].trim()
  )

/** A label that the project does not have yet */
export function freeLabel(id: string, taken: Set<string>) {
  const label = `eq:${id}`
  if (!taken.has(label)) return label
  let number = 2
  while (taken.has(`${label}-${number}`)) number++
  return `${label}-${number}`
}

const AMSMATH =
  /\\(?:[td]frac|d?binom|text|operatorname|boldsymbol|iint|begin\{(?:aligned|[pv]matrix)\})(?![a-zA-Z])/

// Classes that load the package themselves
const HAS_AMSMATH = /^(?:beamer|ams(?:art|book|proc)|acmart)$/

/** The packages that a formula needs in a document of this class */
export function formulaNeeds(
  code: string,
  documentClass?: string
): PreambleNeeds {
  return AMSMATH.test(code) && !HAS_AMSMATH.test(documentClass ?? '')
    ? {
        packages: [{ name: 'amsmath', alternatives: ['mathtools', 'empheq'] }],
      }
    : {}
}

export const documentClassOf = (doc: string) =>
  readPageSetup(doc)?.documentClass

/** Breaks a sentence between words, and never inside a formula */
function wrap(text: string, width = 90) {
  const lines: string[] = []
  let line = ''
  for (const word of text.match(/(?:\$[^$]*\$|[^\s$])+/g) ?? []) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  return [...lines, line].join('\n')
}

/** How good a line break at this space would read */
function breakRank(line: string, at: number) {
  const before = line.slice(0, at)
  const after = line.slice(at + 1)
  if (/\\q?quad$/.test(before) || after.startsWith('& ')) return 3
  if (/^(?:=|\\le |\\ge |\\approx )/.test(after)) return 2
  return /^(?:[-+] |\\(?:pm|times|cdot) )/.test(after) ? 1 : 0
}

// In math a new line is the same as a space
function breakLong(tex: string, width = 92) {
  const lines: string[] = []
  for (const line of tex.split('\n')) {
    let rest = line
    while (rest.length > width) {
      let best = { at: -1, rank: -1 }
      let depth = 0
      for (let at = 0; at < rest.length; at++) {
        if (at > width && best.at !== -1) break
        if (rest[at] === '{') depth++
        if (rest[at] === '}') depth--
        if (rest[at] !== ' ' || depth > 0 || at < 24) continue
        const rank = breakRank(rest, at)
        if (rank >= best.rank) best = { at, rank }
      }
      if (best.at === -1) break
      lines.push(rest.slice(0, best.at))
      rest = rest.slice(best.at + 1)
    }
    lines.push(rest)
  }
  return lines.join('\n')
}

// Three dots at the end need no fourth one
const sentence = (text: string) => (/\\dots\$$/.test(text) ? text : `${text}.`)

/** The sentence after the formula, which goes on from a comma */
export function explanation({ where, holds }: Formula) {
  return wrap(
    sentence(`where ${where}`) +
      (holds ? ` ${sentence(`This holds ${holds}`)}` : '')
  )
}

export function formulaCode(
  formula: Formula,
  { look, label, explain }: Choice
): string {
  const { tex } = formula
  const comma = explain ? ',' : ''
  if (look === 'inline' && fitsInLine(formula)) {
    const code = `$${tex.replace(/\n/g, ' ')}$`
    return explain ? wrap(`${code}, ${explanation(formula)}`) : code
  }
  const ended = tex.endsWith('\\end{aligned}')
    ? tex.replace(/\n\\end\{aligned\}$/, `${comma}$&`)
    : tex + comma
  const lines = breakLong(ended)
    .split('\n')
    .map(line => `  ${line}`)
  return [
    ...(look === 'numbered'
      ? ['\\begin{equation}', ...(label ? [`  \\label{${label}}`] : [])]
      : ['\\[']),
    ...lines,
    look === 'numbered' ? '\\end{equation}' : '\\]',
    ...(explain ? [explanation(formula)] : []),
  ].join('\n')
}

// What text with a formula may be inside of
const HOLDS_TEXT =
  /^(?:itemize|enumerate|description|(?:wrap|sub|sideways|long)?(?:figure|table)\*?|tabular[*xy]?|tabulary|tblr|array)$/

/**
 * The changes that insert `code` in the line at the cursor, with a space on
 * each side where words would touch it. Where no text can stand, such as in
 * the preamble or a comment, it goes on a line of its own after that.
 */
export function inlineInsertion(
  doc: string,
  cursor: number,
  code: string,
  preamble: TextChange[] = []
): { changes: TextChange[]; cursor: number } {
  const bodyStart = documentBodyStart(doc)
  const from = bodyStart === -1 ? 0 : doc.indexOf('}', bodyStart) + 1
  const end = bodyStart === -1 ? -1 : documentEnd(doc, bodyStart)
  const lineStart = doc.lastIndexOf('\n', cursor - 1) + 1
  const inText =
    (bodyStart === -1 || cursor >= from) &&
    (end === -1 || cursor <= end) &&
    !inLineComment(doc, lineStart, cursor) &&
    outsideBlocks(
      end === -1 ? doc : doc.slice(0, end),
      from,
      cursor,
      HOLDS_TEXT
    ) === cursor
  const before = doc.slice(lineStart, cursor)
  const afterEnd = /\\begin\s*\{document\}\s*$/.test(before)
  const beforeEnd = cursor === end
  if (!inText || afterEnd || beforeEnd) {
    return blockInsertion(doc, cursor, code, preamble, true)
  }
  const insert =
    (/[^\s([{~"'`]$/.test(before) ? ' ' : '') +
    code +
    (/^[\p{L}\p{N}(\\$]/u.test(doc.slice(cursor, cursor + 1)) ? ' ' : '')
  const shift = preamble.reduce(
    (total, change) =>
      change.to <= cursor
        ? total + change.insert.length - (change.to - change.from)
        : total,
    0
  )
  return {
    changes: [...preamble, { from: cursor, to: cursor, insert }],
    cursor: cursor + shift + insert.length,
  }
}
