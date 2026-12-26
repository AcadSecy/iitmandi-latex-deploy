// Text and formulas from the worker, made safe for a LaTeX draft.
//
// The worker reads an untrusted file, so what it says is untrusted too. Text
// is escaped character by character and can never become a command. Formulas
// may use only the commands listed here, none of which can read or write a
// file, define a command or leave the formula.

const SPECIAL = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  '#': '\\#',
  $: '\\$',
  '%': '\\%',
  '&': '\\&',
  _: '\\_',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
}

// Characters that pdfLaTeX with T1 and TS1 typesets as they are, besides
// printable ASCII: Latin-1, Latin Extended-A except the nine that pdfLaTeX
// reports as "not set up for use with LaTeX" (checked with TeX Live 2023),
// and common punctuation.
const LATIN_EXTENDED_MISSING = new Set([
  0x0126, 0x0127, 0x0138, 0x013f, 0x0140, 0x0149, 0x0166, 0x0167, 0x017f,
])
const PUNCTUATION = new Set('–—‘’‚“”„†‡•…‰‹›€™')

const REPLACE = {
  '\u00a0': '~',
  '\u00ad': '\\-',
  '\u2002': ' ',
  '\u2003': ' ',
  '\u2009': '\\,',
  '\u202f': '\\,',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2212': '\\ensuremath{-}',
}

const MATH = {
  '≤': '\\le',
  '≥': '\\ge',
  '≠': '\\neq',
  '≈': '\\approx',
  '≡': '\\equiv',
  '∼': '\\sim',
  '≃': '\\simeq',
  '≅': '\\cong',
  '∝': '\\propto',
  '∞': '\\infty',
  '∑': '\\sum',
  '∏': '\\prod',
  '∫': '\\int',
  '∬': '\\iint',
  '∮': '\\oint',
  '√': '\\surd',
  '∂': '\\partial',
  '∇': '\\nabla',
  '∈': '\\in',
  '∉': '\\notin',
  '∋': '\\ni',
  '⊂': '\\subset',
  '⊃': '\\supset',
  '⊆': '\\subseteq',
  '⊇': '\\supseteq',
  '∪': '\\cup',
  '∩': '\\cap',
  '∧': '\\wedge',
  '∨': '\\vee',
  '∀': '\\forall',
  '∃': '\\exists',
  '∄': '\\nexists',
  '∅': '\\emptyset',
  '→': '\\to',
  '←': '\\leftarrow',
  '↔': '\\leftrightarrow',
  '⇒': '\\Rightarrow',
  '⇐': '\\Leftarrow',
  '⇔': '\\Leftrightarrow',
  '↦': '\\mapsto',
  '⋅': '\\cdot',
  '∘': '\\circ',
  '∗': '\\ast',
  '⊕': '\\oplus',
  '⊗': '\\otimes',
  '⊥': '\\perp',
  '∥': '\\parallel',
  '∠': '\\angle',
  '′': '\\prime',
  '″': '\\prime\\prime',
  '⟨': '\\langle',
  '⟩': '\\rangle',
  '‖': '\\|',
  '∓': '\\mp',
  '⌊': '\\lfloor',
  '⌋': '\\rfloor',
  '⌈': '\\lceil',
  '⌉': '\\rceil',
  ℝ: '\\mathbb{R}',
  ℕ: '\\mathbb{N}',
  ℤ: '\\mathbb{Z}',
  ℚ: '\\mathbb{Q}',
  ℂ: '\\mathbb{C}',
  ℏ: '\\hbar',
  ℓ: '\\ell',
  '∖': '\\setminus',
  '≪': '\\ll',
  '≫': '\\gg',
  '∣': '\\mid',
  '⋯': '\\cdots',
  '⋮': '\\vdots',
  '⋱': '\\ddots',
  '∴': '\\therefore',
  '∵': '\\because',
  α: '\\alpha',
  β: '\\beta',
  γ: '\\gamma',
  δ: '\\delta',
  ε: '\\varepsilon',
  ϵ: '\\epsilon',
  ζ: '\\zeta',
  η: '\\eta',
  θ: '\\theta',
  ϑ: '\\vartheta',
  ι: '\\iota',
  κ: '\\kappa',
  λ: '\\lambda',
  μ: '\\mu',
  ν: '\\nu',
  ξ: '\\xi',
  π: '\\pi',
  ϖ: '\\varpi',
  ρ: '\\rho',
  ϱ: '\\varrho',
  σ: '\\sigma',
  ς: '\\varsigma',
  τ: '\\tau',
  υ: '\\upsilon',
  φ: '\\varphi',
  ϕ: '\\phi',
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
  Υ: '\\Upsilon',
  Φ: '\\Phi',
  Ψ: '\\Psi',
  Ω: '\\Omega',
}
// Greek capitals that look like Latin ones, and omicron
const LOOKALIKE = {
  Α: 'A',
  Β: 'B',
  Ε: 'E',
  Ζ: 'Z',
  Η: 'H',
  Ι: 'I',
  Κ: 'K',
  Μ: 'M',
  Ν: 'N',
  Ο: 'O',
  Ρ: 'P',
  Τ: 'T',
  Χ: 'X',
  ο: 'o',
}

