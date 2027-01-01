import {
  argumentAt,
  groupEnd,
  maskLatex,
} from '../../../submit-check/frontend/js/document-text'
import { plainText } from '../../../project-map/frontend/js/latex-scan'
import {
  readDocument,
  type Yield,
} from '../../../project-map/frontend/js/read-document'
import {
  headingPath,
  readHeadings,
  readWholeDocument,
  type Files,
  type WholeDocument,
} from '../../../todo-list/frontend/js/whole-document'
import { commandEnd, readDescription, type Description } from './description'

export type Picture = {
  /** stays the same when its description changes */
  id: string
  kind: 'file' | 'drawing'
  /** the file as it is written, or the environment */
  name: string
  /** where the file may be in the project, the most likely place first */
  candidates: string[]
  /** "3.2" when it is known */
  number: string
  caption: string
  section: string
  /** words that stand in a drawing */
  words: string[]
  description: Description
  path: string
  line: number
  /** the command with its options, as it stands in the file */
  from: number
  to: number
  source: string
}

export type Pictures = {
  pictures: Picture[]
  files: Files
  rootPath: string
  /** tagged: descriptions get into the PDF. slides: LaTeX cannot do it yet */
  pdf: 'tagged' | 'plain' | 'slides'
}

const ENDINGS = ['.pdf', '.png', '.jpg', '.jpeg', '.eps', '.svg', '']
const PICTURE =
  /\\(?:(includegraphics)(?![a-zA-Z@])|(graphicspath)(?![a-zA-Z@])|begin\s*\{(tikzpicture|circuitikz)\})/g
const FLOAT =
  /\\(begin|end)\s*\{((?:wrap|SC|margin|sideways)?(?:figure|table)\*?|subfigure|subfloatrow)\}/g

const folderOf = (path: string) =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

