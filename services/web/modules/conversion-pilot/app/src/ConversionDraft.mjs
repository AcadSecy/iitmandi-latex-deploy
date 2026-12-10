// Turns the worker's result (worker/convert.py) into an editable LaTeX draft
// with notices for every page (#144).
//
// The draft compiles with pdfLaTeX, the default compiler of a new project:
// LaTeX's special characters are escaped, characters that pdfLaTeX's T1 and
// TS1 encodings cover are kept, common maths and Greek symbols become maths
// commands, and anything else is shown as a boxed placeholder with a notice,
// never dropped silently. Each page starts with a comment naming its page in
// the original and what to check on it. Content that needs a recognizer which
// is not available is left out, with a notice and, for whole pages, a
// commented \includegraphics line that shows the page from the original.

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
  /[\u200b-\u200f\u2060-\u2064\ufe00-\ufe0f\ufeff]|\udb40[\udd00-\uddef]/g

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

/**
 * Escape text from a PDF's text layer for pdfLaTeX. Lines are kept, and blank
 * lines between blocks stay paragraph breaks.
 *
 * @param {string} text
 * @returns {{ tex: string, unreadable: number, unsupported: string[] }}
 */
export function escapeText(text) {
  let unreadable = 0
  const unsupported = new Set()
  const normalized = text
    .normalize('NFC')
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(/\t/g, ' ')
    .replace(INVISIBLE, '')

  const one = char => {
    const code = char.codePointAt(0)
    if (char === '\n') return char
    if (Object.hasOwn(SPECIAL, char)) return SPECIAL[char]
    if (Object.hasOwn(REPLACE, char)) return REPLACE[char]
    if (isKept(code) || PUNCTUATION.has(char)) return char
    if (Object.hasOwn(MATH, char)) return `\\ensuremath{${MATH[char]}}`
    if (Object.hasOwn(LOOKALIKE, char)) return LOOKALIKE[char]
    if (isUnreadable(code)) {
      unreadable++
      return '\\unreadable{?}'
    }
    // Ligatures, mathematical italic letters, full-width forms, superscript
    // and subscript digits: the compatibility form says what they are.
    const compatible = char.normalize('NFKC')
    if (compatible !== char && [...compatible].every(c => isKept(c.codePointAt(0)) || Object.hasOwn(MATH, c))) {
      const inner = [...compatible].map(one).join('')
      if (code >= 0x2070 && code <= 0x207f) return `\\textsuperscript{${inner}}`
      if (code >= 0x2080 && code <= 0x209f) return `\\textsubscript{${inner}}`
      return inner
    }
    unsupported.add(char)
    return `\\unreadable{${codePoint(char)}}`
  }

  const tex = [...normalized]
    .map(one)
    .join('')
    .split('\n')
    .map(line => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { tex, unreadable, unsupported: [...unsupported] }
}

// A recognizer's answer goes into a display equation in the user's draft. It
// is refused if it could read or write files, define commands or break out of
// the equation, as #131's harness does before typesetting predictions.
const FORBIDDEN_TEX =
  /\\(?:input|include|includeonly|InputIfFileExists|write|immediate|openin|openout|read|readline|catcode|csname|endcsname|def|edef|gdef|xdef|let|futurelet|expandafter|newcommand|renewcommand|providecommand|DeclareRobustCommand|special|directlua|latelua|pdfprimitive|ShellEscape|usepackage|RequirePackage|documentclass|begin\s*\{document\}|end\s*\{document\}|\[|\])(?![a-zA-Z])|\^\^|\$/

export function checkRecognisedTex(tex) {
  const text = tex.trim()
  if (!text) return 'empty'
  if (text.length > 4000) return 'too-long'
  if (FORBIDDEN_TEX.test(text)) return 'forbidden'
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') {
      i++
      continue
    }
    if (text[i] === '{') depth++
    if (text[i] === '}' && --depth < 0) return 'unbalanced'
  }
  return depth === 0 ? null : 'unbalanced'
}

function comment(text) {
  return text
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .split('\n')
    .map(line => `% ${line}`.trimEnd())
    .join('\n')
}

const ROUTER_CODES_REPLACED = new Set(['unmapped-characters'])
const ORDER = [
  'page-omitted',
  'photo-omitted',
  'areas-omitted',
  'blank-page',
  'drawing',
  'recognition-failed',
  'recognition-rejected',
  'recognised',
  'columns',
  'side-by-side',
  'math-as-text',
  'unreadable-characters',
  'unsupported-characters',
  'text-over-image',
  'low-resolution',
  'skewed',
  'left-out',
]

function rank(code) {
  const index = ORDER.indexOf(code)
  return index === -1 ? ORDER.length : index
}

/**
 * @param {object} result the worker's JSON for a file it accepted
 * @param {{ fileName: string, appName: string }} options
 */
