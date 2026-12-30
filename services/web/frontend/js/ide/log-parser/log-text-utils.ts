const LOG_WRAP_LIMIT = 79

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function unwrapLogLines(text: string): string {
  if (!text) return ''
  const normalized = text.replace(/(\r\n)|\r/g, '\n')
  const wrappedLines = normalized.split('\n')
  const lines = [wrappedLines[0]]

  for (let i = 1; i < wrappedLines.length; i++) {
    const prevLine = wrappedLines[i - 1]
    const currentLine = wrappedLines[i]

    if (
      prevLine.length === LOG_WRAP_LIMIT &&
      prevLine.slice(-3) !== '...' &&
      currentLine.charAt(0) !== '!'
    ) {
      lines[lines.length - 1] += currentLine
    } else {
      lines.push(currentLine)
    }
  }

  return lines.join('\n')
}

export function stripLogPathPrefix(filePath: string): string {
  return filePath
    .replace(/\/\//g, '/')
    .replace(/^.*\/compiles\/[0-9a-f]{24}(-[0-9a-f]{24})?\/(\.\/)?/, '')
    .replace(/^compiles\/[0-9a-f]{24}(-[0-9a-f]{24})?\/(\.\/)?/, '')
    .replace(/^\/compile\//, '')
    .replace(/^\.\//, '')
}

export function getBasename(filePath: string): string {
  const slash = filePath.lastIndexOf('/')
  return slash === -1 ? filePath : filePath.slice(slash + 1)
}

export function isTexDistroFile(filePath: string | undefined): boolean {
  if (!filePath) return false
  const normalized = filePath.replace(/\\/g, '/')
  return (
    /(?:^|\/)(?:usr\/(?:local\/)?(?:share\/)?(?:texlive|texmf)|texlive|texmf-dist|texmf-var|texmf-local)\//.test(
      normalized
    ) && /\.(?:sty|cls|def|clo|cfg|ldf|fd|tex|ltx)$/i.test(normalized)
  )
}

export function wasFileOpenedInLog(
  unwrappedLog: string,
  filePath: string
): boolean {
  if (!unwrappedLog || !filePath) return false
  const normalized = stripLogPathPrefix(filePath)
  const basename = getBasename(normalized)
  if (!unwrappedLog.includes(basename)) return false

  const exactRegex = new RegExp(
    `\\((?:[^()\\n]*\\/)?${escapeRegExp(normalized)}(?=[\\s)\\]]|$)`
  )
  if (exactRegex.test(unwrappedLog)) {
    return true
  }

  if (basename !== normalized) {
    // Allow basename fallback when the log omits the subdirectory (e.g. compiling inside a folder)
    const rootOnlyRegex = new RegExp(
      `\\((?:\\.\\/|\\/compile\\/|(?:\\/)?compiles\\/[0-9a-f]{24}(?:-[0-9a-f]{24})?\\/(?:\\.\\/)?)?${escapeRegExp(
        basename
      )}(?=[\\s)\\]]|$)`
    )
    return rootOnlyRegex.test(unwrappedLog)
  }

  return false
}

export function isMissingFileInLog(
  unwrappedLog: string,
  filePath: string
): boolean {
  if (!unwrappedLog || !filePath) return false
  const normalized = stripLogPathPrefix(filePath)
  const basename = getBasename(normalized)
  if (!unwrappedLog.includes(basename)) return false

  const exactRegex = new RegExp(
    `(?:^|[\\s)'\\]])No file (?:\\.\\/)?${escapeRegExp(normalized)}\\.(?:\\s|$)`,
    'm'
  )
  if (exactRegex.test(unwrappedLog)) {
    return true
  }

  if (basename !== normalized) {
    const basenameRegex = new RegExp(
      `(?:^|[\\s)'\\]])No file (?:\\.\\/)?${escapeRegExp(basename)}\\.(?:\\s|$)`,
      'm'
    )
    return basenameRegex.test(unwrappedLog)
  }

  return false
}

const BARE_FILENAME_REGEX =
  /^[A-Za-z0-9._-]+\.(?:tex|sty|cls|def|clo|cfg|ltx|bbl|aux|inc)(?=[\s()[\]]|$)/
// Linear-time match for the rest of a name like "chapter (copy).tex" or
// "draft (1) (final).tex", starting from its first bracket (or preceding space).
// Rejects bracket pairs containing "/" (a new path) and avoids regex backtracking.
function matchBracketedFileNameEnd(
  rest: string,
  start: number
): { end: number; scannedTo: number } {
  let i = start
  while (i < rest.length) {
    if (rest[i] === ' ' && rest[i + 1] === '(') {
      i++
    }
    if (rest[i] !== '(') {
      return { end: -1, scannedTo: i }
    }
    let close = i + 1
    while (close < rest.length && rest[close] !== ')') {
      if (rest[close] === '/' || rest[close] === '(') {
        return { end: -1, scannedTo: close }
      }
      close++
    }
    if (close >= rest.length) {
      return { end: -1, scannedTo: close }
    }
    i = close + 1
    while (i < rest.length && rest[i] !== '(' && rest[i] !== ')') {
      if (
        rest[i] === '.' &&
        i + 1 < rest.length &&
        /[a-z]/i.test(rest[i + 1])
      ) {
        let extEnd = i + 2
        while (extEnd < rest.length && /\w/.test(rest[extEnd])) extEnd++
        if (extEnd === rest.length || /[\s()[\]]/.test(rest[extEnd])) {
          return { end: extEnd, scannedTo: extEnd }
        }
        i = extEnd
      } else {
        i++
      }
    }
  }
  return { end: -1, scannedTo: i }
}

function endsWithExtension(text: string, end: number): boolean {
  let i = end
  while (i > 0 && /\w/.test(text[i - 1])) i--
  return i < end && i > 0 && text[i - 1] === '.'
}

function isSpaceOrDelim(ch: string): boolean {
  return (
    ch === ' ' ||
    ch === '"' ||
    ch === '(' ||
    ch === ')' ||
    ch === '[' ||
    ch === ']'
  )
}

/**
 * Splits what follows a "(" into the path of the file that TeX opened there and
 * the rest of the line. The path is null when the bracket opens something else.
 */
export function splitFilePath(rest: string): [string | null, string] {
  // Our heuristic for detecting file names are rather crude

  // To contain a file path this line must have at least one / before any '(', ')' or '\'
  if (!rest.match(/^\/?([^ ()\\]+\/)+/)) {
    return [null, rest]
  }

  // A file may not contain a ')' or '\', nor a '(' that is not closed in its name
  let endOfFilePath = rest.search(/[ ()\\]/)
  let failedBracketScanEnd = -1

  // handle the case where there is a space or a pair of brackets in a filename
  while (
    endOfFilePath !== -1 &&
    (rest[endOfFilePath] === ' ' || rest[endOfFilePath] === '(')
  ) {
    // consider the file matching done if we have a file extension (e.g. ".tex")
    if (endsWithExtension(rest, endOfFilePath)) {
      break
    }
    if (
      endOfFilePath >= failedBracketScanEnd &&
      (rest[endOfFilePath] === '(' || rest[endOfFilePath + 1] === '(')
    ) {
      const { end, scannedTo } = matchBracketedFileNameEnd(rest, endOfFilePath)
      if (end !== -1) {
        endOfFilePath = end
        break
      }
      failedBracketScanEnd = scannedTo
    }
    if (rest[endOfFilePath] === '(') {
      break
    }
    // advance to next space or ) or end of line
    let next = endOfFilePath + 1
    while (next < rest.length && /\s/.test(rest[next])) next++
    // consider file matching done if current path is followed by any of "()[]
    if (next < rest.length && isSpaceOrDelim(rest[next])) {
      break
    }
    while (next < rest.length && !isSpaceOrDelim(rest[next])) next++
    endOfFilePath = next === rest.length ? -1 : next
  }
  if (endOfFilePath === -1) {
    return [rest, '']
  }
  return [rest.slice(0, endOfFilePath), rest.slice(endOfFilePath)]
}

export const FILE_LINE_ERROR_REGEX =
  /^([./].*|[^\s:()]+?\.(?:tex|ltx|sty|cls|def|clo|cfg|bbl|aux|inc|tikz|pgf)):(\d+): (.*)/i

const BOX_MESSAGE_REGEX = /^(?:Over|Under)full \\[hv]box/
const MESSAGE_AFTER_BOX_REGEX =
  /^(?:\s*$|!|(?:LaTeX|Package|Class|Module) .*Warning: |(?:Over|Under)full \\[hv]box |Missing character: |Runaway argument\??|\[\\[a-z]+\]:\d+: |\[string "[^"]*"\]:\d+: )/

/**
 * The index of the last line of a message about an overfull or underfull box.
 * TeX prints the text of the box after the first line, up to an empty line, and
 * brackets in that text say nothing about files.
 */
export function endOfBoxMessage(lines: string[], start: number): number {
  let end = start
  while (
    end + 1 < lines.length &&
    !MESSAGE_AFTER_BOX_REGEX.test(lines[end + 1]) &&
    !FILE_LINE_ERROR_REGEX.test(lines[end + 1])
  ) {
    end++
  }
  return end
}

// Lines where the names of images are printed: they can hold a single bracket
const PDFTEX_WARNING_PREFIX = 'pdfTeX warning: '
const IMAGE_NAMES_REGEX = new RegExp(
  [
    /^File: .* Graphic file \(type [^()]*\)/,
    /^Package \S+\.def Info: .* used on input line \d+\./,
    /^(?:run)?system\(.*?\)(?:\.\.\.| )(?=executed|disabled|failed|quotation)/,
    /<[^<>]*>/,
    /<\.?\/[^<>]*$/,
  ]
    .map(regex => regex.source)
    .join('|'),
  'g'
)

function stripPdfTexWarning(line: string): string {
  if (!line.startsWith(PDFTEX_WARNING_PREFIX)) return line
  const fileStart = line.indexOf(' (file ', PDFTEX_WARNING_PREFIX.length)
  if (fileStart === -1) return line
  const fileEnd = line.indexOf('): ', fileStart + 7)
  if (fileEnd === -1) return line
  return line.slice(fileEnd + 3)
}

export function removeImageNames(line: string): string {
  return stripPdfTexWarning(line).replace(IMAGE_NAMES_REGEX, '')
}

// Where Lua code comes from: a command, a named piece of code or a file
// Keep each pattern separate so long lines cannot trigger quadratic backtracking
const LUA_COMMAND_SOURCE_REGEX = /\[\\[a-z]+\]:(\d+): /
const LUA_STRING_SOURCE_REGEX = /\[string "[^"]*"\]:(\d+): /
const LUA_FILE_SOURCE_REGEX = /(?:^|[()[\]{}"])([^()[\]{}"]*\.lua):(\d+): /
const LUA_LOCATION_REGEX = /(?:\]|\.lua):\d+: /
const LUA_TRACEBACK = 'stack traceback:'
const LUA_ERROR_END = 'remainder of this lua chunk will be ignored.'
const LUA_ERROR_MAX_LINES = 100
// What can stand in front of a Lua error on the same line: page markers,
// brackets, and the path of a file that has only just been opened
const BEFORE_LUA_ERROR_REGEX =
  /^(?:.*\(\.?\/(?:[^()]|\([^()]*\))*?\.(?:tex|ltx|sty|cls|def|clo|cfg|bbl|aux|inc|tikz|pgf|txt))?(?:\[\d+\]|[\])}\s])*/

