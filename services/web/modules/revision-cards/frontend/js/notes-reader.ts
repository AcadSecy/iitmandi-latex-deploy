import { maskComments } from '../../../page-setup/frontend/js/preamble'

// Reads a project's LaTeX files as TeX does: from the main file on, with every
// \input and \include in its place, so that cards and formulas come in the
// order of the notes. Files that no main file reads follow as documents of
// their own (one file for each lecture is common).

export type Place = { path: string; line: number }

export type NotesSource = {
  /** The text without comments */
  code: string
  /** The same text, as long as `code`, with verbatim text blanked too */
  scan: string
  /** Where a position in the text is in the project */
  locate: (position: number) => Place
}

export type NotesDocument = {
  path: string
  source: NotesSource
  /** The part of the source between \begin{document} and \end{document} */
  bodyStart: number
  bodyEnd: number
  /** Everything before it, after the project's own classes and packages */
  preamble: string
}

export type Group = {
  /** The text between the brackets */
  start: number
  end: number
  /** The first position after the closing bracket */
  next: number
}

export const TEX_FILE = /\.(?:tex|ltx|latex|rnw|rtex|lhs)$/i
const MAX_FILE = 2_000_000
const MAX_DEPTH = 15

const VERBATIM_OPEN =
  /\\begin\s*\{(verbatim|Verbatim|BVerbatim|LVerbatim|lstlisting|minted|alltt|filecontents|comment)(\*?)\}|\\(?:verb|lstinline)\*?([^\sa-zA-Z*{[])/g

/** \\input and its relatives: command, {name}, bare name, folder, {name} */
export const INPUT =
  /\\(input|include|subfile|subfileinclude)(?![a-zA-Z@])\s*(?:\{([^{}]*)\}|([^\s{}\\]+))|\\(?:sub)?(?:import|includefrom|inputfrom)(?![a-zA-Z@])\*?\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g

const PACKAGE =
  /\\(usepackage|RequirePackage|documentclass|LoadClass)(?:WithOptions)?\s*(?:\[(?:[^[\]{}]|\{[^{}]*\})*\])?\s*\{([^{}]*)\}/g

/** Blanks verbatim text, so that code shown in the notes is not read as LaTeX */
export function maskVerbatim(text: string) {
  const opener = new RegExp(VERBATIM_OPEN.source, 'g')
  const noEnd = new Set<string>()
  const missingMarks = new Set<string>()
  let lineEnd = -2
  const out: string[] = []
  let done = 0
  for (let match = opener.exec(text); match; match = opener.exec(text)) {
    const from = match.index
    const next = opener.lastIndex
    let to = -1
    if (match[1] !== undefined) {
      const env = match[1] + match[2]
      if (noEnd.has(env)) continue
      const closer = new RegExp(
        `\\\\end\\s*\\{${env.replace('*', '\\*')}\\}`,
        'g'
      )
      closer.lastIndex = next
      const end = closer.exec(text)
      if (!end) {
        noEnd.add(env)
        continue
      }
      to = closer.lastIndex
    } else {
      const mark = match[3]
      if (missingMarks.has(mark)) continue
      if (lineEnd < next) lineEnd = text.indexOf('\n', next)
      const close = text.indexOf(mark, next)
      if (close === -1) {
        missingMarks.add(mark)
        continue
      }
      if (lineEnd !== -1 && close >= lineEnd) continue
      to = close + 1
    }
    out.push(
      text.slice(done, from),
      text.slice(from, to).replace(/[^\n]/g, ' ')
    )
    done = to
    opener.lastIndex = to
  }
  if (done === 0) return text
  out.push(text.slice(done))
  return out.join('')
}

/**
 * The group that opens at `from`, after white space. Null when there is none
 * or it never closes.
 */
// One that is not closed must not be looked for to the end of the file, again
// for each that begins
const MAX_GROUP = 10_000

export function readGroup(
  text: string,
  from: number,
  open = '{',
  close = '}'
): Group | null {
  let start = from
  while (/\s/.test(text[start] ?? '')) start++
  if (text[start] !== open) return null
  let depth = 0
  let braces = 0
  const end = Math.min(text.length, start + MAX_GROUP)
  for (let i = start; i < end; i++) {
    const char = text[i]
    if (char === '\\') i++
    else if (open !== '{' && char === '{') braces++
    else if (open !== '{' && char === '}') {
      // a brace of the text around it
      if (--braces < 0) return null
    } else if (braces === 0 && char === open) depth++
    else if (braces === 0 && char === close && --depth === 0) {
      return { start: start + 1, end: i, next: i + 1 }
    }
  }
  return null
}

/** Where the \end of the environment that begins before `from` starts, or -1 */
export function endOfEnvironment(text: string, name: string, from: number) {
  const escaped = name.replace(/[^a-zA-Z0-9]/g, '\\$&')
  const tags = new RegExp(`\\\\(begin|end)\\s*\\{${escaped}\\}`, 'g')
  tags.lastIndex = from
  let depth = 1
  for (let tag = tags.exec(text); tag; tag = tags.exec(text)) {
    depth += tag[1] === 'begin' ? 1 : -1
    if (depth === 0) return tag.index
  }
  return -1
}

function normalizePath(path: string) {
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

export const folderOf = (path: string) =>
  path.slice(0, path.lastIndexOf('/') + 1)

/** The project file that TeX would read for a name, or null */
export function findFile(
  files: Map<string, string>,
  name: string,
  folders: string[],
  extensions: string[]
) {
  const clean = name.trim().replace(/^"|"$/g, '')
  if (!clean || clean.startsWith('/')) return null
  for (const folder of folders) {
    for (const extension of extensions) {
      const path = normalizePath(`${folder}${clean}${extension}`)
      if (files.has(path)) return path
    }
  }
  return null
}

type Piece = { at: number; path: string; offset: number }

class Reader {
  code = ''
  scan = ''
  pieces: Piece[] = []

  constructor(
    private files: Map<string, string>,
    private root: string,
    private read: Set<string>
  ) {
    this.add(root, 0)
  }

  private append(
    path: string,
    code: string,
    scan: string,
    from: number,
    to: number
  ) {
    if (from >= to) return
    this.pieces.push({ at: this.code.length, path, offset: from })
    this.code += code.slice(from, to)
    this.scan += scan.slice(from, to)
  }

  private add(path: string, depth: number, importFolder?: string) {
    this.read.add(path)
    const text = (this.files.get(path) ?? '').slice(0, MAX_FILE)
    const code = maskComments(text)
    const scan = maskVerbatim(code)
    let from = 0
    let to = code.length
    if (depth > 0) {
      // a file of the subfiles or standalone package can also stand alone
      const begin = /\\begin\s*\{document\}/.exec(scan)
      if (begin) {
        from = begin.index + begin[0].length
        const end = scan.indexOf('\\end{document}', from)
        if (end !== -1) to = end
      }
    }
    for (const match of scan.matchAll(INPUT)) {
      const { index } = match
      if (index < from || index >= to) continue
      const [whole, command, braced, bare, folder, imported] = match
      // only \input takes a name without braces
      if (bare && command !== 'input') continue
      const next = folder === undefined ? undefined : normalizePath(folder)
      const file = findFile(
        this.files,
        braced ?? bare ?? imported,
        [
          ...(next === undefined
            ? []
            : [`${folderOf(path)}${next}/`, `${folderOf(this.root)}${next}/`]),
          ...(importFolder === undefined ? [] : [`${importFolder}/`]),
          folderOf(this.root),
          '',
          folderOf(path),
        ],
        ['.tex', '', '.ltx']
      )
      if (!file || this.read.has(file) || depth >= MAX_DEPTH) continue
      this.append(path, code, scan, from, index)
      this.add(file, depth + 1, next ?? importFolder)
      from = index + whole.length
    }
    this.append(path, code, scan, from, to)
  }
}

function lineCounter(files: Map<string, string>) {
  const starts = new Map<string, number[]>()
  return (path: string, offset: number) => {
    let lines = starts.get(path)
    if (!lines) {
      lines = [0]
      for (const match of (files.get(path) ?? '').matchAll(/\n/g)) {
        lines.push(match.index + 1)
      }
      starts.set(path, lines)
    }
    return lastAtOrBefore(lines, offset, start => start) + 1
  }
}

/** The index of the last item whose key is not after `value`, at least 0 */
export function lastAtOrBefore<T>(
  items: T[],
  value: number,
  key: (item: T) => number
) {
  let low = 0
  let high = items.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (key(items[middle]) <= value) low = middle
    else high = middle - 1
  }
  return low
}

/** The project's own classes and packages that the text loads */
function ownPackages(
  files: Map<string, string>,
  root: string,
  text: string,
  seen = new Set<string>()
): string {
  let result = ''
  for (const [, command, names] of maskVerbatim(text).matchAll(PACKAGE)) {
    const extension = /class/i.test(command) ? '.cls' : '.sty'
    for (const name of names.split(',')) {
      const file = findFile(files, name, [folderOf(root), ''], [extension])
      if (!file || seen.has(file)) continue
      seen.add(file)
      const code = maskComments((files.get(file) ?? '').slice(0, MAX_FILE))
      result += ownPackages(files, root, code, seen) + code + '\n'
    }
  }
  return result
}

function readDocument(
  files: Map<string, string>,
  path: string,
  read: Set<string>,
  lineAt: (path: string, offset: number) => number
): NotesDocument {
  const { code, scan, pieces } = new Reader(files, path, read)
  const locate = (position: number) => {
    if (pieces.length === 0) return { path, line: 1 }
    const piece = pieces[lastAtOrBefore(pieces, position, ({ at }) => at)]
    return {
      path: piece.path,
      line: lineAt(piece.path, piece.offset + position - piece.at),
    }
  }
  const begin = /\\begin\s*\{document\}/.exec(scan)
  const bodyStart = begin ? begin.index + begin[0].length : 0
  const end = /\\end\s*\{document\}/.exec(scan.slice(bodyStart))
  const preamble = begin ? code.slice(0, begin.index) : ''
  return {
    path,
    source: { code, scan, locate },
    bodyStart,
    bodyEnd: end ? bodyStart + end.index : code.length,
    preamble: ownPackages(files, path, preamble) + preamble,
  }
}

const isWholeDocument = (text: string) =>
  /^[^%\n]*\\documentclass\b/m.test(text) &&
  /^[^%\n]*\\begin\s*\{document\}/m.test(text)

/** A copy of the notes with words left out (modules/study-notes) */
export const isBlanksCopy = (text: string) =>
  /\\DeclareRobustCommand\{\\\w+\}\[2\]\{\\if\w*answers\w*#2\\else/.test(text)

/**
 * The LaTeX documents of a project, the main one first. A file without a
 * preamble that no document reads gets the preamble of the main one.
 */
export function readNotes(
  files: Map<string, string>,
  mainPath: string | null
): NotesDocument[] {
  const lineAt = lineCounter(files)
  const read = new Set<string>()
  const paths = [...files.keys()]
    .filter(
      path =>
        TEX_FILE.test(path) &&
        (path === mainPath || !isBlanksCopy(files.get(path) ?? ''))
    )
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const whole = paths.filter(path => isWholeDocument(files.get(path) ?? ''))
  const main =
    mainPath && files.has(mainPath) && TEX_FILE.test(mainPath)
      ? mainPath
      : (whole[0] ?? null)

  const documents: NotesDocument[] = []
  for (const path of [...(main ? [main] : []), ...whole, ...paths]) {
    if (read.has(path)) continue
    const document = readDocument(files, path, read, lineAt)
    if (!document.preamble && documents.length > 0) {
      document.preamble = documents[0].preamble
    }
    documents.push(document)
  }
  return documents
}
