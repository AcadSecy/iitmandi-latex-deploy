import type { HindiSetup } from '../../../hindi-typing/frontend/js/hindi-setup'
import { escapeCode, escapeText, plainCode } from './latex-text'
import { cleanMath, MathContext } from './math'
import { Block, Inline, Item, plainInline } from './model'
import type { Notes } from './notes'

/** What is known about the document that the result goes into */
export type Target = {
  documentClass: string | null
  /** Whether \chapter is there */
  hasChapters: boolean
  isBeamer: boolean
  twoColumns: boolean
  hasAllLatin: boolean
  hindi: HindiSetup | null
  /** Commands that the document defines */
  macros: Set<string>
}

export const LEVELS = [
  'chapter',
  'section',
  'subsection',
  'subsubsection',
  'paragraph',
  'subparagraph',
] as const
export type Level = (typeof LEVELS)[number]

export type LatexOptions = {
  /** What the highest heading becomes */
  top: Level
  isNumbered: boolean
  code: 'verbatim' | 'listings'
}

const LANGUAGES: Record<string, string> = {
  python: 'Python',
  py: 'Python',
  python3: 'Python',
  c: 'C',
  h: 'C',
  cpp: 'C++',
  'c++': 'C++',
  cc: 'C++',
  java: 'Java',
  matlab: 'Matlab',
  octave: 'Octave',
  r: 'R',
  sql: 'SQL',
  bash: 'bash',
  sh: 'sh',
  shell: 'bash',
  zsh: 'bash',
  console: 'bash',
  html: 'HTML',
  xml: 'XML',
  latex: '[LaTeX]TeX',
  tex: '[LaTeX]TeX',
  fortran: 'Fortran',
  haskell: 'Haskell',
  perl: 'Perl',
  php: 'PHP',
  ruby: 'Ruby',
  lua: '[5.2]Lua',
  verilog: 'Verilog',
  vhdl: 'VHDL',
  scilab: 'Scilab',
  make: 'make',
  makefile: 'make',
  go: 'Go',
  mathematica: 'Mathematica',
  lisp: 'Lisp',
  prolog: 'Prolog',
  pascal: 'Pascal',
  assembly: '[x86masm]Assembler',
  asm: '[x86masm]Assembler',
}

type Place = {
  /** In braces or a cell: nothing that takes lines of its own */
  isTight: boolean
  inNote: boolean
  inHeading?: boolean
}
const FREE: Place = { isTight: false, inNote: false }
const TIGHT: Place = { isTight: true, inNote: false }

const LINE = 76

/** Breaks a paragraph at its spaces. In LaTeX a new line is a space. */
export function wrapLines(text: string, indent = ''): string {
  const lines: string[] = []
  for (const part of text.split('\n')) {
    let line = ''
    for (const word of part.trim().split(' ')) {
      if (line && line.length + word.length + 1 > LINE - indent.length) {
        lines.push(line)
        line = word
      } else {
        line += (line ? ' ' : '') + word
      }
    }
    lines.push(line)
  }
  return lines.map(line => (line ? indent + line : line)).join('\n')
}

