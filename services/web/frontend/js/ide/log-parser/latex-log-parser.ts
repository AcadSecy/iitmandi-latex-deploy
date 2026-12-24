// Define some constants
const LOG_WRAP_LIMIT = 79
// An empty line, or the first line of an error or a warning
const MESSAGE_START_REGEX =
  /^(?:$|!|(?:LaTeX|Package|Class|Module) .*Warning: |(?:Over|Under)full \\[vh]box |Missing character: )/
const LATEX_WARNING_REGEX = /^LaTeX(?:3| Font)? Warning: (.*)$/
const HBOX_WARNING_REGEX = /^(Over|Under)full \\(v|h)box/
// A glyph the font lacks; TeX leaves a gap in the PDF and does not stop
const MISSING_CHARACTER_REGEX =
  /^Missing character: There is no (.+?) in font ([^!]*!)/
// Characters named in a grouped missing character warning
const MISSING_CHARACTER_EXAMPLES = 5
const PACKAGE_WARNING_REGEX = /^((?:Package|Class|Module) \b.+\b Warning:.*)$/
// This is used to parse the line number from common latex warnings
const LINES_REGEX = /lines? ([0-9]+)/
// This is used to parse the package name from the package warnings
const PACKAGE_REGEX = /^(?:Package|Class|Module) (\b.+\b) Warning/
// This is used to parse the package name from the package errors
const PACKAGE_ERROR_REGEX = /^(?:Package|Class|Module) (\S+) Error:/
const FILE_LINE_ERROR_REGEX = /^([./].*):(\d+): (.*)/

const STATE = {
  NORMAL: 0,
  ERROR: 1,
}

export type LatexParserOptions = {
  fileBaseNames?: RegExp[]
  ignoreDuplicates?: boolean
}

export type LatexLogEntry = {
  line: string | number | null
  file: string | undefined
  level: 'error' | 'warning' | 'typesetting'
  message: string
  content?: string
  raw: string
  ruleId?: string
  contentDetails?: string[]
  command?: string
  suppressed?: boolean
}

type File = {
  path: string
  files: File[]
}

export type ParseResult = {
  all: LatexLogEntry[]
  errors: LatexLogEntry[]
  warnings: LatexLogEntry[]
  typesetting: LatexLogEntry[]
  files: File[]
}
export default class LatexParser {
  state: number
  fileBaseNames: RegExp[]
  ignoreDuplicates?: boolean
  data: LatexLogEntry[]
  fileStack: File[]
  rootFileList: File[]
  currentFileList: File[]
  openParens: number
  latexWarningRegex: RegExp
  packageWarningRegex: RegExp
  packageRegex: RegExp
  log: LogText
  currentLine: string
  currentFilePath: string | undefined
  currentError: LatexLogEntry | undefined
  missingCharacters: Map<string, { entry: LatexLogEntry; chars: Set<string> }>

  constructor(text: string, options: LatexParserOptions = {}) {
    this.state = STATE.NORMAL
    this.fileBaseNames = options.fileBaseNames || [/compiles/, /\/usr\/local/]
    this.ignoreDuplicates = options.ignoreDuplicates
    this.data = []
    this.fileStack = []
    this.currentFileList = this.rootFileList = []
    this.openParens = 0
    this.latexWarningRegex = LATEX_WARNING_REGEX
    this.packageWarningRegex = PACKAGE_WARNING_REGEX
    this.packageRegex = PACKAGE_REGEX
    this.currentLine = ''
    this.missingCharacters = new Map()
    this.log = new LogText(text)
  }

