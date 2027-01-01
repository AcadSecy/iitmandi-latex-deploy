import { SIUNITX_COMMANDS } from '@/features/mathjax/siunitx'
import { endOfEnvironment, readGroup } from './notes-reader'
import { expandMacro, Macro } from './macros'

// Turns the text of a LaTeX statement into a small tree of paragraphs, lists,
// tables and formulas. It never makes HTML: the dialog renders the tree as
// React elements, and MathJax gets the formulas alone.

export type Style =
  | 'strong'
  | 'em'
  | 'code'
  | 'underline'
  | 'small-caps'
  | 'sup'
  | 'sub'

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'math'; tex: string }
  | { type: 'style'; style: Style; children: Inline[] }
  | { type: 'reference'; label: string; words: string }
  | { type: 'break' }

export type ListItem = { term: Inline[] | null; blocks: Block[] }

export type ListKind = 'bullets' | 'numbers' | 'terms'

export type NumberStyle =
  | 'decimal'
  | 'lower-alpha'
  | 'upper-alpha'
  | 'lower-roman'
  | 'upper-roman'

export type Block =
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'math'; tex: string }
  | { type: 'list'; kind: ListKind; numbers: NumberStyle; items: ListItem[] }
  | { type: 'table'; rows: Inline[][][] }
  | { type: 'code'; text: string }
  | { type: 'quote'; blocks: Block[] }
  /** A drawing or picture, which only the PDF shows; `name` is its file */
  | { type: 'picture'; name?: string }

export const DISPLAY_MATH =
  /^(?:equation|align|gather|multline|flalign|alignat|eqnarray|displaymath|dmath|math|xalignat)\*?$/

const PICTURE =
  /^(?:figure|wrapfigure|tikzpicture|tikzcd|circuitikz|pspicture|picture|axis|forest|algorithm|algorithm2e|ganttchart)\*?$/
const GRAPHICS = /\\includegraphics\*?\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g
const CODE = /^(?:verbatim|Verbatim|BVerbatim|lstlisting|minted|alltt)\*?$/
const TABLE = /^(?:tabular|tabularx|tabulary|longtable|tblr)\*?$/
const LIST = /^(itemize|enumerate|description|compactitem|compactenum)\*?$/
const QUOTE = /^(?:quote|quotation|verse|displayquote)$/

/** Arguments in braces to skip after \begin{name} */
const ENVIRONMENT_ARGUMENTS: Record<string, number> = {
  minipage: 1,
  multicols: 1,
  column: 1,
  adjustbox: 1,
  spacing: 1,
  'tabular*': 1,
  tabularx: 1,
  tabulary: 1,
}

const STYLES: Record<string, Style> = {
  emph: 'em',
  textit: 'em',
  textsl: 'em',
  textbf: 'strong',
  alert: 'strong',
  structure: 'strong',
  texttt: 'code',
  underline: 'underline',
  uline: 'underline',
  textsc: 'small-caps',
  textsuperscript: 'sup',
  textsubscript: 'sub',
}

/** Commands such as \bfseries, which hold to the end of their group */
const SWITCHES: Record<string, Style> = {
  bf: 'strong',
  bfseries: 'strong',
  it: 'em',
  itshape: 'em',
  em: 'em',
  sl: 'em',
  slshape: 'em',
  tt: 'code',
  ttfamily: 'code',
  sc: 'small-caps',
  scshape: 'small-caps',
}

/** How many arguments a command has, and which of them is its text, if any */
const ARGUMENTS: Record<string, [number, number?]> = {
  label: [1],
  index: [1],
  glossary: [1],
  vspace: [1],
  hspace: [1],
  color: [1],
  pagecolor: [1],
  pagestyle: [1],
  thispagestyle: [1],
  footnote: [1],
  footnotetext: [1],
  footnotemark: [0],
  marginpar: [1],
  marginnote: [1],
  sidenote: [1],
  todo: [1],
  phantom: [1],
  hphantom: [1],
  vphantom: [1],
  phantomsection: [0],
  input: [1],
  include: [1],
  bibliography: [1],
  bibliographystyle: [1],
  setlength: [2],
  addtolength: [2],
  setcounter: [2],
  addtocounter: [2],
  stepcounter: [1],
  refstepcounter: [1],
  addcontentsline: [3],
  markright: [1],
  usebeamercolor: [1],
  setbeamercolor: [2],
  fontsize: [2],
  caption: [1],
  captionof: [2],
  captionsetup: [1],
  cline: [1],
  cmidrule: [1],
  rule: [2],
  usepackage: [1],
  tikzset: [1],
  pgfplotsset: [1],
  textcolor: [2, 1],
  colorbox: [2, 1],
  fcolorbox: [3, 2],
  href: [2, 1],
  hypertarget: [2, 1],
  hyperlink: [2, 1],
  hyperref: [1, 0],
  parbox: [2, 1],
  scalebox: [2, 1],
  raisebox: [2, 1],
  rotatebox: [2, 1],
  resizebox: [3, 2],
  multicolumn: [3, 2],
  multirow: [3, 2],
  texorpdfstring: [2, 0],
  foreignlanguage: [2, 1],
  section: [1, 0],
  subsection: [1, 0],
  subsubsection: [1, 0],
}

