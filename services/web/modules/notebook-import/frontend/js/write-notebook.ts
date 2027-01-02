import { Notes, Note } from '../../../text-converter/frontend/js/notes'
import {
  Block,
  Inline,
  plainInline,
} from '../../../text-converter/frontend/js/model'
import { parseMarkdown } from '../../../text-converter/frontend/js/markdown'
import { decodeEntities } from '../../../text-converter/frontend/js/markdown-inline'
import {
  Level,
  Target,
  toLatex,
} from '../../../text-converter/frontend/js/to-latex'
import {
  linesForHindi,
  TEXT_HINDI,
} from '../../../hindi-typing/frontend/js/hindi-setup'
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'
import { Cell, Notebook, Output, PLACE } from './notebook'
import { PictureState, printedShare, ReadyPicture } from './pictures'
import { CodeText } from './code-text'
import { Table, tablesOf } from './html-table'
import { Page, tableLatex } from './table-latex'

export type Choice = { on: boolean; code: boolean; output: boolean }
export type Choices = Record<string, Choice>

export type WriteOptions = {
  /** A file of its own, or parts for a report that is there */
  result: 'file' | 'sections'
  /** What the highest heading becomes in a report */
  top: Level
  title: string
  author: string
  /** The folder of the pictures, seen from the main file */
  folder: string
  /** Leave out lines such as !pip install and %matplotlib inline */
  dropSetup: boolean
  keepWarnings: boolean
  /** The longest text output in lines */
  lines: number
  /** By the id of a picture, or cell and number of a table */
  captions: Record<string, string>
}

export type Left = {
  warnings: number
  errors: number
  shortened: number
  setup: number
  other: number
  rows: number
  damaged: number
  format: number
  converted: number
}

export type UsedPicture = { name: string; picture: ReadyPicture }

export type Written = {
  latex: string
  notes: Note[]
  needs: PreambleNeeds
  pictures: UsedPicture[]
  left: Left
  /** The document prints Hindi, which needs XeLaTeX or LuaLaTeX */
  hasHindi: boolean
}

export const firstChoice = (cell: Cell): Choice => ({
  on: true,
  code: !cell.hidesCode,
  output: !cell.hidesOutput,
})

export const tableId = (cell: Cell, index: number) => `${cell.id}-${index}`

/** A name for files that every system and LaTeX can read */
export const safeName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/, '') || 'notebook'

/** The target of a file of its own */
export const OWN_TARGET: Target = {
  documentClass: 'article',
  hasChapters: false,
  isBeamer: false,
  twoColumns: false,
  hasAllLatin: false,
  hindi: null,
  macros: new Set(),
}

const FENCE = /^( {0,3})(`{3,}|~{3,})[^`]*$/