/** A row or an item that starts with [ would be read as an option */
const guard = (text: string) => text.replace(/^(\s*)([[*])/, '$1{$2}')

class Writer {
  private context: MathContext

  constructor(
    private target: Target,
    private options: LatexOptions,
    private notes: Notes,
    private packages: Set<string>
  ) {
    this.context = {
      notes,
      packages,
      hindi: target.hindi,
      hasAllLatin: target.hasAllLatin,
      macros: target.macros,
      before: '',
    }
  }

  inline(nodes: Inline[], place: Place = FREE): string {
    this.context.before = ''
    return this.nodes(nodes, place)
      .replace(/^(?:\\\\\n)+|(?:\\\\\n)+$/g, '')
      .trim()
  }

  private nodes(nodes: Inline[], place: Place): string {
    let result = ''
    nodes.forEach((node, i) => {
      if (node.type === 'break') {
        const next = nodes[i + 1]
        const last = nodes[i - 1]
        const isFormula = (other: Inline | undefined) =>
          other?.type === 'math' && other.isBlock
        this.context.before = ''
        if (place.isTight) result += ' '
        else if (
          result.trim() &&
          next &&
          !/(?:\\\\|\\\]|\}|^)\n\s*$/.test(result) &&
          !isFormula(next) &&
          !isFormula(last)
        ) {
          result = `${result.trimEnd()}\\\\\n`
        }
        return
      }
      let text = this.node(node, place)
      if (/^\\footnote/.test(text)) result = result.trimEnd()
      if (/\\\\\n$/.test(result)) text = guard(text.trimStart())
      result += text
    })
    return result
  }

  private node(node: Inline, place: Place): string {
    const { context, notes } = this
    switch (node.type) {
      case 'text':
        return escapeText(node.text.replace(/\s*\n\s*/g, ' '), context)
      case 'code':
        return escapeCode(node.text.trim(), context)
      case 'math':
        return this.math(node, place)
      case 'strong':
      case 'em':
      case 'underline':
      case 'sup':
      case 'sub':
      case 'strike': {
        if (node.type === 'strike') {
          // a line through words needs a package that breaks links and math
          notes.add('struck', plainInline(node.children))
          return ''
        }
        const text = this.nodes(node.children, {
          ...place,
          isTight: true,
        }).trim()
        if (!text) return ''
        const command = {
          strong: 'textbf',
          em: 'emph',
          underline: 'underline',
          sup: 'textsuperscript',
          sub: 'textsubscript',
        }[node.type]
        return `\\${command}{${text}}`
      }
      case 'link':
        return this.link(node.href, node.children, place)
      case 'image': {
        const source = /^data:/.test(node.src) ? '' : node.src
        notes.add('image', node.alt || source.split('/').pop() || undefined)
        if (place.isTight) return ''
        const words = `${node.alt} ${source}`
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 80)
        return `\n% picture: ${words}\n`
      }
      case 'footnote': {
        const before = context.before
        if (node.children.length === 0) {
          notes.add('footnote')
          return ''
        }
        const text = this.nodes(node.children, {
          isTight: true,
          inNote: true,
        }).trim()
        context.before = before
        if (!text) return ''
        return place.isTight || place.inNote
          ? ` (${text})`
          : `\\footnote{${text}}`
      }
      default:
        return ''
    }
  }

  private math(node: Extract<Inline, { type: 'math' }>, place: Place) {
    const isBlock = node.isBlock && !place.isTight
    const clean = cleanMath(node.tex, isBlock, this.context)
    this.context.before = 'a'
    if (!clean) {
      this.notes.add('formula', node.source.replace(/\s+/g, ' ').trim())
      return escapeCode(node.source.trim(), this.context)
    }
    return clean.isBlock ? `\n${clean.tex}\n` : clean.tex
  }

  private link(href: string, children: Inline[], place: Place) {
    const { context } = this
    const text = this.nodes(children, { ...place, isTight: true }).trim()
    const clean = href.trim()
    if (!/^(?:https?:\/\/|mailto:|ftp:\/\/)[^\s]+$/i.test(clean)) {
      if (!clean.startsWith('#')) this.notes.add('link', clean)
      return text
    }
    if (!this.target.isBeamer) this.packages.add('hyperref')
    const address = clean
      .replace(/[^\u0021-\u007e]/gu, char => encodeURIComponent(char))
      .replace(
        /[\\{}^`<>"|]/g,
        char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
      )
    const plain = plainInline(children).trim()
    const escape = (part: string) => part.replace(/[%#&]/g, '\\$&')
    context.before = 'a'
    // an address in a heading breaks the bookmarks of the PDF
    if (place.inHeading && (!text || plain === clean)) return text
    if (!text || plain === clean || `https://${plain}` === clean) {
      // \url breaks long addresses, and may stand in braces when these are escaped
      const isPlain =
        /^[\u0021-\u007e]+$/.test(plain) && !/[\\{}^`<>"|]/.test(plain)
      if (plain === clean && plain === address)
        return `\\url{${escape(address)}}`
      const shown = isPlain
        ? `\\nolinkurl{${escape(plain)}}`
        : escapeCode(plain || clean, context)
      return `\\href{${escape(address)}}{${shown}}`
    }
    return `\\href{${escape(address)}}{${text}}`
  }

  blocks(
    blocks: Block[],
    depth: Depth,
    shift: (level: number) => Level | null
  ): string {
    let result = ''
    let last: Block | undefined
    for (const block of blocks) {
      const text = this.block(block, depth, shift)
      if (!text.trim()) continue
      if (last) result += gapBetween(last, result, block, text, depth.inside)
      result += text
      last = block
    }
    return result.replace(/\n{3,}/g, '\n\n')
  }

  private paragraph(nodes: Inline[]) {
    const text = this.inline(nodes)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{2,}/g, '\n')
      // \\ would read a [ after it as its option, also behind a comment
      .replace(/(\\\\\n(?:% picture:[^\n]*\n)*)([[*])/g, '$1{$2}')
      .trim()
    return layOut(text)
  }

  private block(
    block: Block,
    depth: Depth,
    shift: (level: number) => Level | null
  ): string {
    switch (block.type) {
      case 'paragraph':
        return this.paragraph(block.children)
      case 'heading':
        return this.heading(block.level, block.children, depth, shift)
      case 'rule':
        this.notes.add('rule')
        return ''
      case 'code':
        return this.code(block.text, block.language, depth)
      case 'quote': {
        if (depth.all >= 5) return this.blocks(block.blocks, depth, () => null)
        const inner = this.blocks(
          block.blocks,
          { ...depth, all: depth.all + 1, inside: true },
          () => null
        )
        return inner ? `\\begin{quote}\n${indent(inner)}\n\\end{quote}` : ''
      }
      case 'list':
        return this.list(block, depth)
      case 'table':
        return this.table(block, depth)
    }
  }

  private heading(
    level: number,
    children: Inline[],
    depth: Depth,
    shift: (level: number) => Level | null
  ) {
    const text = this.inline(children, { ...TIGHT, inHeading: true })
    if (!text) return ''
    const command = depth.inside ? null : shift(level)
    if (!command) return `\\textbf{${text}}`
    if (this.target.isBeamer) return `\\structure{\\textbf{${text}}}`
    return wrapLines(
      `\\${command}${this.options.isNumbered ? '' : '*'}{${text}}`
    )
  }

  private code(source: string, language: string, depth: Depth) {
    const text = plainCode(source, this.context)
      .replace(/^(?:[ ]*\n)+|\s+$/g, '')
      .replace(/[ ]+$/gm, '')
    if (!text) return ''
    const isPlain = /^[\n -~]*$/.test(text)
    // slides read code only in a frame that is made for it
    const isBroken = /\\end\s*\{(?:verbatim|lstlisting)\}/.test(text)
    if (this.target.isBeamer || isBroken) return this.typedLines(text)
    if (this.options.code === 'listings' && isPlain) {
      this.packages.add('listings')
      const known = Object.hasOwn(LANGUAGES, language)
        ? LANGUAGES[language]
        : undefined
      const name = known
        ? `language=${known.startsWith('[') ? `{${known}}` : known}, `
        : ''
      return `\\begin{lstlisting}[${name}basicstyle=\\ttfamily\\small, breaklines=true]\n${text}\n\\end{lstlisting}`
    }
    const most = Math.max(...text.split('\n').map(line => line.length))
    if (most > (this.target.twoColumns ? 46 : 80) - depth.all * 4)
      this.notes.add('long-code')
    return `\\begin{verbatim}\n${text}\n\\end{verbatim}`
  }

  /** Code line by line, where verbatim does not work */
  private typedLines(text: string) {
    const lines = text.split('\n').map(line => {
      const space = /^ */.exec(line)![0].length
      const code = line.trim() ? escapeCode(line.trim(), this.context) : ''
      return `${space > 0 ? `\\hspace*{${space / 2}em}` : ''}${code || '~'}`
    })
    return `\\begin{flushleft}\n  ${lines.join(' \\\\\n  ')}\n\\end{flushleft}`
  }

  private list(block: Extract<Block, { type: 'list' }>, depth: Depth): string {
    const items = block.items.filter(item => item.blocks.length > 0)
    if (items.length === 0) return ''
    const most = this.target.isBeamer ? 3 : 4
    const own = block.isNumbered ? depth.numbered : depth.bullets
    // in slides both kinds count together
    const used = this.target.isBeamer ? depth.numbered + depth.bullets : own
    if (used >= most || depth.all >= 6) {
      this.notes.add('deep')
      return items
        .map((item, i) =>
          this.blocks(
            [
              ...withLead(
                item,
                block.isNumbered ? `${block.start + i}. ` : '– '
              ),
            ],
            { ...depth, inside: true },
            () => null
          )
        )
        .join('\n\n')
    }
    const inner: Depth = {
      all: depth.all + 1,
      inside: true,
      numbered: depth.numbered + (block.isNumbered ? 1 : 0),
      bullets: depth.bullets + (block.isNumbered ? 0 : 1),
    }
    const name = block.isNumbered ? 'enumerate' : 'itemize'
    const counter = `enum${['i', 'ii', 'iii', 'iv'][depth.numbered]}`
    const start =
      block.isNumbered && block.start > 1
        ? `\n  \\setcounter{${counter}}{${block.start - 1}}`
        : ''
    const body = items.map(item => {
      let sign = ''
      if (item.done !== undefined) {
        this.packages.add('amssymb')
        sign = item.done ? '[$\\boxtimes$]' : '[$\\square$]'
      }
      const text = this.blocks(item.blocks, inner, () => null)
      return hang(`\\item${sign} ${sign ? text : guard(text)}`.trimEnd())
    })
    return `\\begin{${name}}${start}\n${indent(body.join('\n'))}\n\\end{${name}}`
  }

  private table(
    block: Extract<Block, { type: 'table' }>,
    depth: Depth
  ): string {
    const cell = (nodes: Inline[]) => this.inline(joinBreaks(nodes), TIGHT)
    const header = block.header?.map(cell) ?? null
    const rows = block.rows
      .map(row => row.map(cell))
      .filter(row => row.some(Boolean))
    if (rows.length === 0 && !header) return ''
    const count = block.align.length
    const everything = header ? [header, ...rows] : rows
    const widths = block.align.map((_, c) =>
      Math.max(...everything.map(row => printedWidth(row[c] ?? '')))
    )
    const room =
      (this.target.twoColumns ? 42 : this.target.isBeamer ? 56 : 74) -
      depth.all * 5 -
      count * 2
    const total = widths.reduce((sum, width) => sum + width, 0)
    this.packages.add('booktabs')
    const line = (row: string[], i: number) =>
      `${i === 0 || row[0] ? guard(row.join(' & ')) : row.join(' & ')} \\\\`
    const isLong =
      rows.length > 30 &&
      !this.target.twoColumns &&
      !this.target.isBeamer &&
      !depth.inside

    let spec: string
    let isWide = false
    if (total <= room) {
      spec = block.align.join('')
    } else {
      isWide = true
      // the narrow columns keep their width, the others share the rest
      const fair = room / count
      const grows = widths.map(width => width > fair)
      if (isLong) {
        const narrow = widths.reduce(
          (sum, width, c) => sum + (grows[c] ? 0 : width),
          0
        )
        const wide = widths.reduce(
          (sum, width, c) => sum + (grows[c] ? width : 0),
          0
        )
        spec = block.align
          .map((align, c) => {
            if (!grows[c]) return align
            const share = Math.max(
              0.08,
              ((widths[c] / wide) * (room - narrow)) / (room + count * 3)
            )
            return `p{${share.toFixed(2)}\\linewidth}`
          })
          .join('')
      } else {
        spec = block.align
          .map((align, c) => (grows[c] ? 'X' : align))
          .join('')
          // narrow columns look bad with both edges straight
          .replace(
            /X+/g,
            run => `*{${run.length}}{>{\\raggedright\\arraybackslash}X}`
          )
      }
    }
    const size = count >= 6 && isWide ? '\\small' : ''
    const body = [
      '\\toprule',
      ...(header ? [line(header, 0), '\\midrule'] : []),
      ...rows.map(line),
      '\\bottomrule',
    ]
    if (isLong) {
      this.packages.add('longtable')
      const head = header
        ? [body[0], body[1], body[2], '\\endhead']
        : [body[0], '\\endhead']
      const rest = header ? body.slice(3) : body.slice(1)
      const table = `\\begin{longtable}{${spec}}\n${indent([...head, ...rest].map(wrapRow).join('\n'))}\n\\end{longtable}`
      return size ? `{${size}\n${table}}` : table
    }
    let env = 'tabular'
    let args = `{${spec}}`
    if (isWide) {
      this.packages.add('tabularx')
      env = 'tabularx'
      args = `{\\linewidth}{${spec}}`
    }
    const text = body.map(wrapRow).join('\n')
    return [
      '\\begin{center}',
      ...(size ? [`  ${size}`] : []),
      `  \\begin{${env}}${args}`,
      indent(indent(text)),
      `  \\end{${env}}`,
      '\\end{center}',
    ].join('\n')
  }
}

const FORMULA = /^(?:\\\[|\\begin\{(?:equation|align|gather|multline)\*?\})/
const FORMULA_END = /(?:\\\]|\\end\{(?:equation|align|gather|multline)\*?\})$/

/**
 * One line or an empty one. An empty line starts a paragraph, which a formula
 * that belongs to the sentence before it, or the words behind it, do not do.
 */
function gapBetween(
  last: Block,
  before: string,
  block: Block,
  text: string,
  inside: boolean
) {
  const isText = last.type === 'paragraph'
  if (isText && FORMULA.test(text) && !FORMULA_END.test(before)) return '\n'
  if (
    FORMULA_END.test(before) &&
    block.type === 'paragraph' &&
    /^\p{Ll}/u.test(text)
  )
    return '\n'
  if (inside && isText && (block.type === 'list' || block.type === 'code'))
    return '\n'
  return '\n\n'
}

type Depth = { all: number; numbered: number; bullets: number; inside: boolean }
const OUTSIDE: Depth = { all: 0, numbered: 0, bullets: 0, inside: false }

/** A break in a cell: one space, or a mark between two parts */
function joinBreaks(nodes: Inline[]): Inline[] {
  return nodes.map((node, i) => {
    if (node.type !== 'break') return node
    const before = nodes[i - 1]
    const isOpen =
      before?.type !== 'text' || /[\p{L}\p{N})]\s*$/u.test(before.text)
    const next = nodes[i + 1]
    const isSign = next?.type === 'text' && /^\s*[•(–-]/.test(next.text)
    return {
      type: 'text',
      text: isOpen && !isSign && before?.type !== 'strong' ? '; ' : ' ',
    }
  })
}

function withLead(item: Item, lead: string): Block[] {
  const [first, ...rest] = item.blocks
  return first?.type === 'paragraph'
    ? [
        {
          type: 'paragraph',
          children: [{ type: 'text', text: lead }, ...first.children],
        },
        ...rest,
      ]
    : item.blocks
}

/** About how many letters wide a piece of LaTeX prints */
export const printedWidth = (latex: string) =>
  latex
    .replace(/\\href\{[^{}]*\}/g, '')
    .replace(
      /\\(?:frac|dfrac|tfrac)\{([^{}]*)\}\{([^{}]*)\}/g,
      (_, a: string, b: string) => (a.length > b.length ? a : b)
    )
    .replace(
      /\\(?:text\w*|emph|math\w*|url|nolinkurl|operatorname\*?|underline|left|right)(?![a-zA-Z])/g,
      ''
    )
    .replace(/\\[a-zA-Z]+\s?/g, 'x')
    .replace(/[{}$^_]|\\/g, '').length

/** The lines of an item after the first, moved below its text */
function hang(item: string) {
  const at = item.indexOf('\n')
  return at === -1 ? item : item.slice(0, at + 1) + indent(item.slice(at + 1))
}

/** Moves a block to the right. What verbatim prints stays where it is. */
function indent(text: string) {
  let isCode = false
  return text
    .split('\n')
    .map(line => {
      if (/^\s*\\begin\{(?:verbatim|lstlisting)\}/.test(line)) {
        isCode = true
        return `  ${line}`
      }
      if (isCode) {
        // the closing line has to stand alone, and may not be moved
        if (/^\\end\{(?:verbatim|lstlisting)\}/.test(line)) isCode = false
        return line
      }
      return line ? `  ${line}` : line
    })
    .join('\n')
}

const wrapRow = (row: string) => {
  const [first, ...rest] = wrapLines(row).split('\n')
  return [first, ...rest.map(line => `  ${line}`)].join('\n')
}

/** Short lines, with formulas and comments on lines of their own */
function layOut(text: string) {
  const result: string[] = []
  let words: string[] = []
  let env: string | null = null
  const flush = () => {
    if (words.length > 0) result.push(wrapLines(words.join('\n')))
    words = []
  }
  for (const line of text.split('\n')) {
    const opens = /^\\\[$|^\\begin\{([a-z]+\*?)\}$/.exec(line)
    if (env === null && opens) {
      flush()
      env = opens[1] ? `\\end{${opens[1]}}` : '\\]'
      result.push(line)
    } else if (env !== null) {
      result.push(wrapFormula(line))
      if (line === env) env = null
    } else if (line.startsWith('% picture:')) {
      flush()
      result.push(line)
    } else if (line.trim()) {
      words.push(line.trim())
    }
  }
  flush()
  return result.join('\n')
}

function wrapFormula(line: string) {
  if (line.length <= LINE + 12) return line
  const space = /^\s*/.exec(line)![0]
  return wrapLines(line.trim(), space).replace(/\n(?=\s*\S)/g, '\n  ')
}

/** How the headings of a text become the levels of the document */
function levelsFor(blocks: Block[], top: Level) {
  const used = [
    ...new Set(
      blocks.flatMap(block => (block.type === 'heading' ? [block.level] : []))
    ),
  ].sort()
  const start = LEVELS.indexOf(top)
  return (level: number): Level =>
    LEVELS[
      Math.min(LEVELS.length - 1, start + Math.max(0, used.indexOf(level)))
    ]
}

const LEAD_NUMBER = /^\s*(?:(?:\d+\.)+\d*|\d+(?:\.\d+)+|\d+\))\s+/

/** Numbers that were typed before headings, which LaTeX counts by itself */
function withoutNumbers(blocks: Block[], notes: Notes): Block[] {
  const lead = (block: Block) =>
    block.type === 'heading' && block.children[0]?.type === 'text'
      ? LEAD_NUMBER.exec(block.children[0].text)?.[0]
      : undefined
  const count = blocks.filter(lead).length
  if (
    count < 2 &&
    !(count === 1 && blocks.some(block => /^\s*1[.)]/.test(lead(block) ?? '')))
  )
    return blocks
  notes.add('numbers')
  return blocks.map(block => {
    const number = lead(block)
    if (!number || block.type !== 'heading') return block
    const [first, ...rest] = block.children as [
      { type: 'text'; text: string },
      ...Inline[],
    ]
    return {
      ...block,
      children: [
        { type: 'text', text: first.text.slice(number.length) },
        ...rest,
      ],
    }
  })
}

export function toLatex(
  blocks: Block[],
  target: Target,
  options: LatexOptions,
  notes: Notes
): { latex: string; packages: string[] } {
  const packages = new Set<string>()
  const content =
    options.isNumbered && !target.isBeamer
      ? withoutNumbers(blocks, notes)
      : blocks
  const latex = new Writer(target, options, notes, packages).blocks(
    content,
    OUTSIDE,
    levelsFor(content, options.top)
  )
  return { latex, packages: [...packages] }
}