const SYMBOLS: Record<string, string> = {
  ldots: '…',
  dots: '…',
  textellipsis: '…',
  textbackslash: '\\',
  textasciitilde: '~',
  textasciicircum: '^',
  textbar: '|',
  textless: '<',
  textgreater: '>',
  textendash: '–',
  textemdash: '—',
  textquoteleft: '‘',
  textquoteright: '’',
  textquotedblleft: '“',
  textquotedblright: '”',
  lq: '‘',
  rq: '’',
  textbullet: '•',
  textdegree: '°',
  textperiodcentered: '·',
  S: '§',
  P: '¶',
  dag: '†',
  ddag: '‡',
  copyright: '©',
  texttrademark: '™',
  textregistered: '®',
  pounds: '£',
  euro: '€',
  LaTeX: 'LaTeX',
  TeX: 'TeX',
  ss: 'ß',
  o: 'ø',
  O: 'Ø',
  l: 'ł',
  L: 'Ł',
  ae: 'æ',
  AE: 'Æ',
  oe: 'œ',
  OE: 'Œ',
  aa: 'å',
  AA: 'Å',
  i: 'ı',
  j: 'ȷ',
  quad: ' ',
  qquad: ' ',
  enspace: ' ',
  thinspace: ' ',
  space: ' ',
  ' ': ' ',
  '\n': ' ',
  ',': ' ',
  ';': ' ',
  ':': ' ',
  '!': '',
  '/': '',
  '-': '',
  '@': '',
  '%': '%',
  '&': '&',
  '#': '#',
  _: '_',
  $: '$',
  '{': '{',
  '}': '}',
  qed: '',
  xspace: '',
}

const ACCENTS: Record<string, string> = {
  '`': '\u0300',
  "'": '\u0301',
  '^': '\u0302',
  '~': '\u0303',
  '=': '\u0304',
  '.': '\u0307',
  '"': '\u0308',
  u: '\u0306',
  r: '\u030a',
  H: '\u030b',
  v: '\u030c',
  c: '\u0327',
  k: '\u0328',
  d: '\u0323',
  b: '\u0331',
}

const REFERENCE = /^(?:eq|page|c|C|auto|v|V|name|th|title|labelc)?ref$/
const CITATION = /^[a-zA-Z]*cite[a-zA-Z]*$/

// Enough for any card, and an end for a macro that calls itself
const MAX_EXPANSIONS = 500
const MAX_LENGTH = 200_000

/** The words of a label: eq:euler-lagrange gives "euler lagrange" */
export function labelWords(label: string) {
  return label
    .slice(label.lastIndexOf(':') + 1)
    .replace(/[_\-.\s]+/g, ' ')
    .trim()
}

/** Takes \label{...} out, which means nothing outside the document */
export function withoutLabels(tex: string) {
  return tex.replace(/\\label\s*\{[^{}]*\}[ \t]*/g, '')
}

/**
 * Takes out what shows a formula step by step on slides. Only beamer has
 * these commands.
 */
export function withoutOverlays(tex: string) {
  if (!/\\(?:pause|only|onslide|uncover|visible|alert)(?![a-zA-Z])/.test(tex)) {
    return tex
  }
  const command =
    /\\(?:pause(?![a-zA-Z])(?:\s*\[\d+\])?|(?:only|onslide|uncover|visible|alert)(?![a-zA-Z])\*?(?:\s*<[^<>]{0,30}>)?)/g
  let result = ''
  let done = 0
  for (let match = command.exec(tex); match; match = command.exec(tex)) {
    const from = command.lastIndex
    const group = match[0].startsWith('\\pause') ? null : readGroup(tex, from)
    result += tex.slice(done, match.index)
    // one symbol for a power or an index, and a space for the command before
    const inside = group ? tex.slice(group.start, group.end) : ''
    result += /[_^]\s*$/.test(result)
      ? `{${withoutOverlays(inside)}}`
      : ` ${withoutOverlays(inside)}`
    done = group?.next ?? from
    command.lastIndex = done
  }
  return result + tex.slice(done)
}

