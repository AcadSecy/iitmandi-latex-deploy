import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState, SelectionRange } from '@codemirror/state'
import type { SyntaxNode } from '@lezer/common'

const PARSE_MS = 200

const MATH = [
  '$MathContainer',
  'EquationEnvironment',
  'EquationArrayEnvironment',
]

// Places whose text isn't printed as it stands, or whose meaning depends on
// where it is used, such as the body of a macro
const NOT_PROSE = [
  'DefinitionArgument',
  'LabelArgument',
  'RefArgument',
  'BibKeyArgument',
  'BibliographyArgument',
  'BibliographyStyleArgument',
  'OptionalArgument',
  'EnvNameGroup',
]

// The same for places whose delimiters are not part of the node
const NOT_PROSE_CONTENT = [
  'Comment',
  'VerbatimContent',
  'VerbContent',
  'LstInlineContent',
  'LiteralArgContent',
  'SpaceDelimitedLiteralArgContent',
  'TikzPictureContent',
]

const isOneOf = (node: SyntaxNode, types: string[]) =>
  types.some(type => node.type.is(type))

/** Whether LaTeX sets what stands at `pos` as normal text, not as math */
function isProse(state: EditorState, pos: number) {
  const tree =
    ensureSyntaxTree(state, state.doc.length, PARSE_MS) ?? syntaxTree(state)
  let inDocument = false
  for (
    let node: SyntaxNode | null = tree.resolveInner(pos, -1);
    node;
    node = node.parent
  ) {
    if (node.type.is('CtrlSeq') && pos < node.to) return false
    // \text{…} is normal text again, also inside math
    if (node.type.is('MathTextCommand')) {
      const arg = node.getChild('TextArgument')
      if (arg && arg.from < pos && pos < arg.to) return true
      continue
    }
    if (isOneOf(node, MATH)) {
      const isAfter =
        pos === node.to &&
        /(\$|\\\)|\\\]|\})$/.test(state.sliceDoc(node.from, pos))
      if (!isAfter || pos - node.from < 2) return false
    }
    if (pos < node.to && isOneOf(node, NOT_PROSE)) return false
    if (isOneOf(node, NOT_PROSE_CONTENT)) return false
    if (node.type.is('DocumentEnvironment')) inDocument = true
  }
  // A chapter has no document environment. In a main file, whatever is outside
  // it isn't printed.
  return (
    inDocument ||
    !/\\documentclass|\\begin\{document\}/.test(state.doc.toString())
  )
}

/**
 * The change that puts a symbol of the palette in the place of `range`. In
 * normal text it needs math around it, and a letter that follows it must not
 * become part of its name.
 */
export function insertSymbol(
  state: EditorState,
  range: SelectionRange,
  command: string
) {
  const { from, to } = range
  const followedByLetter =
    /[a-z]$/i.test(command) && /^[a-z]/i.test(state.sliceDoc(to, to + 1))
  const insert = isProse(state, from)
    ? `\\(${command}\\)`
    : command + (followedByLetter ? ' ' : '')
  return {
    range: EditorSelection.cursor(from + insert.length),
    changes: { from, to, insert },
  }
}
