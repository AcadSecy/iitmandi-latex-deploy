import { expect } from 'chai'
import { applyEdits } from '../../../table-fit/frontend/js/latex-tokens'
import { Layout, LAYOUTS, Style } from '../../frontend/js/layouts'
import { smallEdits } from '../../frontend/js/tidy'
import { inDocument, tidyAt } from './helpers'

function random(seed: number) {
  let state = seed * 7919 + 17
  const next = () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
  const pick = <T>(list: T[]) => list[Math.floor(next() * list.length)]
  return { next, pick, chance: (share: number) => next() < share }
}

const TERMS = [
  'x',
  'a_1 x^2',
  '(a+b)^2',
  '\\frac{a}{b}',
  '(\\frac{x+1}{y})^n',
  '\\left( \\frac{1}{2} - z \\right)',
  '\\sin x',
  'sin(x)',
  '2*3',
  '[1 + (\\sum_{i=1}^{n} x_i)]',
  '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
  '|y|',
  '||v||',
  '\\int_0^1 f(t)dt',
  '\\sqrt{x = 1}',
  'f(x, y)',
  '\\text{rate \\& more}',
  'A^*',
  '\\vec{v}',
  '\\overline{a+b}',
]
const SIGNS = [' + ', ' - ', '+', ' \\cdot ', ' \\pm ', ' ']
const RELATIONS = [
  ' = ',
  '=',
  ' \\leq ',
  ' <= ',
  ' \\approx ',
  ' > ',
  ' \\implies ',
  ', \\quad ',
  ' \\not= ',
  ' := ',
]

function makeFormula(seed: number) {
  const { chance, pick } = random(seed)
  let number = 0
  const part = () => {
    let text = pick(TERMS)
    while (chance(0.55)) text += pick(SIGNS) + pick(TERMS)
    return text
  }
  const comment = () => (chance(0.1) ? ` % c${++number} = \\\\ {\n ` : '')
  const marks = () =>
    chance(0.3) ? ` ${pick(['\\label{l', '\\tag{t'])}${++number}}` : ''
  let body = part()
  while (chance(0.6)) body += comment() + pick(RELATIONS) + part()
  const kind = pick([
    '$',
    '$$',
    '\\[',
    'equation',
    'equation*',
    'align',
    'align*',
    'eqnarray',
  ])
  if (kind === '$') return `Text $${body}$. More`
  if (kind === '$$') return `$$${body}$$`
  if (kind === '\\[') return `Text\n\\[\n  ${body}\n\\]\nmore`
  if (kind.startsWith('equation')) {
    return `\\begin{${kind}}${marks()}\n  ${body}${marks()}\n\\end{${kind}}`
  }
  const middle = kind === 'eqnarray' ? '&=&' : '&='
  const rows = Array.from(
    { length: 1 + (seed % 4) },
    () =>
      `  ${chance(0.5) ? pick(TERMS) : ''} ${middle} ${part()}${chance(0.2) ? ' \\nonumber' : marks()}`
  )
  return `\\begin{${kind}}\n${rows.join(` \\\\${comment()}\n`)}\n\\end{${kind}}`
}

// What the formula says, read in another way than the tool does
const signs = (text: string) =>
  text
    .replace(/(^|[^\\])%[^\n]*/g, '$1')
    .replace(
      /\\(?:begin|end)\{(?:align|aligned|split|equation|multline|eqnarray)\*?\}/g,
      ''
    )
    .replace(
      /\\(?:label|tag)\{[^{}]*\}|\\(?:nonumber|notag|quad|left|right)(?![a-zA-Z])/g,
      ''
    )
    .replace(/\\(?:\[|\]|\\)|\{\}|[$&\s.]|\\,/g, '')

describe('the meaning of a formula', function () {
  it('is the same in every layout of many formulas', function () {
    this.timeout(60000)
    const written = new Map<string, number>()
    for (let seed = 1; seed <= 400; seed++) {
      const source = makeFormula(seed)
      const start = /^(?:\\begin\{[^{}]*\}|\$\$|Text[ \n](?:\$|\\\[))/.exec(
        source
      )!
      const at = start[0].length
      const marked = inDocument(source.slice(0, at) + '¦' + source.slice(at))
      for (const layout of LAYOUTS as readonly Layout[]) {
        for (const style of ['inline', 'display', 'numbered'] as Style[]) {
          const { result, layouts, styles, text } = tidyAt(marked, {
            layout,
            style,
            slips: [],
            outer: true,
          })
          if (layouts[layout] || styles[style]) continue
          if (layout !== 'keep' && style === 'inline') continue
          const where = `${seed} ${layout} ${style}\n${source}\n=====\n${text}`
          expect(result, where).not.to.equal(null)
          const before = marked.replace('¦', '')
          expect(signs(text), where).to.equal(signs(before))
          for (const name of ['label', 'tag', 'nonumber']) {
            const all = (code: string) =>
              (
                code.match(new RegExp(`\\\\${name}(?:\\{[^{}]*\\})?`, 'g')) ??
                []
              ).sort()
            expect(all(text), where).to.deep.equal(all(before))
          }
          for (const [comment] of before.matchAll(/% c\d+[^\n]*/g)) {
            expect(text, where).to.contain(`${comment}\n`)
          }
          expect(applyEdits(before, smallEdits(before, text)), where).to.equal(
            text
          )
          const key = `${layout} ${style}`
          written.set(key, (written.get(key) ?? 0) + 1)
        }
      }
    }
    // the formulas are of a kind that tries everything
    for (const key of [
      'keep inline',
      'keep display',
      'keep numbered',
      'steps display',
      'steps numbered',
      'split display',
      'split numbered',
      'multline numbered',
    ]) {
      expect(written.get(key) ?? 0, key).to.be.greaterThan(20)
    }
  })
})