type LuaSourceMatch = {
  index: number
  length: number
  lineNo: string
  inFile: boolean
}

function matchLuaSource(line: string): LuaSourceMatch | null {
  let best: LuaSourceMatch | null = null
  const pick = (
    index: number,
    length: number,
    lineNo: string,
    inFile: boolean
  ) => {
    if (best === null || index < best.index) {
      best = { index, length, lineNo, inFile }
    }
  }
  const cmd = line.match(LUA_COMMAND_SOURCE_REGEX)
  if (cmd?.index !== undefined) {
    pick(cmd.index, cmd[0].length, cmd[1], false)
  }
  const str = line.match(LUA_STRING_SOURCE_REGEX)
  if (str?.index !== undefined) {
    pick(str.index, str[0].length, str[1], false)
  }
  const file = line.match(LUA_FILE_SOURCE_REGEX)
  if (file?.index !== undefined) {
    const offset = file[0].length - `${file[1]}:${file[2]}: `.length
    pick(file.index + offset, file[0].length - offset, file[2], true)
  }
  return best
}

export type LuaError = {
  /** The part of the first line that does not belong to the error */
  before: string
  message: string
  /** The project's own Lua file with the error, if it is in one */
  file?: string
  line?: number
  /** The index of the last line of the error */
  end: number
}

