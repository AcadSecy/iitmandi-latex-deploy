import path from 'path-browserify'
import { EditorState } from '@codemirror/state'
import { NodeType, Tree, TreeFragment } from '@lezer/common'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  enterNode,
  FlatOutlineItem,
} from '@/features/source-editor/utils/tree-operations/outline'
import {
  IncludedFileSnapshot,
  readIncludedFilePath,
} from '@/features/source-editor/utils/walk-included-files'

export type WholeDocumentOutlineItem = {
  level: number
  title: string
  line: number // in its own file
  path: string // the file that holds the heading
}

type FileEntry =
  | { type: 'heading'; level: number; title: string; line: number }
  | { type: 'include'; path: string }

// The headings and \include, \input and \subfile commands of each file, by
// path, so that unchanged files are not parsed again
export type WholeDocumentOutlineCache = Map<
  string,
  { content: string; entries: FileEntry[] }
>

// Keep only the most recently parsed file's syntax tree per cache so edits
// to the open file can reuse Lezer fragments without holding trees for every
// included file in memory.
const lastParsedTrees = new WeakMap<
  WholeDocumentOutlineCache,
  { path: string; content: string; tree: Tree }
>()

// A limit on the files read, in case of a very deep tree of includes
const MAX_FILES = 500

const includeArguments = new Set([
  'IncludeArgument',
  'InputArgument',
  'SubfileArgument',
])
const ignoredOutlineNodeTypes = new WeakSet<NodeType>()

const findSingleChange = (prev: string, next: string) => {
  const minLen = Math.min(prev.length, next.length)
  let prefix = 0
  while (
    prefix < minLen &&
    prev.charCodeAt(prefix) === next.charCodeAt(prefix)
  ) {
    prefix++
  }
  let suffix = 0
  const maxSuffix = minLen - prefix
  while (
    suffix < maxSuffix &&
    prev.charCodeAt(prev.length - 1 - suffix) ===
      next.charCodeAt(next.length - 1 - suffix)
  ) {
    suffix++
  }
  return {
    fromA: prefix,
    toA: prev.length - suffix,
    fromB: prefix,
    toB: next.length - suffix,
  }
}

const parseWithReuse = (
  content: string,
  prev?: { content: string; tree: Tree }
): Tree => {
  if (!prev) {
    return LaTeXLanguage.parser.parse(content)
  }
  const change = findSingleChange(prev.content, content)
  if (change.fromA === 0 && change.toA === prev.content.length) {
    return LaTeXLanguage.parser.parse(content)
  }
  const fragments = TreeFragment.applyChanges(TreeFragment.addTree(prev.tree), [
    change,
  ])
  return LaTeXLanguage.parser.parse(content, fragments)
}

const readEntries = (
  content: string,
  prev?: { content: string; tree: Tree }
): { entries: FileEntry[]; tree: Tree; normalized: string } => {
  // EditorState normalizes CRLF and CR to LF, so the syntax tree must be parsed
  // from the same normalized text to keep node positions in bounds.
  const normalized = content.includes('\r')
    ? content.replace(/\r\n|\r/g, '\n')
    : content
  const state = EditorState.create({ doc: normalized })
  const tree = parseWithReuse(normalized, prev)
  const entries: FileEntry[] = []
  const headings: FlatOutlineItem[] = []

  tree.iterate({
    enter(nodeRef) {
      if (ignoredOutlineNodeTypes.has(nodeRef.type)) {
        return
      }
      if (includeArguments.has(nodeRef.type.name)) {
        const includePath = readIncludedFilePath(normalized, nodeRef)
        if (includePath) {
          entries.push({ type: 'include', path: includePath })
        }
        return false
      }
      if (
        !nodeRef.type.is('SectioningCommand') &&
        !nodeRef.type.is('$Environment')
      ) {
        ignoredOutlineNodeTypes.add(nodeRef.type)
        return
      }

      const count = headings.length
      const result = enterNode(state, nodeRef, headings, () => true)
      if (headings.length > count) {
        const { level, title, line } = headings[headings.length - 1]
        entries.push({ type: 'heading', level, title, line })
      }
      return result
    },
  })

  return { entries, tree, normalized }
}

/**
 * The headings of the main file and of every file it pulls in with \include,
 * \input or \subfile, in compile order. Included paths are resolved like the
 * word count does: from the project root, then from the including file's
 * folder. A file that includes itself, directly or not, is not followed again.
 */
export const buildWholeDocumentOutline = (
  snapshot: IncludedFileSnapshot,
  rootPath: string,
  cache: WholeDocumentOutlineCache = new Map()
): WholeDocumentOutlineItem[] => {
  const items: WholeDocumentOutlineItem[] = []
  // the files being visited, for detecting include cycles
  const visiting = new Set<string>()
  // every file reached in this walk, so removed or unincluded files can be dropped from the cache
  const visited = new Set<string>()
  let filesRead = 0

  const walk = (filePath: string, basePath: string) => {
    const docPath = snapshot.locateFile(filePath, basePath)
    if (!docPath || visiting.has(docPath) || filesRead >= MAX_FILES) {
      return
    }

    const content = snapshot.getDocContents(docPath)
    if (content == null) {
      return
    }
    filesRead++
    visited.add(docPath)

    let cached = cache.get(docPath)
    if (!cached || cached.content !== content) {
      const last = lastParsedTrees.get(cache)
      const prev = last?.path === docPath ? last : undefined
      const parsed = readEntries(content, prev)
      cached = { content, entries: parsed.entries }
      cache.set(docPath, cached)
      lastParsedTrees.set(cache, {
        path: docPath,
        content: parsed.normalized,
        tree: parsed.tree,
      })
    }

    // locateFile expects an absolute folder as its base path
    const docDir = path.dirname(`/${docPath}`)

    visiting.add(docPath)
    for (const entry of cached.entries) {
      if (entry.type === 'include') {
        walk(entry.path, docDir)
      } else {
        items.push({
          level: entry.level,
          title: entry.title,
          line: entry.line,
          path: docPath,
        })
      }
    }
    visiting.delete(docPath)
  }

  walk(rootPath, '/')

  if (filesRead < MAX_FILES) {
    for (const key of cache.keys()) {
      if (!visited.has(key)) {
        cache.delete(key)
      }
    }
    const last = lastParsedTrees.get(cache)
    if (last && !visited.has(last.path)) {
      lastParsedTrees.delete(cache)
    }
  }

  return items
}
