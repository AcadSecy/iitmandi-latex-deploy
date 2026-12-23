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

function consumeFilePathFromRest(rest: string): [string | null, string] {
  if (rest.match(/^\/?([^ ()\\]+\/)+/)) {
    let endOfFilePath = rest.search(/[ ()\\]/)
    while (endOfFilePath !== -1 && rest[endOfFilePath] === ' ') {
      const partialPath = rest.slice(0, endOfFilePath)
      if (/\.\w+$/.test(partialPath)) {
        break
      }
      const remainingPath = rest.slice(endOfFilePath + 1)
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
    if (endOfFilePath === -1) {
      return [rest, '']
    }
    return [rest.slice(0, endOfFilePath), rest.slice(endOfFilePath)]
  }

  const bareMatch = rest.match(BARE_FILENAME_REGEX)
  if (bareMatch) {
    return [bareMatch[0], rest.slice(bareMatch[0].length)]
  }

  return [null, rest]
}

const NON_FILENAME_LINE_REGEX = /^(?:!|\*\*\* |LaTeX(?:3| Font)? Warning: )/

export function getFileStackAtLine(
  lines: string[],
  targetLineIndex: number
): string[] {
  const fileStack: string[] = []
  let openParens = 0
  const limit = Math.min(targetLineIndex, lines.length)

  for (let i = 0; i < limit; i++) {
    let rest = lines[i]
    if (NON_FILENAME_LINE_REGEX.test(rest)) continue
    while (rest.length > 0) {
      const pos = rest.search(/[()]/)
      if (pos === -1) break
      const token = rest[pos]
      rest = rest.slice(pos + 1)
      if (token === '(') {
        const [filePath, remaining] = consumeFilePathFromRest(rest)
        rest = remaining
        if (filePath) {
          fileStack.push(filePath)
        } else {
          openParens++
        }
      } else {
        if (openParens > 0) {
          openParens--
        } else if (fileStack.length > 1) {
          fileStack.pop()
        }
      }
    }
  }

  return fileStack
}
