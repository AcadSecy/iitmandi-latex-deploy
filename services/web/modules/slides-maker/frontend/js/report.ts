// Reads the report from its main file on: title, headings, and under each
// heading the text, lists, figures, tables, formulas and statements.
import {
  endOfEnvironment,
  NotesDocument,
  readGroup,
  readNotes,
} from '../../../revision-cards/frontend/js/notes-reader'
import {
  documentMacros,
  Macro,
  writeOutShortcuts,
} from '../../../revision-cards/frontend/js/macros'
import { declaredEnvironments } from '../../../revision-cards/frontend/js/cards'
import {
  listItems,
  plainText,
} from '../../../revision-cards/frontend/js/latex-text'
import {
  readDocument,
  type Yield,
} from '../../../project-map/frontend/js/read-document'
import { plainText as roughText } from '../../../project-map/frontend/js/latex-scan'
import {
  CleanContext,
  isBalanced,
  Paper,
  Point,
  readArguments,
  replaceCommand,
  Target,
  toLine,
  toPoint,
  withoutNotes,
} from './latex-clean'
import { FORMULA, FORMULA_END, splitSentences } from './sentences'

export type Picture = {
  /** As \includegraphics gets it */
  path: string
  /** The file in the project, when it is known */
  file: string | null
  /** Options that change what is shown, such as trim, but not its size */
  options: string
  caption: string
}

export type Figure = {
  pictures: Picture[]
  /** A drawing in TikZ or a similar language, instead of pictures */
  drawing: string
  caption: string
}

export type Table = {
  code: string
  /** The cells as plain text, for the small picture of the slide */
  rows: string[][]
  columns: number
  /** Characters in the widest row */
  width: number
  caption: string
}

export type Equation = {
  env: string
  /** The arguments of the environment, such as {2} of alignat */
  args: string
  tex: string
  lead: Point | null
  after: Point | null
}

export type Statement = { title: string; tex: string }

export type Item =
  | { type: 'text'; points: Point[]; first: boolean }
  | {
      type: 'list'
      numbered: boolean
      lead: Point | null
      points: Point[]
      count: number
    }
  | { type: 'figure'; figure: Figure }
  | { type: 'table'; table: Table }
  | { type: 'equation'; equation: Equation }
  | { type: 'statement'; statement: Statement }

export type Section = {
  level: number
  /** LaTeX that is safe in a heading of a slide */
  title: string
  plain: string
  items: Item[]
  /** In the appendix, or a preface, a declaration and the like */
  aside: boolean
}

export type Details = {
  title: string
  author: string
  institute: string
  date: string
}

/** What the report has, but the slides cannot show */
export type LeftOut = {
  pictures: number
  tables: number
  drawings: number
  /** Algorithms and code listings */
  code: number
}

export type Report = {
  path: string
  /** The folder of the main file, where the slides go: '' or 'paper/' */
  folder: string
  details: Details
  sections: Section[]
  preamble: string
  macros: Macro[]
  papers: Map<string, Paper>
  leftOut: LeftOut
}

const LEVELS: Record<string, number> = {
  part: 0,
  chapter: 1,
  addchap: 1,
  section: 2,
  addsec: 2,
  subsection: 3,
  subsubsection: 4,
}

const FIGURES =
  /^(?:figure|wrapfigure|SCfigure|sidewaysfigure|floatingfigure|marginfigure)\*?$/
const TABLES =
  /^(?:table|sidewaystable|wraptable|SCtable|longtable|threeparttable)\*?$/
const NUMBERED =
  /^(?:equation|align|alignat|flalign|gather|multline|eqnarray|IEEEeqnarray|dmath)$/
const FORMULAS =
  /^(?:(?:equation|align|alignat|flalign|gather|multline|eqnarray|IEEEeqnarray|dmath)\*?|displaymath|math|subequations)$/
const LISTS =
  /^(?:itemize|enumerate|description|compactitem|compactenum|inparaenum)\*?$/
/** Environments that only change the look of the text in them */
const LOOK =
  /^(?:document|quote|quotation|spacing|onehalfspace|doublespace|singlespace|multicols|flushleft|sloppypar|small|large|normalsize|justify|appendices|refsection|refsegment|otherlanguage|linenumbers|landscape|center|flushright|minipage|framed|mdframed|shaded|tcolorbox|samepage|adjustwidth|changemargin|internallinenumbers)\*?$/
/** Text as it is, which the reader of the notes blanks */
const VERBATIM =
  /\\begin\s*\{(verbatim|Verbatim|BVerbatim|LVerbatim|lstlisting|minted|alltt|filecontents|comment)(\*?)\}[^]*?\\end\s*\{\1\2\}/g
