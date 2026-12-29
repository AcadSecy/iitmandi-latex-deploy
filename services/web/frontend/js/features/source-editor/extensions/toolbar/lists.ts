import { Command, EditorView } from '@codemirror/view'
import {
  ChangeSpec,
  EditorSelection,
  EditorState,
  Line,
  SelectionRange,
} from '@codemirror/state'
import {
  ensureSyntaxTree,
  getIndentUnit,
  IndentContext,
  indentString,
  syntaxTree,
} from '@codemirror/language'
import {
  ancestorOfNodeWithType,
  descendantsOfNodeWithType,
} from '../../utils/tree-operations/ancestors'
import { getEnvironmentName } from '../../utils/tree-operations/environments'
import { ListEnvironment } from '../../lezer-latex/latex.terms.mjs'
import { SyntaxNode } from '@lezer/common'

const wrapRangeInList = (
  state: EditorState,
  range: SelectionRange,
  environment: string,
  prefix: string
) => {
  const cx = new IndentContext(state)
  const columns = cx.lineIndent(range.from)
  const unit = getIndentUnit(state)
  const indent = indentString(state, columns)
  const itemIndent = indentString(state, columns + unit)

  const fromLine = state.doc.lineAt(range.from)
  const toLine = state.doc.lineAt(range.to)

  // TODO: merge with existing list at the same level?
  const lines: string[] = [`${indent}\\begin{${environment}}`]
  for (const line of state.doc.iterLines(fromLine.number, toLine.number + 1)) {
    let content = line.trim()
    if (content.endsWith('\\item')) {
      content += ' ' // ensure a space after \item
    }

    lines.push(`${itemIndent}${prefix}${content}`)
  }
  if (lines.length === 1) {
    lines.push(`${itemIndent}${prefix}`)
  }

  const changes = [
    {
      from: fromLine.from,
      to: toLine.to,
      insert: lines.join('\n'),
    },
  ]

  // map through the prefix
  range = EditorSelection.cursor(range.to, -1).map(state.changes(changes), 1)

  changes.push({
    from: toLine.to,
    to: toLine.to,
    insert: `\n${indent}\\end{${environment}}`,
  })

  return {
    range,
    changes,
  }
}

// The list that `find` looks for, also where the text is not parsed yet: up to
// the range, or to the end of the document while the list has no end
const parseListTree = (
  state: EditorState,
  range: SelectionRange,
  find: (tree: ReturnType<typeof syntaxTree>) => SyntaxNode | null
) => {
  const upto = Math.min(range.to + 1, state.doc.length)
  let tree = ensureSyntaxTree(state, upto, 100) ?? syntaxTree(state)
  let list = find(tree)
  if (list && !list.getChild('EndEnv') && tree.length < state.doc.length) {
    tree = ensureSyntaxTree(state, state.doc.length, 100) ?? tree
    list = find(tree)
  }
  return { tree, list }
}

// The lines of the list items a range touches, and the list they belong to.
// Lists nested in those items are only part of it when the range reaches them,
// or when `withNested` is set.
const findListItemLines = (
  state: EditorState,
  range: SelectionRange,
  withNested: boolean
) => {
  const { list } = parseListTree(state, range, tree => {
    let found = ancestorOfNodeWithType(
      tree.resolveInner(range.from),
      ListEnvironment
    )
    while (found && found.to < range.to) {
      found = ancestorOfNodeWithType(found.parent, ListEnvironment)
    }
    return found
  })

  const beginEnv = list?.getChild('BeginEnv')
  const endEnv = list?.getChild('EndEnv')
  if (!list || !beginEnv || !endEnv) {
    return null
  }

  const items: SyntaxNode[] = []
  const nestedLists: SyntaxNode[] = []
  const { from, to } = list
  list.cursor().iterate(nodeRef => {
    if (nodeRef.type.is('Item')) {
      items.push(nodeRef.node)
    } else if (
      nodeRef.type.is(ListEnvironment) &&
      (nodeRef.from !== from || nodeRef.to !== to)
    ) {
      nestedLists.push(nodeRef.node)
      return false
    }
  })

  const rangeFromLine = state.doc.lineAt(range.from)
  const firstIndex = items.findLastIndex(item => item.from <= rangeFromLine.to)
  if (firstIndex === -1) {
    return null
  }

  // a nested list that the range ends in moves as a whole
  const lastNested = nestedLists.find(
    nested => nested.from <= range.to && nested.to >= range.to
  )
  const rangeEnd = state.doc.lineAt(Math.max(range.to, lastNested?.to ?? 0)).to

  const nextItem = items.find(item => item.from > rangeEnd)
  const nextNested = nestedLists.find(nested => nested.from > rangeEnd)
  const end = Math.min(
    nextItem?.from ?? endEnv.from,
    withNested ? endEnv.from : (nextNested?.from ?? endEnv.from)
  )

  const firstLine = state.doc.lineAt(items[firstIndex].from)
  const minimumLastLine = state.doc.lineAt(rangeEnd)
  let lastLine = state.doc.lineAt(end)
  while (
    lastLine.number > minimumLastLine.number &&
    (lastLine.to >= end || lastLine.text.trim() === '')
  ) {
    lastLine = state.doc.line(lastLine.number - 1)
  }

  const beginLine = state.doc.lineAt(beginEnv.from)
  const endLine = state.doc.lineAt(endEnv.from)
  if (
    beginLine.number >= firstLine.number ||
    endLine.number <= lastLine.number
  ) {
    // the items share a line with \begin or \end
    return null
  }

  return {
    list,
    beginLine,
    endLine,
    firstLine,
    lastLine,
    nestedLists,
    isFirstItem: firstIndex === 0,
    isLastItem: !nextItem,
  }
}

