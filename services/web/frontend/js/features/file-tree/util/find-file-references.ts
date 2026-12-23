import path from 'path-browserify'
import type { Folder } from '../../../../../types/folder'

export type PathChange = {
  oldPath: string
  newPath: string
}

export type FileReferenceMatch = {
  docId: string
  path: string
  line: number
  oldPath: string
  newPath: string
}

export type ReferenceDoc = {
  docId: string
  path: string
  content: string
}

const TEX_EXTENSIONS = ['', '.tex']
const BIB_EXTENSIONS = ['', '.bib']
const EXACT_EXTENSIONS = ['']
const GRAPHICS_EXTENSIONS = [
  '',
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.eps',
  '.PDF',
  '.PNG',
  '.JPG',
  '.JPEG',
  '.EPS',
]

const COMMAND_EXTENSIONS: Record<string, string[]> = {
  input: TEX_EXTENSIONS,
  include: TEX_EXTENSIONS,
  subfile: TEX_EXTENSIONS,
  includegraphics: GRAPHICS_EXTENSIONS,
  bibliography: BIB_EXTENSIONS,
  addbibresource: EXACT_EXTENSIONS,
}

const COMMAND_NAMES = Object.keys(COMMAND_EXTENSIONS)
const COMMAND_PATTERN = new RegExp(
  `\\\\(${COMMAND_NAMES.join('|')})(?![a-zA-Z])`,
  'g'
)

/** Collect all doc and fileRef path changes caused by renaming or moving an entity */
export function collectEntityPathChanges(
  entity: { name: string } & Partial<Folder>,
  type: string,
  oldPath: string,
  newPath: string
): PathChange[] {
  if (oldPath === newPath) {
    return []
  }

  if (type !== 'folder') {
    return [{ oldPath, newPath }]
  }

  const changes: PathChange[] = []
  const visit = (
    folder: Partial<Folder>,
    currentOld: string,
    currentNew: string
  ) => {
    for (const doc of folder.docs ?? []) {
      changes.push({
        oldPath: `${currentOld}/${doc.name}`,
        newPath: `${currentNew}/${doc.name}`,
      })
    }
    for (const fileRef of folder.fileRefs ?? []) {
      changes.push({
        oldPath: `${currentOld}/${fileRef.name}`,
        newPath: `${currentNew}/${fileRef.name}`,
      })
    }
    for (const subfolder of folder.folders ?? []) {
      visit(
        subfolder,
        `${currentOld}/${subfolder.name}`,
        `${currentNew}/${subfolder.name}`
      )
    }
  }

  visit(entity, oldPath, newPath)
  return changes
}

/** Collect every doc and fileRef path in the project tree (relative to root) */
export function collectAllProjectPaths(rootFolder: Folder): Set<string> {
  const paths = new Set<string>()
  const visit = (folder: Folder, prefix: string) => {
    for (const doc of folder.docs) {
      paths.add(prefix ? `${prefix}/${doc.name}` : doc.name)
    }
    for (const fileRef of folder.fileRefs) {
      paths.add(prefix ? `${prefix}/${fileRef.name}` : fileRef.name)
    }
    for (const subfolder of folder.folders) {
      visit(subfolder, prefix ? `${prefix}/${subfolder.name}` : subfolder.name)
    }
  }
  visit(rootFolder, '')
  return paths
}

function isEscaped(line: string, index: number): boolean {
  let backslashes = 0
  let cursor = index - 1
  while (cursor >= 0 && line[cursor] === '\\') {
    backslashes++
    cursor--
  }
  return backslashes % 2 === 1
}

/** Strip unescaped % comments from a single line, preserving character offsets */
function stripLineComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '%' && !isEscaped(line, i)) {
      return line.slice(0, i)
    }
  }
  return line
}

