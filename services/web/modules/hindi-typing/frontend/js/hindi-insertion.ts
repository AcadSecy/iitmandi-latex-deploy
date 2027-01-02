import {
  documentBodyStart,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'
import { escapeLatex } from '@/features/source-editor/utils/escape-latex'
import {
  blockInsertion,
  inLineComment,
} from '../../../insert-plot/frontend/js/block-insertion'
import {
  documentEnd,
  firstBodyPlace,
  LITERAL,
} from '../../../iitmandi-logo/frontend/js/logo-insertion'
import type { HindiSetup } from './hindi-setup'

const HINDI = /[\u0900-\u097f]/
/** What a Devanagari font prints besides Hindi: digits and punctuation */
const WITH_HINDI =
  /^[\u0900-\u097f\u200b-\u200d\s0-9!"#%'()*+,\-./:;=?[\]_\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u20b9]*$/

type Run = { hindi: boolean; text: string }

/** Takes Hindi and other letters apart; spaces and signs go with the Hindi */
export function splitScripts(text: string): Run[] {
  const runs: Run[] = []
  for (const piece of text.match(/\s+|[^\s]+/g) ?? []) {
    // "IIT-मंडी" has both
    for (const part of piece.match(
      /[A-Za-z\u00c0-\u024f][^\u0900-\u097f\s]*|[^A-Za-z\u00c0-\u024f]+/g
    ) ?? [piece]) {
      const hindi = HINDI.test(part) && WITH_HINDI.test(part)
      const space = /^\s+$/.test(part)
      const last = runs.at(-1)
      if (last && (space || last.hindi === hindi)) last.text += part
      else if (!space) runs.push({ hindi, text: part })
    }
  }
  // signs and numbers between two pieces of Hindi belong to it
  const joined: Run[] = []
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i]
    const last = joined.at(-1)
    const next = runs[i + 1]
    if (!run.hindi && last?.hindi && next?.hindi && WITH_HINDI.test(run.text)) {
      last.text += run.text + next.text
      i++
    } else if (last && last.hindi === run.hindi) {
      last.text += run.text
    } else {
      joined.push({ ...run })
    }
  }
  return joined
}

/** One paragraph in LaTeX. `inside` is text that is already set in Hindi. */
export function hindiLatex(
  text: string,
  setup: HindiSetup,
  inside = false
): string {
  const { wrap } = setup
  return splitScripts(text.trim().replace(/"([^"]*)"/g, '“$1”'))
    .map(run => {
      const words = run.text.trimEnd()
      const space = run.text.slice(words.length) ? ' ' : ''
      const latex = escapeLatex(words)
      if (!wrap || (inside && run.hindi)) return latex + space
      if (inside) return `${wrap.close}${latex}${space}${wrap.open}`
      return run.hindi
        ? `${wrap.open}${latex}${wrap.close}${space}`
        : latex + space
    })
    .join('')
    .trim()
}

/** Breaks a long paragraph at its spaces, so that the lines stay short */
function shortLines(text: string, width = 90) {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    if (line && line.length + word.length >= width) {
      lines.push(line)
      line = word
    } else {
      line += (line ? ' ' : '') + word
    }
  }
  return [...lines, line].join('\n')
}

