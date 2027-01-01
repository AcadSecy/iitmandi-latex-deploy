// Reads one LaTeX file into a flat list of events (headings, labels,
// references, citations, environments ...) and counts the words between them.
// It never fails: broken LaTeX only makes the result less complete.

export type ScanEvent = { pos: number } & (
  | { type: 'words'; count: number }
  | { type: 'include'; path: string; base: string | null }
  | { type: 'heading'; level: number; title: string; numbered: boolean }
  | { type: 'appendix' }
  | { type: 'matter'; numbered: boolean }
  | { type: 'title'; text: string }
  | { type: 'class'; name: string }
  | { type: 'begin-document' }
  | { type: 'end-document' }
  | { type: 'begin'; env: string; kind: EnvKind; title: string; label: string }
  | { type: 'end'; env: string }
  | { type: 'caption'; text: string }
  | { type: 'caption-of'; env: string; text: string }
  | { type: 'image'; path: string }
  | { type: 'graphics-path'; paths: string[] }
  | { type: 'label'; key: string }
  | { type: 'ref'; keys: string[] }
  | { type: 'cite'; keys: string[] }
  | { type: 'nocite'; keys: string[] }
  | { type: 'bibliography'; files: string[] }
  | { type: 'bibitem'; key: string; text: string }
  | { type: 'unclear-labels' }
  | { type: 'unclear-include' }
)

export type EnvKind =
  | 'figure'
  | 'table'
  | 'equation'
  | 'theorem'
  | 'listing'
  | 'none'

type Macro = { args: number; optional: string | null; body: string }

/** What the whole project defines: needed to read any one of its files */
export type Definitions = {
  macros: Map<string, Macro>
  /** environment name to the name that is printed, such as "Theorem" */
  theorems: Map<string, string>
  /** environments whose second argument is a label with this prefix */
  labelPrefixes: Map<string, string>
  floats: Map<string, { kind: EnvKind; name: string }>
}

const HEADINGS: Record<string, number> = {
  part: 0,
  addpart: 0,
  chapter: 1,
  addchap: 1,
  section: 2,
  addsec: 2,
  subsection: 3,
  subsubsection: 4,
}

const FIGURE_ENVS = new Set([
  'figure',
  'wrapfigure',
  'SCfigure',
  'sidewaysfigure',
  'marginfigure',
  'floatingfigure',
])
const TABLE_ENVS = new Set([
  'table',
  'longtable',
  'longtblr',
  'wraptable',
  'SCtable',
  'sidewaystable',
  'margintable',
  'threeparttable',
])
export const EQUATION_ENVS = new Set([
  'equation',
  'align',
  'alignat',
  'flalign',
  'gather',
  'multline',
  'eqnarray',
  'dmath',
  'IEEEeqnarray',
  'subequations',
])
/** Parts of a figure or table, with captions of their own */
export const PART_ENVS = new Set([
  'subfigure',
  'subtable',
  'subcaptionblock',
  'subcaptiongroup',
])
const LISTING_ENVS = new Set(['algorithm', 'algorithm2e', 'listing'])
const OTHER_MATH_ENVS = new Set([
  'math',
  'displaymath',
  'dgroup',
  'tikzpicture',
  'circuitikz',
  'pspicture',
  'picture',
  'tikzcd',
  'axis',
  'forest',
  'prooftree',
])
const VERBATIM_ENVS = new Set([
  'verbatim',
  'Verbatim',
  'BVerbatim',
  'LVerbatim',
  'lstlisting',
  'minted',
  'comment',
  'filecontents',
  'tcblisting',
  'alltt',
])
const COMMON_THEOREMS = [
  'theorem',
  'lemma',
  'proposition',
  'corollary',
  'definition',
  'conjecture',
  'axiom',
  'example',
  'remark',
]

// Commands whose arguments are not text of the document, and how many there are
const SILENT: Record<string, number> = {
  addcontentsline: 3,
  addtocontents: 2,
  addtocounter: 2,
  addtolength: 2,
  bibliographystyle: 1,
  captionsetup: 1,
  cellcolor: 1,
  citestyle: 1,
  cline: 1,
  cmidrule: 1,
  color: 1,
  definecolor: 3,
  fontsize: 2,
  geometry: 1,
  gls: 0,
  hspace: 1,
  hypersetup: 1,
  hyphenation: 1,
  index: 1,
  lstset: 1,
  multicolumn: 2,
  multirow: 2,
  newcounter: 1,
  newlength: 1,
  pagenumbering: 1,
  pagestyle: 1,
  phantom: 1,
  rule: 2,
  selectlanguage: 1,
  setcounter: 2,
  setlength: 2,
  setstretch: 1,
  sisetup: 1,
  textcolor: 1,
  thispagestyle: 1,
  todo: 1,
  usepackage: 1,
  RequirePackage: 1,
  usetikzlibrary: 1,
  vspace: 1,
  href: 1,
  url: 1,
  path: 1,
}