function skipWhitespaceAndComments(
  content: string,
  startIndex: number
): number {
  let i = startIndex
  while (i < content.length) {
    const ch = content[i]
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++
    } else if (ch === '%' && !isEscaped(content, i)) {
      const nextNewline = content.indexOf('\n', i)
      if (nextNewline === -1) {
        return content.length
      }
      i = nextNewline + 1
    } else {
      break
    }
  }
  return i
}

function skipOptionalBracketArg(content: string, startIndex: number): number {
  if (content[startIndex] !== '[') {
    return startIndex
  }
  let braceDepth = 0
  let bracketDepth = 1
  let i = startIndex + 1
  while (i < content.length && bracketDepth > 0) {
    const ch = content[i]
    if (ch === '%' && !isEscaped(content, i)) {
      const nextNewline = content.indexOf('\n', i)
      if (nextNewline === -1) {
        return content.length
      }
      i = nextNewline + 1
      continue
    }
    if (!isEscaped(content, i)) {
      if (ch === '{') {
        braceDepth++
      } else if (ch === '}' && braceDepth > 0) {
        braceDepth--
      } else if (ch === '[' && braceDepth === 0) {
        bracketDepth++
      } else if (ch === ']' && braceDepth === 0) {
        bracketDepth--
      }
    }
    i++
  }
  return i
}

function readBracedArg(
  content: string,
  startIndex: number
): { value: string; endIndex: number } | null {
  if (content[startIndex] !== '{') {
    return null
  }
  const closeIndex = content.indexOf('}', startIndex + 1)
  if (closeIndex === -1) {
    return null
  }
  return {
    value: content.slice(startIndex + 1, closeIndex),
    endIndex: closeIndex + 1,
  }
}

function readBareInputArg(
  content: string,
  startIndex: number
): { value: string; endIndex: number } | null {
  let end = startIndex
  while (end < content.length) {
    const ch = content[end]
    if (
      ch === ' ' ||
      ch === '\t' ||
      ch === '\r' ||
      ch === '\n' ||
      ch === '%' ||
      ch === '{' ||
      ch === '}' ||
      ch === ',' ||
      ch === '\\'
    ) {
      break
    }
    end++
  }
  if (end === startIndex) {
    return null
  }
  return {
    value: content.slice(startIndex, end),
    endIndex: end,
  }
}

function normalizeCandidate(baseDir: string, ref: string, ext: string): string {
  const resolved = path.resolve(baseDir, `${ref}${ext}`)
  return resolved.startsWith('/') ? resolved.slice(1) : resolved
}

function matchesOldPath(
  rawRef: string,
  sourcePath: string,
  extensions: string[],
  oldPathMap: Map<string, string>,
  allProjectPaths?: Set<string>
): string | null {
  const ref = rawRef.trim()
  if (!ref || ref.startsWith('/') || ref.includes('\\') || ref.includes('#')) {
    return null
  }
  if (ref.includes('://')) {
    return null
  }

  const rootCandidates = extensions.map(ext =>
    normalizeCandidate('/', ref, ext)
  )
  const sourceDir = path.dirname(`/${sourcePath}`)
  const relativeCandidates =
    sourceDir !== '/'
      ? extensions.map(ext => normalizeCandidate(sourceDir, ref, ext))
      : []

  if (allProjectPaths) {
    // Follow Kpathsea order: project root wins over the referring file's folder
    for (const candidate of rootCandidates) {
      if (allProjectPaths.has(candidate)) {
        return oldPathMap.has(candidate) ? candidate : null
      }
    }
    for (const candidate of relativeCandidates) {
      if (allProjectPaths.has(candidate)) {
        return oldPathMap.has(candidate) ? candidate : null
      }
    }
    return null
  }

  for (const candidate of rootCandidates) {
    if (oldPathMap.has(candidate)) {
      return candidate
    }
  }
  for (const candidate of relativeCandidates) {
    if (oldPathMap.has(candidate)) {
      return candidate
    }
  }
  return null
}