  parse(): ParseResult {
    let nextLine: string | false
    while ((nextLine = this.log.nextLine()) !== false) {
      this.currentLine = nextLine
      if (this.state === STATE.NORMAL) {
        if (this.currentLineIsError()) {
          this.state = STATE.ERROR
          this.currentError = {
            line: null,
            file: this.currentFilePath,
            level: 'error',
            // pdfTeX writes "!pdfTeX error:" with no space after the "!"
            message: this.currentLine.replace(/^! ?/, ''),
            content: '',
            raw: this.currentLine + '\n',
          }
        } else if (this.currentLineIsFileLineError()) {
          this.state = STATE.ERROR
          this.parseFileLineError()
        } else if (this.currentLineIsRunawayArgument()) {
          this.parseRunawayArgumentError()
        } else if (this.currentLineIsWarning()) {
          this.parseSingleWarningLine(this.latexWarningRegex)
        } else if (this.currentLineIsHboxWarning()) {
          this.parseHboxLine()
        } else if (this.currentLineIsPackageWarning()) {
          this.parseMultipleWarningLine()
        } else if (MISSING_CHARACTER_REGEX.test(this.currentLine)) {
          this.parseMissingCharacterLine()
        } else {
          this.parseParensForFilenames()
        }
      }
      if (this.state === STATE.ERROR) {
        if (!this.currentError) {
          throw new Error('LatexParser Error: currentError is undefined')
        }
        this.completePackageMessage(this.currentError)
        this.currentError.content += this.log
          .linesUpToNextMatchingLine(/^l\.[0-9]+/)
          .join('\n')
        this.currentError.content += '\n'
        this.currentError.content += this.log
          .linesUpToNextWhitespaceLine(true)
          .join('\n')
        this.currentError.content += '\n'
        this.currentError.content += this.log
          .linesUpToNextWhitespaceLine(true)
          .join('\n')
        this.currentError.raw += this.currentError.content
        const lineNo = this.currentError.raw.match(/l\.([0-9]+)/)
        if (lineNo && this.currentError.line === null) {
          this.currentError.line = parseInt(lineNo[1], 10)
        }
        this.data.push(this.currentError)
        this.state = STATE.NORMAL
      }
    }
    return this.postProcess(this.data)
  }

  currentLineIsError() {
    return (
      this.currentLine[0] === '!' &&
      this.currentLine !==
        '!  ==> Fatal error occurred, no output PDF file produced!'
    )
  }

  currentLineIsFileLineError() {
    return FILE_LINE_ERROR_REGEX.test(this.currentLine)
  }

  currentLineIsRunawayArgument() {
    return this.currentLine.match(/^Runaway argument/)
  }

  currentLineIsWarning() {
    return !!this.currentLine.match(this.latexWarningRegex)
  }

  currentLineIsPackageWarning() {
    return !!this.currentLine.match(this.packageWarningRegex)
  }

  currentLineIsHboxWarning() {
    return !!this.currentLine.match(HBOX_WARNING_REGEX)
  }

  parseFileLineError() {
    const result = this.currentLine.match(FILE_LINE_ERROR_REGEX)
    if (!result) {
      throw new Error('LatexParser Error: Unable to extract error from line.')
    }
    this.currentError = {
      line: result[2],
      file: result[1],
      level: 'error',
      message: result[3],
      content: '',
      raw: this.currentLine + '\n',
    }
  }

  // Packages may break a message over lines that start with their own name.
  // Some, such as fontspec, leave the first line empty.
  completePackageMessage(error: LatexLogEntry) {
    const name = error.message.match(PACKAGE_ERROR_REGEX)?.[1]
    if (!name) return
    const prefix = `(${name})`
    const lines = this.log
      .peekLinesWhile(line => line.startsWith(prefix))
      .map(line => line.slice(prefix.length).trim())
      .filter(line => line.length > 0)
    error.message = [error.message.trim(), ...lines].join(' ')
  }