const CODE =
  /^(?:algorithm|algorithm2e|algorithmic|algorithmicx|pseudocode|listing|code|codes|Highlighting|Shaded|pythoncode|program|verbatimtab|LVerbatim)\*?$/
const CODE_IN =
  /\\begin\s*\{(?:algorithm|pseudocode|lstlisting|minted|verbatim|Verbatim|listing|Highlighting)|\\(?:lstinputlisting|inputminted|verbatiminput)(?![a-zA-Z])/
const CODE_FILE =
  /\\(?:lstinputlisting|inputminted|verbatiminput|VerbatimInput)\*?\s*(?:\[[^\]]*\]\s*)?(?:\{[^{}]*\}\s*){1,2}/g
const TABULARS =
  /^(?:tabular|tabularx|tabulary|tabu|tblr|NiceTabular|supertabular|xltabular)\*?$/
const DRAWING =
  /\\begin\s*\{(tikzpicture|circuitikz|tikzcd|pspicture|picture|forest|ganttchart|chemfig|feynmandiagram)\}/

const FRONT_MATTER =
  /^(?:acknowledge?ments?|declaration.*|certificate.*|dedication|preface|list of .*|abbreviations.*|(?:symbols|notations?|publications)|nomenclature|glossary|contents|table of contents|references|bibliography|curriculum vitae|index|approval.*|author contributions?|conflicts? of interest|funding|data availability.*|(?:before you submit))$/i

const MAX_DRAWING = 9000
const MAX_STATEMENT = 520
const PAUSE_EVERY = 200

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

/** A line with nothing but a comment does not end a paragraph */
export function withoutCommentLines(text: string) {
  return text.replace(/^[ \t]*%[^\n]*\n/gm, '')
}

