// Where the slides of a file are, and what the document is like
import {
  argumentAt,
  groupEnd,
  maskLatex,
  skipSpace,
} from '../../../submit-check/frontend/js/document-text'
import { ratioOf } from '../../../slides-handout/frontend/js/read-slides'
import { documentBodyStart } from '../../../page-setup/frontend/js/preamble'
import {
  documentEnd,
  outsideBlocks,
} from '../../../iitmandi-logo/frontend/js/logo-insertion'

export { preambleFor } from '../../../text-converter/frontend/js/insertion'

const CLASS =
  /\\documentclass\s*(?:\[((?:[^\][{}]|\{[^{}]*\})*)\])?\s*\{\s*(?:beamer|ctexbeamer)\s*\}/

export type Frame = {
  /** From \begin{frame} to after \end{frame} */
  from: number
  to: number
  options: string
  title: string
  /** Where the text on the slide starts and ends */
  bodyFrom: number
  bodyTo: number
}

/** The slides in a text without comments and verbatim parts */
export function framesIn(text: string): Frame[] {
  const frames: Frame[] = []
  const start = /\\(?:begin\s*\{frame\}|frame(?![a-zA-Z]))/g
  for (let match; (match = start.exec(text)); ) {
    let at = skipSpace(text, start.lastIndex)
    let options = ''
    while (text[at] === '<' || text[at] === '[') {
      const end =
        text[at] === '<'
          ? text.indexOf('>', at) + 1
          : groupEnd(text, at, '[', ']')
      if (end <= 0) break
      if (text[at] === '[' && text[at + 1] !== '<') {
        options = text.slice(at + 1, end - 1)
      }
      at = skipSpace(text, end)
    }
    let title = ''
    let bodyFrom = at
    let bodyTo: number
    let to: number
    if (match[0] === '\\frame') {
      const body = argumentAt(text, at)
      if (!body) continue
      bodyFrom = body.start + 1
      bodyTo = body.end - 1
      to = body.end
    } else {
      const argument = text[at] === '{' ? argumentAt(text, at) : null
      if (argument) {
        title = argument.text
        bodyFrom = argument.end
      }
      const end = text.indexOf('\\end{frame}', bodyFrom)
      bodyTo = end === -1 ? text.length : end
      to = end === -1 ? text.length : end + '\\end{frame}'.length
    }
    const body = text.slice(bodyFrom, bodyTo)
    const own = /\\frametitle\s*(?:<[^>]*>)?\s*(?=[[{])/.exec(body)
    if (!title && own) {
      title = argumentAt(body, own.index + own[0].length)?.text ?? ''
    }
    frames.push({ from: match.index, to, options, title, bodyFrom, bodyTo })
    start.lastIndex = Math.max(start.lastIndex, to)
  }
  return frames
}

export type PreviewTheme = 'plain' | 'bar' | 'dark'

export type Deck = {
  /** Width divided by height */
  ratio: number
  theme: PreviewTheme
  /** The theme, as it is named in the file; '' without one */
  themeName: string
  hasSectionSlides: boolean
}

/** What beamer makes without a theme */
export const USUAL_DECK: Deck = {
  ratio: 4 / 3,
  theme: 'plain',
  themeName: '',
  hasSectionSlides: false,
}

// Themes with the title in a coloured bar
const BARS =
  /^(?:Madrid|CambridgeUS|AnnArbor|Antibes|Berlin|Copenhagen|Darmstadt|Dresden|Frankfurt|Ilmenau|JuanLesPins|Luebeck|Malmoe|Montpellier|Singapore|Warsaw|Berkeley|PaloAlto|Goettingen|Hannover|Marburg|Szeged)$/
const NO_BAR = /^(?:Montpellier|Singapore|Goettingen|Hannover|Marburg|Szeged)$/

/** What the main file says about the look of the slides, or null for a text */
export function readDeck(main: string): Deck | null {
  const { text } = maskLatex(main)
  const found = CLASS.exec(text)
  if (!found) return null
  const theme =
    /\\usetheme\s*(?:\[[^\]]*\])?\s*\{\s*([^{}]*?)\s*\}/.exec(text)?.[1] ?? ''
  const isDark = /^(?:metropolis|moloch|m)$/.test(theme)
  return {
    ratio: ratioOf(found[1] ?? ''),
    theme: isDark
      ? 'dark'
      : BARS.test(theme) && !NO_BAR.test(theme)
        ? 'bar'
        : 'plain',
    themeName: theme,
    hasSectionSlides: isDark || /\\AtBeginSection(?![a-zA-Z])/.test(text),
  }
}

/** The end of the outermost { } around a place, or the place */
function outsideBraces(text: string, from: number, at: number) {
  const sign = /\\[^]|[{}]/g
  sign.lastIndex = from
  let depth = 0
  for (let match; (match = sign.exec(text)); ) {
    if (match.index >= at && depth === 0) return at
    if (match[0] === '{') depth++
    else if (match[0] === '}' && depth > 0 && --depth === 0) {
      if (match.index >= at) return match.index + 1
    }
  }
  return at
}

/** Where a new slide goes, and the place of the slide before it, if any */
export function placeForSlide(doc: string, cursor: number) {
  const { text } = maskLatex(doc)
  const begin = documentBodyStart(doc)
  const bodyStart = begin === -1 ? 0 : doc.indexOf('}', begin) + 1
  const found = begin === -1 ? -1 : documentEnd(doc, begin)
  const end = found === -1 ? doc.length : found
  const frames = framesIn(text).filter(
    ({ from, to }) => from >= bodyStart && to <= end
  )
  // from the preamble or behind the end: after the last slide
  const last = frames.at(-1)
  let at =
    cursor < bodyStart || cursor > end ? (last ? last.to : bodyStart) : cursor
  const current = frames.find(({ from, to }) => from < at && at < to)
  if (current) at = current.to
  // out of { } and environments around the slide
  at = outsideBraces(text, bodyStart, at)
  at = outsideBlocks(doc.slice(0, end), bodyStart, at)
  const newline = doc.indexOf('\n', at)
  const lineEnd = Math.min(newline === -1 ? doc.length : newline, end)
  const lineStart = doc.lastIndexOf('\n', at - 1) + 1
  if (doc.slice(lineStart, lineEnd).trim() !== '') {
    // at the start of a line it goes above the line, else below
    at =
      doc.slice(lineStart, at).trim() === '' && at !== bodyStart && !current
        ? lineStart
        : lineEnd
  }
  const index = frames.findLastIndex(({ to }) => to <= at)
  return {
    at,
    after: index === -1 ? null : { ...frames[index], number: index + 1 },
  }
}

/** The change that puts a slide there, with an empty line on both sides */
export function slideInsertion(doc: string, cursor: number, code: string) {
  const { at } = placeForSlide(doc, cursor)
  const before = doc.slice(0, at)
  const after = doc.slice(at)
  const start =
    before.trim() === '' || /\n[^\S\n]*\n[^\S\n]*$/.test(before)
      ? ''
      : /\n[^\S\n]*$/.test(before)
        ? '\n'
        : '\n\n'
  const end = /^[^\S\n]*\n[^\S\n]*(?:\n|$)/.test(after)
    ? ''
    : /^[^\S\n]*\n/.test(after) || after === ''
      ? '\n'
      : '\n\n'
  return {
    at,
    insert: start + code + end,
    /** The start of the slide in the inserted text */
    offset: start.length,
  }
}