const REFERENCES = new Set([
  'ref',
  'pageref',
  'eqref',
  'autoref',
  'Autoref',
  'cref',
  'Cref',
  'cpageref',
  'Cpageref',
  'labelcref',
  'labelcpageref',
  'namecref',
  'nameCref',
  'namecrefs',
  'nameCrefs',
  'lcnamecref',
  'nameref',
  'Nameref',
  'vref',
  'Vref',
  'vpageref',
  'fullref',
  'subref',
  'thref',
  'zref',
  'zcref',
  'prettyref',
  'fref',
  'Fref',
  'sref',
  'Sref',
  'tref',
  'figref',
  'tabref',
  'secref',
  'chapref',
  'eqnref',
])
const RANGE_REFERENCES = new Set([
  'crefrange',
  'Crefrange',
  'cpagerefrange',
  'vrefrange',
  'vpagerefrange',
])
const CITE = /^(?:[A-Z]?[a-z]*)?[cC]ite[a-zA-Z]*$/
const NOT_CITE =
  /^(?:citestyle|citesetup|bibcite|citename|citenamefont|citefield|DeclareCite\w*|citeindex\w*|citereset|citation|defcitealias|newcites)$/

const DEFINING =
  /^(?:re|provide)?newcommand$|^(?:new|renew|provide)command$|^DeclareRobustCommand$|^(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand$/
const SKIP_DEFINITION: Record<string, number> = {
  DeclareMathOperator: 2,
  DeclarePairedDelimiter: 3,
  newenvironment: 3,
  renewenvironment: 3,
  NewDocumentEnvironment: 4,
  newtheorem: 2,
  theoremstyle: 1,
  declaretheorem: 1,
  declaretheoremstyle: 1,
  newtcbtheorem: 4,
  newtcolorbox: 2,
  newfloat: 3,
  DeclareFloatingEnvironment: 1,
  tikzset: 1,
  pgfplotsset: 1,
  AtBeginDocument: 1,
  title: 0,
}

// A macro is followed only when its body does something the map shows
const TELLING =
  /\\(?:begin|end|label|caption|includegraphics|input|include|(?:sub)*section|chapter|[a-zA-Z]*ref|[a-zA-Z]*cite[a-zA-Z]*)(?![a-zA-Z])/

const NO_FI = /^\\if(?:thenelse|f|undef|def|bool|toggle|strequal|blank|empty)/

// ---------------------------------------------------------------- arguments

const skipBlanks = (text: string, at: number) => {
  for (;;) {
    while (at < text.length && /\s/.test(text[at])) at++
    if (text[at] !== '%') return at
    const end = text.indexOf('\n', at)
    if (end < 0) return text.length
    at = end + 1
  }
}

type CloseCache = Record<string, { from: number; pos: number }> & {
  pairs?: Map<number, number>
}

const makeCloseCache = (): CloseCache => ({
  '}': { from: 0, pos: -2 },
  ']': { from: 0, pos: -2 },
})

function bracePairs(text: string) {
  const pairs = new Map<number, number>()
  const stack: number[] = []
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '\\') i++
    else if (char === '%') {
      const end = text.indexOf('\n', i)
      if (end < 0) break
      i = end
    } else if (char === '{') {
      stack.push(i)
      pairs.set(i, -1)
    } else if (char === '}' && stack.length > 0) pairs.set(stack.pop()!, i + 1)
  }
  return pairs
}

/** The end (after the closing one) of the group that opens at `at`, or -1 */
function groupEnd(
  text: string,
  at: number,
  open: string,
  close: string,
  cache?: CloseCache
) {
  let depth = 0
  // A group that never closes must not swallow the file
  const limit = Math.min(text.length, at + 40000)
  if (cache?.pairs && open === '{') {
    const end = cache.pairs.get(at)
    // An inline literal can have a percent before a real group on this line.
    if (end !== undefined) return end <= limit ? end : -1
  }
  const entry = cache?.[close]
  if (entry) {
    if (
      entry.pos === -2 ||
      at < entry.from ||
      (entry.pos !== -1 && entry.pos < at)
    ) {
      entry.from = at
      entry.pos = text.indexOf(close, at)
    }
    if (entry.pos === -1 || entry.pos >= limit) return -1
  }
  for (let i = at; i < limit; i++) {
    const char = text[i]
    if (char === '\\') i++
    else if (char === '%') {
      const end = text.indexOf('\n', i)
      if (end < 0) return -1
      i = end
    } else if (char === open) depth++
    else if (char === close && --depth === 0) return i + 1
    else if (open === '[' && char === '{') {
      const end = groupEnd(text, i, '{', '}', cache)
      if (end < 0) return -1
      i = end - 1
    }
  }
  if (cache && !cache.pairs && open === '{' && limit - at > 1000) {
    cache.pairs = bracePairs(text)
  }
  return -1
}