  parseRunawayArgumentError() {
    this.currentError = {
      line: null,
      file: this.currentFilePath,
      level: 'error',
      message: this.currentLine,
      content: '',
      raw: this.currentLine + '\n',
    }
    const firstBlock = this.log.linesUpToNextWhitespaceLine().join('\n')
    const secondBlock = this.log.linesUpToNextWhitespaceLine().join('\n')
    this.currentError.content = firstBlock + '\n' + secondBlock
    this.currentError.raw += this.currentError.content

    const errorLines = firstBlock.split('\n')
    let errorLineIndex = -1
    let fallbackErrorLineIndex = -1
    for (let i = 0; i < errorLines.length; i++) {
      const line = errorLines[i]
      if (/^(?:! |[./].*:\d+: )/.test(line)) {
        fallbackErrorLineIndex = i
        if (
          /^(?:! |[./].*:\d+: )(?:File ended while scanning|Paragraph ended before|Forbidden control sequence found while scanning)/.test(
            line
          )
        ) {
          errorLineIndex = i
        }
      }
    }
    const startIndex =
      errorLineIndex !== -1 ? errorLineIndex : fallbackErrorLineIndex
    if (startIndex !== -1) {
      const errorLine = errorLines[startIndex]
      const errorText = errorLines.slice(startIndex).join('\n')
      const fileLineMatch = errorLine.match(FILE_LINE_ERROR_REGEX)
      const isFileEnded = /^(?:! |[./].*:\d+: )File ended while scanning/.test(
        errorLine
      )
      const lineNo = errorText.match(/^l\.([0-9]+)/m)
      if (lineNo) {
        const parsed = parseInt(lineNo[1], 10)
        if (parsed > 0) {
          this.currentError.line = parsed
        }
      } else if (fileLineMatch && !isFileEnded) {
        const parsed = parseInt(fileLineMatch[2], 10)
        if (parsed > 0) {
          this.currentError.line = parsed
        }
      }
      if (fileLineMatch && !isFileEnded) {
        this.currentError.file = fileLineMatch[1]
      }
    }
    return this.data.push(this.currentError)
  }

  parseSingleWarningLine(prefixRegex: RegExp) {
    const warningMatch = this.currentLine.match(prefixRegex)
    if (!warningMatch) {
      return
    }
    const warning = warningMatch[1]
    const lineMatch = warning.match(LINES_REGEX)
    const line = lineMatch ? parseInt(lineMatch[1], 10) : null
    this.data.push({
      line,
      file: this.currentFilePath,
      level: 'warning',
      message: warning,
      raw: warning,
    })
  }

  // One warning per file and font, not one per character the font lacks
  parseMissingCharacterLine() {
    const match = this.currentLine.match(MISSING_CHARACTER_REGEX)
    if (!match) {
      return
    }
    const [line, char, font] = match
    // A file closing right after a full-width line is joined onto it
    this.currentLine = this.currentLine.slice(line.length)
    this.addMissingCharacter(char, font, line)
    if (MISSING_CHARACTER_REGEX.test(this.currentLine)) {
      this.parseMissingCharacterLine()
    } else {
      this.parseParensForFilenames()
    }
  }

  addMissingCharacter(char: string, font: string, line: string) {
    const key = `${this.currentFilePath}\n${font}`
    let group = this.missingCharacters.get(key)
    if (!group) {
      group = {
        entry: {
          line: null,
          file: this.currentFilePath,
          level: 'warning',
          message: '',
          raw: '',
        },
        chars: new Set(),
      }
      this.missingCharacters.set(key, group)
      this.data.push(group.entry)
    }
    if (group.chars.has(char)) {
      return
    }
    group.chars.add(char)
    const chars = [...group.chars]
    const shown = chars.slice(0, MISSING_CHARACTER_EXAMPLES).join(', ')
    const more = chars.length - MISSING_CHARACTER_EXAMPLES
    group.entry.message = `Missing character: There is no ${shown}${
      more > 0 ? ` or ${more} other character${more > 1 ? 's' : ''}` : ''
    } in font ${font}`
    group.entry.raw += (group.entry.raw ? '\n' : '') + line
  }

  parseMultipleWarningLine() {
    // Some package warnings are multiple lines, let's parse the first line
    let warningMatch = this.currentLine.match(this.packageWarningRegex)
    // Something strange happened, return early
    if (!warningMatch) {
      return
    }
    const warningLines = [warningMatch[1]]
    let lineMatch = this.currentLine.match(LINES_REGEX)
    let line = lineMatch ? parseInt(lineMatch[1], 10) : null
    const packageMatch = this.currentLine.match(this.packageRegex)
    if (!packageMatch) {
      throw new Error(
        'LatexParser Error: Unable to extract package name from warning.'
      )
    }
    const packageName = packageMatch[1]
    // Regex to get rid of the unnecesary (packagename) prefix in most multi-line warnings
    const prefixRegex = new RegExp(
      '(?:\\(' + packageName + '\\))*[\\s]*(.*)',
      'i'
    )
    // After every warning message there's a blank line, let's use it
    let currentLine: string | false
    while ((currentLine = this.log.nextLine())) {
      this.currentLine = currentLine
      lineMatch = this.currentLine.match(LINES_REGEX)
      line = lineMatch ? parseInt(lineMatch[1], 10) : line
      warningMatch = this.currentLine.match(prefixRegex)
      if (!warningMatch) {
        throw new Error('LatexParser Error: Unable to extract warning message.')
      }
      warningLines.push(warningMatch[1])
    }
    const rawMessage = warningLines.join(' ')
    this.data.push({
      line,
      file: this.currentFilePath,
      level: 'warning',
      message: rawMessage,
      raw: rawMessage,
    })
  }