function join(folder: string, path: string) {
  const parts: string[] = []
  for (const part of `${folder}/${path}`.split('/')) {
    if (part === '..') {
      if (parts.pop() === undefined) return null
    } else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

type Float = { from: number; to: number; isSub: boolean }

function floatsIn(plain: string) {
  const floats: Float[] = []
  const open: { at: number; name: string }[] = []
  for (const match of plain.matchAll(FLOAT)) {
    if (match[1] === 'begin') open.push({ at: match.index, name: match[2] })
    else {
      const index = open.findLastIndex(({ name }) => name === match[2])
      if (index < 0) continue
      const [{ at, name }] = open.splice(index)
      if (name !== 'subfloatrow') {
        floats.push({ from: at, to: match.index, isSub: name === 'subfigure' })
      }
    }
  }
  return floats
}

function captionsIn(plain: string) {
  return Array.from(
    plain.matchAll(/\\caption(of)?(?![a-zA-Z@])\*?/g),
    match => {
      let at = match.index + match[0].length
      if (match[1]) at = argumentAt(plain, at)?.end ?? at
      const argument = argumentAt(plain, at)
      return {
        pos: match.index,
        text: argument ? plainText(argument.text) : '',
      }
    }
  )
}

/** The caption beside \subfloat[...]{ or \subcaptionbox{...}{ around it */
function sideCaption(before: string) {
  const match =
    /\\subfloat\s*(?:\[[^\]]*\]\s*)?\[((?:[^[\]]|\{[^{}]*\})*)\]\s*\{[^{}]*$|\\subcaptionbox\s*\{((?:[^{}]|\{[^{}]*\})*)\}\s*(?:\[[^\]]*\]\s*){0,2}\{[^{}]*$/.exec(
      before
    )
  return match ? plainText(match[1] ?? match[2]) : ''
}

/** What is written in a drawing: its nodes, and the names of its axes */
export function wordsInDrawing(code: string) {
  const words = new Set<string>()
  const add = (text: string) => {
    // a formula alone is no word
    if (/^\s*\$[^$]*\$\s*$/.test(text)) return
    const word = plainText(
      text.replace(/\\includegraphics\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}/g, ''),
      60
    )
    if (/\p{L}/u.test(word)) words.add(word)
  }
  const pattern =
    /\bnode\b(?!\s*\/)|\b(?:title|[xyz]label)\s*=\s*(?=\{)|\\addlegendentry\s*(?=\{)|\bto\s*\[[^[\]]*?\bl_?=\s*(?=\{)/g
  let nextBrace = code.indexOf('{')
  let nextSemi = code.indexOf(';')
  for (let match; (match = pattern.exec(code)); ) {
    let from = match.index + match[0].length
    if (match[0] === 'node') {
      if (nextBrace >= 0 && nextBrace < from) {
        nextBrace = code.indexOf('{', from)
      }
      if (nextBrace < 0) break
      if (nextSemi >= 0 && nextSemi < from) nextSemi = code.indexOf(';', from)
      if (nextSemi >= 0 && nextSemi < nextBrace) {
        pattern.lastIndex = nextSemi + 1
        continue
      }
      from = nextBrace
      pattern.lastIndex = nextBrace + 1
    }
    const end = groupEnd(code, from)
    if (end > 0) add(code.slice(from + 1, end - 1))
    if (words.size >= 12) break
  }
  return [...words]
}

function picturesOf(
  document: WholeDocument,
  numbers: Map<string, string>
): Picture[] {
  const { plain, bodyStart, spotAt, files, rootPath } = document
  const floats = floatsIn(plain)
  const captions = captionsIn(plain)
  const headings = readHeadings(document)
  const masks = new Map<string, string>()
  const counts = new Map<string, number>()
  const seen = new Set<string>()
  const pictures: Picture[] = []
  let folders: string[] = []
  let drawingEnd = 0

  for (const match of plain.matchAll(PICTURE)) {
    const pos = match.index
    if (match[2]) {
      const group = argumentAt(plain, pos + match[0].length)
      folders = Array.from(group?.text.matchAll(/\{([^{}]*)\}/g) ?? [], item =>
        item[1].trim()
      )
      continue
    }
    // a picture in a drawing belongs to the drawing
    if (pos < bodyStart || pos < drawingEnd) continue
    const isFile = Boolean(match[1])
    let code = ''
    if (!isFile) {
      const end = plain.indexOf(`\\end{${match[3]}}`, pos)
      if (end < 0) continue
      code = plain.slice(pos, end)
      drawingEnd = end
    }
    const { path, line, offset } = spotAt(pos)
    if (seen.has(`${path}:${offset}`)) continue
    seen.add(`${path}:${offset}`)
    const text = files.get(path)!
    let mask = masks.get(path)
    if (mask === undefined) {
      mask = maskLatex(text).text
      masks.set(path, mask)
    }
    const to = commandEnd(mask, offset)
    if (to < 0) continue

    const name = isFile
      ? (argumentAt(plain, pos + match[0].length)?.text ?? '')
          .replace(/^\s*"(.*)"\s*$/, '$1')
          .trim()
      : match[3]
    const candidates: string[] = []
    if (isFile && !/[\\#{}$]/.test(name)) {
      for (const folder of [
        folderOf(rootPath),
        ...folders.map(folder => `${folderOf(rootPath)}/${folder}`),
        folderOf(path),
      ]) {
        const joined = join(folder, name)
        if (!joined) continue
        for (const ending of ENDINGS) candidates.push(joined + ending)
      }
    }

    const around = floats
      .filter(({ from, to }) => pos > from && pos < to)
      .sort((a, b) => b.from - a.from)
    const sub = around.find(({ isSub }) => isSub)
    const float = around.findLast(({ isSub }) => !isSub)
    const captionIn = ({ from, to }: Float) => {
      const own = captions.filter(caption => {
        if (caption.pos < from || caption.pos > to) return false
        const inner = floats.some(
          other =>
            other.isSub &&
            other.from > from &&
            caption.pos > other.from &&
            caption.pos < other.to
        )
        return !inner
      })
      return (own.find(({ pos: at }) => at > pos) ?? own.at(-1))?.text ?? ''
    }
    const parts = [
      sub
        ? captionIn(sub)
        : sideCaption(plain.slice(Math.max(0, pos - 400), pos)),
      float ? captionIn(float) : '',
    ].filter(Boolean)
    if (!around.length) {
      // \includegraphics{...} \captionof{figure}{...}
      const next = captions.find(({ pos: at }) => at > pos && at < pos + 400)
      const isOwn =
        next &&
        !/\\(?:includegraphics|begin|section)/.test(
          plain.slice(pos + match[0].length, next.pos)
        )
      if (isOwn && isFile) parts.push(next.text)
    }

    const base = `${path}|${name}`
    const times = (counts.get(base) ?? 0) + 1
    counts.set(base, times)
    const source = text.slice(offset, to)
    const floatSpot = float && spotAt(float.from)
    pictures.push({
      id: `${base}|${times}`,
      kind: isFile ? 'file' : 'drawing',
      name,
      candidates: [...new Set(candidates)],
      number:
        (floatSpot && numbers.get(`${floatSpot.path}:${floatSpot.line}`)) ?? '',
      caption: [...new Set(parts)].join(' · '),
      section: headingPath(headings, pos).at(-1) ?? '',
      words: isFile ? [] : wordsInDrawing(code),
      description: readDescription(source),
      path,
      line,
      from: offset,
      to,
      source,
    })
  }
  return pictures
}

/** Null when the project has no main file */
export async function readPictures(
  files: Files,
  root: string | null,
  pause: Yield = () => {},
  signal?: AbortSignal
): Promise<Pictures | null> {
  const document = await readWholeDocument(files, root, pause, signal)
  if (!document) return null
  const numbers = new Map<string, string>()
  const map = await readDocument(files, document.rootPath, pause, signal)
  for (const { kind, number, place } of map.nodes) {
    if (kind === 'figure' && place && number) {
      numbers.set(`${place.path}:${place.line}`, number)
    }
  }
  const head = document.text.slice(0, document.bodyStart)
  const isSlides = /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{\s*beamer\s*\}/.test(
    head
  )
  return {
    pictures: picturesOf(document, numbers),
    files,
    rootPath: document.rootPath,
    pdf: isSlides
      ? 'slides'
      : /\\DocumentMetadata(?![a-zA-Z@])/.test(head)
        ? 'tagged'
        : 'plain',
  }
}
