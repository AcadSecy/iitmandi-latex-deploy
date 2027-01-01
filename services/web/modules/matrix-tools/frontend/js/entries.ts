import { isInvalidMath } from '../../../commutative-diagram/frontend/js/tikzcd-code'

export const GREEK = (
  'alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota ' +
  'kappa lambda mu nu xi pi varpi rho varrho sigma varsigma tau upsilon phi ' +
  'varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi ' +
  'Omega'
).split(' ')

export const FUNCTIONS =
  'sin cos tan cot sec csc sinh cosh tanh coth arcsin arccos arctan ln log exp'.split(
    ' '
  )

const WORDS = new Set([...GREEK, ...FUNCTIONS])

const UNICODE: Record<string, string> = {
  '−': '-',
  '–': '-',
  '·': '\\cdot ',
  '⋅': '\\cdot ',
  '×': '\\times ',
  '…': '\\dots ',
  '⋯': '\\cdots ',
  '⋮': '\\vdots ',
  '⋱': '\\ddots ',
  '∞': '\\infty ',
  '±': '\\pm ',
  '′': "'",
  '\u00a0': ' ',
  '\u2009': ' ',
  '½': '\\frac{1}{2}',
  '¼': '\\frac{1}{4}',
  '¾': '\\frac{3}{4}',
  '²': '^{2}',
  '³': '^{3}',
}
const GREEK_LETTERS: Record<string, string> = {
  α: 'alpha',
  β: 'beta',
  γ: 'gamma',
  δ: 'delta',
  ε: 'varepsilon',
  ϵ: 'epsilon',
  ζ: 'zeta',
  η: 'eta',
  θ: 'theta',
  ϑ: 'vartheta',
  ι: 'iota',
  κ: 'kappa',
  λ: 'lambda',
  μ: 'mu',
  µ: 'mu',
  ν: 'nu',
  ξ: 'xi',
  π: 'pi',
  ρ: 'rho',
  ϱ: 'varrho',
  σ: 'sigma',
  ς: 'varsigma',
  τ: 'tau',
  υ: 'upsilon',
  φ: 'varphi',
  ϕ: 'phi',
  χ: 'chi',
  ψ: 'psi',
  ω: 'omega',
  Γ: 'Gamma',
  Δ: 'Delta',
  Θ: 'Theta',
  Λ: 'Lambda',
  Ξ: 'Xi',
  Π: 'Pi',
  Σ: 'Sigma',
  Υ: 'Upsilon',
  Φ: 'Phi',
  Ψ: 'Psi',
  Ω: 'Omega',
}

const UPRIGHT = /\\(?:text|mathrm|operatorname|mbox)\{[^{}]*\}/g

/**
 * An entry as the user typed it, in tidy LaTeX: 3/4 becomes \frac{3}{4},
 * a_11 becomes a_{11}, lambda and λ become \lambda.
 */
export function tidyEntry(text: string) {
  let math = text.trim()
  const dollars = /^(\$\$?)([^$]*)\1$/.exec(math)
  if (dollars) math = dollars[2].trim()
  // upright text stays as it is
  const upright: string[] = []
  math = math.replace(UPRIGHT, text => `\ue001${upright.push(text) - 1}\ue002`)
  math = Array.from(math, ch =>
    GREEK_LETTERS[ch] ? `\\${GREEK_LETTERS[ch]}\ue000` : (UNICODE[ch] ?? ch)
  )
    .join('')
    // λx needs a space, λ-1 does not
    .replace(/\ue000(?=[a-zA-Z])/g, ' ')
    .replace(/\ue000/g, '')
  math = math.replace(/\.{3}/g, '\\dots ')
  // whole words only, and not inside upright text
  if (!/\\(?:text|mathrm|operatorname|mbox)/.test(math)) {
    math = math.replace(/\\?[a-zA-Z]+/g, word =>
      WORDS.has(word) ? `\\${word}` : word
    )
  }
  math = math
    .replace(/(^|[^\\a-zA-Z])sqrt\s*\(([^()]*)\)/g, '$1\\sqrt{$2}')
    .replace(/([_^])(\d{2,})/g, '$1{$2}')
    .replace(/([^\s^_{*])\s*\*\s*(?=[^\s*}])/g, '$1 \\cdot ')
  const fraction = /^([+-]?)\s*(\d+)\s*\/\s*(\d+)$/.exec(math.trim())
  if (fraction) {
    const [, sign, top, bottom] = fraction
    math = `${sign === '-' ? '-' : ''}\\frac{${top}}{${bottom}}`
  }
  return math
    .replace(/\s+/g, ' ')
    .replace(/ (?=[_^})\]]|$)/g, '')
    .trim()
    .replace(/\ue001(\d+)\ue002/g, (_, index) => upright[index])
}

/** Whether an entry, already tidy, can't stand in a matrix as it is */
export function isInvalidEntry(math: string) {
  return (
    isInvalidMath(math) ||
    /(^|[^\\])[&%#$]/.test(math) ||
    /\\(?:begin|end)\b/.test(math) ||
    // eslint-disable-next-line no-control-regex
    /[^\x20-\x7e]/.test(math) ||
    /[_^]\s*(?:$|[_^)}\]])/.test(math) ||
    /([_^])\s*(?:\{[^{}]*\}|\\[a-zA-Z]+|[^\\{}])\s*\1/.test(math)
  )
}