/** The open brace of a command that takes a name, and no text */
const NAMES =
  /\\(?:begin|end|label|[a-zA-Z]*ref|[a-zA-Z]*cite[a-zA-Z]*|input|include|includegraphics|usepackage|bibliography|url)\*?\s*(?:\[(?:[^[\]{}]|\{[^{}]*\})*\]\s*)*\{[^{}]*$/

/** Where text can go in the body: not in code, a comment or a command's name */
export function textPlace(doc: string, cursor: number) {
  let at = cursor
  const bodyStart = documentBodyStart(doc)
  const lineOf = (position: number) => {
    const start = doc.lastIndexOf('\n', position - 1) + 1
    const end = doc.indexOf('\n', position)
    return { start, end: end === -1 ? doc.length : end }
  }
  let endDoc = -1
  if (bodyStart !== -1) {
    const bodyEnd = doc.indexOf('}', bodyStart) + 1
    const line = lineOf(at)
    const isArgument =
      at < bodyStart &&
      /\\(?:title|author|date|institute|subtitle)\s*(?:\[[^\]]*\]\s*)?\{[^{}]*$/.test(
        doc.slice(line.start, at)
      )
    if (at < bodyEnd && !isArgument) {
      return { at: firstBodyPlace(doc, bodyEnd), ownLine: true }
    }
    endDoc = documentEnd(doc, bodyEnd)
    if (endDoc !== -1 && at > endDoc) {
      return { at: endDoc, ownLine: true }
    }
  }
  // Skip comments, literal environments and \verb/\lstinline so text never
  // lands inside them or gets moved by a commented-out \begin{verbatim}
  const scan =
    /%|\\(?:begin\s*\{([^{}\n]+)\}|(?:verb\*?|lstinline(?:\[[^\]\n]*\])?(?![[{]))(?=[^a-zA-Z\s]))|\\[^]/g
  for (let match; (match = scan.exec(doc)) && match.index < at; ) {
    if (match[0] === '%') {
      const end = doc.indexOf('\n', match.index)
      if (end === -1 || at <= end) {
        return { at: end === -1 ? doc.length : end, ownLine: true }
      }
      scan.lastIndex = end + 1
    } else if (match[1] !== undefined) {
      const name = match[1]
      if (
        !LITERAL.test(name) &&
        name !== 'tikzpicture' &&
        name !== 'circuitikz'
      ) {
        continue
      }
      const closing = `\\end{${name}}`
      const end = doc.indexOf(closing, match.index)
      if (end === -1) return { at: match.index, ownLine: true }
      if (end + closing.length > at) {
        const after = lineOf(end + closing.length).end
        return {
          at: endDoc === -1 ? after : Math.min(after, endDoc),
          ownLine: true,
        }
      }
      scan.lastIndex = end + closing.length
    } else if (match[0].length > 2) {
      const delim = doc[scan.lastIndex]
      if (delim === undefined) return { at: match.index, ownLine: false }
      const end = doc.indexOf(delim, scan.lastIndex + 1)
      const newline = doc.indexOf('\n', scan.lastIndex)
      if (end === -1 || (newline !== -1 && end >= newline)) {
        const stop = newline === -1 ? doc.length : newline
        if (at <= stop) return { at: stop, ownLine: false }
        scan.lastIndex = stop + 1
      } else {
        if (at <= end) return { at: end + 1, ownLine: false }
        scan.lastIndex = end + 1
      }
    }
  }
  const line = lineOf(at)
  if (inLineComment(doc, line.start, at)) {
    return {
      at: endDoc === -1 ? line.end : Math.min(line.end, endDoc),
      ownLine: true,
    }
  }
  if (/(?<!\\)(?:\\\\)*\\[A-Za-z]*$/.test(doc.slice(line.start, at))) {
    at += /^[A-Za-z]*/.exec(doc.slice(at))![0].length
  }
  // not in the braces of \begin{...} or \label{...}
  if (NAMES.test(doc.slice(line.start, at))) {
    const closing = doc.slice(at, line.end).indexOf('}')
    if (closing !== -1) at += closing + 1
  }
  return { at, ownLine: false }
}

/** The commands whose braces are open at a place, the innermost last */
export function openCommands(doc: string, at: number) {
  const start = Math.max(0, doc.lastIndexOf('\n\n', at - 1), at - 5000)
  const text = doc.slice(start, at)
  const open: string[] = []
  const pattern =
    /\\[^a-zA-Z]|%.*|(\\[a-zA-Z]+\*?)\s*(?:\[[^\]]*\]\s*)?\{|[{}]/g
  for (const match of text.matchAll(pattern)) {
    if (match[1]) open.push(match[1])
    else if (match[0] === '{') {
      // a second argument, or {\hindi ...}
      const switched = /^\s*(\\[a-zA-Z]+)/.exec(
        text.slice(match.index + 1)
      )?.[1]
      open.push(switched ? `{${switched}` : '{')
    } else if (match[0] === '}') open.pop()
  }
  return open
}

export type Insertion = { changes: TextChange[]; cursor: number }

/**
 * The changes that write the text at the cursor, or over `from`..`to`, after
 * the changes of the preamble.
 */
export function hindiInsertion(
  doc: string,
  from: number,
  to: number,
  text: string,
  setup: HindiSetup,
  preamble: TextChange[] = []
): Insertion {
  const place = textPlace(doc, to)
  const replaces =
    from !== to &&
    !place.ownLine &&
    place.at === to &&
    textPlace(doc, from).at === from
  const at = replaces ? from : place.at
  const end = replaces ? to : at
  const commands = place.ownLine ? [] : openCommands(doc, at)
  const opener = setup.wrap?.open.trim().replace(/^\{?(\\[a-zA-Z]+).*$/, '$1')
  const inside =
    opener !== undefined &&
    commands.some(command => command.replace('{', '') === opener)
  const paragraphs = text
    .split(/\n+/)
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => hindiLatex(part, setup, inside))
  // a heading or another argument cannot hold a second paragraph
  const inArgument = commands.length > 0
  let latex = inArgument
    ? paragraphs.join(' ')
    : paragraphs.map(part => shortLines(part)).join('\n\n')

  const before = place.ownLine ? '' : doc.slice(0, at)
  const after = doc.slice(end)
  const isLetter = /[\p{L}\p{M}\p{N}]/u
  if (/\\[A-Za-z]+$/.test(before)) {
    latex = ` ${latex}`
  } else if (isLetter.test(before.slice(-1))) {
    latex = ` ${latex}`
  }
  if (!place.ownLine && isLetter.test(after[0] ?? '')) latex += ' '
  if (paragraphs.length > 1 && !inArgument) {
    const lineBefore = before.slice(before.lastIndexOf('\n') + 1)
    if (lineBefore.trim()) latex = `\n\n${latex.trimStart()}`
    if (after.split('\n')[0].trim()) latex = `${latex.trimEnd()}\n\n`
  }
  if (place.ownLine) {
    if (at > 0 && doc[at - 1] !== '\n') latex = `\n${latex}`
    if (doc[at] !== '\n' && at < doc.length) latex += '\n'
  }
  const shift = preamble.reduce(
    (total, change) =>
      change.to <= at
        ? total + change.insert.length - (change.to - change.from)
        : total,
    0
  )
  return {
    changes: [...preamble, { from: at, to: end, insert: latex }],
    cursor: at + shift + latex.trimEnd().length,
  }
}
