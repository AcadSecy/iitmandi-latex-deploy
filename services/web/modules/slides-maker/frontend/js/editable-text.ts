import type { Macro } from '../../../revision-cards/frontend/js/macros'
import {
  Inline,
  parseLatexLine,
} from '../../../revision-cards/frontend/js/latex-text'

const write = (nodes: Inline[]): string =>
  nodes
    .map(node => {
      if (node.type === 'text') return node.text
      if (node.type === 'math') return `$${node.tex}$`
      if (node.type === 'style') return write(node.children)
      return node.type === 'reference' ? node.words : ' '
    })
    .join('')

/** A title as somebody would type it: words, with formulas between $ signs */
export const editableText = (tex: string, macros: Macro[]) =>
  write(parseLatexLine(tex, macros)).replace(/\s+/g, ' ').trim()

/** Names with one person in each line */
export const editableNames = (tex: string, macros: Macro[]) =>
  tex
    .split(/\\\\|\\and(?![a-zA-Z])/)
    .map(name => editableText(name, macros))
    .filter(Boolean)
    .join('\n')
