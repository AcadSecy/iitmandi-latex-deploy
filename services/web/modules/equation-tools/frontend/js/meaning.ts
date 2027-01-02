import { isTrivia, readMath } from './math-tokens'

const SAME_SIGN: Record<string, string> = {
  leq: '<=',
  geq: '>=',
  neq: '!=',
  ll: '<<',
  gg: '>>',
  to: '->',
  Rightarrow: '=>',
  Leftrightarrow: '<=>',
  dots: '...',
  cdot: '*',
  times: '*',
  '|': '||',
}
const LAYOUT =
  /^(?:left|right|middle|[bB]igg?[lrm]?|quad|qquad|nonumber|notag|hfill|displaystyle)$/
const SPACE = /^[,;:!> ]$/
const FUNCTION =
  /^(?:sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|coth|arcsin|arccos|arctan|log|ln|lg|exp|lim|max|min|sup|inf|det|dim|ker|gcd|arg|deg|limsup|liminf)$/
const ROWS =
  /^(?:aligned|split|align\*?|equation\*?|multline\*?|multlined|eqnarray\*?|displaymath|math|gathered|gather\*?)$/

/**
 * What a formula says, without how it is laid out: its signs in their order,
 * without spaces, line breaks, & and the size of brackets. With `loose`, a slip
 * and what it is corrected to are the same too, such as sin and \sin.
 * Two formulas with the same meaning here show the same mathematics.
 */
export function meaningOf(latex: string, loose = false): string {
  const parts: string[] = []
  const tokens = readMath(latex).filter(token => !isTrivia(token))
  tokens.forEach((token, index) => {
    const { type, name, text } = token
    if (type === 'row') return
    // an empty group shows nothing
    if (type === 'open' && tokens[index + 1]?.type === 'close') return
    if (type === 'close' && tokens[index - 1]?.type === 'open') return
    // the cells of a matrix are not layout
    if (type === 'ampersand') return
    if ((type === 'begin' || type === 'end') && ROWS.test(name)) return
    if (type === 'atom' && /^(?:label|tag|hspace|mspace)$/.test(name)) return
    if (type === 'command') {
      if (LAYOUT.test(name) || SPACE.test(name)) {
        // \left. and \right. show nothing
        return
      }
      if (loose) {
        if (name in SAME_SIGN) return void parts.push(...SAME_SIGN[name])
        if (FUNCTION.test(name)) return void parts.push(...name)
      }
      parts.push(text)
      return
    }
    if (type === 'atom' && loose && name === 'text') {
      parts.push(...text.replace(/^\\text\s*\{|\}$/g, '').replace(/\s+/g, ''))
      return
    }
    if (
      text === '.' &&
      index > 0 &&
      /^(?:left|right|middle)$/.test(tokens[index - 1].name)
    ) {
      return
    }
    if (
      loose &&
      /^[xX]$/.test(text) &&
      /^\d$/.test(tokens[index - 1]?.text ?? '') &&
      /^\d$/.test(tokens[index + 1]?.text ?? '')
    ) {
      parts.push('*')
      return
    }
    // a line of code may end inside a text
    parts.push(type === 'atom' ? text.replace(/\s+/g, ' ') : text)
  })
  return parts.join(' ')
}

/** Matrices and the like, whose cells have to stay where they are */
export function cellsOf(latex: string) {
  const open: string[] = []
  let cells = ''
  for (const { type, name, text } of readMath(latex)) {
    if (type === 'begin') open.push(name)
    else if (type === 'end') open.pop()
    else if (
      (type === 'row' || type === 'ampersand') &&
      open.some(environment => !ROWS.test(environment))
    ) {
      cells += text
    }
  }
  return cells
}

/** Labels, tags, comments and references: what nothing may take away */
export const marksOf = (latex: string) =>
  readMath(latex)
    .filter(
      ({ type, name }) =>
        type === 'comment' ||
        (type === 'atom' &&
          /^(?:label|tag|ref|eqref|cref|Cref|autoref|pageref|cite[a-z]*|footnote)$/.test(
            name
          ))
    )
    .map(({ text }) => text.trim())
    .sort()
