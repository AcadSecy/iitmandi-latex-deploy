// Finds the sets of slides of a project, and what is on them
import { plainText } from '../../../project-map/frontend/js/latex-scan'
import {
  argumentAt,
  groupEnd,
  maskLatex,
  readText,
  skipSpace,
} from '../../../submit-check/frontend/js/document-text'
import type { Yield } from '../../../project-map/frontend/js/read-document'

type Files = Map<string, string>

export type Deck = {
  path: string
  /** the width of a slide for a height of 1 */
  ratio: number
  /** the titles of the slides of the handout, '' for one without */
  slides: string[]
  /** the engine that a "% !TEX program" line of the slides asks for */
  program: string | null
}

const CLASS =
  /\\documentclass\s*(?:\[((?:[^\][{}]|\{[^{}]*\})*)\])?\s*\{\s*(?:beamer|ctexbeamer)\s*\}/

/** 16:9 for "aspectratio=169"; beamer's own shape is 4:3 */
export function ratioOf(options: string) {
  const digits = /(?:^|,)\s*aspectratio\s*=\s*(\d{2,4})\b/.exec(options)?.[1]
  if (!digits) return 4 / 3
  if (digits === '141') return 1.41
  const split = digits.length === 2 ? 1 : 2
  const ratio = Number(digits.slice(0, split)) / Number(digits.slice(split))
  return ratio > 0.5 && ratio < 4 ? ratio : 4 / 3
}

/** The files that start a set of slides */
export function deckPaths(files: Files) {
  return [...files]
    .filter(
      ([path, text]) =>
        /\.(?:tex|ltx)$/i.test(path) &&
        text.includes('beamer') &&
        CLASS.test(maskLatex(text).text)
    )
    .map(([path]) => path)
    .sort((a, b) => a.localeCompare(b))
}

const isLeftOut = (spec: string) =>
  /handout\s*:\s*0/.test(spec) ||
  // <beamer:1->, <presentation:0>: a slide for the screen alone
  /^<\s*(?:beamer|second|trans|article)\s*(?::[^|>]*)?>$/.test(spec) ||
  /^<\s*0\s*>$/.test(spec)

/** The titles of the slides in the text of a document */
export function slideTitles(text: string) {
  const slides: string[] = []
  const frame =
    /\\(?:begin\s*\{frame\}|frame(?![a-zA-Z])|maketitle(?![a-zA-Z]))/g
  for (let match; (match = frame.exec(text)); ) {
    if (match[0] === '\\maketitle') {
      slides.push('')
      continue
    }
    let at = skipSpace(text, frame.lastIndex)
    let spec = ''
    while (text[at] === '<' || text[at] === '[') {
      const end =
        text[at] === '<'
          ? text.indexOf('>', at) + 1
          : groupEnd(text, at, '[', ']')
      if (end <= 0) break
      if (text[at] === '<') spec = text.slice(at, end)
      at = skipSpace(text, end)
    }
    let title = ''
    let from = at
    let to: number
    if (match[0] === '\\frame') {
      const body = argumentAt(text, at)
      if (!body) continue
      to = body.end
    } else {
      const argument = text[at] === '{' ? argumentAt(text, at) : null
      if (argument) {
        title = argument.text
        from = argument.end
      }
      const end = text.indexOf('\\end{frame}', from)
      to = end < 0 ? text.length : end
    }
    frame.lastIndex = Math.max(frame.lastIndex, to)
    if (isLeftOut(spec)) continue
    const body = text.slice(from, to)
    const own = /\\frametitle\s*(?:<[^>]*>)?\s*(?=[[{])/.exec(body)
    if (!title && own) {
      title = argumentAt(body, own.index + own[0].length)?.text ?? ''
    }
    slides.push(plainText(title, 80))
  }
  return slides
}

/** The slides that start in the file at `path`, or null */
export async function readDeck(
  files: Files,
  path: string,
  pause?: Yield,
  signal?: AbortSignal
): Promise<Deck | null> {
  const source = files.get(path)
  const found = source && CLASS.exec(maskLatex(source).text)
  if (!found) return null
  const document = await readText(files, path, pause, signal)
  const text = document?.plain.slice(document.bodyStart) ?? ''
  return {
    path,
    ratio: ratioOf(found[1] ?? ''),
    slides: slideTitles(text),
    program:
      /^\s*%\s*!\s*TEX\s+(?:TS-)?program\s*=\s*([a-z]+)/im.exec(source)?.[1] ??
      null,
  }
}