/** Runs over the text outside of code */
function outsideCode(source: string, change: (text: string) => string) {
  const result: string[] = []
  let part: string[] = []
  let fence: string | null = null
  const flush = () => {
    if (part.length > 0) {
      result.push(
        part
          .join('\n')
          .split(/(`[^`\n]+`)/)
          .map((text, i) => (i % 2 ? text : change(text)))
          .join('')
      )
    }
    part = []
  }
  for (const line of source.split('\n')) {
    const mark = FENCE.exec(line)?.[2]
    if (fence !== null) {
      result.push(line)
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) {
        fence = null
      }
    } else if (mark) {
      flush()
      fence = mark
      result.push(line)
    } else {
      part.push(line)
    }
  }
  flush()
  return result.join('\n')
}

const attribute = (tag: string, name: string) => {
  const match = new RegExp(
    `\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    'i'
  ).exec(tag)
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : ''
}

function replaceTables(text: string, onTable: (table: Table) => string) {
  const last = [...text.matchAll(/<\/table\s*>/gi)].at(-1)
  if (!last) return text
  const end = last.index + last[0].length
  return (
    text.slice(0, end).replace(/<table[\s>][^]*?<\/table\s*>/gi, html => {
      const marks = tablesOf(html).map(onTable)
      return marks.length > 0 ? `\n\n${marks.join('\n\n')}\n\n` : html
    }) + text.slice(end)
  )
}

/** HTML that people write in text cells, as Markdown */
function tidyHtml(source: string, onTable: (table: Table) => string) {
  return outsideCode(source, text =>
    replaceTables(text, onTable)
      .replace(/<img\s[^<>]*>/gi, tag => {
        const src = attribute(tag, 'src').replace(/\s/g, '')
        const alt = attribute(tag, 'alt').replace(/[[\]\n]/g, ' ')
        return src ? `![${alt}](${src})` : ''
      })
      .replace(
        /<h([1-6])(?:\s[^<>]*)?>([^]*?)<\/h\1\s*>/gi,
        (_, level: string, title: string) =>
          `\n\n${'#'.repeat(Number(level))} ${title.replace(/\s+/g, ' ').trim()}\n\n`
      )
  )
}

/** The text of a cell for the preview, without HTML */
export const previewSource = (source: string) =>
  tidyHtml(source, ({ head, rows, columns }) => {
    const line = (cells: string[]) =>
      `| ${cells.map(text => text.replace(/\|/g, '\\|')).join(' | ')} |`
    return [
      line(head.at(-1)?.map(({ text }) => text) ?? Array(columns).fill(' ')),
      line(Array(columns).fill('---')),
      ...rows.slice(0, 20).map(line),
    ].join('\n')
  })

/** Runs of text as `<center>` and `<div>` leave them hold nothing to print */
const isEmpty = (nodes: Inline[]) =>
  nodes.every(
    node =>
      node.type === 'break' || (node.type === 'text' && node.text.trim() === '')
  )

const MAGIC =
  /^\s*(?:[!%]|\?[\w.]+\s*$|[\w.]+\?{1,2}\s*$|(?:sudo |apt-get |pip3? install )|(?:get_ipython\(\)))/
const TIMING = /^%%(?:time|timeit|capture|matplotlib|script|writefile\b.*)\b/

/** The code of a cell without what only the notebook needs */
export function withoutSetup(source: string) {
  const lines = source.split('\n')
  let dropped = 0
  if (/^%%/.test(lines[0]?.trim() ?? '')) {
    // the other lines may be in another language
    if (!TIMING.test(lines[0].trim())) return { code: source, dropped }
    lines.shift()
    dropped++
  }
  const kept = lines.filter(line => {
    if (!MAGIC.test(line)) return true
    dropped++
    return false
  })
  return {
    code: dropped
      ? kept
          .join('\n')
          .replace(/^(?:[ \t]*\n)+|\s+$/g, '')
          .replace(/\n{3,}/g, '\n\n')
      : source,
    dropped,
  }
}

const CELL_LANGUAGES: [RegExp, string][] = [
  [/^%%(?:bash|sh)\b/, 'bash'],
  [/^%%(?:html|HTML)\b/, 'HTML'],
  [/^%%(?:latex)\b/, 'TeX'],
  [/^%%(?:sql)\b/, 'SQL'],
  [/^%%(?:R)\b/, 'R'],
  [/^%%(?:perl)\b/, 'Perl'],
  [/^%%(?:ruby)\b/, 'Ruby'],
]
const FENCE_LANGUAGES: Record<string, string> = {
  python: 'Python',
  python3: 'Python',
  py: 'Python',
  ipython: 'Python',
  ipython3: 'Python',
  r: 'R',
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  console: 'bash',
  c: 'C',
  cpp: 'C++',
  'c++': 'C++',
  java: 'Java',
  sql: 'SQL',
  matlab: 'Matlab',
  octave: 'Octave',
  html: 'HTML',
  xml: 'XML',
  latex: 'TeX',
  tex: 'TeX',
  go: 'Go',
}

const LINE_CUT = 2000

/** At most so many lines, with the last ones, where a result often stands */
export function shorten(text: string, most: number) {
  let isCut = false
  const lines = text.split('\n').map(line => {
    if (line.length <= LINE_CUT) return line
    isCut = true
    return `${line.slice(0, LINE_CUT)} ...`
  })
  // two lines more are not worth a cut
  if (lines.length <= most + 2) return { text: lines.join('\n'), isCut }
  const last = Math.min(5, Math.floor(most / 3))
  const missing = lines.length - most
  return {
    text: [
      ...lines.slice(0, most - last),
      `... ${missing} more lines ...`,
      ...lines.slice(-last),
    ].join('\n'),
    isCut: true,
  }
}

const MATH_ENV =
  /^\\begin\{(equation|align|gather|multline|alignat|flalign|eqnarray|displaymath)\*?\}[^]*\\end\{\1\*?\}$/
const PARTS: [RegExp, string][] = [
  [/\\(?:top|mid|bottom|cmid)rule/, 'booktabs'],
  [/\\multirow/, 'multirow'],
  [/\\begin\{longtable\}/, 'longtable'],
  [/\\begin\{tabularx\}/, 'tabularx'],
  [/\\(?:row|cell|column)color/, 'colortbl'],
  [/\\begin\{tabulary\}/, 'tabulary'],
  [/\\(?:num|qty|SI|si|unit)\{/, 'siunitx'],
  [/\\begin\{threeparttable\}/, 'threeparttable'],
  [/\\(?:href|url)(?![a-zA-Z])/, 'hyperref'],
]
const TABLE_ENV =
  /^(?:tabular\*?|tabularx|tabulary|longtable|table\*?|center|threeparttable|tablenotes|array)$/
const TABLE_COMMAND =
  /^(?:toprule|midrule|bottomrule|cmidrule|hline|cline|addlinespace|multicolumn|multirow|caption|label|centering|raggedright|raggedleft|endfirsthead|endhead|endfoot|endlastfoot|rowcolor|cellcolor|columncolor|textbf|textit|texttt|textrm|textnormal|emph|bfseries|itshape|small|footnotesize|num|qty|SI|si|unit|pm|times|cdot|frac|sqrt|mathrm|mathbf|text|ldots|dots|textbackslash|textasciitilde|textasciicircum|[\\%&#_$ {},;:!~^])$/
const GREEK =
  /^(?:alpha|beta|[Gg]amma|[Dd]elta|epsilon|varepsilon|zeta|eta|[Tt]heta|vartheta|iota|kappa|[Ll]ambda|mu|nu|[Xx]i|[Pp]i|varpi|rho|varrho|[Ss]igma|varsigma|tau|[Uu]psilon|[Pp]hi|varphi|chi|[Pp]si|[Oo]mega)$/

/** A finished table in LaTeX that may be taken as it is */
function isSoundTable(latex: string) {
  if (
    !/^(?:\{|\\begin\{(?:tabular|longtable|table|center|threeparttable)\*?\})/.test(
      latex
    )
  ) {
    return false
  }
  if (/\^\^|[^\n\t -~]/.test(latex)) return false
  const open: string[] = []
  const address = /\s*\{(?:https?:\/\/|mailto:|ftp:\/\/)/iy
  for (const match of latex.matchAll(
    /\\(begin|end)\{([a-zA-Z]+\*?)\}|\\([a-zA-Z@]+|[^])|[{}%]/g
  )) {
    const [token, boundary, name, command] = match
    if (token === '{') open.push('}')
    else if (token === '}') {
      if (open.pop() !== '}') return false
    } else if (token === '%') {
      return false
    } else if (boundary) {
      if (!TABLE_ENV.test(name)) return false
      if (boundary === 'begin') open.push(name)
      else if (open.pop() !== name) return false
    } else if (command === 'href' || command === 'url') {
      address.lastIndex = match.index + token.length
      if (!address.test(latex)) return false
    } else if (!TABLE_COMMAND.test(command) && !GREEK.test(command))
      return false
  }
  return open.length === 0
}

const uniquePrefix = (base: string, texts: string[]) => {
  const used = new Set<string>()
  const mark = new RegExp(base + '(\\d+)Q', 'g')
  for (const text of texts) {
    for (const [, index] of decodeEntities(text).matchAll(mark)) used.add(index)
  }
  let index = 0
  while (used.has(String(index))) index++
  return base + index + 'Q'
}

class Writer {
  notes = new Notes()
  packages = new Set<string>()
  pictures: UsedPicture[] = []
  left: Left = {
    warnings: 0,
    errors: 0,
    shortened: 0,
    setup: 0,
    other: 0,
    rows: 0,
    damaged: 0,
    format: 0,
    converted: 0,
  }

  readonly code: CodeText
  private parts: string[] = []
  private partMark: string
  private used = new Map<string, UsedPicture>()
  private picturePlacements = 0
  private page: Page
  usesCode = false
  usesResults = false
  usesErrors = false

  constructor(
    private notebook: Notebook,
    private states: Map<string, PictureState>,
    private options: WriteOptions,
    private target: Target
  ) {
    this.partMark = uniquePrefix('NBPART', [
      options.title,
      options.author,
      ...Object.values(options.captions),
      ...notebook.cells.flatMap(({ source, outputs }) => [
        source,
        ...outputs.flatMap(output =>
          output.type === 'latex' ? [output.latex, output.text] : []
        ),
      ]),
    ])
    this.page = target.twoColumns
      ? { width: 240, digit: 5 }
      : options.result === 'file'
        ? { width: 452, digit: 5.5 }
        : { width: 345, digit: 5.2 }
    this.code = new CodeText(this.context())
  }

  private context() {
    return {
      notes: this.notes,
      packages: this.packages,
      hindi: this.target.hindi,
      hasAllLatin: this.target.hasAllLatin,
      before: '',
    }
  }

  /** Keeps finished LaTeX aside while the text around it is converted */
  private part(latex: string): Block {
    this.parts.push(latex)
    return {
      type: 'paragraph',
      children: [
        { type: 'text', text: `${this.partMark}${this.parts.length - 1}X` },
      ],
    }
  }

  fillIn(latex: string) {
    return latex.replace(
      new RegExp(`^([ \\t]*)(.*)${this.partMark}(\\d+)X(.*)$`, 'gm'),
      (_, space: string, before: string, index: string, after: string) => {
        const part = this.parts[Number(index)] ?? ''
        const indented = part.includes('\\begin{lstlisting}')
          ? part
          : part.replace(/^(?=.)/gm, space)
        // in an item the part begins on a line of its own
        return before.trim()
          ? `${space}${before.trimEnd()}\n${indented}${after}`
          : indented + after
      }
    )
  }

  private caption(id: string, alt = '') {
    const source = this.options.captions[id]?.trim() || alt
    if (!source) return ''
    const children = parseMarkdown(source.replace(/\s+/g, ' ')).blocks.flatMap(
      block => ('children' in block ? block.children : [])
    )
    const { latex, packages } = toLatex(
      [{ type: 'paragraph', children }],
      this.target,
      { top: 'section', isNumbered: true, code: 'verbatim' },
      this.notes
    )
    for (const name of packages) this.packages.add(name)
    return latex
      .replace(/\s*\n\s*/g, ' ')
      .replace(/\\\[|\\\]/g, '$')
      .trim()
  }

  /** A picture that stands on its own, or null when it can't be used */
  picture(id: string, alt?: string): Block | null {
    const state = this.states.get(id)
    if (!state) return null
    if ('problem' in state) {
      this.left[state.problem]++
      return null
    }
    let used = this.used.get(id)
    if (!used) {
      const name = `picture-${this.used.size + 1}.${state.extension}`
      used = { name, picture: state }
      this.used.set(id, used)
      this.pictures.push(used)
      if (state.wasConverted) this.left.converted++
    }
    this.packages.add('graphicx')
    const width = printedShare(state, this.target.twoColumns)
    const graphic = `\\includegraphics[width=${width === 1 ? '' : width}\\linewidth]{${this.options.folder}/${used.name}}`
    const caption = this.caption(id, alt)
    const label = `fig:${this.options.folder
      .split('/')
      .pop()!
      .replace(/-pictures(?:-\d+)?$/, '')}-${++this.picturePlacements}`
    return this.part(
      caption
        ? [
            '\\begin{figure}[htbp]',
            '  \\centering',
            `  ${graphic}`,
            `  \\caption{${caption}}`,
            `  \\label{${label}}`,
            '\\end{figure}',
          ].join('\n')
        : `\\begin{center}\n  ${graphic}\n\\end{center}`
    )
  }

  table(table: Table, id: string): Block {
    const { parts, leftOut, needsArray } = tableLatex(
      table,
      this.page,
      this.context()
    )
    if (leftOut > 0) this.left.rows++
    this.packages.add('booktabs')
    if (needsArray) this.packages.add('array')
    const caption = this.caption(id)
    const indent = (text: string) => text.replace(/^(?=.)/gm, '  ')
    const bodies = parts.map(({ size, tabular }) =>
      indent(size ? `${size}\n${tabular}` : tabular)
    )
    if (caption) {
      return this.part(
        [
          '\\begin{table}[htbp]',
          '  \\centering',
          `  \\caption{${caption}}\\smallskip`,
          bodies.join('\n\n  \\medskip\n'),
          '\\end{table}',
        ].join('\n')
      )
    }
    return this.part(
      bodies.map(body => `\\begin{center}\n${body}\n\\end{center}`).join('\n\n')
    )
  }

  listing(
    source: string,
    style: 'code' | 'results' | 'error',
    language?: string | null
  ): Block | null {
    const text = this.code.listing(source).replace(/\s+$/, '')
    if (!text.trim()) return null
    this.packages.add('listings')
    this.packages.add('xcolor')
    if (style === 'code') this.usesCode = true
    else if (style === 'error') this.usesErrors = true
    else this.usesResults = true
    const options =
      language !== undefined && language !== this.notebook.language
        ? `style=notebook-${style}, language=${language ?? '{}'}`
        : `style=notebook-${style}`
    return this.part(
      `\\begin{lstlisting}[${options}]\n${text}\n\\end{lstlisting}`
    )
  }

  text(cell: Cell): Block[] {
    const tables: Block[] = []
    const tableMark = uniquePrefix('NBTABLE', [cell.source])
    const source = tidyHtml(cell.source, table => {
      const index = tables.length
      tables.push(this.table(table, `${cell.id}-${index}`))
      return `${tableMark}${index}X`
    })
    const { blocks, cut } = parseMarkdown(source)
    for (let i = 0; i < cut; i++) this.notes.add('cut')
    return this.withParts(blocks, tables, tableMark)
  }

  /** Puts pictures, code and tables where the converter has none */
  private withParts(
    blocks: Block[],
    tables: Block[],
    tableMark: string
  ): Block[] {
    const markPattern = new RegExp(`^\\s*${tableMark}(\\d+)X\\s*$`)
    return blocks.flatMap((block): Block[] => {
      if (block.type === 'code') {
        const language = Object.hasOwn(FENCE_LANGUAGES, block.language)
          ? FENCE_LANGUAGES[block.language]
          : null
        const listing = this.listing(block.text, 'code', language)
        return listing ? [listing] : []
      }
      if (block.type === 'quote') {
        return [
          { ...block, blocks: this.withParts(block.blocks, tables, tableMark) },
        ]
      }
      if (block.type === 'list') {
        return [
          {
            ...block,
            items: block.items.map(item => ({
              ...item,
              blocks: this.withParts(item.blocks, tables, tableMark),
            })),
          },
        ]
      }
      if (block.type !== 'paragraph') return [block]
      const [only] = block.children
      const mark =
        block.children.length === 1 &&
        only.type === 'text' &&
        markPattern.exec(only.text)
      if (mark && tables[Number(mark[1])]) return [tables[Number(mark[1])]]
      return this.splitAtPictures(block.children)
    })
  }

  private splitAtPictures(nodes: Inline[]): Block[] {
    const result: Block[] = []
    let run: Inline[] = []
    const flush = () => {
      if (!isEmpty(run)) result.push({ type: 'paragraph', children: run })
      run = []
    }
    const visit = (node: Inline): boolean => {
      // a picture that is a link
      const image =
        node.type === 'link' && node.children.length === 1
          ? node.children[0]
          : node
      if (image.type !== 'image') return false
      // the button that opens the notebook in Colab
      if (/colab-badge/.test(image.src)) return true
      if (!image.src.startsWith(PLACE)) return false
      const picture = this.picture(
        image.src.slice(PLACE.length),
        // words of the author, and not the name of a file
        /\p{L}{2,}\s+\p{L}{2,}/u.test(image.alt) ? image.alt : ''
      )
      flush()
      if (picture) result.push(picture)
      return true
    }
    for (const node of nodes) {
      const isCentred =
        (node.type === 'strong' || node.type === 'em') &&
        node.children.some(({ type }) => type === 'image')
      if (isCentred)
        node.children.forEach(child => visit(child) || run.push(child))
      else if (!visit(node)) run.push(node)
    }
    flush()
    return result
  }

  codeCell(cell: Cell, choice: Choice): Block[] {
    const blocks: (Block | null)[] = []
    if (choice.code && cell.source.trim()) {
      let code = cell.source
      if (this.options.dropSetup) {
        const clean = withoutSetup(code)
        code = clean.code
        this.left.setup += clean.dropped
      }
      const other = CELL_LANGUAGES.find(([name]) => name.test(cell.source))
      blocks.push(
        this.listing(code, 'code', other ? other[1] : this.notebook.language)
      )
    }
    if (choice.output) {
      cell.outputs.forEach((output, index) =>
        blocks.push(...this.output(output, tableId(cell, index)))
      )
    }
    return blocks.filter((block): block is Block => block !== null)
  }

  private output(output: Output, id: string): (Block | null)[] {
    switch (output.type) {
      case 'text': {
        if (output.isWarning && !this.options.keepWarnings) {
          this.left.warnings++
          return []
        }
        const { text, isCut } = shorten(output.text, this.options.lines)
        if (isCut) this.left.shortened++
        return [this.listing(text, 'results')]
      }
      case 'error': {
        this.left.errors++
        const { text } = shorten(`${output.name}: ${output.message}`, 6)
        return [this.listing(text, 'error')]
      }
      case 'picture':
        return [this.picture(output.picture)]
      case 'table':
        return [this.table(output.table, id)]
      case 'latex':
        return this.latex(output.latex, output.text)
      case 'other':
        this.left.other++
        return []
    }
  }

  private latex(latex: string, text: string): (Block | null)[] {
    const math =
      /^\$\$([^]*)\$\$$/.exec(latex)?.[1] ??
      /^\$([^$]*)\$$/.exec(latex)?.[1] ??
      /^\\\[([^]*)\\\]$/.exec(latex)?.[1] ??
      /^\\\(([^]*)\\\)$/.exec(latex)?.[1] ??
      (MATH_ENV.test(latex) ? latex : null)
    if (math?.trim()) {
      return [
        {
          type: 'paragraph',
          children: [
            {
              type: 'math',
              tex: math.replace(/^\s*\\displaystyle\b\s*/, '').trim(),
              isBlock: true,
              source: latex,
            },
          ],
        },
      ]
    }
    if (isSoundTable(latex)) {
      for (const [pattern, name] of PARTS) {
        if (pattern.test(latex)) this.packages.add(name)
      }
      const isFloat = /\\begin\{(?:table|center|longtable)\*?\}/.test(latex)
      return [
        this.part(isFloat ? latex : `\\begin{center}\n${latex}\n\\end{center}`),
      ]
    }
    if (/^[^\\{}]*\$[^$]+\$[^\\{}]*$/.test(latex)) {
      return parseMarkdown(latex).blocks
    }
    return [
      this.listing(shorten(text || latex, this.options.lines).text, 'results'),
    ]
  }

  /** How code and results look; the same in every engine */
  styles() {
    const { language } = this.notebook
    const literate = this.code.literate()
    const red = '\\definecolor{notebook-red}{RGB}{160, 40, 40}'
    const style = (name: string, options: string[]) =>
      `\\lstdefinestyle{${name}}{\n  ${options.join(',\n  ')}}`
    if (!this.usesCode && !this.usesResults && !this.usesErrors) return ''
    const lines = [
      '% How code and results look. Change the colours here.',
      ...(this.usesCode
        ? [
            '\\definecolor{notebook-blue}{RGB}{0, 84, 160}',
            '\\definecolor{notebook-green}{RGB}{40, 110, 60}',
          ]
        : []),
      ...(this.usesCode || this.usesErrors ? [red] : []),
      style('notebook', [
        'columns=fullflexible, keepspaces=true, showstringspaces=false',
        'breaklines=true, breakindent=1.5em, escapeinside={(@}{@)}',
        'frame=leftline, framerule=2pt, framesep=8pt, xleftmargin=12pt',
        'basicstyle=\\ttfamily\\footnotesize',
        ...(literate ? [literate] : []),
      ]),
    ]
    if (this.usesCode) {
      lines.push(
        style('notebook-code', [
          `style=notebook${language ? `, language=${language}` : ''}`,
          ...(language === 'Python'
            ? [
                'morekeywords={as, async, await, None, nonlocal, False, True, with, yield}',
              ]
            : []),
          'basicstyle=\\ttfamily\\small',
          'keywordstyle=\\color{notebook-blue}',
          'stringstyle=\\color{notebook-red}',
          'commentstyle=\\color{notebook-green}',
          'backgroundcolor=\\color{black!4}, rulecolor=\\color{notebook-blue}',
          // straight quotes, which can be copied out of the PDF
          ...(this.target.hasAllLatin || this.options.result === 'file'
            ? ['upquote=true']
            : []),
        ])
      )
    }
    if (this.usesResults) {
      lines.push(
        style('notebook-results', [
          'style=notebook, rulecolor=\\color{black!25}',
        ])
      )
    }
    if (this.usesErrors) {
      lines.push(
        style('notebook-error', [
          'style=notebook, rulecolor=\\color{notebook-red}',
          'basicstyle=\\ttfamily\\footnotesize\\color{notebook-red}',
        ])
      )
    }
    return lines.join('\n')
  }
}

/** The one highest heading at the start, which is the title of the whole */
export function notebookTitle(notebook: Notebook): string {
  const title = titleBlock(notebook.cells)
  return title ? plainInline(title.children).trim() : ''
}

function titleBlock(cells: Cell[]) {
  const headings = cells
    .filter(({ kind }) => kind === 'text')
    .flatMap(cell => parseMarkdown(tidyHtml(cell.source, () => '')).blocks)
    .filter(block => block.type === 'heading')
  const highest = Math.min(...headings.map(({ level }) => level))
  return headings.length > 0 &&
    headings[0].level === highest &&
    headings.filter(({ level }) => level === highest).length === 1
    ? headings[0]
    : null
}

const PACKAGE_ORDER = [
  'graphicx',
  'xcolor',
  'listings',
  'array',
  'booktabs',
  'amsmath',
  'amssymb',
]
const ALSO: Record<string, string[]> = {
  amsmath: ['mathtools'],
  amssymb: ['unicode-math', 'newtxmath', 'newpxmath'],
  xcolor: ['tikz', 'pgfplots'],
  array: ['tabularx', 'tabulary'],
}
function inOrder(packages: Iterable<string>) {
  const rank = (name: string) =>
    name === 'hyperref'
      ? 99
      : PACKAGE_ORDER.includes(name)
        ? PACKAGE_ORDER.indexOf(name)
        : 50
  return [...packages].sort((a, b) => rank(a) - rank(b))
}

export function writeNotebook(
  notebook: Notebook,
  choices: Choices,
  states: Map<string, PictureState>,
  options: WriteOptions,
  reportTarget: Target
): Written {
  const chosen = notebook.cells.filter(({ id }) => choices[id]?.on)
  const isFile = options.result === 'file'
  // tables and errors print Hindi too, and not only the text
  const usesHindi =
    isFile &&
    /[\u0900-\u097f]/.test(
      [
        options.title,
        options.author,
        ...Object.values(options.captions),
        ...chosen.flatMap(({ source, outputs }) => [
          source,
          JSON.stringify(outputs),
        ]),
      ].join('\n')
    )
  const target: Target = isFile
    ? { ...OWN_TARGET, hindi: usesHindi ? { wrap: TEXT_HINDI } : null }
    : { ...reportTarget, macros: OWN_TARGET.macros }
  const writer = new Writer(notebook, states, options, target)

  let title = isFile ? titleBlock(chosen) : null
  const titleText = title ? plainInline(title.children).trim() : null
  const blocks = chosen.flatMap(cell => {
    if (cell.kind === 'code') return writer.codeCell(cell, choices[cell.id])
    const found = writer.text(cell)
    const at = title
      ? found.findIndex(
          block =>
            block.type === 'heading' &&
            plainInline(block.children).trim() === titleText
        )
      : -1
    if (at !== -1) {
      // it stands at the top of the page already
      found.splice(at, 1)
      title = null
    }
    return found
  })
  const { latex, packages } = toLatex(
    blocks,
    target,
    {
      top: isFile ? 'section' : options.top,
      isNumbered: true,
      code: 'listings',
    },
    writer.notes
  )
  for (const name of packages) writer.packages.add(name)
  const plain = (text: string) => {
    const line = toLatex(
      [{ type: 'paragraph', children: [{ type: 'text', text }] }],
      target,
      { top: 'section', isNumbered: true, code: 'verbatim' },
      writer.notes
    )
    for (const name of line.packages) writer.packages.add(name)
    return line.latex.replace(/\s*\n\s*/g, ' ')
  }
  const head = isFile
    ? [
        `\\title{${plain(options.title.trim() || notebook.name)}}`,
        `\\author{${plain(options.author.trim())}}`,
        '\\date{\\today}',
      ]
    : []
  const body = writer.fillIn(latex).trim()
  const styles = writer.styles()
  const used = inOrder(writer.packages)
  const needs: PreambleNeeds = {
    packages: used.map(name => ({
      name,
      ...(ALSO[name] ? { alternatives: ALSO[name] } : {}),
    })),
  }
  const from = `% From the notebook ${notebook.name.replace(/[^ -~]/g, '?').slice(0, 60)}.ipynb`
  const code = isFile
    ? [
        ...(usesHindi ? ['% !TEX program = xelatex'] : []),
        from,
        '\\documentclass[11pt, a4paper]{article}',
        '\\usepackage[margin=2.5cm]{geometry}',
        ...(usesHindi
          ? linesForHindi('')
          : [
              '\\usepackage{iftex}',
              '\\ifPDFTeX % fonts with all letters, for pdfLaTeX',
              '  \\usepackage[T1]{fontenc}',
              '  \\usepackage{lmodern}',
              '\\fi',
            ]),
        ...used.map(name =>
          name === 'hyperref'
            ? '\\usepackage[hidelinks]{hyperref}'
            : `\\usepackage{${name}}`
        ),
        '',
        ...(styles ? [styles, ''] : []),
        ...head,
        '',
        '\\begin{document}',
        '\\maketitle',
        '',
        ...(body ? [body, ''] : []),
        '\\end{document}',
        '',
      ].join('\n')
    : [
        from,
        ...(used.length > 0
          ? [
              '% The main file needs these packages:',
              ...packageLines(used).map(line => `% ${line}`),
            ]
          : []),
        '',
        ...(styles ? [styles, ''] : []),
        body,
        '',
      ].join('\n')
  return {
    latex: code,
    notes: writer.notes.list(),
    needs,
    pictures: writer.pictures,
    left: writer.left,
    hasHindi: usesHindi,
  }
}

/** \usepackage lines for a main file */
export const packageLines = (names: string[]) => {
  const plain = names.filter(name => name !== 'hyperref')
  return [
    ...(plain.length > 0 ? [`\\usepackage{${plain.join(', ')}}`] : []),
    ...(names.includes('hyperref') ? ['\\usepackage{hyperref}'] : []),
  ]
}
