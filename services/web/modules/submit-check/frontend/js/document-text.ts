// The whole document as one text in the order of the printed pages. What LaTeX
// does not read (comments, verbatim, switched off parts) is blanked out with
// spaces, so that every position still leads back to its file and line.
import {
  guessRoot,
  resolvePath,
  type Place,
  type Yield,
} from '../../../project-map/frontend/js/read-document'

type Files = Map<string, string>

export type Remark = { text: string; place: Place }

export type DocumentText = {
  rootPath: string
  text: string
  /** the same, without what stands in definitions of commands */
  plain: string
  /** where the text after \begin{document} starts */
  bodyStart: number
  placeAt: (pos: number) => Place
  remarks: Remark[]
  /** chapters that the document asks for and the project does not have */
  missingParts: { name: string; place: Place }[]
  /** what \include names, as it is written */
  parts: string[]
  /** the files that were read */
  paths: string[]
}

const MAX_DEPTH = 20
const MAX_VISITS = 2000
// A group that never closes must not swallow the file
const MAX_GROUP = 60000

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

const blank = (text: string) => text.replace(/[^\n]/g, ' ')

type CloseCache = Record<string, { from: number; pos: number }> & {
  pairs?: Map<number, number>
}

const makeCloseCache = (): CloseCache => ({
  '}': { from: 0, pos: -2 },
  ']': { from: 0, pos: -2 },
})

function bracePairs(text: string) {
  const pairs = new Map<number, number>()
  const stack: number[] = []
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '\\') i++
    else if (char === '{') stack.push(i)
    else if (char === '}' && stack.length > 0) pairs.set(stack.pop()!, i + 1)
  }
  return pairs
}

/** The end, after the closing brace, of the group that opens at `at`, or -1 */
export function groupEnd(
  text: string,
  at: number,
  open = '{',
  close = '}',
  cache?: CloseCache
) {
  let depth = 0
  const limit = Math.min(text.length, at + MAX_GROUP)
  if (cache?.pairs && open === '{') {
    const end = cache.pairs.get(at)
    return end !== undefined && end <= limit ? end : -1
  }
  const entry = cache?.[close]
  if (entry) {
    if (
      entry.pos === -2 ||
      at < entry.from ||
      (entry.pos !== -1 && entry.pos < at)
    ) {
      entry.from = at
      entry.pos = text.indexOf(close, at)
    }
    if (entry.pos === -1 || entry.pos >= limit) return -1
  }
  for (let i = at; i < limit; i++) {
    const char = text[i]
    if (char === '\\') i++
    else if (char === open) depth++
    else if (char === close && --depth === 0) return i + 1
    else if (open === '[' && char === '{') {
      const end = groupEnd(text, i, '{', '}', cache)
      if (end < 0) return -1
      i = end - 1
    }
  }
  if (cache && open === '{' && limit - at > 1000) {
    cache.pairs = bracePairs(text)
  }
  return -1
}

export const skipSpace = (text: string, at: number) => {
  while (at < text.length && /\s/.test(text[at])) at++
  return at
}

/** The braced argument after `at`, past any [options] */
export function argumentAt(text: string, at: number, cache?: CloseCache) {
  let start = skipSpace(text, text[at] === '*' ? at + 1 : at)
  while (text[start] === '[') {
    const end = groupEnd(text, start, '[', ']', cache)
    if (end < 0) return null
    start = skipSpace(text, end)
  }
  if (text[start] !== '{') return null
  const end = groupEnd(text, start, '{', '}', cache)
  return end < 0 ? null : { text: text.slice(start + 1, end - 1), start, end }
}