const isAloneOnLine = (line: Line, command: 'begin' | 'end') =>
  new RegExp(`^\\s*\\\\${command}\\s*\\{[^{}]*}\\s*(\\[[^\\]]*]\\s*)?$`).test(
    line.text
  )

const indentListItems = (state: EditorState, range: SelectionRange) => {
  const found = findListItemLines(state, range, false)
  // LaTeX needs an item before a nested list, so the first one stays
  if (!found || found.isFirstItem) {
    return { range }
  }

  const { list, firstLine, lastLine, nestedLists } = found
  const { doc } = state

  const unit = indentString(state, getIndentUnit(state))
  const indent = /^\s*/.exec(firstLine.text)![0]

  // join the nested list just above, so that its numbering goes on
  let previousLine = doc.line(firstLine.number - 1)
  while (previousLine.text.trim() === '') {
    previousLine = doc.line(previousLine.number - 1)
  }
  const previousList = nestedLists.find(
    ({ to }) => to >= previousLine.from && to <= previousLine.to
  )
  const joinsPrevious =
    previousList !== undefined && isAloneOnLine(previousLine, 'end')

  // and the nested list just below, which belongs to the last of these items
  let nextLine = doc.line(lastLine.number + 1)
  while (nextLine.text.trim() === '') {
    nextLine = doc.line(nextLine.number + 1)
  }
  const nextList = nestedLists.find(
    ({ from }) => from >= nextLine.from && from <= nextLine.to
  )
  const joinsNext =
    nextList !== undefined &&
    isAloneOnLine(nextLine, 'begin') &&
    (!joinsPrevious ||
      (getEnvironmentName(previousList, state) ===
        getEnvironmentName(nextList, state) &&
        !nextLine.text.includes('[')))

  const environment = getEnvironmentName(list, state) ?? 'itemize'

  const changes: ChangeSpec[] = []

  if (joinsPrevious) {
    changes.push({ from: previousLine.from, to: previousLine.to + 1 })
  } else {
    const begin = joinsNext ? nextLine.text : `${indent}\\begin{${environment}}`
    changes.push({ from: firstLine.from, insert: `${begin}\n` })
  }

  for (let number = firstLine.number; number <= lastLine.number; number++) {
    const line = doc.line(number)
    if (line.text.trim() !== '') {
      changes.push({ from: line.from, insert: unit })
    }
  }

  if (joinsNext) {
    changes.push({ from: nextLine.from, to: nextLine.to + 1 })
  } else {
    const end = joinsPrevious
      ? previousLine.text
      : `${indent}\\end{${environment}}`
    changes.push({ from: lastLine.to, insert: `\n${end}` })
  }

  const changeSet = state.changes(changes)
  return { range: range.map(changeSet, 1), changes: changeSet }
}

const outdentListItems = (state: EditorState, range: SelectionRange) => {
  const found = findListItemLines(state, range, true)
  if (!found) {
    return { range }
  }

  const { beginLine, endLine, firstLine, lastLine } = found

  if (!isAloneOnLine(beginLine, 'begin') || !isAloneOnLine(endLine, 'end')) {
    return { range }
  }

  const changes: ChangeSpec[] = []

  if (found.isFirstItem) {
    // no items are left before these
    changes.push({ from: beginLine.from, to: beginLine.to + 1 })
  } else {
    // finish the list of the previous items
    changes.push({ from: firstLine.from, insert: `${endLine.text}\n` })
  }

  const unit = getIndentUnit(state)
  for (let number = firstLine.number; number <= lastLine.number; number++) {
    const line = state.doc.line(number)
    const whitespace = /^(\t| *)/.exec(line.text)![0]
    const remove = whitespace === '\t' ? 1 : Math.min(whitespace.length, unit)
    if (remove > 0) {
      changes.push({ from: line.from, to: line.from + remove })
    }
  }

  if (found.isLastItem) {
    // no items are left after these
    changes.push({ from: endLine.from - 1, to: endLine.to })
  } else {
    // start a list for the remaining items
    changes.push({ from: lastLine.to, insert: `\n${beginLine.text}` })
  }

  const changeSet = state.changes(changes)
  return { range: range.map(changeSet, 1), changes: changeSet }
}