const INVISIBLE =
  /[\u200b\u200e\u200f\u2060-\u2064\ufe00-\ufe0f\ufeff]|\udb40[\udd00-\uddef]/g

function isUnreadable(code) {
  return (
    code === 0xfffd ||
    (code >= 0xe000 && code <= 0xf8ff) ||
    code >= 0xf0000 ||
    (code < 0x20 && code !== 0x0a) ||
    (code >= 0x7f && code <= 0x9f)
  )
}

function isKept(code) {
  return (
    (code >= 0x20 && code < 0x7f) ||
    (code >= 0xa1 && code <= 0xff) ||
    (code >= 0x100 && code <= 0x17f && !LATIN_EXTENDED_MISSING.has(code))
  )
}

function codePoint(char) {
  return `U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`
}

// Scripts that need XeLaTeX and a font of their own. The fonts are in the
// platform's compile image (deploy/pi/Dockerfile-texlive, fonts-noto-core).
export const SCRIPTS = [
  {
    name: 'Devanagari',
    from: 0x0900,
    to: 0x097f,
    font: 'Noto Serif Devanagari',
  },
  { name: 'Bengali', from: 0x0980, to: 0x09ff, font: 'Noto Serif Bengali' },
  { name: 'Gurmukhi', from: 0x0a00, to: 0x0a7f, font: 'Noto Serif Gurmukhi' },
  { name: 'Gujarati', from: 0x0a80, to: 0x0aff, font: 'Noto Serif Gujarati' },
  { name: 'Tamil', from: 0x0b80, to: 0x0bff, font: 'Noto Serif Tamil' },
  { name: 'Telugu', from: 0x0c00, to: 0x0c7f, font: 'Noto Serif Telugu' },
  { name: 'Kannada', from: 0x0c80, to: 0x0cff, font: 'Noto Serif Kannada' },
  { name: 'Malayalam', from: 0x0d00, to: 0x0d7f, font: 'Noto Serif Malayalam' },
  { name: 'Cyrillic', from: 0x0400, to: 0x052f, font: 'Noto Serif' },
]

export function scriptOf(code) {
  // The danda and double danda belong to all Indian scripts
  return SCRIPTS.find(script => code >= script.from && code <= script.to)
}

const JOINERS = new Set([0x200c, 0x200d])

/**
 * Escape text for LaTeX. Characters that need another engine are kept and
 * their scripts added to `found.scripts`. With `keepAll`, for a Word file,
 * every character that can be read is kept: Word finds a font for it.
 *
 * @param {string} text
 * @param {{ unreadable: number, unsupported: Set<string>, scripts: Set<string> }} found
 * @param {{ keepAll?: boolean }} [options]
 */
export function escapeCharacters(text, found, { keepAll = false } = {}) {
  const normalized = text
    .normalize('NFC')
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(/\t/g, ' ')
    // Zero-width joiners shape Indian scripts; elsewhere they are noise
    .replace(/(?<![\u0900-\u0d7f])[\u200c\u200d]/g, '')
    .replace(INVISIBLE, '')

  const one = char => {
    const code = char.codePointAt(0)
    if (char === '\n' || JOINERS.has(code)) return char
    if (Object.hasOwn(SPECIAL, char)) return SPECIAL[char]
    if (Object.hasOwn(REPLACE, char)) return REPLACE[char]
    if (isKept(code) || PUNCTUATION.has(char)) return char
    if (Object.hasOwn(MATH, char)) return `\\ensuremath{${MATH[char]}}`
    if (Object.hasOwn(LOOKALIKE, char)) return LOOKALIKE[char]
    const script = scriptOf(code)
    if (script) {
      found.scripts.add(script.name)
      return char
    }
    if (isUnreadable(code)) {
      found.unreadable++
      return keepAll ? '{[}?{]}' : '\\unreadable{?}'
    }
    // Ligatures, mathematical italic letters, full-width forms, superscript
    // and subscript digits: the compatibility form says what they are.
    const compatible = char.normalize('NFKC')
    if (
      compatible !== char &&
      [...compatible].every(
        c => isKept(c.codePointAt(0)) || Object.hasOwn(MATH, c)
      )
    ) {
      const inner = [...compatible].map(one).join('')
      if (code >= 0x2070 && code <= 0x207f) return `\\textsuperscript{${inner}}`
      if (code >= 0x2080 && code <= 0x209f) return `\\textsubscript{${inner}}`
      return inner
    }
    if (keepAll) return char
    found.unsupported.add(char)
    return `\\unreadable{${codePoint(char)}}`
  }
  return [...normalized].map(one).join('')
}

