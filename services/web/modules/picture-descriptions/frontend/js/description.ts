// The description of one picture: alt={...} among the options of
// \includegraphics or of a tikzpicture, or "artifact" for a picture that is
// only decoration. Both keys do nothing in a PDF without tags.
import {
  escapeAltText,
  extractAltOption,
  normalizeAltText,
  unescapeAltText,
} from '@/features/source-editor/utils/figure-modal-alt-text'
import {
  groupEnd,
  maskLatex,
  skipSpace,
} from '../../../submit-check/frontend/js/document-text'

export type Description = { alt: string } | 'decoration' | null

const LINE = 100
const WRAPPED = 86

/** \includegraphics or \begin{tikzpicture}, up to its options */
const HEAD =
  /^\\(?:includegraphics(?![a-zA-Z])\s*\*?|begin\s*\{[a-zA-Z]+\*?\})(?:\s*<[^<>]*>)?/

/** Where the options are, without their brackets; null when there are none */
function optionsOf(masked: string) {
  const head = HEAD.exec(masked)
  if (!head) return null
  const after = head[0].length
  const open = skipSpace(masked, after)
  if (masked[open] !== '[') return { after, from: after, to: after, has: false }
  const end = groupEnd(masked, open, '[', ']')
  return end < 0 ? null : { after, from: open + 1, to: end - 1, has: true }
}

/** The end of the command with its options and, for a file, its name */
export function commandEnd(masked: string, at: number) {
  const text = masked.slice(at, at + 20000)
  const options = optionsOf(text)
  if (!options) return -1
  const end = options.has ? options.to + 1 : options.after
  if (!text.startsWith('\\includegraphics')) return at + end
  const open = skipSpace(text, end)
  if (text[open] !== '{') return -1
  const close = groupEnd(text, open)
  return close < 0 ? -1 : at + close
}

type Entry = { from: number; to: number; key: string }

function entriesOf(masked: string, from: number, to: number) {
  const entries: Entry[] = []
  const add = (start: number, end: number) => {
    while (start < end && /\s/.test(masked[start])) start++
    while (end > start && /\s/.test(masked[end - 1])) end--
    if (end === start) return
    const key = masked.slice(start, end).split('=')[0].trim()
    entries.push({ from: start, to: end, key })
  }
  let depth = 0
  let start = from
  for (let i = from; i < to; i++) {
    const char = masked[i]
    if (char === '\\') i++
    else if (char === '{') depth++
    else if (char === '}') depth--
    else if (char === ',' && depth === 0) {
      add(start, i)
      start = i + 1
    }
  }
  add(start, to)
  return entries
}

export function readDescription(source: string): Description {
  const masked = maskLatex(source).text
  const options = optionsOf(masked)
  if (!options?.has) return null
  const entries = entriesOf(masked, options.from, options.to)
  if (
    entries.some(({ from, to }) =>
      /^(?:artifact(?:\s*=\s*true)?|tag\s*=\s*artifact)$/.test(
        masked.slice(from, to)
      )
    )
  ) {
    return 'decoration'
  }
  const alt = entries.findLast(({ key }) => key === 'alt')
  if (!alt) return null
  const { altText } = extractAltOption(source.slice(alt.from, alt.to))
  const text = plainDescription(altText ?? '')
  return text ? { alt: text } : null
}

const plainDescription = (text: string) =>
  normalizeAltText(
    unescapeAltText(text)
      .replace(/\\string\s*([~^])/g, '$1')
      .replace(/\\([&_{}])/g, '$1')
      .replace(/\\,/g, ' ')
  )

/** The words as LaTeX reads them; they must not hold a backslash */
export function descriptionLatex(text: string) {
  let isOpen = false
  const words = normalizeAltText(text)
    .replace(/"/g, () => {
      isOpen = !isOpen
      return isOpen ? '“' : '”'
    })
    .replace(/[{}]/g, '\\$&')
  return escapeAltText(words)
    .replace(/&/g, '\\&')
    .replace(/~/g, '\\string~')
    .replace(/\^(?=\^)|(?<=\^)\^/g, '\\string^')
}

