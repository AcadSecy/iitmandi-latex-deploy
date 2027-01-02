// The whole document as one text in the order of the printed pages, like
// readText of the "Check before you submit" window. This one also knows the
// exact place of every letter in its file, so that the file can be changed,
// and it has the comments in their order.
import {
  argumentAt,
  maskLatex,
  withoutDefinitions,
} from '../../../submit-check/frontend/js/document-text'
import { plainText } from '../../../project-map/frontend/js/latex-scan'
import {
  guessRoot,
  resolvePath,
  type Yield,
} from '../../../project-map/frontend/js/read-document'

export type Files = Map<string, string>
/** A place in a file: the line counts from 1, the offset from 0 */
export type Spot = { path: string; line: number; offset: number }
export type Comment = {
  /** where it stands in the whole text */
  pos: number
  path: string
  /** from the % to the end of the line */
  from: number
  to: number
}

export type WholeDocument = {
  rootPath: string
  files: Files
  /** comments, verbatim and switched off parts are spaces */
  text: string
  /** the same, without what stands in definitions of commands */
  plain: string
  /** where the text after \begin{document} starts */
  bodyStart: number
  spotAt: (pos: number) => Spot
  comments: Comment[]
  /** the files that the document is made of, the main one first */
  paths: string[]
}

const MAX_DEPTH = 20
const MAX_VISITS = 2000
const SOURCE = /\.(?:tex|ltx|rnw|tikz|pgf)$/i

const VERBATIM = [
  'verbatim',
  'Verbatim',
  'BVerbatim',
  'LVerbatim',
  'lstlisting',
  'minted',
  'comment',
  'filecontents',
  'tcblisting',
  'alltt',
  'luacode',
  'pycode',
]

/** Environments that print what is in them as it stands */
export function verbatimsOf(files: Files) {
  const names = new Set(VERBATIM)
  for (const [path, text] of files) {
    if (!/\.(?:tex|ltx|rnw|sty|cls)$/i.test(path)) continue
    for (const match of text.matchAll(
      /\\(lstnewenvironment|newtcblisting|NewTCBListing|DefineVerbatimEnvironment|newminted)\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/g
    )) {
      names.add(
        match[1] === 'newminted' ? match[2] || `${match[3]}code` : match[3]
      )
    }
  }
  return names
}

const INCLUDE =
  /\\(?:(input|include|subfile|subfileinclude)(?![a-zA-Z@])\s*(?:\{([^{}]*)\}|(?<=\s)([^\s{}\\]+))|(?:sub)?(?:import|includefrom|inputfrom)(?![a-zA-Z@])\*?\s*\{([^{}]*)\}\s*\{([^{}]*)\})/g

const folderOf = (path: string) =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

/** The index of the last number that is not above `value`, or 0 */
export function lastUpTo(sorted: number[], value: number) {
  let low = 0
  let high = sorted.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (sorted[middle] <= value) low = middle
    else high = middle - 1
  }
  return low
}

export function lineStarts(text: string) {
  const starts = [0]
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
    starts.push(i + 1)
  }
  return starts
}