const changeListItems =
  (change: typeof indentListItems): Command =>
  view => {
    view.dispatch(
      view.state.changeByRange(range => change(view.state, range)),
      { scrollIntoView: true, userEvent: 'input' }
    )
    return true
  }

const toggleListForRange = (
  view: EditorView,
  range: SelectionRange,
  environment: string
) => {
  const { list: ancestorNode } = parseListTree(view.state, range, tree => {
    const found = ancestorOfNodeWithType(
      tree.resolveInner(range.head, 0),
      ListEnvironment
    )
    if (found || range.empty) return found
    const wrapped = ancestorOfNodeWithType(
      tree.resolveInner(range.from, 1),
      ListEnvironment
    )
    return wrapped && wrapped.from === range.from && wrapped.to === range.to
      ? wrapped
      : null
  })

  if (ancestorNode) {
    const beginEnvNode = ancestorNode.getChild('BeginEnv')
    const endEnvNode = ancestorNode.getChild('EndEnv')

    if (beginEnvNode && endEnvNode) {
      const beginEnvNameNode = beginEnvNode
        ?.getChild('EnvNameGroup')
        ?.getChild('ListEnvName')

      const endEnvNameNode = endEnvNode
        ?.getChild('EnvNameGroup')
        ?.getChild('ListEnvName')

      if (beginEnvNameNode && endEnvNameNode) {
        const envName = view.state
          .sliceDoc(beginEnvNameNode.from, beginEnvNameNode.to)
          .trim()

        if (envName === environment) {
          const beginLine = view.state.doc.lineAt(beginEnvNode.from)
          const endLine = view.state.doc.lineAt(endEnvNode.from)

          // whether the command is the only content on this line, apart from whitespace
          const emptyBeginLine = /^\s*\\begin\{[^}]*}\s*$/.test(beginLine.text)
          const emptyEndLine = /^\s*\\end\{[^}]*}\s*$/.test(endLine.text)

          // toggle list off
          const changeSpec: ChangeSpec[] = [
            {
              from: emptyBeginLine ? beginLine.from : beginEnvNode.from,
              to: emptyBeginLine
                ? Math.min(beginLine.to + 1, view.state.doc.length)
                : beginEnvNode.to,
              insert: '',
            },
            {
              from: emptyEndLine
                ? Math.max(endLine.from - 1, 0)
                : endEnvNode.from,
              to: emptyEndLine ? endLine.to : endEnvNode.to,
              insert: '',
            },
          ]

          // items that aren't within nested list environments
          const itemNodes = descendantsOfNodeWithType(
            ancestorNode,
            'Item',
            ListEnvironment
          )

          if (itemNodes.length > 0) {
            const indentUnit = getIndentUnit(view.state)

            for (const itemNode of itemNodes) {
              const change: ChangeSpec = {
                from: itemNode.from,
                to: itemNode.to,
                insert: '',
              }

              const line = view.state.doc.lineAt(itemNode.from)

              const lineBeforeCommand = view.state.sliceDoc(
                line.from,
                itemNode.from
              )

              // if the line before the command is empty, remove one unit of indentation
              // without crossing the start of the line (tabs count as multiple columns)
              if (
                lineBeforeCommand.trim().length === 0 &&
                lineBeforeCommand.length > 0
              ) {
                const trailingSpaces = / *$/.exec(lineBeforeCommand)![0].length
                const remove = lineBeforeCommand.endsWith('\t')
                  ? 1
                  : Math.min(trailingSpaces, indentUnit)
                change.from -= remove
              }

              changeSpec.push(change)
            }
          }

          const changes = view.state.changes(changeSpec)

          return {
            range: range.map(changes),
            changes,
          }
        } else {
          // change list type
          const changeSpec: ChangeSpec[] = [
            {
              from: beginEnvNameNode.from,
              to: beginEnvNameNode.to,
              insert: environment,
            },
            {
              from: endEnvNameNode.from,
              to: endEnvNameNode.to,
              insert: environment,
            },
          ]

          const changes = view.state.changes(changeSpec)

          return {
            range: range.map(changes),
            changes,
          }
        }
      }
    }
  } else {
    // create a new list
    return wrapRangeInList(view.state, range, environment, '\\item ')
  }

  return { range }
}

export const getListItems = (node: SyntaxNode): SyntaxNode[] => {
  const items: SyntaxNode[] = []

  node.cursor().iterate(nodeRef => {
    if (nodeRef.type.is('Item')) {
      items.push(nodeRef.node)
    }
    if (nodeRef.type.is('ListEnvironment') && nodeRef.node !== node) {
      return false
    }
  })

  return items
}

export const toggleListForRanges =
  (environment: string) => (view: EditorView) => {
    view.dispatch(
      view.state.changeByRange(range =>
        toggleListForRange(view, range, environment)
      ),
      { scrollIntoView: true }
    )
  }

export const increaseListIndent = changeListItems(indentListItems)
export const decreaseListIndent = changeListItems(outdentListItems)