function numberStyle(options: string): NumberStyle {
  if (/\\alph|\(?a[).]/.test(options)) return 'lower-alpha'
  if (/\\Alph|\(?A[).]/.test(options)) return 'upper-alpha'
  if (/\\roman|\(?i[).]/.test(options)) return 'lower-roman'
  if (/\\Roman|\(?I[).]/.test(options)) return 'upper-roman'
  return 'decimal'
}

/** The end of the math that opens before `from`, or -1 */
function endOfMath(tex: string, close: string, from: number) {
  let first = -1
  let depth = 0
  for (let i = from; i < tex.length; i++) {
    if (tex.startsWith(close, i)) {
      // a formula in words of the formula, as in \text{if $x$}
      if (depth <= 0) return i
      if (first === -1) first = i
    }
    if (tex[i] === '\\') i++
    else if (tex[i] === '{') depth++
    else if (tex[i] === '}') depth--
  }
  return first
}

type Context = { macros: Map<string, Macro>; expansions: number }

class TextParser {
  private blocks: Block[] = []
  private line: Inline[] = []
  private at = 0

  constructor(
    private tex: string,
    private context: Context,
    private depth: number
  ) {}

  parse(): Block[] {
    while (this.at < this.tex.length) this.step()
    this.endParagraph()
    return this.blocks
  }