/**
 * LuaTeX prints an error in Lua code with no "!", on the line where the log
 * happens to be, and says afterwards that the interpreter ran into a problem.
 */
export function findLuaError(lines: string[], start: number): LuaError | null {
  const firstLine = lines[start]
  const source = LUA_LOCATION_REGEX.test(firstLine)
    ? matchLuaSource(firstLine)
    : null
  if (
    !source &&
    !firstLine.endsWith(LUA_TRACEBACK) &&
    lines[start + 1] !== LUA_TRACEBACK
  ) {
    return null
  }

  const following = lines.slice(start + 1, start + LUA_ERROR_MAX_LINES)
  const context = following.findIndex(line => /^l\.\d+ /.test(line))
  const length = following.indexOf(LUA_ERROR_END, context)
  if (
    context === -1 ||
    length === -1 ||
    following.slice(0, context).includes('') ||
    following.slice(0, length).some(line => line.startsWith('!'))
  ) {
    return null
  }

  const sourceStart = source?.index ?? 0
  const sourceEnd = source ? sourceStart + source.length : 0
  const inFile = source !== null && source.inFile
  let before =
    source && !inFile
      ? firstLine.slice(0, sourceStart)
      : (firstLine
          .slice(0, source ? sourceEnd : undefined)
          .match(BEFORE_LUA_ERROR_REGEX)?.[0] ?? '')
  if (source && inFile) {
    if (sourceStart > before.length) {
      before = firstLine.slice(0, sourceStart)
    }
    const spaces = firstLine.slice(before.length, sourceEnd).match(/^\s+/)?.[0]
    if (spaces) before += spaces
  }
  const messageStart = source ? sourceEnd : before.length
  const message = firstLine
    .slice(messageStart)
    .replace(LUA_TRACEBACK, '')
    .replace(/:$/, '')
  const error: LuaError = {
    before,
    message: message ? `Lua error: ${message}` : 'Lua error',
    end: start + 1 + length,
  }

  if (source && inFile) {
    const file = firstLine
      .slice(before.length, sourceEnd)
      .replace(/:\d+: $/, '')
    // The other paths are those of the packages, or cut off at the front
    if (/^(?!\/(?!compile\/)|\.\.\.)/.test(file)) {
      error.file = file
      error.line = parseInt(source.lineNo, 10)
    }
  }
  return error
}