/** Environments of the project's own that print what is in them as it stands */
function ownVerbatims(files: Files) {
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

const TOKEN = /%|\\(?:[a-zA-Z@]+|[\s\S])/g
const SWITCH = /\\(if[a-zA-Z@]*|fi|else)(?![a-zA-Z@])/g
// Tests with arguments of their own, which no \fi closes
const NO_FI = /^if(?:thenelse|f|undef|def|bool|toggle|strequal|blank|empty)/

/** Blanks out what LaTeX does not read as text; the length stays the same */
export function maskLatex(
  source: string,
  verbatims: ReadonlySet<string> = new Set(VERBATIM)
) {
  const pieces: string[] = []
  const comments: { pos: number; text: string }[] = []
  let done = 0
  const hide = (from: number, to: number) => {
    if (to <= from) return
    pieces.push(source.slice(done, from), blank(source.slice(from, to)))
    done = to
  }

  const closeCache = makeCloseCache()
  const noEnd = new Set<string>()
  const missingMarks = new Set<string>()
  let lineFrom = 0
  let lineEnd = -2
  const endOfLine = (at: number) => {
    if (at < lineFrom || (lineEnd !== -1 && lineEnd < at)) {
      lineFrom = at
      lineEnd = source.indexOf('\n', at)
    }
    return lineEnd
  }
  let noFi = false
  const token = new RegExp(TOKEN)
  for (let match; (match = token.exec(source)); ) {
    const at = match.index
    let next = token.lastIndex
    if (match[0] === '%') {
      const line = endOfLine(at)
      next = line < 0 ? source.length : line
      comments.push({ pos: at, text: source.slice(at + 1, next) })
      hide(at, next)
      token.lastIndex = next
      continue
    }
    const name = match[0].slice(1)
    if (name === 'begin') {
      const env = /^\s*\{([^{}\n]+)\}/.exec(source.slice(next, next + 80))
      if (!env || !verbatims.has(env[1].replace(/\*$/, ''))) continue
      if (noEnd.has(env[1])) continue
      const start = next + env[0].length
      const end = source.indexOf(`\\end{${env[1]}}`, start)
      if (end < 0) {
        noEnd.add(env[1])
        continue
      }
      const gone = /^(?:comment|filecontents\*?)$/.test(env[1])
      const close = end + env[1].length + 6
      hide(gone ? at : start, gone ? close : end)
      token.lastIndex = close
    } else if (/^(?:verb|lstinline|mintinline)$/.test(name)) {
      if (source[next] === '*') next++
      if (name !== 'verb' && source[next] === '[') {
        next = Math.max(next, groupEnd(source, next, '[', ']', closeCache))
      }
      if (name === 'mintinline' && source[next] === '{') {
        next = Math.max(next, groupEnd(source, next, '{', '}', closeCache))
      }
      const mark = source[next]
      if (!mark) continue
      const braced = name !== 'verb' && mark === '{'
      if (!braced && missingMarks.has(mark)) continue
      const line = endOfLine(next)
      let end = 0
      if (braced) {
        end = groupEnd(source, next, '{', '}', closeCache)
      } else {
        const close = source.indexOf(mark, next + 1)
        if (close < 0) {
          missingMarks.add(mark)
          continue
        }
        end = close + 1
      }
      if (end <= next || (line >= 0 && end > line + 1)) continue
      hide(next, end)
      token.lastIndex = end
    } else if (/^(?:url|href|path|nolinkurl)$/.test(name)) {
      // An address may hold % signs, which are no comments
      const start = skipSpace(source, next)
      if (source[start] !== '{') continue
      const end = groupEnd(source, start, '{', '}', closeCache)
      if (end < 0 || end - start > 3000) continue
      hide(start + 1, end - 1)
      token.lastIndex = end
    } else if (name === 'iffalse') {
      if (noFi) continue
      const branch = new RegExp(SWITCH)
      branch.lastIndex = next
      let level = 1
      let sawCloser = false
      for (let found; level > 0 && (found = branch.exec(source)); ) {
        if (found[1] === 'fi') {
          sawCloser = true
          level--
        } else if (found[1] === 'else') {
          sawCloser = true
          if (level === 1) level = 0
        } else if (!NO_FI.test(found[1])) level++
      }
      if (level > 0) {
        if (!sawCloser) noFi = true
        continue
      }
      hide(at, branch.lastIndex)
      token.lastIndex = branch.lastIndex
    } else if (name === 'end') {
      const end = /^\s*\{document\}/.exec(source.slice(next, next + 40))
      if (!end) continue
      hide(next + end[0].length, source.length)
      break
    }
  }
  pieces.push(source.slice(done))
  return { text: pieces.join(''), comments }
}

const DEFINITION =
  /\\(?:((?:re|provide)?newcommand|renewcommand|providecommand|DeclareRobustCommand|(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand)|((?:re)?newenvironment|(?:New|Renew|Provide|Declare)DocumentEnvironment)|([gex]?def))(?![a-zA-Z@])/g

/** Blanks out the definitions: \ref{#1} in a command is no reference */
export function withoutDefinitions(text: string) {
  const pieces: string[] = []
  let done = 0
  const closeCache = makeCloseCache()
  const command = new RegExp(DEFINITION)
  for (let match; (match = command.exec(text)); ) {
    let at = command.lastIndex
    let groups = match[2] ? 3 : 1
    if (/DocumentCommand$|DocumentEnvironment$/.test(match[0])) groups++
    if (text[at] === '*') at++
    at = skipSpace(text, at)
    if (match[3]) {
      // \def\name#1#2{...}
      const offset = text.slice(at, at + 201).indexOf('{')
      if (offset < 0) continue
      at += offset
    } else if (!match[2]) {
      const name = /^(?:\{\s*\\[a-zA-Z@]+\s*\}|\\(?:[a-zA-Z@]+|.))/.exec(
        text.slice(at, at + 100)
      )
      if (!name) continue
      at += name[0].length
    }
    for (; groups > 0; groups--) {
      const group = argumentAt(text, at, closeCache)
      if (!group) break
      at = group.end
    }
    if (groups > 0) continue
    pieces.push(
      text.slice(done, match.index),
      blank(text.slice(match.index, at))
    )
    done = at
    command.lastIndex = at
  }
  pieces.push(text.slice(done))
  return pieces.join('')
}

const INCLUDE =
  /\\(?:(input|include|subfile|subfileinclude)(?![a-zA-Z@])\s*(?:\{([^{}]*)\}|(?<=\s)([^\s{}\\]+))|(?:sub)?(?:import|includefrom|inputfrom)(?![a-zA-Z@])\*?\s*\{([^{}]*)\}\s*\{([^{}]*)\})/g

const folderOf = (path: string) =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

/** Null when the project has no main file to start from */
export async function readText(
  files: Files,
  root: string | null,
  pause: Yield = () => {},
  signal?: AbortSignal
): Promise<DocumentText | null> {
  const rootPath = root && files.has(root) ? root : guessRoot(files)
  if (!rootPath) return null

  const verbatims = ownVerbatims(files)
  const masked = new Map<string, { text: string; plain: string }>()
  const remarks: Remark[] = []
  const missingParts: DocumentText['missingParts'] = []
  const segments: { start: number; path: string; from: number }[] = []
  const parts: string[] = []
  const texts: string[] = []
  const plains: string[] = []
  let length = 0

  const starts = new Map<string, number[]>()
  const placeIn = (path: string, pos: number): Place => {
    let lines = starts.get(path)
    if (!lines) {
      const source = files.get(path)!
      lines = [0]
      for (
        let i = source.indexOf('\n');
        i >= 0;
        i = source.indexOf('\n', i + 1)
      ) {
        lines.push(i + 1)
      }
      starts.set(path, lines)
    }
    return { path, line: lastUpTo(lines, pos) + 1 }
  }

  const add = (path: string, from: number, to: number) => {
    const { text, plain } = masked.get(path)!
    if (to > from) {
      segments.push({ start: length, path, from })
      texts.push(text.slice(from, to))
      plains.push(plain.slice(from, to))
      length += to - from
    }
  }

  const active = new Set<string>()
  let visits = 0
  const walk = async (path: string, depth: number) => {
    visits++
    active.add(path)
    if (!masked.has(path)) {
      const { text, comments } = maskLatex(files.get(path)!, verbatims)
      masked.set(path, { text, plain: withoutDefinitions(text) })
      for (const comment of comments) {
        remarks.push({ text: comment.text, place: placeIn(path, comment.pos) })
      }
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
      if (match[1] === 'include') parts.push(name)
      const own = folderOf(path)
      const folders =
        match[4] == null
          ? [folderOf(rootPath), own, '']
          : [`${own}/${match[4]}`, match[4]]
      const found = resolvePath(files, folders, name, ['.tex'])
      if (!found) {
        if (match[1] === 'include' || (match[1] && name.includes('/'))) {
          missingParts.push({ name, place: placeIn(path, match.index) })
        }
        continue
      }
      if (
        active.has(found) ||
        depth >= MAX_DEPTH ||
        visits >= MAX_VISITS ||
        !/\.(?:tex|ltx|rnw|tikz|pgf)$/i.test(found)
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

  const segmentStarts = segments.map(segment => segment.start)
  const plain = plains.join('')
  const begin = /\\begin\s*\{document\}/.exec(plain)
  return {
    rootPath,
    text: texts.join(''),
    plain,
    bodyStart: begin ? begin.index + begin[0].length : 0,
    placeAt: pos => {
      const segment = segments[lastUpTo(segmentStarts, pos)]
      if (!segment) return { path: rootPath, line: 1 }
      return placeIn(segment.path, segment.from + pos - segment.start)
    },
    remarks,
    missingParts,
    parts,
    paths: [...masked.keys()],
  }
}

/** The index of the last number that is not above `value` */
function lastUpTo(sorted: number[], value: number) {
  let low = 0
  let high = sorted.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (sorted[middle] <= value) low = middle
    else high = middle - 1
  }
  return low
}