export function newFindings() {
  return { unreadable: 0, unsupported: new Set(), scripts: new Set() }
}

// The commands that worker/maths.py writes. Everything else is refused.
const TEX_COMMANDS = new Set(
  `frac sqrt sum prod coprod int iint iiint oint bigcup bigcap biguplus bigwedge bigvee bigodot bigoplus bigotimes
  cdot times div diamond pm mp oplus ominus otimes oslash odot bigcirc circ bullet asymp equiv subseteq supseteq le ge
  preceq succeq sim approx subset supset ll gg prec succ leftarrow to uparrow downarrow leftrightarrow nearrow searrow
  simeq Leftarrow Rightarrow Uparrow Downarrow Leftrightarrow nwarrow swarrow propto infty in ni notin triangle
  bigtriangledown forall exists nexists neg emptyset Re Im top perp aleph cup cap uplus wedge vee vdash dashv lfloor
  rfloor lceil rceil langle rangle updownarrow Updownarrow backslash wr amalg nabla sqcup sqcap sqsubseteq sqsupseteq S
  dagger ddagger partial ell wp imath jmath star flat natural sharp hbar neq cong setminus mid parallel angle cdots
  ldots vdots ddots therefore because leqslant geqslant lesssim gtrsim triangleq square blacksquare lozenge subsetneq
  supsetneq nmid nleq ngeq mapsto checkmark longrightarrow longleftarrow Longrightarrow iff prime hookrightarrow
  alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho varrho
  sigma varsigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega
  hat widehat tilde widetilde bar dot ddot vec check breve acute grave mathring overline
  mathrm mathbf mathtt mathsf mathcal mathbb mathfrak mathscr boldsymbol operatorname text quad qquad
  left right big Big bigg Bigg bigl Bigl biggl Biggl bigr Bigr biggr Biggr
  arccos arcsin arctan arg cosh cos coth cot csc deg det dim exp gcd hom inf ker lg liminf limsup lim ln log max min Pr
  sec sinh sin sup tanh tan`.split(/\s+/)
)
const TEX_ENVIRONMENTS = new Set([
  'matrix',
  'aligned',
  'gathered',
  'pmatrix',
  'bmatrix',
  'Bmatrix',
  'vmatrix',
  'Vmatrix',
  'cases',
])
// Words inside a formula: no command and nothing that could end the formula
const TEX_TEXT = /^(?:[A-Za-z0-9 ,.:;()/'?!-]{1,120}|`|€)$/
const MAX_TEX = 6000

/**
 * Why a formula from the worker cannot go into a draft, or null.
 *
 * @param {unknown} tex
 * @return {'empty' | 'too-long' | 'forbidden' | 'unbalanced' | null}
 */
export function checkFormula(tex) {
  if (typeof tex !== 'string' || !tex.trim()) return 'empty'
  if (tex.length > MAX_TEX) return 'too-long'
  if (/[^\x20-\x7e€]|\$|\^\^/.test(tex)) return 'forbidden'
  const environments = []
  let depth = 0
  for (let i = 0; i < tex.length; i++) {
    const char = tex[i]
    if (char === '{') depth++
    if (char === '}' && --depth < 0) return 'unbalanced'
    if ('%#~"@'.includes(char)) return 'forbidden'
    if (char === '&' && environments.length === 0) return 'forbidden'
    if (char !== '\\') continue
    const [, name] = /^([a-zA-Z]+)/.exec(tex.slice(i + 1, i + 40)) ?? []
    if (!name) {
      // Escaped characters, a control space and the end of a row
      if (!' {}|%&#$_\\,'.includes(tex[i + 1] ?? 'x')) return 'forbidden'
      i++
      continue
    }
    i += name.length
    if (name === 'begin' || name === 'end') {
      const [, environment] =
        /^\{([a-zA-Z]+)\}/.exec(tex.slice(i + 1, i + 20)) ?? []
      if (!TEX_ENVIRONMENTS.has(environment)) return 'forbidden'
      if (name === 'begin') environments.push([environment, depth])
      else {
        const [opened, at] = environments.pop() ?? []
        if (opened !== environment || at !== depth) return 'unbalanced'
      }
    } else if (name === 'text') {
      const [, content] =
        /^\{([^{}\\]*)\}/.exec(tex.slice(i + 1, i + 130)) ?? []
      if (!TEX_TEXT.test(content ?? '')) return 'forbidden'
    } else if (!TEX_COMMANDS.has(name)) {
      return 'forbidden'
    }
  }
  return depth === 0 && environments.length === 0 ? null : 'unbalanced'
}
