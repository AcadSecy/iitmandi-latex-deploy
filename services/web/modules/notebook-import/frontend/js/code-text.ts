import {
  plainCode,
  TextContext,
} from '../../../text-converter/frontend/js/latex-text'

// Signs that the typewriter font lacks, as formulas
const FORMULAS: [string, string][] = [
  ['α', 'alpha'],
  ['β', 'beta'],
  ['γ', 'gamma'],
  ['δ', 'delta'],
  ['ε', 'varepsilon'],
  ['ζ', 'zeta'],
  ['η', 'eta'],
  ['θ', 'theta'],
  ['λ', 'lambda'],
  ['μ', 'mu'],
  ['µ', 'mu'],
  ['ν', 'nu'],
  ['ξ', 'xi'],
  ['π', 'pi'],
  ['ρ', 'rho'],
  ['σ', 'sigma'],
  ['τ', 'tau'],
  ['φ', 'varphi'],
  ['χ', 'chi'],
  ['ψ', 'psi'],
  ['ω', 'omega'],
  ['Γ', 'Gamma'],
  ['Δ', 'Delta'],
  ['Θ', 'Theta'],
  ['Λ', 'Lambda'],
  ['Σ', 'Sigma'],
  ['∑', 'Sigma'],
  ['Φ', 'Phi'],
  ['Ψ', 'Psi'],
  ['Ω', 'Omega'],
  ['∂', 'partial'],
  ['∇', 'nabla'],
  ['√', 'surd'],
  ['∞', 'infty'],
  ['≤', 'leq'],
  ['≥', 'geq'],
  ['≠', 'neq'],
  ['≈', 'approx'],
  ['×', 'times'],
  ['÷', 'div'],
  ['±', 'pm'],
  ['·', 'cdot'],
  ['→', 'to'],
  ['←', 'leftarrow'],
  ['↔', 'leftrightarrow'],
  ['⇒', 'Rightarrow'],
  ['∈', 'in'],
  ['•', 'bullet'],
]
const SIGNS: Record<string, string> = {
  ...Object.fromEntries(FORMULAS.map(([char, name]) => [char, `$\\${name}$`])),
  ...Object.fromEntries([...'⁰¹²³⁴⁵⁶⁷⁸⁹'].map((c, i) => [c, `$^${i}$`])),
  ...Object.fromEntries([...'₀₁₂₃₄₅₆₇₈₉'].map((c, i) => [c, `$_${i}$`])),
  '⁻': '$^-$',
  '−': '$-$',
  '°': '$^{\\circ}$',
  '█': '\\rule{.5em}{1.4ex}',
  '₹': 'Rs',
  '£': '\\pounds',
  ß: '\\ss{}',
  æ: '\\ae{}',
  Æ: '\\AE{}',
  ø: '\\o{}',
  Ø: '\\O{}',
  å: '\\aa{}',
  Å: '\\AA{}',
  ł: '\\l{}',
  '¿': "?'",
  '¡': "!'",
}
const MARKS: Record<string, string> = {
  '\u0300': '\\`',
  '\u0301': "\\'",
  '\u0302': '\\^',
  '\u0303': '\\~',
  '\u0304': '\\=',
  '\u0306': '\\u',
  '\u0307': '\\.',
  '\u0308': '\\"',
  '\u030c': '\\v',
  '\u0323': '\\d',
  '\u0327': '\\c',
}
const HINDI = /^[\u0900-\u097f]$/

function accented(char: string) {
  const [base, mark, ...more] = char.normalize('NFD')
  return /[a-zA-Z]/.test(base) && mark in MARKS && more.length === 0
    ? `${MARKS[mark]}{${base === 'i' ? '\\i' : base}}`
    : null
}

/** Code and results as listings reads them, in every engine */
export class CodeText {
  private used = new Set<string>()

  constructor(private context: TextContext) {}

  /**
   * Plain letters stay as they are. listings is told about the letters of
   * western Europe. For others a piece of LaTeX stands between (@ and @),
   * because listings has no other way with XeLaTeX and LuaLaTeX.
   */
  listing(text: string) {
    const wrap = this.context.hindi?.wrap
    let result = ''
    let latex = ''
    let hindi = ''
    const flush = () => {
      // the typewriter font has no Hindi
      if (hindi) {
        latex += `\\textnormal{${wrap ? wrap.open + hindi + wrap.close : hindi}}`
      }
      hindi = ''
      if (latex) result += `(@${latex}@)`
      latex = ''
    }
    const clean = text
      .normalize('NFC')
      // what ends a listing, or opens a piece of LaTeX, in somebody's code
      .replace(/\\end(\s*)\{lstlisting\}/g, '\\end $1{lstlisting}')
      .replace(/\(@/g, '( @')
    for (const char of clean) {
      if (/[\n -~]/.test(char)) {
        flush()
        result += char
        continue
      }
      if (this.context.hindi && HINDI.test(char)) {
        hindi += char
        continue
      }
      const sign = SIGNS[char] ?? accented(char)
      if (sign && char < '\u0100') {
        flush()
        this.used.add(`{${char}}{{${sign}}}1`)
        result += char
      } else if (sign) {
        if (hindi) flush()
        latex += sign
      } else {
        flush()
        // no font at all: a question mark, and never a lost compile
        result +=
          char === '\t'
            ? '    '
            : plainCode(char, this.context).replace(/[^ -~]/gu, '?')
      }
    }
    flush()
    return result
  }

  /** The option of listings about the letters, or null */
  literate() {
    if (this.used.size === 0) return null
    const signs = [...this.used]
    const lines: string[] = []
    for (let i = 0; i < signs.length; i += 5) {
      lines.push(`    ${signs.slice(i, i + 5).join(' ')}`)
    }
    return `literate=\n${lines.join('\n')}`
  }
}