  parseHboxLine() {
    const lineMatch = this.currentLine.match(LINES_REGEX)
    const line = lineMatch ? parseInt(lineMatch[1], 10) : null
    this.data.push({
      line,
      file: this.currentFilePath,
      level: 'typesetting',
      message: this.currentLine,
      raw: this.currentLine,
    })
  }

  // Check if we're entering or leaving a new file in this line

  parseParensForFilenames() {
    const pos = this.currentLine.search(/[()]/)
    if (pos !== -1) {
      const token = this.currentLine[pos]
      this.currentLine = this.currentLine.slice(pos + 1)
      if (token === '(') {
        const filePath = this.consumeFilePath()
        if (filePath) {
          this.currentFilePath = filePath
          const newFile = {
            path: filePath,
            files: [],
          }
          this.fileStack.push(newFile)
          this.currentFileList.push(newFile)
          this.currentFileList = newFile.files
        } else {
          this.openParens++
        }
      } else if (token === ')') {
        if (this.openParens > 0) {
          this.openParens--
        } else {
          if (this.fileStack.length > 1) {
            this.fileStack.pop()
            const previousFile = this.fileStack[this.fileStack.length - 1]
            this.currentFilePath = previousFile.path
            this.currentFileList = previousFile.files
          }
        }
      }
      // else {
      //		 Something has gone wrong but all we can do now is ignore it :(
      // }
      // Process the rest of the line
      this.parseParensForFilenames()
    }
  }