  private step() {
    const { tex } = this
    const char = tex[this.at]
    if (char === '\\') {
      this.command()
    } else if (char === '$') {
      const close = tex[this.at + 1] === '$' ? '$$' : '$'
      const from = this.at + close.length
      const end = endOfMath(tex, close, from)
      if (end === -1) {
        this.at += close.length
        return
      }
      this.at = end + close.length
      this.math(tex.slice(from, end), close === '$$')
    } else if (char === '{') {
      const group = readGroup(tex, this.at)
      if (group) {
        this.at = group.next
        this.append(this.inner(tex.slice(group.start, group.end)))
      } else {
        this.at++
      }
    } else if (/\s/.test(char)) {
      const space = /^\s+/.exec(tex.slice(this.at))![0]
      this.at += space.length
      if (space.split('\n').length > 2) this.endParagraph()
      else this.text(' ')
    } else {
      const plain = /^(?:[^\\${}\s~`'\-&]+|---?|``?|''?|[^])/.exec(
        tex.slice(this.at, this.at + 5000)
      )![0]
      this.at += plain.length
      const written: Record<string, string> = {
        '``': '“',
        "''": '”',
        '`': '‘',
        "'": '’',
        '--': '–',
        '---': '—',
        '~': '\u00a0',
        '}': '',
        '&': ' ',
      }
      this.text(written[plain] ?? plain)
    }
  }

  private inner(tex: string) {
    if (this.depth > 40) return []
    return new TextParser(tex, this.context, this.depth + 1).parse()
  }

  private inline(tex: string) {
    return inlineOf(this.inner(tex))
  }

  private text(text: string) {
    const last = this.line.at(-1)
    const start =
      !last ||
      last.type === 'break' ||
      (last.type === 'text' && last.text.endsWith(' '))
    if (text === ' ' && start) return
    if (last?.type === 'text') last.text += text
    else if (text) this.line.push({ type: 'text', text })
  }

  private endParagraph() {
    while (this.line.at(-1)?.type === 'break') this.line.pop()
    const last = this.line.at(-1)
    if (last?.type === 'text') last.text = last.text.trimEnd()
    if (this.line.some(node => node.type !== 'text' || node.text.trim())) {
      this.blocks.push({ type: 'paragraph', children: this.line })
    }
    this.line = []
  }

  private block(block: Block) {
    this.endParagraph()
    this.blocks.push(block)
  }

  private append(blocks: Block[]) {
    blocks.forEach((block, index) => {
      if (block.type !== 'paragraph') {
        this.block(block)
        return
      }
      if (index > 0) this.endParagraph()
      for (const node of block.children) {
        if (node.type === 'text') this.text(node.text)
        else this.line.push(node)
      }
    })
  }

  private picture(name: string | null) {
    this.block({ type: 'picture', ...(name?.trim() ? { name } : {}) })
  }

  private math(tex: string, display: boolean) {
    const clean = withoutOverlays(withoutLabels(tex)).trim()
    if (!clean) return
    if (display) this.block({ type: 'math', tex: clean })
    else this.line.push({ type: 'math', tex: clean })
  }

  private styled(style: Style, blocks: Block[]) {
    this.append(
      blocks.map(block =>
        block.type === 'paragraph'
          ? {
              ...block,
              children: [{ type: 'style', style, children: block.children }],
            }
          : block
      )
    )
  }

  /** Moves past `[...]` or `<...>` and gives its text */
  private option(open = '[', close = ']') {
    const from = this.at + /^[ \t]*/.exec(this.tex.slice(this.at))![0].length
    if (this.tex[from] !== open) return null
    const group = readGroup(this.tex, from, open, close)
    if (!group || (open === '<' && group.end - group.start > 30)) return null
    this.at = group.next
    return this.tex.slice(group.start, group.end)
  }

  /** Moves past an argument and gives its text */
  private argument(): string | null {
    const group = readGroup(this.tex, this.at)
    if (group) {
      this.at = group.next
      return this.tex.slice(group.start, group.end)
    }
    const token = /^\s*(\\[a-zA-Z]+|\\.|[^\s{}\\])/.exec(
      this.tex.slice(this.at, this.at + 100)
    )
    if (!token) return null
    this.at += token[0].length
    return token[1]
  }

  private command() {
    const { tex } = this
    const start = this.at
    const name = /^\\([a-zA-Z@]+|[^]|$)/.exec(tex.slice(start, start + 100))![1]
    this.at += 1 + name.length
    if (!name) return

    if (name === '(' || name === '[') {
      const close = name === '(' ? '\\)' : '\\]'
      const end = tex.indexOf(close, this.at)
      if (end === -1) return
      const math = tex.slice(this.at, end)
      this.at = end + close.length
      this.math(math, name === '[')
      return
    }
    if (name === '\\' || name === 'newline' || name === 'linebreak') {
      if (tex[this.at] === '*') this.at++
      this.option()
      if (this.line.length > 0) this.line.push({ type: 'break' })
      return
    }
    if (name === 'par') {
      this.endParagraph()
      this.space()
      return
    }
    if (name === 'begin') {
      this.environment()
      return
    }
    if (name === 'end') {
      this.argument()
      return
    }

    const macro = this.context.macros.get(name)
    if (macro && macro.type !== 'environment' && macro.type !== 'let') {
      this.expand(macro)
      return
    }
    if (Object.hasOwn(ACCENTS, name)) {
      this.accent(name)
      return
    }
    if (Object.hasOwn(SYMBOLS, name)) {
      this.text(SYMBOLS[name])
      if (/^[a-zA-Z]/.test(name) && name !== 'xspace') this.space()
      return
    }
    if (tex[this.at] === '*') this.at++
    if (Object.hasOwn(SWITCHES, name)) {
      const rest = this.inner(tex.slice(this.at))
      this.at = tex.length
      this.styled(SWITCHES[name], rest)
      return
    }
    if (Object.hasOwn(STYLES, name)) {
      this.option('<', '>')
      const argument = this.argument()
      if (argument !== null) this.styled(STYLES[name], this.inner(argument))
      return
    }
    if (name === 'ensuremath') {
      this.math(this.argument() ?? '', false)
      return
    }
    if (SIUNITX_COMMANDS.has(`\\${name}`) || name === 'ce' || name === 'pu') {
      const written = new RegExp(
        `^\\s*(?:\\[[^\\]]*\\])?(?:\\s*\\{(?:[^{}]|\\{[^{}]*\\})*\\}){1,3}`
      ).exec(tex.slice(this.at, this.at + 1000))
      if (written) this.at += written[0].length
      this.math(tex.slice(start, this.at), false)
      return
    }
    if (REFERENCE.test(name)) {
      const label = (this.argument() ?? '').trim()
      if (label) {
        this.line.push({ type: 'reference', label, words: labelWords(label) })
      }
      return
    }
    if (CITATION.test(name)) {
      this.option()
      this.option()
      const keys = this.argument()
      if (keys && name !== 'nocite') this.text(`[${keys.trim()}]`)
      return
    }
    if (name === 'includegraphics') {
      this.option()
      this.picture(this.argument())
      return
    }
    if (name === 'url' || name === 'path') {
      const text = this.argument() ?? ''
      this.line.push({
        type: 'style',
        style: 'code',
        children: [{ type: 'text', text }],
      })
      return
    }
    if (name === 'enquote') {
      this.text('“')
      this.append(this.inner(this.argument() ?? ''))
      this.text('”')
      return
    }
    if (name === 'verb' || name === 'lstinline') {
      const mark = tex[this.at]
      const end = mark ? tex.indexOf(mark, this.at + 1) : -1
      if (end === -1) return
      const text = tex.slice(this.at + 1, end)
      this.at = end + 1
      this.line.push({
        type: 'style',
        style: 'code',
        children: [{ type: 'text', text }],
      })
      return
    }
    if (Object.hasOwn(ARGUMENTS, name)) {
      const [count, shown] = ARGUMENTS[name]
      this.option()
      const args: (string | null)[] = []
      while (args.length < count) args.push(this.argument())
      const text = shown === undefined ? null : args[shown]
      if (text) this.append(this.inner(text))
      return
    }
    if (name === 'item') this.option()
    // Any other command goes, and what it holds stays
    while (this.option() !== null || this.option('<', '>') !== null);
    if (tex[this.at] !== '{') this.space()
  }

  /** The space that ends a command is not in the text */
  private space() {
    const space = /^[ \t]*\n?[ \t]*/.exec(this.tex.slice(this.at))![0]
    if (!/^[ \t]*\n/.test(this.tex.slice(this.at + space.length))) {
      this.at += space.length
    }
  }

  private accent(name: string) {
    const letter = (this.argument() ?? '')
      .replace(/^\\([ij])$/, '$1')
      .replace(/[{}]/g, '')
    this.text(letter.charAt(0) + ACCENTS[name] + letter.slice(1))
    const last = this.line.at(-1)
    if (last?.type === 'text') last.text = last.text.normalize('NFC')
  }

  private expand(macro: Macro) {
    if (this.tex[this.at] === '*') this.at++
    const args: string[] = []
    if (macro.args > 0 && macro.optional !== null) {
      args.push(this.option() ?? macro.optional)
    }
    while (args.length < macro.args) args.push(this.argument() ?? '')
    if (
      ++this.context.expansions > MAX_EXPANSIONS ||
      this.tex.length > MAX_LENGTH
    ) {
      return
    }
    const body = expandMacro(macro, args)
    if (macro.args === 0 && !/\\xspace\s*$/.test(body)) this.space()
    // a command at its end must not take the letters after it
    const gap =
      /\\[a-zA-Z]+$/.test(body) && /^[a-zA-Z]/.test(this.tex.slice(this.at))
    this.tex = `${body}${gap ? '{}' : ''}${this.tex.slice(this.at)}`
    this.at = 0
  }

  private environment() {
    const { tex } = this
    const name = this.argument()
    if (name === null) return
    const from = this.at
    const end = endOfEnvironment(tex, name, from)
    const contentEnd = end === -1 ? tex.length : end
    const next =
      end === -1
        ? tex.length
        : end + /^\\end\s*\{[^{}]*\}/.exec(tex.slice(end))![0].length

    if (DISPLAY_MATH.test(name)) {
      const body = tex.slice(from, contentEnd)
      this.at = next
      if (/^(?:math|displaymath|dmath\*?)$/.test(name)) {
        this.math(body, name !== 'math')
      } else if (body.trim()) {
        this.math(`\\begin{${name}}${body}\\end{${name}}`, true)
      }
      return
    }
    if (PICTURE.test(name)) {
      const files = Array.from(
        tex.slice(from, contentEnd).matchAll(GRAPHICS),
        ([, name]) => name.trim()
      )
      this.at = next
      this.picture(files.join(', '))
      return
    }
    if (CODE.test(name)) {
      this.at = next
      const text = tex
        .slice(from, contentEnd)
        .replace(/^(?:\[[^\]\n]*\])?(?:\{[^{}\n]*\})?[ \t]*\n/, '')
      this.block({ type: 'code', text: text.trimEnd() })
      return
    }

    const options: string[] = []
    const readOptions = () => {
      for (;;) {
        const option = this.option() ?? this.option('<', '>')
        if (option === null) return
        options.push(option)
      }
    }
    readOptions()
    const skipped = Object.hasOwn(ENVIRONMENT_ARGUMENTS, name)
      ? ENVIRONMENT_ARGUMENTS[name]
      : (this.context.macros.get(name)?.args ?? 0)
    for (let n = 0; n < skipped; n++) this.argument()
    readOptions()

    if (TABLE.test(name)) this.argument()
    const body = tex.slice(this.at, contentEnd)
    this.at = next

    if (LIST.test(name)) {
      this.block({
        type: 'list',
        kind: name.startsWith('desc')
          ? 'terms'
          : /enum/.test(name)
            ? 'numbers'
            : 'bullets',
        numbers: numberStyle(options.join(',')),
        items: listItems(body).map(({ term, text }) => ({
          term: term === null ? null : this.inline(term),
          blocks: this.inner(text),
        })),
      })
    } else if (TABLE.test(name)) {
      this.block({
        type: 'table',
        rows: tableRows(body).map(cells =>
          cells.map(cell => this.inline(cell))
        ),
      })
    } else if (QUOTE.test(name)) {
      this.block({ type: 'quote', blocks: this.inner(body) })
    } else {
      this.endParagraph()
      this.append(this.inner(body))
      this.endParagraph()
    }
  }
}

