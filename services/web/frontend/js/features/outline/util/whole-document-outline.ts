import path from 'path-browserify'
import { EditorState } from '@codemirror/state'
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

// A limit on the files read, in case of a very deep tree of includes
const MAX_FILES = 500

const includeArguments = ['IncludeArgument', 'InputArgument', 'SubfileArgument']

const readEntries = (content: string): FileEntry[] => {
  const state = EditorState.create({ doc: content })
  const tree = LaTeXLanguage.parser.parse(content)
  const entries: FileEntry[] = []
  const headings: FlatOutlineItem[] = []

  tree.iterate({
    enter(nodeRef) {
      if (includeArguments.includes(nodeRef.type.name)) {
        const includePath = readIncludedFilePath(content, nodeRef)
        if (includePath) {
          entries.push({ type: 'include', path: includePath })
        }
        return false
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

  return entries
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

    let cached = cache.get(docPath)
    if (!cached || cached.content !== content) {
      cached = { content, entries: readEntries(content) }
      cache.set(docPath, cached)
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

  return items
}
