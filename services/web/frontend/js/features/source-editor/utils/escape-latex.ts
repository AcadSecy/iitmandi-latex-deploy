const specialCharacters: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '&': '\\&',
  '%': '\\%',
  $: '\\$',
  '#': '\\#',
  _: '\\_',
  '{': '\\{',
  '}': '\\}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  // the default font has other characters in place of these three
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
}

// Signs that pdfLaTeX has no character for in text, only in math
const mathSigns: Record<string, string> = {
  '−': '-',
  '≤': '\\leq',
  '≥': '\\geq',
  '≈': '\\approx',
  '≠': '\\neq',
  '≡': '\\equiv',
  '∼': '\\sim',
  '∝': '\\propto',
  '∞': '\\infty',
  '√': '\\surd',
  '∑': '\\sum',
  '∂': '\\partial',
  '∆': '\\Delta',
  '∈': '\\in',
  '→': '\\rightarrow',
  '←': '\\leftarrow',
  '↔': '\\leftrightarrow',
  '⇒': '\\Rightarrow',
  '↑': '\\uparrow',
  '↓': '\\downarrow',
}

const greekLetters: Record<string, string> = {
  α: '\\alpha',
  β: '\\beta',
  γ: '\\gamma',
  δ: '\\delta',
  ε: '\\varepsilon',
  ζ: '\\zeta',
  η: '\\eta',
  θ: '\\theta',
  ι: '\\iota',
  κ: '\\kappa',
  λ: '\\lambda',
  μ: '\\mu',
  ν: '\\nu',
  ξ: '\\xi',
  π: '\\pi',
  ρ: '\\rho',
  ς: '\\varsigma',
  σ: '\\sigma',
  τ: '\\tau',
  υ: '\\upsilon',
  φ: '\\varphi',
  χ: '\\chi',
  ψ: '\\psi',
  ω: '\\omega',
  Γ: '\\Gamma',
  Δ: '\\Delta',
  Θ: '\\Theta',
  Λ: '\\Lambda',
  Ξ: '\\Xi',
  Π: '\\Pi',
  Σ: '\\Sigma',
  Φ: '\\Phi',
  Ψ: '\\Psi',
  Ω: '\\Omega',
}

const subscripts = '₀₁₂₃₄₅₆₇₈₉₊₋'
const superscripts = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'
const scriptCharacters = '0123456789+-'

const script = (command: string, characters: string, text: string) =>
  `$${command}{${[...text]
    .map(char => scriptCharacters[characters.indexOf(char)])
    .join('')}}$`

/**
 * Escapes the characters that have a meaning in LaTeX, so that the text is
 * printed as it is, and writes signs such as ≤ or the ₂ of CO₂ in a way that
 * every engine can print.
 */
export const escapeLatex = (text: string): string =>
  text
    .replace(/[\\&%$#_{}~^<>|]/g, char => specialCharacters[char])
    .replace(/[−≤≥≈≠≡∼∝∞√∑∂∆∈→←↔⇒↑↓]/g, char => `$${mathSigns[char]}$`)
    .replace(/[₀-₉₊₋]+/g, run => script('_', subscripts, run))
    // ¹, ² and ³ exist in every font
    .replace(/[⁰¹²³⁴-⁹⁺⁻]+/g, run =>
      /[^¹²³]/.test(run) ? script('^', superscripts, run) : run
    )
    // one or two letters are symbols; a longer run is a word in Greek
    .replace(/\p{Script=Greek}+/gu, run =>
      run.length <= 2 && [...run].every(char => char in greekLetters)
        ? `$${[...run].map(char => greekLetters[char]).join(' ')}$`
        : run
    )