  consumeFilePath() {
    // Our heuristic for detecting file names are rather crude

    // To contain a file path this line must have at least one / before any '(', ')' or '\'
    if (!this.currentLine.match(/^\/?([^ ()\\]+\/)+/)) {
      return false
    }

    // A file may not contain a '(', ')' or '\'
    let endOfFilePath = this.currentLine.search(/[ ()\\]/)

    // handle the case where there is a space in a filename
    while (endOfFilePath !== -1 && this.currentLine[endOfFilePath] === ' ') {
      const partialPath = this.currentLine.slice(0, endOfFilePath)
      // consider the file matching done if the space is preceded by a file extension (e.g. ".tex")
      if (/\.\w+$/.test(partialPath)) {
        break
      }
      // advance to next space or ) or end of line
      const remainingPath = this.currentLine.slice(endOfFilePath + 1)
      // consider file matching done if current path is followed by any of "()[]
      if (/^\s*["()[\]]/.test(remainingPath)) {
        break
      }
      const nextEndOfPath = remainingPath.search(/[ "()[\]]/)
      if (nextEndOfPath === -1) {
        endOfFilePath = -1
      } else {
        endOfFilePath += nextEndOfPath + 1
      }
    }
    let path
    if (endOfFilePath === -1) {
      path = this.currentLine
      this.currentLine = ''
    } else {
      path = this.currentLine.slice(0, endOfFilePath)
      this.currentLine = this.currentLine.slice(endOfFilePath)
    }
    return path
  }

  postProcess(data: LatexLogEntry[]) {
    const all: LatexLogEntry[] = []
    const errorsByLevel: Record<
      'error' | 'warning' | 'typesetting',
      LatexLogEntry[]
    > = {
      error: [],
      warning: [],
      typesetting: [],
    }
    const hashes = new Set()

    const hashEntry = (entry: LatexLogEntry) => entry.raw

    data.forEach(item => {
      const hash = hashEntry(item)

      if (this.ignoreDuplicates && hashes.has(hash)) {
        return
      }

      errorsByLevel[item.level]?.push(item)

      all.push(item)
      hashes.add(hash)
    })

    return {
      errors: errorsByLevel.error,
      warnings: errorsByLevel.warning,
      typesetting: errorsByLevel.typesetting,
      all,
      files: this.rootFileList,
    }
  }
}

class LogText {
  text: string
  lines: string[]
  row: number

  constructor(text: string) {
    this.text = text.replace(/(\r\n)|\r/g, '\n')
    // Join any lines which look like they have wrapped.
    const wrappedLines = this.text.split('\n')
    this.lines = [wrappedLines[0]]

    for (let i = 1; i < wrappedLines.length; i++) {
      // If the previous line is as long as the wrap limit then
      // append this line to it.
      // Some lines end with ... when LaTeX knows it's hit the limit
      // These shouldn't be wrapped.
      // If the next line is empty or looks like the start of a message (an
      // error starts with a !), do not unwrap the line: it is just as long as
      // the limit.
      const prevLine = wrappedLines[i - 1]
      const currentLine = wrappedLines[i]

      if (
        prevLine.length === LOG_WRAP_LIMIT &&
        prevLine.slice(-3) !== '...' &&
        !MESSAGE_START_REGEX.test(currentLine)
      ) {
        this.lines[this.lines.length - 1] += currentLine
      } else {
        this.lines.push(currentLine)
      }
    }
    this.row = 0
  }

  nextLine(): string | false {
    this.row++
    if (this.row >= this.lines.length) {
      return false
    } else {
      return this.lines[this.row]
    }
  }

  /** The lines after the current one that match, without moving on */
  peekLinesWhile(matches: (line: string) => boolean): string[] {
    let end = this.row + 1
    while (end < this.lines.length && matches(this.lines[end])) end++
    return this.lines.slice(this.row + 1, end)
  }

  rewindLine() {
    this.row--
  }

  linesUpToNextWhitespaceLine(stopAtError: boolean = false) {
    return this.linesUpToNextMatchingLine(/^ *$/, stopAtError)
  }

  linesUpToNextMatchingLine(match: RegExp, stopAtError: boolean = false) {
    const lines = []

    while (true) {
      const nextLine = this.nextLine()

      if (nextLine === false) {
        break
      }

      if (stopAtError && nextLine.match(/^! /)) {
        this.rewindLine()
        break
      }

      lines.push(nextLine)

      if (nextLine.match(match)) {
        break
      }
    }

    return lines
  }
}

const RUNAWAY_ARGUMENT_HEADER_REGEX = /^Runaway argument/
const RUNAWAY_ARGUMENT_FILE_ENDED_REGEX =
  /^(?:! |[./].*:\d+: )File ended while scanning use of /m
const TEX_HEX_SEQUENCE_REGEX = /(?:\^\^[89a-f][0-9a-f])+/g
const RUNAWAY_TOKEN_REGEX =
  /\s+|\\?\^\^M|\\par(?![a-zA-Z@])|\\[a-zA-Z@]+|\\[^a-zA-Z@\s]|[^\s\\]+/g
const utf8Decoder = new TextDecoder('utf-8', { fatal: true })

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function decodeTexHexEscapes(text: string): string {
  return text.replace(TEX_HEX_SEQUENCE_REGEX, match => {
    const bytes = new Uint8Array(match.length / 4)
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(match.slice(i * 4 + 2, i * 4 + 4), 16)
    }
    try {
      return utf8Decoder.decode(bytes)
    } catch {
      return match
    }
  })
}

function buildRunawayPattern(text: string): RegExp | null {
  if (!text) return null
  let pattern = ''
  let nonWhitespaceLength = 0
  let hasToken = false
  let pendingSpace = false
  let emittedWhitespace = false
  let prevWasControlWord = false

  RUNAWAY_TOKEN_REGEX.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = RUNAWAY_TOKEN_REGEX.exec(text)) !== null) {
    const token = match[0]
    if (/^\s+$/.test(token)) {
      pendingSpace = true
      continue
    }
    if (/^\\?\^\^M$/.test(token)) {
      if (hasToken && !emittedWhitespace) {
        pattern += '\\s+'
        emittedWhitespace = true
      }
      pendingSpace = false
      prevWasControlWord = false
      continue
    }
    if (/^\\par$/.test(token)) {
      if (hasToken && !emittedWhitespace) {
        pattern += '(?:\\s*\\\\par(?![a-zA-Z@])\\s*|\\s*\\n[ \\t]*\\n\\s*)'
      } else {
        pattern += '(?:\\\\par(?![a-zA-Z@])\\s*|\\n[ \\t]*\\n\\s*)'
      }
      nonWhitespaceLength += token.length
      hasToken = true
      pendingSpace = false
      emittedWhitespace = true
      prevWasControlWord = false
      continue
    }

    if (hasToken && !emittedWhitespace) {
      if (prevWasControlWord && !/^[a-zA-Z@]/.test(token)) {
        // TeX adds a space after control words in token dumps (e.g. "\end {document}")
        pattern += '\\s*'
      } else if (pendingSpace) {
        pattern += '\\s+'
      }
    }

    pattern += escapeRegExp(token)
    nonWhitespaceLength += token.length
    hasToken = true
    pendingSpace = false
    emittedWhitespace = false
    prevWasControlWord = /^\\[a-zA-Z@]+$/.test(token)
  }