/** The content of blocks on one line */
function inlineOf(blocks: Block[]): Inline[] {
  return blocks.flatMap((block, index): Inline[] => {
    const space: Inline[] = index > 0 ? [{ type: 'text', text: ' ' }] : []
    if (block.type === 'paragraph') return [...space, ...block.children]
    if (block.type === 'math') {
      return [...space, { type: 'math', tex: block.tex }]
    }
    return []
  })
}

/** The parts of a list, without those of the lists in it */
export function listItems(body: string) {
  const items: { term: string | null; from: number; start: number }[] = []
  const ends: number[] = []
  const tokens = /\\(?:(begin|end)\s*\{[^{}]*\}|(item)(?![a-zA-Z])|[^])/g
  let depth = 0
  for (let token = tokens.exec(body); token; token = tokens.exec(body)) {
    if (token[1]) {
      depth += token[1] === 'begin' ? 1 : -1
    } else if (token[2] && depth === 0) {
      ends.push(token.index)
      let from = tokens.lastIndex
      const overlay = /^\s*<[^<>]{0,30}>/.exec(body.slice(from, from + 40))
      if (overlay) from += overlay[0].length
      const term = readGroup(body, from, '[', ']')
      items.push({
        term: term ? body.slice(term.start, term.end) : null,
        from: term?.next ?? from,
        start: token.index,
      })
      tokens.lastIndex = term?.next ?? from
    }
  }
  return items.map(({ term, from, start }, index) => ({
    term,
    start,
    text: body.slice(from, ends[index + 1] ?? body.length).trim(),
  }))
}

