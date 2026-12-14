/**
 * Limits project search and Replace all to some files. The filter is a list
 * of patterns separated by commas, for example `chapters/**, !*.bib`:
 *
 * - `*` matches any characters except `/`, `?` one such character, `**` any
 *   number of folders, and `{tex,bib}` either `tex` or `bib`.
 * - A pattern without a `/` matches a file or folder of that name in any
 *   folder. A pattern with a `/`, or starting with `/` or `./`, is read from
 *   the project root.
 * - A pattern that matches a folder takes in everything inside it.
 * - A pattern starting with `!` leaves out the files it matches.
 *
 * A file is kept when it matches one of the other patterns (or there are
 * none) and none of the `!` patterns. Names are compared case by case, as
 * the compiler does.
 */
export type FileFilter = (path: string) => boolean

type Pattern = { regexp: RegExp; exclude: boolean }

// split at the commas that are not inside braces
const splitPatterns = (input: string) => {
  const patterns: string[] = []
  let depth = 0
  let current = ''
  for (const char of input) {
    if (char === '{') {
      depth++
    } else if (char === '}' && depth > 0) {
      depth--
    }
    if (char === ',' && depth === 0) {
      patterns.push(current)
      current = ''
    } else {
      current += char
    }
  }
  patterns.push(current)
  return patterns.map(pattern => pattern.trim()).filter(Boolean)
}

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const globToRegExp = (glob: string, anchored: boolean) => {
  // pair up the braces; one without a partner is an ordinary character
  const openBraces = new Set<number>()
  const closeBraces = new Set<number>()
  const unclosed: number[] = []
  for (let i = 0; i < glob.length; i++) {
    if (glob[i] === '{') {
      unclosed.push(i)
    } else if (glob[i] === '}' && unclosed.length > 0) {
      openBraces.add(unclosed.pop() as number)
      closeBraces.add(i)
    }
  }

  // a pattern that is not read from the root may start in any folder
  let source = anchored ? '' : '(?:.*/)?'
  let depth = 0
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i]
    if (char === '*') {
      if (glob[i + 1] === '*') {
        while (glob[i + 1] === '*') {
          i++
        }
        if (glob[i + 1] === '/') {
          // `**/` is any number of folders, including none
          source += '(?:.*/)?'
          i++
        } else {
          source += '.*'
        }
      } else {
        source += '[^/]*'
      }
    } else if (char === '?') {
      source += '[^/]'
    } else if (openBraces.has(i)) {
      source += '(?:'
      depth++
    } else if (closeBraces.has(i)) {
      source += ')'
      depth--
    } else if (char === ',' && depth > 0) {
      source += '|'
    } else {
      source += escapeRegExp(char)
    }
  }

  return new RegExp(`^${source}$`)
}

const parsePattern = (text: string): Pattern | null => {
  const exclude = text.startsWith('!')
  let body = exclude ? text.slice(1).trim() : text
  const rooted = /^\.?\//.test(body)
  body = body.replace(/^(?:\.?\/)+/, '').replace(/\/+$/, '')
  if (!body) {
    return null
  }
  const anchored = rooted || body.includes('/')
  return { regexp: globToRegExp(body, anchored), exclude }
}

// the path itself and each folder that holds it, from the root down
const pathAndFolders = (path: string) => {
  const parts = path.replace(/^\/+/, '').split('/')
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'))
}

/**
 * Returns null when the filter is empty, so that every file is kept.
 */
export const createFileFilter = (
  input: string | null | undefined
): FileFilter | null => {
  const patterns = splitPatterns(input ?? '')
    .map(parsePattern)
    .filter((pattern): pattern is Pattern => pattern !== null)

  if (patterns.length === 0) {
    return null
  }

  const includes = patterns.filter(pattern => !pattern.exclude)
  const excludes = patterns.filter(pattern => pattern.exclude)

  return (path: string) => {
    const candidates = pathAndFolders(path)
    const matches = (pattern: Pattern) =>
      candidates.some(candidate => pattern.regexp.test(candidate))
    return (
      (includes.length === 0 || includes.some(matches)) &&
      !excludes.some(matches)
    )
  }
}