function splitFilePathOrName(rest: string): [string | null, string] {
  const [filePath, remaining] = splitFilePath(rest)
  if (filePath) {
    return [filePath, remaining]
  }
  const name = rest.match(BARE_FILENAME_REGEX)?.[0]
  return name ? [name, rest.slice(name.length)] : [null, rest]
}

const NON_FILENAME_LINE_REGEX = /^(?:!|\*\*\* |LaTeX(?:3| Font)? Warning: )/

export function getFileStackAtLine(
  lines: string[],
  targetLineIndex: number,
  state = { fileStack: [] as string[], openParens: 0, lineIndex: 0 }
): string[] {
  const limit = Math.min(targetLineIndex, lines.length)
  if (limit < state.lineIndex) {
    state.fileStack.length = 0
    state.openParens = 0
    state.lineIndex = 0
  }
  const { fileStack } = state
  let i = state.lineIndex
  for (; i < limit; i++) {
    let rest = lines[i]
    if (NON_FILENAME_LINE_REGEX.test(rest)) continue
    if (BOX_MESSAGE_REGEX.test(rest)) {
      i = endOfBoxMessage(lines, i)
      continue
    }
    const luaError = findLuaError(lines, i)
    if (luaError) {
      rest = luaError.before
      i = luaError.end
    }
    rest = removeImageNames(rest)
    while (rest.length > 0) {
      const pos = rest.search(/[()]/)
      if (pos === -1) break
      const token = rest[pos]
      rest = rest.slice(pos + 1)
      if (token === '(') {
        const [filePath, remaining] = splitFilePathOrName(rest)
        rest = remaining
        if (filePath) {
          fileStack.push(filePath)
        } else {
          state.openParens++
        }
      } else {
        if (state.openParens > 0) {
          state.openParens--
        } else if (fileStack.length > 1) {
          fileStack.pop()
        }
      }
    }
  }
  state.lineIndex = i
  return [...fileStack]
}
