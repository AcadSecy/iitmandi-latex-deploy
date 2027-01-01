import { Formula, SUBJECTS } from './formula'

/** Letters as they are typed on a keyboard: no accents, no backslashes */
const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}|['’]/gu, '')
    .toLowerCase()

const GREEK: Record<string, string> = Object.fromEntries(
  'α alpha β beta γ gamma δ delta ε epsilon ζ zeta η eta θ theta κ kappa λ lambda μ mu ν nu ξ xi π pi ρ rho σ sigma ς sigma τ tau φ phi ϕ phi χ chi ψ psi ω omega ∞ infty ∑ sum ∫ int ∂ partial ∇ nabla √ sqrt · cdot × times − - ≤ le ≥ ge ± pm'
    .split(' ')
    .reduce<[string, string][]>(
      (pairs, item, i, all) => (i % 2 ? [...pairs, [all[i - 1], item]] : pairs),
      []
    )
)

const withNames = (text: string) =>
  [...text.toLowerCase()].map(letter => GREEK[letter] ?? letter).join('')

/** A formula without what nobody types: braces, spaces, sizes, signs of LaTeX */
export const bareMath = (tex: string) =>
  withNames(plain(tex))
    .replace(
      /\\(?:left|right|big[lr]?|mathbf|boldsymbol|mathrm|text|hat)\b/g,
      ''
    )
    .replace(/\\(?:q?quad|[,;!]|operatorname)/g, '')
    .replace(/\\[td]?frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\var(epsilon|phi)/g, '$1')
    .replace(/\\pm|\\mp/g, '±')
    .replace(/±/g, 'pm')
    .replace(/[\s\\{}]/g, '')

type Entry = {
  formula: Formula
  name: string
  names: string[]
  words: string[]
  other: string[]
  math: string
}

const split = (text: string) =>
  plain(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

const subjectName = new Map<string, string>(
  SUBJECTS.map(({ id, name }) => [id, name])
)

const entries = new WeakMap<Formula, Entry>()
function entryOf(formula: Formula) {
  let entry = entries.get(formula)
  if (!entry) {
    const { name, words = '', subject, where, holds = '', tex } = formula
    // the typed form of a sum or difference is one of the two
    const math = bareMath(tex)
    entry = {
      formula,
      name: plain(name),
      names: split(name),
      words: [...split(words), ...split(subjectName.get(subject) ?? '')],
      other: split(`${where} ${holds}`.replace(/\$[^$]*\$/g, ' ')),
      math: [
        math,
        math.replaceAll('pm', '+').replaceAll('mp', '-'),
        math.replaceAll('pm', '-').replaceAll('mp', '+'),
        ...words.split(',').map(bareMath),
      ].join(' '),
    }
    entries.set(formula, entry)
  }
  return entry
}

/** Whether two words differ by one letter: changed, missing or swapped */
export function almost(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const restA = a.slice(i)
  const restB = b.slice(i)
  return (
    restA.slice(1) === restB.slice(1) ||
    restA.slice(1) === restB ||
    restA === restB.slice(1) ||
    (restA[0] === restB[1] &&
      restA[1] === restB[0] &&
      restA.slice(2) === restB.slice(2))
  )
}

const starts = (list: string[], word: string) =>
  list.some(item => item.startsWith(word))

// Words of a question that say nothing about the formula
const SMALL = new Set(
  'a an the of for in on and or to formula formulas equation law rule theorem what is'.split(
    ' '
  )
)

function scoreOf(
  entry: Entry,
  query: string,
  words: string[],
  math: string,
  loose: boolean
) {
  let score = 0
  if (entry.name === query) score += 100
  else if (entry.name.startsWith(query)) score += 50
  const inMath = math !== '' && entry.math.includes(math)
  if (inMath) score += 60 + (entry.math.startsWith(math) ? 20 : 0)
  let found = true
  for (const word of words) {
    if (entry.names.includes(word)) score += 12
    else if (starts(entry.names, word)) score += 9
    else if (entry.words.includes(word)) score += 7
    else if (starts(entry.words, word)) score += 5
    else if (word.length > 2 && starts(entry.other, word)) score += 2
    else if (
      loose &&
      word.length > 3 &&
      [...entry.names, ...entry.words].some(
        item =>
          almost(item, word) ||
          (item.length > word.length &&
            almost(item.slice(0, word.length), word))
      )
    ) {
      score += 1
    } else {
      found = false
    }
  }
  return (found && words.length > 0) || inMath ? score : 0
}

/** The formulas that fit what was typed, the best first */
export function searchFormulas(formulas: Formula[], typed: string): Formula[] {
  const query = plain(typed).trim()
  if (!query) return formulas
  const all = split(withNames(query))
  const useful = all.filter(word => !SMALL.has(word))
  const words = useful.length > 0 ? useful : all
  // words alone are no formula
  const isMath = /[\\=+^_()/|\u0370-\u03ff\u2200-\u22ff]/.test(typed)
  const math = isMath ? bareMath(typed) : ''
  for (const loose of [false, true]) {
    const found = formulas
      .map(formula => ({
        formula,
        score: scoreOf(entryOf(formula), query, words, math, loose),
      }))
      .filter(({ score }) => score > 0)
    if (found.length > 0) {
      return found
        .sort((a, b) => b.score - a.score)
        .map(({ formula }) => formula)
    }
  }
  return []
}
