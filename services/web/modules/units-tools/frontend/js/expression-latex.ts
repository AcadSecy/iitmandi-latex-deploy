import type { Expression, FunctionName } from './expression'

const GREEK =
  /^(?:alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Sigma|Phi|Psi|Omega)$/
const GREEK_SIGNS: Record<string, string> = Object.fromEntries(
  (
    'α alpha β beta γ gamma δ delta ε varepsilon ζ zeta η eta θ theta ι iota ' +
    'κ kappa λ lambda μ mu µ mu ν nu ξ xi ρ rho σ sigma τ tau υ upsilon φ varphi ' +
    'χ chi ψ psi ω omega Γ Gamma Δ Delta Θ Theta Λ Lambda Ξ Xi Σ Sigma Φ Phi Ψ Psi Ω Omega'
  )
    .split(' ')
    .reduce<[string, string][]>(
      (pairs, word, i, words) =>
        i % 2 ? pairs : [...pairs, [word, words[i + 1]]],
      []
    )
)

const isPlain = (text: string) => /^[a-zA-Z\d]+$/.test(text)
const upright = (text: string) =>
  isPlain(text) ? `\\mathrm{${text}}` : `\\text{${text}}`

function letter(text: string): string {
  if (GREEK.test(text)) return `\\${text}`
  const change = /^(?:Delta|Δ|∆)(.+)$/.exec(text)
  if (change) return `\\Delta ${letter(change[1])}`
  const signs = [...text]
  if (signs.length === 1) {
    return GREEK_SIGNS[text]
      ? `\\${GREEK_SIGNS[text]}`
      : isPlain(text)
        ? text
        : upright(text)
  }
  return upright(text)
}

/** R1 as R_{1}, L_eff with an upright index, theta as a Greek letter */
export function nameLatex(name: string) {
  const [, whole, primes] = /^(.*?)('*)$/.exec(name)!
  const parts = whole.split('_')
  const digits = /^(\D+?)(\d+)$/.exec(parts[0])
  const indexes = [...(digits ? [digits[2]] : []), ...parts.slice(1)]
  const base = letter(digits ? digits[1] : parts[0])
  if (indexes.length === 0) return base + primes
  const index = indexes
    .map(part => (/^(?:\d+|[a-z])$/i.test(part) ? part : letter(part)))
    .join(',')
  const short = index.length === 1 ? index : `{${index}}`
  return `${base}${primes}_${short}`
}

const NAMES: Partial<Record<FunctionName, string>> = {
  asin: '\\arcsin',
  acos: '\\arccos',
  atan: '\\arctan',
  log10: '\\log_{10}',
}

/** How tightly an expression holds together: a sum the least */
const strength = (one: Expression) => {
  switch (one.type) {
    case 'sum':
    case 'difference':
      return 1
    case 'minus':
      return 2
    case 'product':
      return 3
    case 'quotient':
      return one.a.type === 'minus' ? 2 : 4
    default:
      return 5
  }
}

/** Shows a name as its value, for the line with the numbers put in */
export type ShowName = (name: string) => string

const numberLatex = (text: string) => {
  const [digits, power] = text.toLowerCase().split('e')
  const plain = digits.replace(/^\./, '0.').replace(/\.$/, '')
  return power ? `${plain} \\times 10^{${Number(power)}}` : plain
}

export function expressionLatex(
  one: Expression,
  showName: ShowName = nameLatex
): string {
  const show = (part: Expression) => expressionLatex(part, showName)
  const inBrackets = (part: Expression, least: number) =>
    strength(part) < least ? `\\left( ${show(part)} \\right)` : show(part)
  switch (one.type) {
    case 'number':
      return numberLatex(one.text)
    case 'constant':
      return one.name === 'pi' ? '\\pi' : '\\mathrm{e}'
    case 'name':
      return showName(one.name)
    case 'minus':
      return `-${inBrackets(one.of, 3)}`
    case 'sum':
      return `${show(one.a)} + ${inBrackets(one.b, one.b.type === 'minus' ? 3 : 1)}`
    case 'difference':
      return `${show(one.a)} - ${inBrackets(one.b, 3)}`
    case 'product': {
      const left = inBrackets(one.a, one.a.type === 'minus' ? 2 : 3)
      const right = inBrackets(one.b, 3)
      // 2 · 3 and x · 10^3 need a sign between them
      const startsWithNumber = /^(?:[\d.]|\\times)/.test(right)
      const isNamed = showName === nameLatex
      const sign = startsWithNumber || !isNamed ? ' \\times ' : ' '
      return `${left}${sign}${right}`
    }
    case 'quotient': {
      const { a, b } = one
      return a.type === 'minus'
        ? `-\\frac{${show(a.of)}}{${show(b)}}`
        : `\\frac{${show(a)}}{${show(b)}}`
    }
    case 'function': {
      const inner = show(one.of)
      if (one.name === 'sqrt') return `\\sqrt{${inner}}`
      if (one.name === 'abs') return `\\left| ${inner} \\right|`
      // a fraction up there would be tiny
      if (one.name === 'exp' && inner.includes('\\frac')) {
        return `\\exp\\left( ${inner} \\right)`
      }
      if (one.name === 'exp') return `\\mathrm{e}^{${inner}}`
      const name = NAMES[one.name] ?? `\\${one.name}`
      const isTall = /\\frac|\\left/.test(inner)
      return isTall ? `${name}\\left( ${inner} \\right)` : `${name}(${inner})`
    }
    case 'power': {
      const index = show(one.b)
      const { a } = one
      // sin^2(x), and not (sin(x))^2
      if (
        a.type === 'function' &&
        /^(?:a?(?:sin|cos|tan)h?|ln|log10)$/.test(a.name) &&
        /^\d$/.test(index)
      ) {
        const call = show(a)
        const at = call.search(/\(|\\left/)
        return `${call.slice(0, at)}^{${index}}${call.slice(at)}`.replace(
          /\^\{(\d)\}/,
          '^$1'
        )
      }
      const shownBase = show(a)
      const isAtom =
        a.type === 'constant' ||
        (a.type === 'function' && a.name === 'abs') ||
        (a.type === 'number' && !shownBase.includes('times')) ||
        // L, T_{1}, 2.007 and (-3), but not \Delta T and 30^\circ
        (a.type === 'name' &&
          /^(?:\\?[a-zA-Z]+(?:_(?:\w|\{[^{}]*\}))?|[\d.]+|\([^()]*\))$/.test(
            shownBase
          ))
      const base = isAtom ? shownBase : `\\left( ${shownBase} \\right)`
      return `${base}^${/^[\d\w]$/.test(index) ? index : `{${index}}`}`
    }
  }
}
