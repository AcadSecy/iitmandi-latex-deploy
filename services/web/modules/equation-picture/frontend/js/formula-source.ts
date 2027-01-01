import { EditorState } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { documentCommands } from '@/features/source-editor/languages/latex/document-commands'
import { documentEnvironments } from '@/features/source-editor/languages/latex/document-environments'
import { descendantsOfNodeWithType } from '@/features/source-editor/utils/tree-query'
import {
  mathAncestorOfNode,
  parseMathContainer,
} from '@/features/source-editor/utils/tree-operations/math'

/** The LaTeX without the \( \), $ $, \[ \] or equation around it */
export function withoutDelimiters(latex: string): string {
  const text = latex.trim()
  const inside =
    /^\$\$([^$]*)\$\$$/.exec(text) ??
    /^\$((?:[^$\\]|\\[^])*)\$$/.exec(text) ??
    /^\\\[((?:(?!\\\])[^])*)\\\]$/.exec(text) ??
    /^\\\(((?:(?!\\\))[^])*)\\\)$/.exec(text) ??
    /^\\begin\{(?:equation\*?|displaymath|math)\}((?:(?!\\end\{(?:equation\*?|displaymath|math)\})[^])*)\\end\{(?:equation\*?|displaymath|math)\}$/.exec(
      text
    )
  return inside ? inside[1].trim() : text
}

/** Takes away the label and the number, which belong to the page */
export function withoutNumbers(latex: string) {
  return latex
    .replace(
      /(\\\\)|\\(?:label|tag\*?)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g,
      (_, lineBreak) => lineBreak ?? ''
    )
    .replace(/\n[ \t]*(?=\n)/g, '')
    .trim()
}

function formulaAt(state: EditorState, pos: number) {
  // also just before or just after the formula
  for (const side of [0, -1, 1] as const) {
    const ancestor = mathAncestorOfNode(
      syntaxTree(state).resolveInner(pos, side)
    )
    if (!ancestor) continue
    const [math] = descendantsOfNodeWithType(ancestor, 'Math', 'Math')
    const found = math && parseMathContainer(state, math, ancestor)
    if (found) return found.content
  }
  return ''
}

/** The selected formula or the one at the cursor, or an empty string */
export function findFormula(state: EditorState) {
  const { from, to, head, empty } = state.selection.main
  const latex = empty ? '' : state.sliceDoc(from, to)
  return withoutNumbers(
    withoutDelimiters(latex.trim() ? latex : formulaAt(state, head))
  )
}

/** The commands that the project defines, as the preview of the editor has them */
export function projectDefinitions(state: EditorState) {
  const environments = state.field(documentEnvironments, false)?.items ?? []
  const commands = state.field(documentCommands, false)?.items ?? []
  return [...environments, ...commands]
    .filter(({ type, raw }) => type === 'definition' && raw)
    .map(({ raw }) => `${raw}\n`)
    .join('')
}
