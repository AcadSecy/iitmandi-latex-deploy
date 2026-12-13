import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'

export type LabelSnapshot = Pick<
  ProjectSnapshot,
  'getDocPaths' | 'getDocContents'
>

export type LabelLocation = {
  path: string
  line: number // 1-indexed
  column: number // 0-indexed
}

/**
 * The offset of the text of `\label{target}` in a LaTeX document, or null when
 * the document has no such label.
 */
export const findLabelOffset = (
  content: string,
  target: string
): number | null => {
  // only parse documents that could hold the label
  if (!target || !content.includes(target)) {
    return null
  }

  let offset: number | null = null

  LaTeXLanguage.parser.parse(content).iterate({
    enter(nodeRef) {
      if (offset !== null) {
        return false
      }

      if (nodeRef.type.is('LabelArgument')) {
        const argumentNode = nodeRef.node
          .getChild('ShortTextArgument')
          ?.getChild('ShortArg')

        if (
          argumentNode &&
          content.substring(argumentNode.from, argumentNode.to) === target
        ) {
          offset = argumentNode.from
        }

        return false
      }
    },
  })

  return offset
}

/**
 * Find the document that defines `\label{target}`, looking through every
 * editable document in the project snapshot apart from `skipPath` (the open
 * document, which the caller has already searched).
 */
export const findLabelInProject = (
  snapshot: LabelSnapshot,
  target: string,
  skipPath?: string | null
): LabelLocation | null => {
  const paths = snapshot
    .getDocPaths()
    .filter(path => path !== skipPath && !/\.bib$/i.test(path))
    .sort()

  for (const path of paths) {
    const content = snapshot.getDocContents(path)
    if (!content) {
      continue
    }

    const offset = findLabelOffset(content, target)
    if (offset !== null) {
      const before = content.substring(0, offset)
      const lineStart = before.lastIndexOf('\n') + 1
      return {
        path,
        line: before.split('\n').length,
        column: offset - lineStart,
      }
    }
  }

  return null
}