function countLineNumber(content: string, index: number): number {
  let line = 1
  for (let i = 0; i < index; i++) {
    if (content[i] === '\n') {
      line++
    }
  }
  return line
}

function findFirstMatchInDoc(
  doc: ReferenceDoc,
  oldPathMap: Map<string, string>,
  allProjectPaths?: Set<string>
): FileReferenceMatch | null {
  const { content } = doc
  if (!content) {
    return null
  }

  // Track comment regions line by line so matches inside % comments are skipped
  const lineStarts: number[] = [0]
  for (let i = 0; i < content.length; i++) {
    if (content[i] === '\n') {
      lineStarts.push(i + 1)
    }
  }

  const isInComment = (index: number): boolean => {
    let low = 0
    let high = lineStarts.length - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (lineStarts[mid] <= index) {
        low = mid
      } else {
        high = mid - 1
      }
    }
    const lineStart = lineStarts[low]
    const prefix = content.slice(lineStart, index)
    return stripLineComment(prefix).length < prefix.length
  }

  COMMAND_PATTERN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = COMMAND_PATTERN.exec(content)) !== null) {
    const matchStart = match.index
    if (isEscaped(content, matchStart) || isInComment(matchStart)) {
      continue
    }

    const command = match[1]
    const extensions = COMMAND_EXTENSIONS[command]
    let cursor = matchStart + match[0].length

    if (command === 'includegraphics' && content[cursor] === '*') {
      cursor++
    }

    cursor = skipWhitespaceAndComments(content, cursor)
    if (command === 'includegraphics' || command === 'addbibresource') {
      while (content[cursor] === '[') {
        cursor = skipOptionalBracketArg(content, cursor)
        cursor = skipWhitespaceAndComments(content, cursor)
      }
    }

    const braced = readBracedArg(content, cursor)
    const arg =
      braced ?? (command === 'input' ? readBareInputArg(content, cursor) : null)
    if (!arg) {
      continue
    }

    const rawRefs =
      command === 'bibliography' ? arg.value.split(',') : [arg.value]

    for (const rawRef of rawRefs) {
      const matchedOldPath = matchesOldPath(
        rawRef,
        doc.path,
        extensions,
        oldPathMap,
        allProjectPaths
      )
      if (matchedOldPath) {
        const newPath = oldPathMap.get(matchedOldPath)!
        return {
          docId: doc.docId,
          path: doc.path,
          line: countLineNumber(content, matchStart),
          oldPath: matchedOldPath,
          newPath,
        }
      }
    }
  }

  return null
}

/**
 * Find project documents that still reference any of the given old paths via
 * \input, \include, \subfile, \includegraphics, \bibliography, or \addbibresource.
 * Returns at most one match (the first line) per referring document, with the
 * main document listed first.
 */
export function findFileReferences(
  docs: ReferenceDoc[],
  changes: PathChange[],
  options: {
    rootDocId?: string | null
    allProjectPaths?: Set<string>
  } = {}
): FileReferenceMatch[] {
  const activeChanges = changes.filter(c => c.oldPath !== c.newPath)
  if (activeChanges.length === 0 || docs.length === 0) {
    return []
  }

  const oldPathMap = new Map<string, string>()
  for (const change of activeChanges) {
    oldPathMap.set(change.oldPath, change.newPath)
  }

  const matches: FileReferenceMatch[] = []
  for (const doc of docs) {
    if (/\.bib$/i.test(doc.path)) {
      continue
    }
    const found = findFirstMatchInDoc(doc, oldPathMap, options.allProjectPaths)
    if (found) {
      matches.push(found)
    }
  }

  const rootDocId = options.rootDocId
  matches.sort((a, b) => {
    const aIsRoot = rootDocId != null && a.docId === rootDocId
    const bIsRoot = rootDocId != null && b.docId === rootDocId
    if (aIsRoot !== bIsRoot) {
      return aIsRoot ? -1 : 1
    }
    return a.path.localeCompare(b.path)
  })

  return matches
}