export function buildDraft(result, { fileName, appName }) {
  const original =
    result.kind === 'pdf'
      ? 'original.pdf'
      : `original.${result.format === 'jpeg' ? 'jpg' : 'png'}`
  const total = result.pages.length
  const pages = []
  const body = []
  let hasContent = false
  let needsRecognition = false

  for (const page of result.pages) {
    const notices = []
    const notice = (code, message, params = {}) =>
      notices.push({ code, page: page.page, message, ...params })
    const lines = []
    let unreadable = 0
    const unsupported = new Set()
    const omitted = page.parts.filter(
      part => 'ocr' in part && part.status === 'unavailable'
    )
    const failed = page.parts.filter(
      part => 'ocr' in part && part.status === 'failed'
    )
    let recognised = 0
    let rejected = 0
    const wholeOmitted = omitted.length > 0 && omitted.every(part => part.whole)

    for (const part of page.parts) {
      if ('text' in part) {
        const escaped = escapeText(part.text)
        unreadable += escaped.unreadable
        escaped.unsupported.forEach(char => unsupported.add(char))
        if (escaped.tex) {
          lines.push(escaped.tex, '')
          hasContent = true
        }
      } else if (part.status === 'recognised') {
        const problem = checkRecognisedTex(part.tex)
        if (problem) {
          rejected++
          lines.push(
            comment(
              `The recognizer's answer for area ${part.ocr} was not used (${problem}):\n${part.tex}`
            ),
            ''
          )
        } else {
          recognised++
          hasContent = true
          lines.push('\\[', part.tex.trim().replace(/\n\s*\n/g, '\n'), '\\]', '')
        }
      } else if (part.status === 'failed') {
        needsRecognition = true
        lines.push(
          comment(`Area ${part.ocr} could not be recognised. Copy it from the original.`),
          ''
        )
      } else if (part.whole && result.kind === 'pdf') {
        needsRecognition = true
        lines.push(
          comment(
            `Page ${page.page} has no text layer, and recognition of scanned pages is not available yet, so it is left out.\n` +
              'To show the page as an image instead, remove the % at the start of the next line.'
          ),
          `% \\includegraphics[page=${page.page},width=\\linewidth]{${original}}`,
          ''
        )
      } else if (part.whole) {
        needsRecognition = true
        lines.push(
          comment(
            'Recognition of photos is not available yet, so the photo is not converted.\n' +
              'To show it as an image, remove the % at the start of the next line.'
          ),
          `% \\includegraphics[width=\\linewidth]{${original}}`,
          ''
        )
      } else {
        needsRecognition = true
        const [left, top, right, bottom] = part.box.map(Math.round)
        lines.push(
          comment(
            `[Area ${part.ocr} of page ${page.page} is left out: it is an image without a text layer, ` +
              `at ${left},${top} to ${right},${bottom} pt from the top left. Copy it from the original.]`
          ),
          ''
        )
      }
    }

    if (wholeOmitted && result.kind === 'pdf') {
      notice(
        'page-omitted',
        `Page ${page.page} has no text layer. Recognition of scanned pages is not available yet, so it is left out of the draft.`
      )
    } else if (wholeOmitted) {
      notice(
        'photo-omitted',
        'Recognition of photos is not available yet, so the photo is not converted.'
      )
    } else if (omitted.length) {
      notice(
        'areas-omitted',
        `Page ${page.page} has ${omitted.length} image area(s) without a text layer. They are left out of the draft; copy them from the original.`,
        { count: omitted.length }
      )
    }
    if (failed.length) {
      notice(
        'recognition-failed',
        `${failed.length} area(s) on page ${page.page} could not be recognised: ${failed[0].error}`,
        { count: failed.length }
      )
    }
    if (rejected) {
      notice(
        'recognition-rejected',
        `The recognizer's answer for ${rejected} area(s) on page ${page.page} was not used. It is in a comment in the draft.`,
        { count: rejected }
      )
    }
    if (recognised) {
      notice(
        'recognised',
        `${recognised} area(s) on page ${page.page} were recognised automatically. Check each equation against the original.`,
        { count: recognised }
      )
    }
    if (unreadable) {
      notice(
        'unreadable-characters',
        `${unreadable} character(s) on page ${page.page} could not be read from the PDF and are shown as a boxed question mark.`,
        { count: unreadable }
      )
    }
    if (unsupported.size) {
      const characters = [...unsupported].slice(0, 8).join(' ')
      notice(
        'unsupported-characters',
        `Some characters on page ${page.page} cannot be typeset by pdfLaTeX as they are and are shown as boxed codes: ${characters}`,
        { count: unsupported.size, characters }
      )
    }
    const replacedByOwn = new Set(ROUTER_CODES_REPLACED)
    if (wholeOmitted) {
      // Nothing of the page is in the draft; what the router says about recognising it does not apply yet.
      ;['no-text-layer', 'low-resolution', 'skewed', 'stray-text', 'drawn-page'].forEach(code => replacedByOwn.add(code))
    } else if (omitted.length) {
      ;['partial-text-layer', 'low-resolution'].forEach(code => replacedByOwn.add(code))
    }
    for (const warning of page.warnings || []) {
      if (!replacedByOwn.has(warning.code)) notice(warning.code, warning.message)
    }
    notices.sort((a, b) => rank(a.code) - rank(b.code))

    body.push(`% ==== Page ${page.page} of ${total} ====`)
    for (const item of notices) body.push(comment(`Check: ${item.message}`))
    body.push('', ...lines)
    pages.push({
      page: page.page,
      route: page.route,
      preview: page.preview
        ? { width: page.preview.width, height: page.preview.height }
        : null,
      notices,
    })
  }

  const safeName = fileName.replace(/[\r\n]+/g, ' ')
  const draft = [
    comment(
      `Draft LaTeX made by ${appName} from "${safeName}" (${total} page${total === 1 ? '' : 's'}).\n` +
        `Compare it with the original before relying on it: ${original} is in this project.\n` +
        'Each page starts with a comment that says what to check on it.'
    ),
    '\\documentclass{article}',
    '\\usepackage[T1]{fontenc}',
    '\\usepackage{amsmath,amssymb}',
    '\\usepackage{graphicx}',
    '% A character that could not be read or typeset is shown boxed.',
    '\\newcommand{\\unreadable}[1]{\\fbox{\\texttt{#1}}}',
    '\\begin{document}',
    '',
    ...body,
    '\\end{document}',
    '',
  ].join('\n')

  return {
    available: hasContent,
    reason: hasContent ? null : needsRecognition ? 'needs-recognition' : 'no-content',
    draft,
    original,
    pages,
  }
}