class ArgumentReader {
  constructor(
    private text: string,
    public at: number,
    private cache?: CloseCache
  ) {}

  star() {
    if (this.text[this.at] !== '*') return false
    this.at++
    return true
  }

  optional(open = '[', close = ']'): string | null {
    const start = skipBlanks(this.text, this.at)
    if (this.text[start] !== open) return null
    const end = groupEnd(this.text, start, open, close, this.cache)
    if (end < 0) return null
    this.at = end
    return this.text.slice(start + 1, end - 1)
  }

  braced(): string | null {
    const start = skipBlanks(this.text, this.at)
    if (this.text[start] !== '{') return null
    const end = groupEnd(this.text, start, '{', '}', this.cache)
    if (end < 0) return null
    this.at = end
    return this.text.slice(start + 1, end - 1)
  }
}

const withoutComments = (text: string) =>
  text.includes('%') ? text.replace(/(^|[^\\])%[^\n]*\n?\s*/g, '$1') : text

const list = (text: string | null) =>
  withoutComments(text ?? '')
    .split(',')
    .map(item => item.trim())
    .filter(item => item && !/[\\#{}]/.test(item))

const oneName = (text: string | null) => {
  const name = withoutComments(text ?? '').trim()
  return /[\\#]/.test(name) ? '' : name
}

function option(options: string | null, name: string) {
  if (!options) return ''
  const match = options.match(
    new RegExp(`(?:^|,)\\s*${name}\\s*=\\s*(?:\\{([^{}]*)\\}|([^,{}]*))`)
  )
  return match ? (match[1] ?? match[2] ?? '').trim() : ''
}

const SYMBOLS: Record<string, string> = {
  '\\&': '&',
  '\\%': '%',
  '\\_': '_',
  '\\#': '#',
  '\\$': '$',
  '\\\\': ' ',
  '\\ ': ' ',
  '\\,': ' ',
  '\\-': '',
  '\\ss': 'ß',
  '\\o': 'ø',
  '\\O': 'Ø',
  '\\l': 'ł',
  '\\L': 'Ł',
  '\\ae': 'æ',
  '\\aa': 'å',
  '\\AA': 'Å',
  '\\i': 'i',
  '\\j': 'j',
  '\\LaTeX': 'LaTeX',
  '\\TeX': 'TeX',
  '\\alpha': 'α',
  '\\beta': 'β',
  '\\gamma': 'γ',
  '\\delta': 'δ',
  '\\Delta': 'Δ',
  '\\epsilon': 'ε',
  '\\varepsilon': 'ε',
  '\\theta': 'θ',
  '\\lambda': 'λ',
  '\\mu': 'μ',
  '\\pi': 'π',
  '\\rho': 'ρ',
  '\\sigma': 'σ',
  '\\phi': 'φ',
  '\\varphi': 'φ',
  '\\psi': 'ψ',
  '\\omega': 'ω',
  '\\Omega': 'Ω',
  '\\times': '×',
  '\\pm': '±',
  '\\to': '→',
  '\\rightarrow': '→',
  '\\infty': '∞',
  '\\leq': '≤',
  '\\geq': '≥',
  '\\cdot': '·',
  '\\circ': '°',
}
const ACCENTS: Record<string, string> = {
  '"': '\u0308',
  "'": '\u0301',
  '`': '\u0300',
  '^': '\u0302',
  '~': '\u0303',
  '=': '\u0304',
  '.': '\u0307',
  c: '\u0327',
  v: '\u030c',
  u: '\u0306',
  H: '\u030b',
  k: '\u0328',
  r: '\u030a',
}

/** LaTeX as a line of plain text, for a title in the map */
export function plainText(source: string, max = 300): string {
  if (!/[\\{}$~%\n`']|--/.test(source)) return source.trim().slice(0, max)
  let text = withoutComments(source.slice(0, 4000))
  text = text
    .replace(
      /\\(["'`^~=.])\s*(?:\{\s*\\?([a-zA-Z])\s*\}|\\?([a-zA-Z]))/g,
      (_, accent, a, b) => ((a ?? b) + ACCENTS[accent]).normalize('NFC')
    )
    .replace(/\\([cvuHkr])\s*\{\s*([a-zA-Z])\s*\}/g, (_, accent, a) =>
      (a + ACCENTS[accent]).normalize('NFC')
    )
    .replace(
      /\\(?:label|index|footnote|footnotemark|vspace|hspace|cite[a-z]*|textcite|parencite)\*?\s*(?:\[[^\]]*\])*\s*\{(?:[^{}]|\{[^{}]*\})*\}/g,
      ''
    )
    .replace(/\\(?:ref|eqref|cref|Cref|autoref)\*?\s*\{([^{}]*)\}/g, '$1')
    .replace(
      /\\texorpdfstring\s*\{((?:[^{}]|\{[^{}]*\})*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g,
      '$2'
    )
    .replace(/\\(?:textcolor|href)\s*\{[^{}]*\}/g, '')
    .replace(/\\(?:[a-zA-Z]+|[^a-zA-Z])/g, command => {
      if (command in SYMBOLS) return SYMBOLS[command]
      return /^\\[a-zA-Z]/.test(command) ? '' : ' '
    })
    .replace(/~/g, ' ')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/``|''/g, '"')
    .replace(/[{}$]/g, '')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text
}

// -------------------------------------------------------------- definitions

// Read as what they are even when the project gives them a new look
const KEPT = new Set([
  ...Object.keys(HEADINGS),
  'begin',
  'end',
  'label',
  'caption',
  'ref',
  'eqref',
  'cite',
  'includegraphics',
  'input',
  'include',
])

export const emptyDefinitions = (): Definitions => ({
  macros: new Map(),
  theorems: new Map(
    COMMON_THEOREMS.map(name => [name, name[0].toUpperCase() + name.slice(1)])
  ),
  labelPrefixes: new Map(),
  floats: new Map(),
})

/** Adds what this file defines: macros, theorem names, kinds of floats */
export function readDefinitions(text: string, into: Definitions) {
  const closeCache = makeCloseCache()
  let lineStart = -1
  let lineEnd = -1
  let commentAt = -1
  const command =
    /\\(newcommand|renewcommand|providecommand|DeclareRobustCommand|(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand|def|gdef|newtheorem|declaretheorem|newtcbtheorem|newfloat|DeclareFloatingEnvironment|lstnewenvironment)(?![a-zA-Z@])/g
  for (let match; (match = command.exec(text)); ) {
    if (match.index > lineEnd) {
      lineStart = text.lastIndexOf('\n', match.index) + 1
      lineEnd = text.indexOf('\n', match.index)
      if (lineEnd < 0) lineEnd = text.length
      const comment = /(^|[^\\])%/.exec(text.slice(lineStart, lineEnd))
      commentAt = comment ? lineStart + comment.index + comment[1].length : -1
    }
    if (commentAt >= 0 && match.index > commentAt) continue
    const read = new ArgumentReader(text, command.lastIndex, closeCache)
    const name = match[1]
    read.star()
    if (name === 'newtheorem') {
      const env = oneName(read.braced())
      read.optional()
      const printed = plainText(read.braced() ?? '')
      if (env) into.theorems.set(env, printed || env)
    } else if (name === 'declaretheorem') {
      const before = read.optional()
      const envs = list(read.braced())
      const options = before ?? read.optional()
      for (const env of envs) {
        const printed = plainText(option(options, 'name'))
        into.theorems.set(env, printed || env[0].toUpperCase() + env.slice(1))
      }
    } else if (name === 'newtcbtheorem') {
      read.optional()
      const env = oneName(read.braced())
      const printed = plainText(read.braced() ?? '')
      read.braced()
      const prefix = oneName(read.braced())
      if (env) {
        into.theorems.set(env, printed || env)
        into.labelPrefixes.set(env, prefix)
      }
    } else if (name === 'newfloat' || name === 'DeclareFloatingEnvironment') {
      const options = read.optional()
      const env = oneName(read.braced())
      if (env) {
        const printed = plainText(option(options, 'name'))
        into.floats.set(env, {
          kind: 'figure',
          name: printed || env[0].toUpperCase() + env.slice(1),
        })
      }
    } else if (name === 'lstnewenvironment') {
      const env = oneName(read.braced())
      if (env) into.floats.set(env, { kind: 'listing', name: '' })
    } else {
      const start = skipBlanks(text, read.at)
      const own = /^\{?\s*\\([a-zA-Z@]+)\s*\}?/.exec(
        text.slice(start, start + 80)
      )
      if (!own) continue
      read.at = start + own[0].length
      let args = 0
      let optional: string | null = null
      if (name === 'def' || name === 'gdef') {
        const parameters = /^\s*((?:#\d)*)\s*/.exec(
          text.slice(read.at, read.at + 60)
        )
        args = (parameters?.[1].length ?? 0) / 2
        read.at += parameters?.[0].length ?? 0
      } else if (name.endsWith('DocumentCommand')) {
        args = (read.braced() ?? '').replace(/[^mosO]/g, '').length
      } else {
        args = Number(read.optional() ?? 0) || 0
        if (args > 0) optional = read.optional()
      }
      const body = read.braced()
      if (
        body != null &&
        body.length < 2000 &&
        !KEPT.has(own[1]) &&
        TELLING.test(body)
      ) {
        into.macros.set(own[1], { args, optional, body })
      }
      command.lastIndex = Math.max(command.lastIndex, read.at)
    }
  }
  return into
}

// --------------------------------------------------------------------- scan

const WORD = "[\\p{L}\\p{N}][\\p{L}\\p{N}\\p{M}'’\\-]*"
const TOKEN = new RegExp(
  `\\\\(?:[a-zA-Z@]+|[^a-zA-Z@])|%|\\$\\$?|\\n[ \\t]*\\n|${WORD}`,
  'gu'
)

export function envKind(env: string, definitions: Definitions): EnvKind {
  const name = env.replace(/\*$/, '')
  if (FIGURE_ENVS.has(name)) return 'figure'
  if (TABLE_ENVS.has(name)) return 'table'
  if (EQUATION_ENVS.has(name)) return 'equation'
  if (LISTING_ENVS.has(name)) return 'listing'
  if (definitions.floats.has(name)) return definitions.floats.get(name)!.kind
  if (definitions.theorems.has(env) || definitions.theorems.has(name)) {
    return 'theorem'
  }
  return 'none'
}

export function scanLatex(source: string, definitions: Definitions) {
  const events: ScanEvent[] = []
  let words = 0
  let wordsAt = 0

  const push = (event: ScanEvent) => {
    if (words > 0) {
      events.push({ type: 'words', count: words, pos: wordsAt })
      words = 0
    }
    events.push(event)
  }

  const scan = (text: string, at: number | null, depth: number) => {
    const closeCache = makeCloseCache()
    const noEnd = new Set<string>()
    const missingMarks = new Set<string>()
    let lineEnd = -2
    let noFi = false
    const token = new RegExp(TOKEN.source, TOKEN.flags)
    let inline = false
    let display = false
    let mathEnv = ''
    const math = () => inline || display || mathEnv !== ''

    for (let match; (match = token.exec(text)); ) {
      const found = match[0]
      const pos = at ?? match.index
      const first = found[0]

      if (first === '%') {
        const end = text.indexOf('\n', token.lastIndex)
        if (end < 0) break
        token.lastIndex = end
        continue
      }
      if (first === '\n') {
        // TeX ends a formula at an empty line too
        inline = false
        display = false
        token.lastIndex--
        continue
      }
      if (first === '$') {
        if (found === '$$' && !inline) display = !display
        else if (found === '$') inline = !inline
        continue
      }
      if (first !== '\\') {
        if (!math()) {
          if (words === 0) wordsAt = pos
          words++
        }
        continue
      }

      const name = found.slice(1)
      if (!/^[a-zA-Z@]/.test(name)) {
        if (name === '(') inline = true
        else if (name === ')') inline = false
        else if (name === '[') display = true
        else if (name === ']') display = false
        else if (name === '\\') {
          const spacing = /^\*?\[[^\]\n]*\]/.exec(
            text.slice(token.lastIndex, token.lastIndex + 40)
          )
          if (spacing) token.lastIndex += spacing[0].length
        }
        continue
      }

      const read = new ArgumentReader(text, token.lastIndex, closeCache)
      const done = () => {
        token.lastIndex = Math.max(token.lastIndex, read.at)
      }

      // Text that is switched off
      if (name === 'iffalse') {
        if (noFi) continue
        const branch = /\\(?:if[a-zA-Z@]*|fi|else)(?![a-zA-Z@])/g
        branch.lastIndex = token.lastIndex
        let level = 1
        let sawCloser = false
        for (let next; level > 0 && (next = branch.exec(text)); ) {
          if (next[0] === '\\fi') {
            sawCloser = true
            level--
          } else if (next[0] === '\\else') {
            sawCloser = true
            if (level === 1) level = 0
          } else if (!NO_FI.test(next[0])) level++
        }
        if (level === 0) token.lastIndex = branch.lastIndex
        else if (!sawCloser) noFi = true
        continue
      }

      if (name === 'verb' || name === 'lstinline' || name === 'mintinline') {
        read.star()
        if (name !== 'verb') read.optional()
        if (name === 'mintinline') read.braced()
        const mark = text[read.at]
        if (name !== 'verb' && mark === '{') read.braced()
        else if (mark && !missingMarks.has(mark)) {
          const end = text.indexOf(mark, read.at + 1)
          if (end < 0) missingMarks.add(mark)
          else {
            if (lineEnd < read.at) lineEnd = text.indexOf('\n', read.at)
            if (lineEnd < 0 || end < lineEnd) read.at = end + 1
          }
        }
        done()
        continue
      }

      const macro = depth < 4 ? definitions.macros.get(name) : undefined
      if (macro) {
        const values: string[] = []
        for (let i = 0; i < macro.args; i++) {
          values.push(
            i === 0 && macro.optional != null
              ? (read.optional() ?? macro.optional)
              : (read.braced() ?? '')
          )
        }
        if (words > 0) {
          events.push({ type: 'words', count: words, pos: wordsAt })
          words = 0
        }
        scan(
          macro.body.replace(/#(\d)/g, (_, n) => values[Number(n) - 1] ?? ''),
          pos,
          depth + 1
        )
        // A macro for \begin{equation} opens the formula for what follows
        const opened =
          /\\begin\s*\{([a-zA-Z]+\*?)\}(?![\s\S]*\\end\s*\{\1\})/.exec(
            macro.body
          )
        if (opened && isMath(opened[1])) mathEnv = opened[1]
        if (mathEnv && macro.body.includes(`\\end{${mathEnv}}`)) mathEnv = ''
        done()
        continue
      }

      if (name === 'begin') {
        const env = oneName(read.braced())
        done()
        if (!env) continue
        const bare = env.replace(/\*$/, '')
        const options = read.optional()
        if (env === 'document') {
          words = 0
          push({ type: 'begin-document', pos })
          inline = display = false
          mathEnv = ''
          continue
        }
        const verbatim =
          VERBATIM_ENVS.has(bare) ||
          definitions.floats.get(bare)?.kind === 'listing'
        if (verbatim) {
          const label = oneName(option(options, 'label'))
          const caption = plainText(option(options, 'caption'))
          if (label || caption) {
            push({
              type: 'begin',
              env,
              kind: 'listing',
              title: caption,
              label,
              pos,
            })
            push({ type: 'end', env, pos })
          }
          if (noEnd.has(env)) continue
          const end = text.indexOf(`\\end{${env}}`, token.lastIndex)
          if (end >= 0) token.lastIndex = end + env.length + 6
          else noEnd.add(env)
          continue
        }
        if (bare === 'thebibliography') {
          read.braced()
          done()
          const close = text.indexOf('\\end{thebibliography}', read.at)
          const body = text.slice(read.at, close < 0 ? undefined : close)
          const start = read.at
          for (const item of body.matchAll(
            /\\bibitem\s*(?:\[(?:[^[\]]|\[[^\]]*\])*\])?\s*\{([^{}]*)\}([\s\S]*?)(?=\\bibitem(?![a-zA-Z])|$)/g
          )) {
            push({
              type: 'bibitem',
              key: item[1].trim(),
              text: plainText(item[2].replace(/\\newblock/g, ' ')),
              pos: at ?? start + item.index,
            })
          }
          token.lastIndex = close < 0 ? text.length : close
          continue
        }
        if (env === 'frame') {
          // The slides of a presentation
          const title = plainText(read.braced() ?? '')
          done()
          if (title) {
            push({ type: 'heading', level: 3, title, numbered: false, pos })
          }
          const label = oneName(option(options, 'label'))
          if (label) push({ type: 'label', key: label, pos })
          continue
        }
        const kind = envKind(env, definitions)
        if (kind === 'theorem') {
          let title = options ?? ''
          let label = ''
          if (definitions.labelPrefixes.has(env)) {
            title = read.braced() ?? ''
            const own = oneName(read.braced())
            const prefix = definitions.labelPrefixes.get(env)
            if (own) label = prefix ? `${prefix}:${own}` : own
          } else if (/(?:^|,)\s*(?:name|label|title)\s*=/.test(title)) {
            label = oneName(option(options, 'label'))
            title = option(options, 'name') || option(options, 'title')
          }
          done()
          push({
            type: 'begin',
            env,
            kind,
            title: plainText(title),
            label,
            pos,
          })
        } else if (kind !== 'none') {
          done()
          push({
            type: 'begin',
            env,
            kind,
            title: plainText(option(options, 'caption')),
            label: oneName(option(options, 'label')),
            pos,
          })
          if (kind === 'equation' && bare !== 'subequations') mathEnv = env
        } else {
          if (
            /^(?:tabular|tabularx|tabulary|array|minipage|adjustbox|multicols|columns?|tblr|tabbing|spacing|subfigure|subtable|subcaptionblock)$/.test(
              bare
            )
          ) {
            read.optional()
            read.braced()
            if (/^tabular[xy]$/.test(bare)) read.braced()
          }
          if (options != null) done()
          if (PART_ENVS.has(bare)) {
            push({ type: 'begin', env, kind, title: '', label: '', pos })
          }
          const label = oneName(option(options, 'label'))
          if (label) push({ type: 'label', key: label, pos })
          if (OTHER_MATH_ENVS.has(bare) && !mathEnv) mathEnv = env
        }
        continue
      }
      if (name === 'end') {
        const env = oneName(read.braced())
        done()
        if (!env) continue
        if (env === mathEnv) mathEnv = ''
        if (env === 'document') {
          push({ type: 'end-document', pos })
          if (at == null) break
        } else if (
          envKind(env, definitions) !== 'none' ||
          PART_ENVS.has(env.replace(/\*$/, ''))
        ) {
          push({ type: 'end', env, pos })
        }
        continue
      }

      if (name in HEADINGS) {
        const starred = read.star()
        const short = read.optional()
        const title = read.braced()
        if (title == null) continue
        done()
        // Whatever was left open above cannot reach over a heading
        inline = display = false
        mathEnv = ''
        push({
          type: 'heading',
          level: HEADINGS[name],
          title: plainText(title) || plainText(short ?? ''),
          numbered: !starred && !name.startsWith('add'),
          pos,
        })
        const inner = /\\label\s*\{([^{}]*)\}/.exec(title)
        if (inner) push({ type: 'label', key: inner[1].trim(), pos })
        continue
      }

      // Slides, and the boxes of a poster
      if (name === 'frametitle' || name === 'block') {
        read.optional()
        const title = plainText(read.braced() ?? '')
        const isTitle =
          name === 'frametitle' ||
          /^\s*\{/.test(text.slice(read.at, read.at + 80))
        if (!title || !isTitle) continue
        done()
        push({ type: 'heading', level: 3, title, numbered: false, pos })
        continue
      }

      if (name === 'label') {
        const key = read.braced()
        done()
        const label = oneName(key)
        if (label) push({ type: 'label', key: label, pos })
        else if (key) push({ type: 'unclear-labels', pos })
        continue
      }
      if (REFERENCES.has(name) || RANGE_REFERENCES.has(name)) {
        read.star()
        read.optional()
        const keys = list(read.braced())
        if (RANGE_REFERENCES.has(name)) keys.push(...list(read.braced()))
        done()
        if (keys.length) push({ type: 'ref', keys, pos })
        continue
      }
      if (name === 'hyperref') {
        const key = oneName(read.optional())
        done()
        if (key && !key.includes('=')) push({ type: 'ref', keys: [key], pos })
        continue
      }
      if (name === 'nocite') {
        const keys = list(read.braced())
        done()
        push({ type: 'nocite', keys, pos })
        continue
      }
      if (CITE.test(name) && !NOT_CITE.test(name)) {
        read.star()
        const keys: string[] = []
        const many = name.endsWith('cites')
        if (many) while (read.optional('(', ')') != null);
        do {
          read.optional()
          read.optional()
          const group = read.braced()
          if (group == null) break
          keys.push(...list(group))
        } while (many)
        done()
        if (keys.length) push({ type: 'cite', keys, pos })
        continue
      }

      if (
        name === 'input' ||
        name === 'include' ||
        name === 'subfile' ||
        name === 'subfileinclude' ||
        name === 'includestandalone'
      ) {
        if (name === 'includestandalone') read.optional()
        let path = read.braced()
        if (path == null && name === 'input') {
          const bare = /^\s+([^\s{}\\%]+)/.exec(
            text.slice(read.at, read.at + 300)
          )
          if (bare) {
            path = bare[1]
            read.at += bare[0].length
          }
        }
        done()
        const file = oneName(path)
        if (file) push({ type: 'include', path: file, base: null, pos })
        else if (path) push({ type: 'unclear-include', pos })
        continue
      }
      if (/^(?:sub)?(?:import|includefrom|inputfrom)$/.test(name)) {
        read.star()
        const base = oneName(read.braced())
        const file = oneName(read.braced())
        done()
        if (file) push({ type: 'include', path: file, base, pos })
        continue
      }

      if (
        name === 'caption' ||
        name === 'captionof' ||
        name === 'captionabove' ||
        name === 'captionbelow'
      ) {
        read.star()
        const env = name === 'captionof' ? oneName(read.braced()) : ''
        const short = read.optional()
        // The caption's own text is read on for words, references and labels
        done()
        const caption = new ArgumentReader(text, read.at, closeCache).braced()
        const plain = plainText(caption ?? short ?? '')
        if (env) push({ type: 'caption-of', env, text: plain, pos })
        else push({ type: 'caption', text: plain, pos })
        continue
      }
      if (
        name === 'includegraphics' ||
        name === 'includesvg' ||
        name === 'lstinputlisting'
      ) {
        read.star()
        const options = read.optional()
        const path = oneName(read.braced())
        done()
        if (name === 'lstinputlisting') {
          const label = oneName(option(options, 'label'))
          const title = plainText(option(options, 'caption'))
          if (label || title) {
            push({
              type: 'begin',
              env: name,
              kind: 'listing',
              title,
              label,
              pos,
            })
            push({ type: 'end', env: name, pos })
          }
        } else if (path) push({ type: 'image', path, pos })
        continue
      }
      if (name === 'graphicspath') {
        const inner = read.braced() ?? ''
        done()
        push({
          type: 'graphics-path',
          paths: Array.from(inner.matchAll(/\{([^{}]*)\}/g), path =>
            path[1].trim()
          ),
          pos,
        })
        continue
      }
      if (
        name === 'bibliography' ||
        name === 'addbibresource' ||
        name === 'addglobalbib'
      ) {
        read.optional()
        const files = list(read.braced())
        done()
        push({ type: 'bibliography', files, pos })
        continue
      }
      if (name === 'documentclass') {
        read.optional()
        const own = oneName(read.braced())
        done()
        push({ type: 'class', name: own, pos })
        continue
      }
      if (name === 'title') {
        read.optional()
        const title = read.braced()
        done()
        if (title != null) push({ type: 'title', text: plainText(title), pos })
        continue
      }
      if (name === 'appendix') {
        push({ type: 'appendix', pos })
        continue
      }
      if (/^(?:front|main|back)matter$/.test(name)) {
        push({ type: 'matter', numbered: name === 'mainmatter', pos })
        continue
      }
      if (name === 'externaldocument') {
        push({ type: 'unclear-labels', pos })
        read.optional()
        read.braced()
        done()
        continue
      }

      if (name === 'def' || name === 'gdef') {
        const head = /^\s*\\[a-zA-Z@]+[^{]*/.exec(
          text.slice(read.at, read.at + 200)
        )
        if (head) {
          read.at += head[0].length
          read.braced()
          done()
        }
        continue
      }
      if (DEFINING.test(name)) {
        read.star()
        if (read.braced() == null) {
          const own = /^\s*\\[a-zA-Z@]+/.exec(text.slice(read.at, read.at + 80))
          read.at += own?.[0].length ?? 0
        }
        while (read.optional() != null);
        read.braced()
        if (name.endsWith('DocumentCommand')) read.braced()
        done()
        continue
      }
      const silent = SKIP_DEFINITION[name] ?? SILENT[name]
      if (silent != null) {
        read.star()
        for (let i = 0; i < silent; i++) {
          while (read.optional() != null);
          if (read.braced() == null) break
        }
        if (name in SKIP_DEFINITION) while (read.optional() != null);
        done()
        continue
      }

      // Any other command: its options are no text, what is in braces may be
      if (text[token.lastIndex] === '[' && name !== 'item') {
        const start = token.lastIndex
        read.optional()
        if (read.at - start < 1000) done()
      }
    }
  }

  const isMath = (env: string) => {
    const bare = env.replace(/\*$/, '')
    return (
      OTHER_MATH_ENVS.has(bare) ||
      (EQUATION_ENVS.has(bare) && bare !== 'subequations')
    )
  }

  scan(source, null, 0)
  if (words > 0) events.push({ type: 'words', count: words, pos: wordsAt })
  return events
}
