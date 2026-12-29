import { Text } from '@codemirror/state'
import { RegExpCursor, SearchCursor, SearchQuery } from '@codemirror/search'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { categorizer, regexpWordTest, stringWordTest } from './search'
import { isWholeMatch, toSearchKey } from './whole-match'
import { sendSearchEvent } from '@/features/event-tracking/search-events'
import { populateEditorRedesignSegmentation } from '@/shared/hooks/use-editor-analytics'
import { FileFilter } from './file-filter'

export type Hit = {
  lineIndex: number
  matchIndex: number
  length: number
}

export type MatchedFile = {
  path: string
  lines: string[]
  hits: Hit[]
}

const toLowerCase = (string: string) => string.toLowerCase()

export const searchSnapshot = async (
  projectSnapshot: ProjectSnapshot,
  searchQuery: SearchQuery,
  // only the files it keeps are searched
  fileFilter?: FileFilter | null
) => {
  if (!searchQuery.search.trim().length) {
    return
  }

  const matchedFiles = new Map<string, MatchedFile>()

  const createCursor = (text: Text) => {
    if (searchQuery.regexp) {
      // Do not pass `test` to RegExpCursor: its multiline cursor stops
      // searching the rest of the file after the first rejected match
      return new RegExpCursor(text, searchQuery.search, {
        ignoreCase: !searchQuery.caseSensitive,
      })
    }

    return new SearchCursor(
      text,
      searchQuery.search,
      undefined,
      undefined,
      searchQuery.caseSensitive ? undefined : toLowerCase,
      searchQuery.wholeWord ? stringWordTest(text, categorizer) : undefined
    )
  }

  const wordTest =
    searchQuery.regexp && searchQuery.wholeWord
      ? regexpWordTest(categorizer)
      : undefined

  const docPaths = fileFilter
    ? projectSnapshot.getDocPaths().filter(fileFilter)
    : projectSnapshot.getDocPaths()

  const isLiteral = !searchQuery.regexp
  const literalNeedle = isLiteral
    ? toSearchKey(searchQuery.search, searchQuery.caseSensitive)
    : ''

  for (const path of docPaths) {
    const content = projectSnapshot.getDocContents(path)
    if (content) {
      if (isLiteral) {
        // Also as it is written: the search looks at one letter at a time, and
        // the forms of a whole file can put several marks in another order
        if (
          !toSearchKey(content, searchQuery.caseSensitive).includes(
            literalNeedle
          ) &&
          !content.includes(searchQuery.search)
        ) {
          continue
        }
      }
      const lines = content.split('\n')
      const text = Text.of(lines)

      const cursor = createCursor(text)

      while (!cursor.next().done) {
        const { from, to } = cursor.value
        if (isLiteral && !isWholeMatch(content.slice(from, to), searchQuery)) {
          continue
        }
        if (
          wordTest &&
          !wordTest(
            from,
            to,
            (cursor.value as { match: RegExpExecArray }).match
          )
        ) {
          continue
        }

        const matchedFile: MatchedFile = matchedFiles.get(path) ?? {
          path,
          lines,
          hits: [],
        }

        const line = text.lineAt(from)

        matchedFile.hits.push({
          lineIndex: line.number - 1,
          matchIndex: from - line.from,
          length: to - from,
        })

        matchedFiles.set(path, matchedFile)
      }
    }
  }

  const results = [...matchedFiles.values()].sort((a, b) =>
    a.path.localeCompare(b.path)
  )

  sendSearchEvent(
    'search-execute',
    populateEditorRedesignSegmentation({
      searchType: 'full-project',
      totalDocs: docPaths.length,
      totalResults: results.flatMap(file => file.hits).length,
    })
  )

  return results
}