function wrap(text: string, indent: string) {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    if (line && indent.length + line.length + word.length + 1 > WRAPPED) {
      lines.push(line)
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  return [...lines, line].join(`\n${indent}`)
}

/**
 * The command with another description. Everything else in it stays as it is,
 * comments too. Null when it cannot be read.
 */
export function withDescription(
  source: string,
  wanted: Description,
  indent = ''
): string | null {
  const masked = maskLatex(source).text
  const options = optionsOf(masked)
  if (!options) return null
  const entries = entriesOf(masked, options.from, options.to)
  const own = entries.filter(({ key }) => /^(?:alt|artifact)$/.test(key))
  const latex =
    wanted === null
      ? ''
      : wanted === 'decoration'
        ? 'artifact'
        : `alt={${descriptionLatex(wanted.alt)}}`
  const inner = `${indent}  `
  const isLong =
    indent.length + Math.max(0, source.split('\n')[0].length) + latex.length >
    LINE
  const entry = isLong ? wrap(latex, `${inner}  `) : latex

  if (!options.has) {
    if (!latex) return source
    const code = isLong ? `[\n${inner}${entry}\n${indent}]` : `[${entry}]`
    return source.slice(0, options.after) + code + source.slice(options.after)
  }

  const keeps = own.at(-1)
  let result = source
  // from the back, so that the places before stay right
  for (const old of [...own].reverse()) {
    if (old === keeps && latex) {
      const startsLine = /^\s*$/.test(
        source.slice(source.lastIndexOf('\n', old.from - 1) + 1, old.from)
      )
      const code = isLong && !startsLine ? `\n${inner}${entry}` : entry
      const from = code.startsWith('\n')
        ? source.slice(0, old.from).trimEnd().length
        : old.from
      result = result.slice(0, from) + code + result.slice(old.to)
      continue
    }
    // without it, and without one of the commas beside it
    const index = entries.indexOf(old)
    const before = entries[index - 1]
    const after = entries[index + 1]
    if (
      before &&
      source.slice(before.to, old.from) !== masked.slice(before.to, old.from)
    ) {
      // Keep comments between the previous option and this one.
      const comma = masked.lastIndexOf(',', old.from - 1)
      const lineStart = source.lastIndexOf('\n', old.from - 1) + 1
      const removeFrom = /^\s*$/.test(source.slice(lineStart, old.from))
        ? lineStart
        : old.from
      const removeTo =
        removeFrom === lineStart && source[old.to] === '\n'
          ? old.to + 1
          : old.to
      result = result.slice(0, removeFrom) + result.slice(removeTo)
      if (comma >= before.to) {
        result = result.slice(0, comma) + result.slice(comma + 1)
      }
      continue
    }
    if (
      !before &&
      after &&
      source.slice(old.to, after.from) !== masked.slice(old.to, after.from)
    ) {
      // Keep comments between this option and the next one.
      const comma = masked.indexOf(',', old.to)
      const removeTo = comma >= 0 && comma < after.from ? comma + 1 : old.to
      result = result.slice(0, old.from) + result.slice(removeTo)
      continue
    }
    const [from, to] = before
      ? [before.to, old.to]
      : after
        ? [old.from, after.from]
        : [old.from, old.to]
    result = result.slice(0, from) + result.slice(to)
  }
  if (own.length === 0 && latex) {
    const last = entries.at(-1)
    const at = last?.to ?? options.from
    const comma = last ? (isLong ? `,\n${inner}` : ', ') : ''
    result = source.slice(0, at) + comma + entry + source.slice(at)
  }
  // \includegraphics[]{...} after the only option went
  return result.replace(new RegExp(`(${HEAD.source.slice(1)})\\[\\s*\\]`), '$1')
}

// ------------------------------------------------- what makes a good one

export type Advice =
  | 'backslash'
  | 'caption'
  | 'file'
  | 'image-of'
  | 'short'
  | 'long'
  | 'formula'

const words = (text: string) =>
  text.toLowerCase().match(/[\p{L}\p{M}\d]+/gu) ?? []

/** What could be better; "backslash" is the only one that cannot be saved */
export function adviceFor(
  text: string,
  { caption, name }: { caption: string; name: string }
): Advice[] {
  const line = normalizeAltText(text)
  if (!line) return []
  const advice: Advice[] = []
  if (line.includes('\\')) advice.push('backslash')
  const own = words(line)
  const inCaption = new Set(words(caption))
  if (
    inCaption.size > 0 &&
    own.every(word => inCaption.has(word)) &&
    new Set(own).size >= inCaption.size * 0.7
  ) {
    advice.push('caption')
  }
  const file = name
    .split('/')
    .at(-1)!
    .replace(/\.[a-z]+$/i, '')
    .toLowerCase()
  if (
    /\.(?:png|jpe?g|pdf|eps|svg|gif)\b/i.test(line) ||
    (file && line.toLowerCase() === file) ||
    /^(?:img|dsc|screenshot|image|figure|fig|picture|untitled)[\s_-]*\d*$/i.test(
      line
    )
  ) {
    advice.push('file')
  } else if (
    /^(?:an?|the|this)?\s*(?:image|picture|photo|photograph|figure|pic)\s+(?:of|showing|that shows|shows|with)\b|^(?:चित्र|तस्वीर)\b/i.test(
      line
    )
  ) {
    advice.push('image-of')
  }
  if (!advice.length && own.length < 4) advice.push('short')
  if (line.length > 300) advice.push('long')
  if (/\$/.test(line)) advice.push('formula')
  return advice
}