  // Skip trivial snippets such as a lone brace that would match everywhere
  if (!hasToken || nonWhitespaceLength < 2) {
    return null
  }
  return new RegExp(pattern, 'g')
}

function isInsideComment(source: string, index: number): boolean {
  const lineStart = source.lastIndexOf('\n', index - 1) + 1
  let backslashes = 0
  for (let i = lineStart; i < index; i++) {
    const ch = source[i]
    if (ch === '\\') {
      backslashes++
    } else if (ch === '%' && backslashes % 2 === 0) {
      return true
    } else {
      backslashes = 0
    }
  }
  return false
}

function isUnclosedBrace(source: string, openBraceIndex: number): boolean {
  let depth = 0
  for (let i = openBraceIndex; i < source.length; i++) {
    const ch = source[i]
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '%') {
      while (i < source.length && source[i] !== '\n') {
        i++
      }
      continue
    }
    if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) {
        return false
      }
    }
  }
  return depth > 0
}

function findUniqueUnclosedLine(
  source: string,
  pattern: RegExp | null,
  requireUnclosedBrace: boolean
): number | null {
  if (!pattern) return null

  let matchIndex = -1
  let match: RegExpExecArray | null
  while ((match = pattern.exec(source)) !== null) {
    if (!isInsideComment(source, match.index)) {
      if (matchIndex !== -1) {
        return null
      }
      matchIndex = match.index
    }
    if (match[0].length === 0) {
      pattern.lastIndex++
    }
  }
  if (matchIndex === -1) {
    return null
  }
  if (requireUnclosedBrace && !isUnclosedBrace(source, matchIndex)) {
    return null
  }
  let line = 1
  for (let i = 0; i < matchIndex; i++) {
    if (source.charCodeAt(i) === 10) {
      line++
    }
  }
  return line
}

export function findRunawayArgumentLine(
  entry: Pick<LatexLogEntry, 'raw' | 'content'> & {
    line?: LatexLogEntry['line']
  },
  source: string
): number | null {
  if (!source || entry.line != null) return null
  if (!RUNAWAY_ARGUMENT_HEADER_REGEX.test(entry.raw)) return null
  const content = entry.content ?? ''
  const fileEndedMatch = content.match(RUNAWAY_ARGUMENT_FILE_ENDED_REGEX)
  if (!fileEndedMatch || fileEndedMatch.index === undefined) return null

  const snippet = decodeTexHexEscapes(
    content
      .slice(0, fileEndedMatch.index)
      .replace(/\s*ETC\.\s*$/, '')
      .trim()
  )
  if (!snippet) return null

  const requireUnclosedBrace = snippet[0] === '{'
  const normalizedSource = source.replace(/(\r\n)|\r/g, '\n')

  const fullMatch = findUniqueUnclosedLine(
    normalizedSource,
    buildRunawayPattern(snippet),
    requireUnclosedBrace
  )
  if (fullMatch !== null) {
    return fullMatch
  }

  const firstSegment = snippet
    .split(/\\?\^\^M|\\par(?![a-zA-Z@])|\\end\s*\{document\}/)[0]
    .trim()
  if (firstSegment === snippet) {
    return null
  }
  return findUniqueUnclosedLine(
    normalizedSource,
    buildRunawayPattern(firstSegment),
    requireUnclosedBrace
  )
}