function tableRows(body: string) {
  const rows: string[][] = [['']]
  const tokens =
    /\\\\(?:\*|\s*\[[^\]]*\])?|\\tabularnewline|\\[^]|&|[{}]|[^\\&{}]+/g
  let depth = 0
  for (const [token] of body
    .replace(
      /\\(?:hline|toprule|midrule|bottomrule|endhead|endfirsthead|endfoot|endlastfoot)(?![a-zA-Z])|\\(?:cline|cmidrule)(?:\([^)]*\))?\{[^{}]*\}/g,
      ''
    )
    .matchAll(tokens)) {
    if (token === '{') depth++
    if (token === '}') depth--
    if (depth === 0 && /^\\(?:\\|tabularnewline)/.test(token)) rows.push([''])
    else if (depth === 0 && token === '&') rows.at(-1)!.push('')
    else rows.at(-1)![rows.at(-1)!.length - 1] += token
  }
  return rows.filter(row => row.some(cell => cell.trim()))
}

/** The LaTeX of a statement, title or heading as a tree */
export function parseLatexText(tex: string, macros: Macro[] = []): Block[] {
  const context = {
    macros: new Map(macros.map(macro => [macro.name, macro])),
    expansions: 0,
  }
  return new TextParser(tex, context, 0).parse()
}

/** The LaTeX of a title or a heading, on one line */
export function parseLatexLine(tex: string, macros: Macro[] = []): Inline[] {
  return inlineOf(parseLatexText(tex, macros))
}

function plainInline(nodes: Inline[]): string {
  return nodes
    .map(node => {
      if (node.type === 'text') return node.text
      if (node.type === 'math') return node.tex
      if (node.type === 'style') return plainInline(node.children)
      return node.type === 'reference' ? node.words : ' '
    })
    .join('')
}

/** A title or heading as text alone, formulas as they are written */
export function plainText(tex: string, macros: Macro[] = []) {
  return plainInline(parseLatexLine(tex, macros)).replace(/\s+/g, ' ').trim()
}