function normalise(path: string) {
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

const PICTURE_TYPES = [
  '',
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.eps',
  '.PNG',
  '.JPG',
  '.JPEG',
  '.PDF',
]

class Reader {
  sections: Section[] = []
  /** What comes before the first heading */
  readonly opening: Section
  leftOut: LeftOut = { pictures: 0, tables: 0, drawings: 0, code: 0 }
  private current: Section
  private appendix = false
  private steps = 0
  /** The text of a paragraph so far, with marks for its formulas */
  private text = ''
  private equations: { at: number; env: string; args: string; tex: string }[] =
    []
  private lead: Point | null = null
  /** Where verbatim text is, which says nothing to a reader of sentences */
  private verbatim: { from: number; to: number; isCode: boolean }[]
  private statements: ReturnType<typeof declaredEnvironments>

  constructor(
    private document: NotesDocument,
    private context: CleanContext,
    private macros: Macro[],
    private files: Set<string>,
    private folder: string,
    private pause: Yield
  ) {
    this.opening = this.open(0, '')
    this.current = this.opening
    this.sections = []
    this.verbatim = Array.from(
      document.source.code.matchAll(VERBATIM),
      match => ({
        from: match.index,
        to: match.index + match[0].length,
        isCode: !/^(?:comment|filecontents)$/.test(match[1]),
      })
    )
    this.statements = declaredEnvironments(
      document.preamble + document.source.scan,
      macros
    )
  }

  private open(level: number, title: string, aside = false): Section {
    const line = toLine(title, this.context)
    const plain = plainText(line, this.macros)
    const section = {
      level,
      title: line,
      plain,
      items: [],
      aside: aside || this.appendix || FRONT_MATTER.test(plain.trim()),
    }
    this.sections.push(section)
    this.current = section
    return section
  }

  async read(from: number, to: number) {
    const { code, scan } = this.document.source
    const tokens =
      /\\begin\s*\{([^{}]*)\}|\\end\s*\{[^{}]*\}|\\(part|chapter|section|subsection|subsubsection|addchap|addsec)(?![a-zA-Z])|\\(appendix|backmatter|par|paragraph|subparagraph)(?![a-zA-Z])|(\\\[|\$\$)|\n[ \t]*\n|\\[^]/g
    tokens.lastIndex = from
    let done = from
    const take = (end: number) => {
      this.text += code.slice(done, end).replace(CODE_FILE, () => {
        this.leftOut.code++
        return FORMULA_END
      })
    }
    const skipTo = (next: number) => {
      done = next
      tokens.lastIndex = next
    }
    const skipVerbatim = (before: number) => {
      const block = this.verbatim.find(
        ({ from }) => from >= done && from < before
      )
      if (!block) return false
      take(block.from)
      this.text += FORMULA_END
      if (block.isCode) this.leftOut.code++
      skipTo(block.to)
      return true
    }
    for (
      let token = tokens.exec(scan);
      token && token.index < to;
      token = tokens.exec(scan)
    ) {
      if (++this.steps % PAUSE_EVERY === 0) await this.pause()
      const at = token.index
      const next = tokens.lastIndex
      if (skipVerbatim(next)) continue
      const [whole, env, heading, command, display] = token
      if (env !== undefined) {
        take(at)
        skipTo(await this.environment(env.trim(), at, next, to))
      } else if (heading) {
        const { options, groups, next: end } = readArguments(code, next, 1)
        if (groups.length === 0) continue
        take(at)
        this.endParagraph()
        this.open(LEVELS[heading], groups[0].trim() || (options[0] ?? ''))
        skipTo(end)
      } else if (command) {
        take(at)
        this.endParagraph()
        if (command === 'appendix') this.appendix = true
        skipTo(
          command.endsWith('paragraph')
            ? readArguments(code, next, 1).next
            : next
        )
      } else if (display) {
        const close = display === '$$' ? '$$' : '\\]'
        const end = scan.indexOf(close, next)
        if (end === -1 || end > to) continue
        take(at)
        this.formula('', '', code.slice(next, end))
        skipTo(end + close.length)
      } else if (/^\n/.test(whole) || /^\\end/.test(whole)) {
        take(at)
        this.endParagraph()
        skipTo(next)
      }
    }
    while (skipVerbatim(to));
    take(to)
    this.endParagraph()
  }

  private async environment(
    env: string,
    at: number,
    start: number,
    limit: number
  ): Promise<number> {
    const { code, scan } = this.document.source
    const end = endOfEnvironment(scan, env, start)
    if (end === -1 || end > limit) return start
    const after = scan.indexOf('}', end) + 1
    const body = code.slice(start, end)
    const add = (item: Item) => this.current.items.push(item)

    if (FORMULAS.test(env)) {
      if (env === 'subequations') {
        const inner = /\\begin\s*\{([a-z]+)\}/.exec(body)
        if (inner && NUMBERED.test(inner[1])) {
          const from = start + inner.index + inner[0].length
          const close = endOfEnvironment(scan, inner[1], from)
          this.formula(inner[1], '', code.slice(from, close))
        } else this.formula('', '', body)
        return after
      }
      const args = /^(?:alignat|IEEEeqnarray)\*?$/.test(env)
        ? readGroup(code, start)
        : null
      this.formula(
        NUMBERED.test(env) ? env : '',
        args ? `{${code.slice(args.start, args.end)}}` : '',
        code.slice(args?.next ?? start, end)
      )
      return after
    }
    if (LISTS.test(env)) {
      const lead = this.endParagraph(true)
      const list = this.list(env, body)
      if (list.points.length > 0) add({ type: 'list', lead, ...list })
      return after
    }
    this.endParagraph()
    if (FIGURES.test(env)) {
      const figure = this.figure(body, at)
      if (figure) this.addFigure(figure)
      // some put a table in a figure
      else if (/\\begin\s*\{tabular/.test(body)) this.addTable(body)
      else if (CODE_IN.test(body)) this.leftOut.code++
      else if (
        /\\(?:includesvg|input|epsfig|psfig|chemfig|schemestart)(?![a-zA-Z])/.test(
          body
        )
      ) {
        this.leftOut.drawings++
      }
      return after
    }
    if (TABLES.test(env)) {
      this.addTable(env.startsWith('longtable') ? code.slice(at, after) : body)
      return after
    }
    if (TABULARS.test(env)) {
      this.addTable(code.slice(at, after))
      return after
    }
    if (CODE.test(env)) {
      this.leftOut.code++
      return after
    }
    if (
      /^(?:center|minipage)$/.test(env) &&
      this.current !== this.opening &&
      /\\includegraphics|\\begin\s*\{(?:tikzpicture|circuitikz)/.test(body) &&
      !/\\begin\s*\{(?:figure|table|tabular|longtable)/.test(body)
    ) {
      const figure = this.figure(body, at)
      if (figure) this.addFigure(figure)
      return after
    }
    if (env === 'abstract') {
      const before = this.current
      const appendix = this.appendix
      this.appendix = false
      this.open(2, 'Abstract')
      await this.read(start, end)
      // what follows without a heading belongs to nobody
      this.current = before
      this.appendix = appendix
      return after
    }
    const bare = env.replace(/\*$/, '')
    const kind = this.statements.get(env) ?? this.statements.get(bare)
    if (kind) {
      const statement = this.statement(kind.kind, body)
      if (statement) add({ type: 'statement', statement })
      return after
    }
    if (LOOK.test(env)) {
      let next = start
      for (;;) {
        const group =
          readGroup(code, next, '[', ']') ??
          (/^(?:spacing|multicols|minipage|otherlanguage|adjustwidth|changemargin)/.test(
            env
          )
            ? readGroup(code, next)
            : null)
        if (!group || group.next > end) break
        next = group.next
      }
      await this.read(next, end)
      return after
    }
    return after
  }

  /** Puts a mark for a displayed formula into the paragraph */
  private formula(env: string, args: string, source: string) {
    const tex = source.trim()
    const ends = /[.!?]\s*(?:\\label\s*\{[^{}]*\}\s*|\\nonumber\s*)*$/.test(tex)
    if (env) {
      const clean = replaceCommand(tex, /label/, 1, () => '')
        .replace(/\\(?:nonumber|notag)(?![a-zA-Z])/g, '')
        .replace(/[ \t]+$/gm, '')
        .replace(/\n\s*\n/g, '\n')
        .trim()
      if (
        clean &&
        !/\\(?:[a-zA-Z]*ref|[a-zA-Z]*cite[a-z]*|includegraphics|footnote|verb|lstinline|intertext|shortintertext)(?![a-zA-Z])|\\begin\s*\{(?:tikz|circuit)/.test(
          clean
        ) &&
        isBalanced(clean)
      ) {
        this.equations.push({ at: this.text.length, env, args, tex: clean })
      }
    }
    this.text += ends ? FORMULA_END : FORMULA
  }

  /**
   * Keeps the sentences of the paragraph that ends here. Before a list, the
   * words that lead to it come back instead.
   */
  private endParagraph(beforeList = false): Point | null {
    const { text, equations } = this
    this.text = ''
    this.equations = []
    let lead: Point | null = null
    if (text.trim()) {
      const sentences = splitSentences(text)
      if (beforeList && /:\s*$/.test(text)) {
        const last = sentences.pop()
        lead = last ? toPoint(last, this.context) : null
      }
      // a label or a "Keywords:" line is no sentence
      const points = sentences.flatMap(sentence => {
        const point = toPoint(sentence, this.context)
        return point && isSentence(point.plain) ? [point] : []
      })
      if (points.length > 0) {
        this.current.items.push({ type: 'text', points, first: true })
      }
    }
    for (const { at, env, args, tex } of equations) {
      this.current.items.push({
        type: 'equation',
        equation: { env, args, tex, ...this.around(text, at) },
      })
    }
    return lead
  }

  /** The words before a formula and the "where ..." after it */
  private around(text: string, at: number) {
    const before = splitSentences(`${text.slice(0, at)}${FORMULA}`).at(-1) ?? ''
    const words = before.replace(FORMULA, '').trim()
    const lead = words ? toPoint(words, this.context) : null
    const rest = splitSentences(text.slice(at + 1).trimStart())[0] ?? ''
    const after = /^(?:where|with|in which)\b/i.test(rest)
      ? toPoint(rest, this.context)
      : null
    const short = (point: Point | null) =>
      point && !point.refers && point.plain.length <= 240 ? point : null
    // "and" between two formulas leads nowhere
    return {
      lead: lead && /\s/.test(lead.plain) ? short(lead) : null,
      after: short(after),
    }
  }

  private list(env: string, body: string) {
    const points: Point[] = []
    const items = listItems(body)
    for (const { term, text } of items) {
      const nested = /\\begin\s*\{/.exec(text)
      const own = nested ? text.slice(0, nested.index) : text
      const named =
        term && /^description/.test(env) && !/\\textbf/.test(term)
          ? `\\textbf{${term.trim().replace(/:$/, '')}:} ${own}`
          : own
      const whole = toPoint(named, this.context)
      if (whole && whole.plain.length <= 220) points.push(whole)
      else {
        const first = splitSentences(named)[0]
        const point = first ? toPoint(first, this.context) : null
        if (point && point.plain.length <= 260) points.push(point)
      }
    }
    return { numbered: /enum/.test(env), points, count: items.length }
  }

  private caption(body: string) {
    const match = /\\caption(?:of\s*\{[^{}]*\})?(?![a-zA-Z])/.exec(body)
    if (!match) return ''
    const { groups } = readArguments(body, match.index + match[0].length, 1)
    return groups[0] ? toLine(groups[0], this.context) : ''
  }

  private picture(path: string, options: string, at: number): Picture | null {
    const clean = path.trim().replace(/^"|"$/g, '')
    const kept = (options.match(/(?:[^,{}]|\{[^{}]*\})+/g) ?? [])
      .map(option => option.trim())
      .filter(option => /^(?:trim|clip|viewport|angle|page|bb)\b/.test(option))
      .join(',')
    const picture = { path: clean, options: kept, caption: '' }
    if (!clean || /[#%]/.test(clean)) return null
    // a command of the project gives the path, or TeX brings the picture
    if (/\\/.test(clean) || /^example-(?:image|grid)/.test(clean)) {
      return { ...picture, file: null }
    }
    const find = (folder: string) => {
      for (const type of PICTURE_TYPES) {
        const file = normalise(`${folder}/${clean}${type}`)
        if (this.files.has(file)) return file
      }
      return null
    }
    for (const folder of ['', ...this.graphicFolders()]) {
      const file = find(`${this.folder}${folder}`)
      if (file) return { ...picture, file }
    }
    // beside a chapter that \import reads
    const own = folderOf(this.document.source.locate(at).path)
    const file = find(own)
    if (!file) return null
    return {
      ...picture,
      file,
      path: file.startsWith(this.folder)
        ? file.slice(this.folder.length)
        : `${'../'.repeat(this.folder.split('/').length - 1)}${file}`,
    }
  }

  private graphicFolders() {
    const paths = /\\graphicspath\s*\{((?:\s*\{[^{}]*\})*)\s*\}/.exec(
      this.document.source.code
    )
    return Array.from(paths?.[1].matchAll(/\{([^{}]*)\}/g) ?? [], path =>
      path[1].trim()
    )
  }

  private figure(source: string, at: number): Figure | null {
    const drawing = DRAWING.exec(source)
    // the parts of a figure, with captions of their own
    const parts: { from: number; to: number; caption: string }[] = []
    let main = source
    for (const part of source.matchAll(
      /\\begin\s*\{(subfigure|subcaptionblock|minipage)\}/g
    )) {
      const from = part.index + part[0].length
      const end = endOfEnvironment(source, part[1], from)
      if (end === -1) continue
      const inner = source.slice(from, end)
      if (part[1] === 'minipage' && !/\\(?:sub)?caption\b/.test(inner)) continue
      parts.push({ from, to: end, caption: this.caption(inner) })
      main = main.slice(0, from) + ' '.repeat(end - from) + main.slice(end)
    }
    const caption = this.caption(main)
    if (drawing) {
      const from = drawing.index
      const count = source.match(new RegExp(DRAWING.source, 'g'))!.length
      const end = endOfEnvironment(source, drawing[1], from + drawing[0].length)
      const before = Array.from(
        source
          .slice(0, from)
          .matchAll(/\\(?:tikzset|ctikzset|pgfplotsset)(?![a-zA-Z])\s*/g),
        match => {
          const group = readGroup(source, match.index + match[0].length)
          return group && group.next <= from
            ? source.slice(match.index, group.next)
            : ''
        }
      )
        .filter(Boolean)
        .join('\n')
      if (
        count !== 1 ||
        end === -1 ||
        end - from > MAX_DRAWING ||
        /\\(?:cite|ref|input)(?![a-zA-Z])/.test(source.slice(from, end))
      ) {
        this.leftOut.drawings++
        return null
      }
      const closed = source.indexOf('}', end) + 1
      return {
        pictures: [],
        caption,
        drawing:
          `${before ? `${before}\n` : ''}${source.slice(from, closed)}`.replace(
            /\n\s*\n/g,
            '\n'
          ),
      }
    }
    const pictures: Picture[] = []
    for (const match of source.matchAll(
      /\\includegraphics\*?\s*(?:\[((?:[^[\]]|\[[^\]]*\])*)\]\s*)?\{([^{}]*)\}/g
    )) {
      const picture = this.picture(match[2], match[1] ?? '', at)
      if (!picture) {
        this.leftOut.pictures++
        continue
      }
      const part = parts.find(
        ({ from, to }) => match.index >= from && match.index < to
      )
      const sub =
        /\\sub(?:float|figure|captionbox)\s*[[{]((?:[^[\]{}]|\{[^{}]*\}|\$[^$]*\$)*)[\]}]\s*\{\s*(?:\\centering\s*)?$/.exec(
          source.slice(0, match.index)
        )
      const own = part?.caption ?? (sub ? toLine(sub[1], this.context) : '')
      pictures.push({ ...picture, caption: own === caption ? '' : own })
    }
    if (pictures.length === 0) return null
    if (pictures.length === 1 && !caption) {
      return {
        pictures: [{ ...pictures[0], caption: '' }],
        drawing: '',
        caption: pictures[0].caption,
      }
    }
    return { pictures, drawing: '', caption }
  }

  /** A slide has room for six pictures */
  private addFigure(figure: Figure) {
    const { pictures } = figure
    for (let from = 0; from === 0 || from < pictures.length; from += 6) {
      this.current.items.push({
        type: 'figure',
        figure: { ...figure, pictures: pictures.slice(from, from + 6) },
      })
    }
  }

  private addTable(source: string) {
    const table = this.table(source)
    if (table) this.current.items.push({ type: 'table', table })
    else if (/\\begin\s*\{(?:tab|tblr|long|xltab|super|Nice)/.test(source))
      this.leftOut.tables++
  }

  private table(source: string): Table | null {
    const begin = /\\begin\s*\{(tabular\*?|tabularx|tabulary|longtable)\}/.exec(
      source
    )
    if (!begin) return null
    const [, env] = begin
    const start = begin.index + begin[0].length
    const end = endOfEnvironment(source, env, start)
    if (end === -1 || /\\begin\s*\{tabular/.test(source.slice(end))) return null
    const sized = /^tabular(?:\*|x|y)$/.test(env)
    const size = sized ? readGroup(source, start) : null
    if (sized && !size) return null
    const position = readGroup(source, size?.next ?? start, '[', ']')
    const spec = readGroup(source, position?.next ?? size?.next ?? start)
    if (!spec || spec.next > end) return null
    let body = source.slice(spec.next, end)
    if (env === 'longtable') {
      body = replaceCommand(body, /caption|label/, 1, () => '').replace(
        /^\s*\\\\/,
        ''
      )
      const head = /\\end(?:first)?head(?![a-zA-Z])/
      if (head.test(body)) {
        // the first of the two headings, and nothing that closes a page
        const parts = body.split(
          /\\end(?:firsthead|head|foot|lastfoot)(?![a-zA-Z])/
        )
        if (/\\end(?:last)?foot/.test(body)) return null
        body = parts[0] + parts.at(-1)
      }
    }
    body = replaceCommand(
      body,
      /footnote|label|tnote|tablefootnote/,
      1,
      () => ''
    )
    let failed = false
    body = body.replace(
      /(?:\s|~)*\\[a-zA-Z]*cite[a-z]*\*?\s*(?:\[[^\]]*\]\s*)*\{([^{}]*)\}/g,
      (_, keys: string) => {
        const papers = keys
          .split(',')
          .flatMap(key => this.context.papers.get(key.trim()) ?? [])
        if (papers.length === 0) return ''
        return ` (${papers.map(({ authors, year }) => `${authors} ${year}`.trim().replace(/[&%#_]/g, '\\$&')).join('; ')})`
      }
    )
    body = body.replace(/\\ref\s*\{([^{}]*)\}/g, (_, label: string) => {
      const number = this.context.targets.get(label.trim())?.number
      if (!number) failed = true
      return number ?? ''
    })
    if (
      failed ||
      /\\(?:includegraphics|verb|lstinline|begin|[a-zA-Z]*ref|input)(?![a-zA-Z])/.test(
        body
      ) ||
      !isBalanced(body)
    ) {
      return null
    }
    const rows = tableCells(body).map(row =>
      row.map(cell => {
        const plain = plainText(withoutNotes(cell), this.macros)
        // such as \num{100}, which is for the PDF to print
        return plain.includes('\\') ? roughText(cell) : plain
      })
    )
    const columns = Math.max(0, ...rows.map(row => row.length))
    const widths = Array.from({ length: columns }, (_, column) =>
      Math.max(
        0,
        ...rows
          // one cell across the whole table says nothing of its columns
          .filter(row => row.length > 1)
          .map(row => row[column]?.length ?? 0)
      )
    )
    const letters = source.slice(spec.start, spec.end)
    const given = /[pmbX]/.test(letters.replace(/[@>!<]\{[^{}]*\}/g, ''))
    const width = widths.reduce(
      (sum, one) => sum + Math.min(one, given ? 28 : one) + 2,
      0
    )
    if (rows.length < 2 || columns < 2) return null
    if (rows.length > 12 || columns > 9 || width > 100) return null
    const open =
      env === 'longtable'
        ? `\\begin{tabular}{${letters}}`
        : `\\begin{${env}}${size ? `{${source.slice(size.start, size.end)}}` : ''}{${letters}}`
    const close = env === 'longtable' ? 'tabular' : env
    return {
      code: `${open}\n${tidyRows(body)}\n\\end{${close}}`,
      rows,
      columns,
      width,
      caption: this.caption(source),
    }
  }

  private statement(kind: string, source: string): Statement | null {
    const option = readGroup(source, 0, '[', ']')
    const name = option
      ? source
          .slice(option.start, option.end)
          .replace(/(?:^|,)\s*(?:name|title)\s*=\s*/, '')
      : ''
    const from = option?.next ?? 0
    const word = kind.charAt(0).toUpperCase() + kind.slice(1)
    if (/^(?:Example|Remark|Block|Exercise|Problem|Question)$/.test(word)) {
      return null
    }
    const title =
      name && !/=/.test(name) ? `${word} (${toLine(name, this.context)})` : word
    const tex = withoutNotes(source.slice(from))
    if (
      tex.length > MAX_STATEMENT ||
      !isBalanced(tex) ||
      /\\(?:[a-zA-Z]*ref|[a-zA-Z]*cite[a-z]*|begin|verb|lstinline|includegraphics)(?![a-zA-Z])|(?<!\\)#/.test(
        tex
      )
    ) {
      return null
    }
    return tex ? { title, tex } : null
  }
}

/** Whether a text is a sentence that can stand on a slide by itself */
export function isSentence(plain: string) {
  return (
    /^["“‘'(]*[\p{Lu}\p{N}\p{Lo}$\\]/u.test(plain) &&
    /[.!?।]["”’')]*$/.test(plain) &&
    plain.split(/\s+/).length >= 4 &&
    !/^key\s?words?\b/i.test(plain)
  )
}

export function tableCells(body: string) {
  const rows: string[][] = [['']]
  const clean = body.replace(
    /\\(?:hline|toprule|midrule|bottomrule|addlinespace|endhead|endfirsthead|endfoot|endlastfoot)(?![a-zA-Z])(?:\[[^\]]*\])?|\\(?:cline|cmidrule)(?:\([^)]*\))?\s*\{[^{}]*\}/g,
    ''
  )
  let depth = 0
  for (const [token] of clean.matchAll(
    /\\\\(?:\*|\s*\[[^\]]*\])?|\\tabularnewline|\\[^]|&|[{}]|[^\\&{}]+/g
  )) {
    if (token === '{') depth++
    if (token === '}') depth--
    if (depth === 0 && /^\\(?:\\|tabularnewline)/.test(token)) rows.push([''])
    else if (depth === 0 && token === '&') rows.at(-1)!.push('')
    else rows.at(-1)![rows.at(-1)!.length - 1] += token
  }
  return rows
    .map(row =>
      row.map(cell =>
        replaceCommand(
          replaceCommand(
            cell,
            /multicolumn|multirow/,
            3,
            (_, groups) => groups[2]
          ),
          /rowcolor|cellcolor/,
          1,
          () => ''
        ).trim()
      )
    )
    .filter(row => row.some(cell => cell))
}

const tidyRows = (body: string) =>
  body
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => `  ${line}`)
    .join('\n')

/** The last \name{...} in a text that is no definition */
function lastArgument(text: string, name: string) {
  let found: string | null = null
  for (const match of text.matchAll(
    new RegExp(`\\\\${name}(?![a-zA-Z@])`, 'g')
  )) {
    const { groups } = readArguments(text, match.index + match[0].length, 1)
    if (groups[0]?.trim() && !/#\d/.test(groups[0])) found = groups[0].trim()
  }
  return found
}

function peopleLine(source: string, context: CleanContext) {
  const text = replaceCommand(
    replaceCommand(
      // 1\textsuperscript{st} Asha Verma
      source.replace(
        /\b\d+\s*\\textsuperscript\s*\{(?:st|nd|rd|th)\}[\s~]*/g,
        ''
      ),
      /thanks|footnote|inst|orcid|orcidlink|orcidID|IEEEauthorblockA|IEEEmembership|email|textsuperscript|corref|fnref/,
      1,
      () => ''
    ),
    /IEEEauthorblockN/,
    1,
    (_, [name]) => name
  )
  return text
    .split(/(\\\\(?:\[[^\]]*\])?|\\(?:and|AND|And)(?![a-zA-Z]))/)
    .map(part => {
      if (/^\\\\/.test(part)) return '\\\\ '
      if (/^\\and$/i.test(part)) return ' \\and '
      return toLine(part, context)
    })
    .join('')
    .replace(/(?:\\\\ |\s|\\and )+$/, '')
    .replace(/^(?:\\\\ |\s)+/, '')
    .trim()
}

/** Title, authors and so on, also where the title page is made by hand */
function readDetails(
  document: NotesDocument,
  macros: Macro[],
  context: CleanContext,
  projectName: string
): Details {
  const text = `${document.preamble}\n${document.source.scan.slice(0, document.bodyEnd)}`
  // \newcommand{\experimenttitle}{...} and \newcommand{\studentname}{...}
  const named = (pattern: RegExp) =>
    macros.find(
      ({ name, type, args, body }) =>
        type === 'command' && !args && pattern.test(name) && body.trim()
    )?.body ?? null
  const title =
    lastArgument(text, 'title') ?? named(/^(?!sub|short|pdf)[a-z]{3,}title$/i)
  const authors = Array.from(
    text.matchAll(/\\author(?![a-zA-Z@])/g),
    match => readArguments(text, match.index + match[0].length, 1).groups[0]
  ).filter(group => group?.trim() && !/#\d|\\@/.test(group))
  const author =
    (authors.length > 0 ? [...new Set(authors)].join(' \\and ') : null) ??
    named(/^(?:student|author|your|my)_?names?$/i)
  const institute =
    lastArgument(text, 'institute') ??
    lastArgument(text, 'school') ??
    lastArgument(text, 'affil(?:iation)?')
  const date =
    lastArgument(text, 'date') ??
    lastArgument(text, 'submitted') ??
    named(/^(?:\w*date)$/i)
  const line = (source: string | null) =>
    source ? toLine(source, context) : ''
  return {
    title:
      line(title) ||
      toLine(projectName.replace(/[\\{}$&#^_%~]/g, ' '), context),
    author: author ? peopleLine(author, context) : '',
    institute: institute ? peopleLine(institute, context) : '',
    date: line(date),
  }
}

/**
 * A paper of the .bib file, or of a thebibliography, which only has the whole
 * entry as text: there the names come from its first words.
 */
function paperOf({
  title,
  authors,
  year,
}: {
  title: string
  authors: string
  year: string
}): Paper | null {
  if (!title.startsWith(authors.replace(/…$/, '')) || !authors) {
    return authors || title ? { title, authors, year } : null
  }
  const before = title.split(/["“,.]\s*["“]|["“]|\(\d{4}|: /)[0]
  const names = [
    ...Array.from(
      before.matchAll(
        /(?:\p{Lu}\.[\s-]*)+((?:(?:van|von|de|der|den|di) )*\p{Lu}[\p{L}'’-]+)/gu
      ),
      match => match[1]
    ),
  ]
  if (names.length === 0) {
    const last = /^(\p{Lu}[\p{L}'’-]+), ?\p{Lu}(?:\.|\p{Ll}+)/u.exec(before)
    if (!last) return null
    names.push(last[1], ...(/ and |, &| et al/.test(before) ? ['', ''] : []))
  }
  const [first, second] = names
  const people =
    names.length > 2 || / et al/.test(before)
      ? `${first} et al.`
      : second
        ? `${first} and ${second}`
        : first
  return { title, authors: people, year, entry: title }
}

// A class may give these another look or meaning, which slides must not get
const STANDARD = new Set(
  'title author date institute and maketitle thanks part chapter section subsection subsubsection paragraph caption item label ref cite footnote includegraphics centering tableofcontents titlepage begin end frame figure table tabular itemize enumerate description equation align gather multline abstract block document minipage textwidth textheight linewidth baselinestretch thepage small footnotesize large Large bfseries medskip vfill hfill par emph textbf textit dots'.split(
    ' '
  )
)
/** Whether a command is the report's own, not a standard one made anew */
const isOwn = (name: string) =>
  /^[a-zA-Z@]+$/.test(name) && !STANDARD.has(name.replace(/\*$/, ''))

/** Reads the report. Null when the project has no main file. */
export async function readReport(
  sources: Map<string, string>,
  mainPath: string | null,
  paths: string[],
  projectName: string,
  pause: Yield = () => {},
  signal?: AbortSignal
): Promise<Report | null> {
  const map = await readDocument(sources, mainPath, pause, signal)
  if (!map.rootPath) return null
  const files = new Map<string, string>()
  for (const [path, text] of sources) {
    if (!/\.bib$/i.test(path)) files.set(path, withoutCommentLines(text))
  }
  await pause()
  const [first] = readNotes(files, map.rootPath)
  if (!first) return null
  const macros = documentMacros(first).filter(({ name }) => isOwn(name))
  const document = writeOutShortcuts(first, macros)
  await pause()

  const papers = new Map<string, Paper>()
  const targets = new Map<string, Target>()
  for (const node of map.nodes) {
    if (node.kind === 'paper') {
      const paper = node.source ? null : paperOf(node)
      if (paper) papers.set(node.labels[0], paper)
      continue
    }
    const word =
      node.kindName ||
      (node.level === 1
        ? 'Chapter'
        : node.kind.charAt(0).toUpperCase() + node.kind.slice(1))
    for (const label of node.labels) {
      targets.set(label, { word, number: node.number })
    }
  }
  const context: CleanContext = {
    macros: new Map(macros.map(macro => [macro.name, macro])),
    papers,
    targets,
  }
  const reader = new Reader(
    document,
    context,
    macros,
    new Set(paths),
    folderOf(first.path),
    pause
  )
  await reader.read(document.bodyStart, document.bodyEnd)
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const details = readDetails(document, macros, context, projectName)
  const sections = reader.sections.some(({ level }) => level > 0)
    ? reader.sections
    : []
  return {
    path: first.path,
    folder: folderOf(first.path),
    details,
    sections: sections.some(({ items }) => items.length > 0)
      ? sections
      : // a text without headings is one section
        [{ ...reader.opening, level: 2, title: details.title, plain: '' }],
    preamble: document.preamble,
    macros,
    papers,
    leftOut: reader.leftOut,
  }
}
