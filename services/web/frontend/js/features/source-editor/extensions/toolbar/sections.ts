import { EditorSelection, EditorState, SelectionRange } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { ancestorOfNodeWithType } from '../../utils/tree-operations/ancestors'
import { SyntaxNode } from '@lezer/common'

export const findCurrentSectionHeadingLevel = (state: EditorState) => {
  const selections = state.selection.ranges.map(range =>
    rangeInfo(state, range)
  )
  const currentLevels = new Set(selections.map(item => item.level))

  return currentLevels.size === 1 ? selections[0] : null
}

type RangeInfo = {
  range: SelectionRange
  command?: SyntaxNode
  ctrlSeq?: SyntaxNode
  level: string
}

export const rangeInfo = (
  state: EditorState,
  range: SelectionRange,
  ensure = false
): RangeInfo => {
  const tree = ensure
    ? (ensureSyntaxTree(state, Math.min(range.to + 1, state.doc.length), 100) ??
      syntaxTree(state))
    : syntaxTree(state)

  const fromNode = tree.resolveInner(range.from, 1)
  const fromAncestor = ancestorOfNodeWithType(fromNode, 'SectioningCommand')

  const toNode = tree.resolveInner(range.to, -1)
  const toAncestor = ancestorOfNodeWithType(toNode, 'SectioningCommand')

  const command = fromAncestor ?? toAncestor

  // from and to are both outside section heading
  if (!command) {
    return { range, level: 'text' }
  }

  if (fromAncestor && toAncestor) {
    // from and to are inside different section headings
    if (fromAncestor !== toAncestor) {
      return { range, level: 'text' }
    }
  } else {
    // the range isn't empty and only one end is inside a section heading
    if (!range.empty) {
      return { range, level: 'text' }
    }
  }

  const ctrlSeq = command.firstChild
  if (!ctrlSeq) {
    return { range, level: 'text' }
  }

  const level = state.sliceDoc(ctrlSeq.from + 1, ctrlSeq.to).trim()

  return { command, ctrlSeq, level, range }
}

const lineCommentStart = (state: EditorState, pos: number): number | null => {
  const line = state.doc.lineAt(pos)
  const tree = ensureSyntaxTree(state, line.to, 100) ?? syntaxTree(state)
  let commentStart: number | null = null
  tree.iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      if (
        node.type.is('Comment') &&
        node.from >= line.from &&
        (commentStart === null || node.from < commentStart)
      ) {
        commentStart = node.from
        return false
      }
    },
  })
  return commentStart
}

const rangeTouchesComment = (
  state: EditorState,
  range: SelectionRange
): boolean => {
  const lineFrom = state.doc.lineAt(range.from).from
  const tree = ensureSyntaxTree(state, range.to, 100) ?? syntaxTree(state)
  let found = false
  tree.iterate({
    from: lineFrom,
    to: range.to,
    enter(node) {
      if (
        node.type.is('Comment') &&
        node.from >= lineFrom &&
        node.from < range.to
      ) {
        found = true
        return false
      }
    },
  })
  return found
}

export const setSectionHeadingLevel = (view: EditorView, level: string) => {
  view.dispatch(
    view.state.changeByRange(range => {
      const info = rangeInfo(view.state, range, true)

      if (level === info.level) {
        return { range }
      }

      if (level === 'text' && info.command) {
        // remove
        const argument = info.command.getChild('SectioningArgument')
        if (argument) {
          const contentEnd =
            argument.getChild('CloseBrace')?.from ?? argument.to
          const content = view.state.sliceDoc(argument.from + 1, contentEnd)
          // map through the prefix only
          const changedRange = range.map(
            view.state.changes([
              { from: info.command.from, to: argument.from + 1, insert: '' },
            ]),
            1
          )
          // the closing brace goes too, so a cursor after it moves to the end of
          // the title
          const end = info.command.from + content.length
          return {
            range: EditorSelection.range(
              Math.min(changedRange.anchor, end),
              Math.min(changedRange.head, end)
            ),
            changes: [
              {
                from: info.command.from,
                to: info.command.to,
                insert: content,
              },
            ],
          }
        }
        return { range }
      } else if (info.level === 'text') {
        // add
        const insert = {
          prefix: `\\${level}{`,
          suffix: '}',
        }

        const originalRange = range
        const line = view.state.doc.lineAt(range.anchor)
        if (range.empty) {
          // expand range to cover the line, excluding any trailing comment
          const commentStart = lineCommentStart(view.state, range.anchor)
          let lineEnd = line.to
          if (commentStart !== null) {
            lineEnd =
              line.from +
              view.state.sliceDoc(line.from, commentStart).trimEnd().length
            if (
              view.state.sliceDoc(line.from, lineEnd).trim().length === 0 ||
              originalRange.from >= commentStart
            ) {
              return { range: originalRange }
            }
          }
          range = EditorSelection.range(line.from, lineEnd)
        } else {
          if (
            rangeTouchesComment(view.state, range) ||
            /\n[ \t]*\n/.test(view.state.sliceDoc(range.from, range.to))
          ) {
            return { range: originalRange }
          }
          if (range.from !== line.from) {
            insert.prefix = '\n' + insert.prefix
          }

          if (range.to !== line.to) {
            insert.suffix += '\n'
          }
        }

        const content = view.state.sliceDoc(range.from, range.to)

        // map through the prefix only
        const changedRange = originalRange.map(
          view.state.changes([
            { from: range.from, insert: `${insert.prefix}` },
          ]),
          1
        )

        return {
          range: changedRange,
          // create a single change, including the content
          changes: [
            {
              from: range.from,
              to: range.to,
              insert: `${insert.prefix}${content}${insert.suffix}`,
            },
          ],
        }
      } else {
        // change
        if (!info.ctrlSeq) {
          return { range }
        }

        const changes = view.state.changes([
          {
            from: info.ctrlSeq.from + 1,
            to: info.ctrlSeq.to,
            insert: level,
          },
        ])

        return {
          range: range.map(changes),
          changes,
        }
      }
    }),
    { scrollIntoView: true }
  )
}
