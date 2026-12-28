import { isolateHistory } from '@codemirror/commands'
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { EditorState, Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

// Signs that people type in an ordinary sentence and that LaTeX does not print:
// "%" hides the rest of the line, the others stop with an error.
const SIGNS = new Set(['%', '&', '#', '_'])

// Arguments that hold running text. In every other one (a file name, a label,
// a citation key, an address, a definition) the sign belongs there as typed.
const TEXT_ARGUMENTS = new Set([
  'TextArgument',
  'SectioningArgument',
  'ShortTextArgument',
  'ShortArg',
  'LongArg',
])

const NOT_TEXT =
  /^(?:Comment|UnknownCommand|Math|InlineMath|DisplayMath|ParenMath|BracketMath|DollarMath|Equation(?:Array)?Environment|VerbatimEnvironment|TikzPictureEnvironment|VerbContent|LstInlineContent|NewCommand|RenewCommand|NewEnvironment|RenewEnvironment|Def|Let)$/

// Environments, also ones that the editor has no name for, where "&" goes to
// the next column
const COLUMNS = /tab|tblr|array|matrix|align|cases|split|gather/i

// Whether a sign typed at this place would be part of a sentence
export function isRunningText(
  state: EditorState,
  pos: number,
  sign: string
): boolean {
  const tree = ensureSyntaxTree(state, pos, 50) ?? syntaxTree(state)
  let inDocument = false
  for (
    let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(
      pos,
      -1
    );
    node;
    node = node.parent
  ) {
    const { name, type } = node
    // The position right after the closing brace is outside the argument
    if (node.to === pos && /Argument$/.test(name)) continue
    if (NOT_TEXT.test(name) || type.is('$MathContainer')) return false
    if (/Argument$/.test(name) && !TEXT_ARGUMENTS.has(name)) return false
    if (name === 'DocumentEnvironment') inDocument = true
    if (sign === '&' && type.is('$Environment')) {
      if (name === 'TabularEnvironment') return false
      const begin = state.sliceDoc(node.from, Math.min(node.from + 60, node.to))
      const environment = /^\\begin\s*\{([^}]*)\}/.exec(begin)?.[1]
      if (environment && COLUMNS.test(environment)) return false
    }
  }
  // A chapter in a file of its own has no \begin{document}
  return inDocument || !/\\documentclass\b/.test(state.sliceDoc(0, pos))
}

// Pasted text is escaped already (paste-html.ts). This does the same for what
// is typed, so that "50% done" and "Q & A" are printed. The backslash is a step
// of its own for Undo: one Ctrl+Z leaves the bare sign for those who mean it.
export const typedSigns: Extension = EditorView.inputHandler.of(
  (view, from, to, text) => {
    if (!SIGNS.has(text) || view.composing || view.state.readOnly) return false
    if (view.state.selection.ranges.length !== 1) return false
    const line = view.state.doc.lineAt(from)
    const before = view.state.sliceDoc(line.from, from)
    if (/(?:^|[^\\])(?:\\\\)*\\$/.test(before)) return false // "\" is typed already
    if (text === '%' && !before.trim()) return false // a comment of its own
    if (!isRunningText(view.state, from, text)) return false
    view.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length },
      userEvent: 'input.type',
      scrollIntoView: true,
    })
    view.dispatch({
      changes: { from, insert: '\\' },
      userEvent: 'input.type',
      annotations: isolateHistory.of('full'),
    })
    return true
  }
)
