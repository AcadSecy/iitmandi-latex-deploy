// Labels as people type them: plain text with $math$ in it, over one or more
// lines. Written to LaTeX and read back here, and split into lines the way
// TeX will, so that the drawing in the dialog looks like the printed one.
import { escapeLatex } from '@/features/source-editor/utils/escape-latex'
import { isInvalidMath } from '../../../commutative-diagram/frontend/js/tikzcd-code'
import { hasBadScript } from '../../../circuit-maker/frontend/js/bad-script'

export type Piece = { math: boolean; text: string }
type Word = Piece[]

const isBadMath = (math: string) => {
  const begins = math.match(/\\begin\s*\{/g)?.length ?? 0
  const ends = math.match(/\\end\s*\{/g)?.length ?? 0
  return (
    math.trim() === '' ||
    hasBadScript(math) ||
    // rows and columns only make sense in a matrix
    (begins === 0 && (isInvalidMath(math) || /(^|[^\\])&/.test(math))) ||
    begins !== ends ||
    isInvalidMath(math.replace(/\\\\/g, ' '))
  )
}

/**
 * One line of a label in pieces of text and math, or null when it can't be
 * read. A single dollar sign, and \$, are dollar signs.
 */
function linePieces(line: string): Piece[] | null {
  const parts = line.split(/(\\\$)/)
  const dollars = parts
    .filter(part => part !== '\\$')
    .join('')
    .split('$')
  if (dollars.length <= 2) {
    const text = line.replace(/\\\$/g, '$')
    return text ? [{ math: false, text }] : []
  }
  if (dollars.length % 2 === 0) return null

  const pieces: Piece[] = []
  let math = false
  let text = ''
  const flush = () => {
    if (text) pieces.push({ math, text })
    text = ''
  }
  for (const part of parts) {
    if (part === '\\$') {
      text += math ? part : '$'
      continue
    }
    part.split('$').forEach((run, index) => {
      if (index > 0) {
        if (math && !text.trim()) text = ' '
        flush()
        math = !math
      }
      text += run
    })
  }
  flush()
  return pieces.some(piece => piece.math && isBadMath(piece.text))
    ? null
    : pieces
}

/** The lines of a label, without empty ones; null when the math is broken */
export function labelLines(label: string): Piece[][] | null {
  const lines = label
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(line => line !== '')
    .map(linePieces)
  return lines.includes(null) ? null : (lines as Piece[][])
}

export const isInvalidLabel = (label: string) => labelLines(label) === null

const escapeMath = (math: string) =>
  math.replace(/\\[^]|[%#]/g, found =>
    found.length > 1 ? found : `\\${found}`
  )

/** A label as LaTeX. Lines are separated by \\ */
export function labelCode(label: string): string {
  return (labelLines(label) ?? [])
    .map((pieces, index) => {
      const line = pieces
        .map(({ math, text }) =>
          math ? `$${escapeMath(text)}$` : escapeLatex(text)
        )
        .join('')
      // \\[ and \\* would be read as options of the line break
      return index > 0 && /^[[*]/.test(line) ? `{}${line}` : line
    })
    .join('\\\\')
}

const COMMANDS: Record<string, string> = {
  '\\textbackslash{}': '\\',
  '\\textasciitilde{}': '~',
  '\\textasciicircum{}': '^',
  '\\textless{}': '<',
  '\\textgreater{}': '>',
  '\\textbar{}': '|',
  '\\$': '\\$',
  '{}': '',
}

const CODE_TOKEN =
  /\\text(?:backslash|asciitilde|asciicircum|less|greater|bar)\{\}|\$(?:\\[^]|[^$\\])*\$|\\[&%$#_{}]|\{\}|\\\\|[^\\{}$%&#_^~]+|[^]/g

/** The label that labelCode wrote, or null when it is not from there */
export function readLabelCode(code: string): string | null {
  let label = ''
  for (const [token] of code.trim().matchAll(CODE_TOKEN)) {
    if (token in COMMANDS) label += COMMANDS[token]
    else if (token === '\\\\') label += '\n'
    else if (/^\\[&%#_{}]$/.test(token)) label += token[1]
    else if (token.length > 1 && token.startsWith('$')) label += token
    else if (/^[\\{}$%&#_^~]/.test(token)) return null
    else label += token.replace(/\s+/g, ' ')
  }
  return isInvalidLabel(label) ? null : label
}

// The widths of the letters of LaTeX's own font, in thousandths of its size
const WIDTHS: Record<string, number> = {}
const setWidths = (width: number, characters: string) => {
  for (const character of characters) WIDTHS[character] = width
}
setWidths(278, "il.,:;!'")
setWidths(306, 'fj')
setWidths(333, ' -')
setWidths(389, 'rst()I[]')
setWidths(444, 'cez?')
setWidths(528, 'kvxy')
setWidths(556, 'bdhnpquS')
setWidths(650, 'EFLZ')
setWidths(700, 'BCDPRT')
setWidths(722, 'w')
setWidths(778, 'AGHKNOQUVXYm')
setWidths(833, '+=<>&%')
setWidths(950, 'MW')

/** Centimetres per thousandth of the letters' size in \small text */
const SMALL = 0.325 / 1000

const mathLetters = (math: string) =>
  math
    .replace(/\\(?:left|right|mathrm|text|mathbf|mathbb|mathcal|frac)\b/g, '')
    .replace(/\\[a-zA-Z]+/g, 'm')
    .replace(/[\\{}\s^_]/g, '')

function pieceWidth({ math, text }: Piece) {
  const letters = math ? mathLetters(text) : text
  let width = 0
  for (const letter of letters) width += WIDTHS[letter] ?? 500
  return width * SMALL
}

export const lineWidth = (pieces: Piece[]) =>
  pieces.reduce((total, piece) => total + pieceWidth(piece), 0)

function words(pieces: Piece[]): Word[] {
  const result: Word[] = [[]]
  for (const piece of pieces) {
    if (piece.math) {
      result[result.length - 1].push(piece)
      continue
    }
    piece.text.split(' ').forEach((text, index) => {
      if (index > 0) result.push([])
      if (text) result[result.length - 1].push({ math: false, text })
    })
  }
  return result.filter(word => word.length > 0)
}

/** The lines of a label in a box that is `width` centimetres wide */
export function wrapLabel(label: string, width: number): Piece[][] {
  // broken math is shown as it was typed
  const lines =
    labelLines(label) ??
    label.split('\n').map(text => [{ math: false, text: text.trim() }])
  const space: Piece = { math: false, text: ' ' }
  return lines.flatMap(pieces => {
    const wrapped: Piece[][] = []
    let line: Piece[] = []
    for (const word of words(pieces)) {
      const longer = line.length > 0 ? [...line, space, ...word] : word
      if (line.length > 0 && lineWidth(longer) > width) {
        wrapped.push(line)
        line = word
      } else {
        line = longer
      }
    }
    if (line.length > 0) wrapped.push(line)
    return wrapped
  })
}