/** Null when the project has no main file to start from */
export async function readWholeDocument(
  files: Files,
  root: string | null,
  pause: Yield = () => {},
  signal?: AbortSignal
): Promise<WholeDocument | null> {
  const rootPath = root && files.has(root) ? root : guessRoot(files)
  if (!rootPath) return null

  const verbatims = verbatimsOf(files)
  type Masked = { text: string; plain: string; comments: [number, number][] }
  const masked = new Map<string, Masked>()
  const pieces: { start: number; path: string; from: number }[] = []
  const texts: string[] = []
  const plains: string[] = []
  const comments: Comment[] = []
  const seen = new Set<string>()
  let length = 0

  const add = (path: string, from: number, to: number) => {
    if (to <= from) return
    const { text, plain, comments: own } = masked.get(path)!
    pieces.push({ start: length, path, from })
    texts.push(text.slice(from, to))
    plains.push(plain.slice(from, to))
    for (const [start, end] of own) {
      // a file that is read twice has each of its comments once
      if (start < from || start >= to || seen.has(`${path}:${start}`)) continue
      seen.add(`${path}:${start}`)
      comments.push({ pos: length + start - from, path, from: start, to: end })
    }
    length += to - from
  }

  const active = new Set<string>()
  let visits = 0
  const walk = async (path: string, depth: number) => {
    visits++
    active.add(path)
    if (!masked.has(path)) {
      const { text, comments } = maskLatex(files.get(path)!, verbatims)
      masked.set(path, {
        text,
        plain: withoutDefinitions(text),
        comments: comments.map(({ pos, text }) => [pos, pos + 1 + text.length]),
      })
      await pause()
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    }
    const { plain } = masked.get(path)!
    const begin = /\\begin\s*\{document\}/.exec(plain)
    // A chapter with a preamble of its own: only its text is used
    let at = depth > 0 && begin ? begin.index + begin[0].length : 0
    const include = new RegExp(INCLUDE)
    include.lastIndex = at
    for (let match; (match = include.exec(plain)); ) {
      const name = (match[2] ?? match[3] ?? match[5]).trim()
      if (!name || /[\\#]/.test(name)) continue
      const own = folderOf(path)
      const folders =
        match[4] == null
          ? [folderOf(rootPath), own, '']
          : [`${own}/${match[4]}`, match[4]]
      const found = resolvePath(files, folders, name, ['.tex'])
      if (
        !found ||
        active.has(found) ||
        depth >= MAX_DEPTH ||
        visits >= MAX_VISITS ||
        !SOURCE.test(found)
      ) {
        continue
      }
      add(path, at, match.index)
      await walk(found, depth + 1)
      at = match.index + match[0].length
    }
    add(path, at, plain.length)
    active.delete(path)
  }
  await walk(rootPath, 0)

  const starts = pieces.map(({ start }) => start)
  const lines = new Map<string, number[]>()
  const plain = plains.join('')
  const begin = /\\begin\s*\{document\}/.exec(plain)
  return {
    rootPath,
    files,
    text: texts.join(''),
    plain,
    bodyStart: begin ? begin.index + begin[0].length : 0,
    spotAt: pos => {
      const piece = pieces[lastUpTo(starts, pos)]
      if (!piece) return { path: rootPath, line: 1, offset: 0 }
      const offset = piece.from + pos - piece.start
      let own = lines.get(piece.path)
      if (!own) {
        own = lineStarts(files.get(piece.path)!)
        lines.set(piece.path, own)
      }
      return { path: piece.path, line: lastUpTo(own, offset) + 1, offset }
    },
    comments,
    paths: [...masked.keys()],
  }
}

const HEADING =
  /\\(part|addpart|chapter|addchap|section|addsec|subsection|subsubsection)(?![a-zA-Z@])/g
const LEVELS: Record<string, number> = {
  part: 0,
  addpart: 0,
  chapter: 1,
  addchap: 1,
  section: 2,
  addsec: 2,
  subsection: 3,
  subsubsection: 4,
}

export type Heading = {
  pos: number
  /** after the title */
  end: number
  level: number
  title: string
}

export function readHeadings({ plain, bodyStart }: WholeDocument) {
  const headings: Heading[] = []
  for (const match of plain.matchAll(HEADING)) {
    if (match.index < bodyStart) continue
    const title = argumentAt(plain, match.index + match[0].length)
    if (!title) continue
    headings.push({
      pos: match.index,
      end: title.end,
      level: LEVELS[match[1]],
      title: plainText(title.text),
    })
  }
  return headings
}

/** The heading above a place, with those that it belongs to */
export function headingPath(headings: Heading[], pos: number) {
  const path: Heading[] = []
  let index = -1
  while (index + 1 < headings.length && headings[index + 1].pos <= pos) index++
  for (let level = Infinity; index >= 0; index--) {
    if (headings[index].level >= level) continue
    level = headings[index].level
    path.unshift(headings[index])
    if (level <= 1) break
  }
  return path.map(({ title }) => title).filter(Boolean)
}

/**
 * Where a piece of a file is now. `before` is the file as it was read, and
 * `now` as it is; null when that piece itself was changed or cannot be told
 * from another one.
 */
export function movedTo(
  before: string,
  now: string,
  from: number,
  to: number
): number | null {
  if (before === now) return from
  const shorter = Math.min(before.length, now.length)
  let same = 0
  while (same < shorter && before[same] === now[same]) same++
  if (to < same) return from
  let sameEnd = 0
  while (
    sameEnd < shorter - same &&
    before[before.length - 1 - sameEnd] === now[now.length - 1 - sameEnd]
  ) {
    sameEnd++
  }
  if (from > before.length - sameEnd) return from + now.length - before.length
  // Changes on both sides of it: its whole lines have to be there once
  const start = before.lastIndexOf('\n', from - 1) + 1
  const next = before.indexOf('\n', to)
  const lines = `\n${before.slice(start, next < 0 ? before.length : next)}\n`
  const all = `\n${now}\n`
  const at = all.indexOf(lines)
  if (at < 0 || all.indexOf(lines, at + 1) >= 0) return null
  return at + from - start
}
