import { isOne } from '../../../matrix-tools/frontend/js/rational'
import {
  Arrow,
  isSubstance,
  Member,
  Reaction,
  readMember,
  writtenNumber,
} from './reaction'

const ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  '%': '\\%',
  '#': '\\#',
  '&': '\\&',
  _: '\\_',
  $: '\\$',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
}
const escapeText = (text: string) =>
  text
    .replace(/[\\{}%#&_$^~]/g, ch => ESCAPES[ch])
    .replace(/°/g, '$^{\\circ}$')
    .replace(/Δ/g, '$\\Delta$')
    .replace(/[νυ]/g, '$\\nu$')

function substanceLatex(text: string) {
  try {
    const member = readMember(text)
    return isSubstance(member) ? memberLatex(member) : null
  } catch {
    return null
  }
}

/** What stands over an arrow: a formula, a temperature or plain words */
export function conditionLatex(text: string) {
  return (
    text
      // 1,2-dichloroethane is one name
      .split(/,(?!\d)|(?<!(?:^|[^\p{L}\d)\]])\d+(?:,\d+)*),/u)
      .map(part => part.trim().replace(/\s+/g, ' '))
      .filter(Boolean)
      .map(part => {
        if (/^(?:Δ|delta)$/i.test(part)) return '\\Delta'
        if (/^h\s?(?:ν|υ|v|nu)$/.test(part)) return '$h\\nu$'
        const degrees =
          /^([-+]?\d+(?:\.\d+)?)\s*(?:°\s*C|deg(?:rees?)?\s*C)$/i.exec(part)
        if (degrees) return `${degrees[1]}\\,$^{\\circ}$C`
        // "No" and "In" are more often words than elements
        const isFormula =
          /^(?:\d+\s*)?[A-Z([]/.test(part) && !/^(?:No|In|As|At|I)$/.test(part)
        const formula = isFormula && substanceLatex(part)
        // its bracket would end the condition
        if (formula && /[[\]]/.test(formula)) return `$\\ce{${formula}}$`
        return formula || `\\text{${escapeText(part)}}`
      })
      .join(', ')
  )
}

function memberLatex(member: Member) {
  if (!isSubstance(member)) {
    return member.word === 'hν' ? '$h\\nu$' : `\\text{${member.word}}`
  }
  const { coefficient, core, charge, state, mark } = member
  const size = Math.abs(charge)
  const sign = charge > 0 ? '+' : '-'
  return [
    isOne(coefficient) ? '' : writtenNumber(coefficient),
    // a # does not work in the argument of a command or on a slide
    core.replace(/\s/g, '').replace(/#/g, '\\bond{3}'),
    charge === 0 ? '' : `^${size === 1 ? '' : size}${sign}`,
    state ? `(${state})` : '',
    mark ? ` ${mark}` : '',
  ].join('')
}

function arrowLatex({ kind, above, below }: Arrow) {
  const [over, under] = [conditionLatex(above), conditionLatex(below)]
  if (under) return `${kind}[${over}][${under}]`
  return over ? `${kind}[${over}]` : kind
}

const MOST = 96

/** The argument of \ce, on lines that are not too long */
export function reactionLines({ sides, arrows }: Reaction, width = MOST) {
  const words = sides.flatMap((side, i) => [
    ...side.map((member, j) => (j > 0 ? '+ ' : '') + memberLatex(member)),
    ...(arrows[i] ? [arrowLatex(arrows[i])] : []),
  ])
  const lines = ['']
  for (const word of words) {
    const last = lines[lines.length - 1]
    if (last && last.length + word.length >= width) lines.push(word)
    else lines[lines.length - 1] = last ? `${last} ${word}` : word
  }
  return lines
}

export const reactionLatex = (reaction: Reaction) =>
  `\\ce{${reactionLines(reaction, Infinity).join(' ')}}`

export type Place = 'inline' | 'display' | 'numbered'

export function reactionCode(reaction: Reaction, place: Place, label = '') {
  const lines = reactionLines(reaction, place === 'inline' ? 90 : 86)
  const ce = `\\ce{${lines.join('\n')}}`
  if (place === 'inline') return ce
  const body = ce.replace(/\n/g, '\n        ')
  if (place === 'display') return `\\[\n    ${body}\n\\]`
  return [
    '\\begin{equation}',
    `    ${body}`,
    ...(label ? [`    \\label{${label}}`] : []),
    '\\end{equation}',
  ].join('\n')
}
