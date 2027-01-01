import { sayMath } from './say-math'
import { splitSentences } from './sentences'

/** A sentence as it is spoken, and where it stands in the source */
export type Sentence = { text: string; from: number; to: number }
export type Heading = { level: number; from: number }
export type Range = { from: number; to: number }

const LEVELS: Record<string, [level: number, name: string]> = {
  part: [0, 'Part'],
  chapter: [1, 'Chapter'],
  section: [2, 'Section'],
  subsection: [3, 'Subsection'],
  subsubsection: [4, 'Subsection'],
}

/** Left out with everything in them */
const SKIPPED_BLOCKS =
  /^(?:verbatim|Verbatim|BVerbatim|LVerbatim|alltt|lstlisting|minted|comment|filecontents|tikzpicture|tikzcd|circuitikz|picture|pgfpicture|ganttchart|forest|tabular|tabularx|tabulary|tabular\*|tblr|longtable|longtblr|array|tabbing|algorithmic|algorithm2e|thebibliography|asy)\*?$/
const MATH_BLOCKS =
  /^(?:math|displaymath|equation|align|alignat|flalign|gather|multline|eqnarray|dmath|IEEEeqnarray)\*?$/
const NAMED_BLOCKS =
  /^(?:abstract|theorem|lemma|corollary|proposition|definition|example|remark|proof|exercise|solution|conjecture|claim|note)\*?$/

/** The number of arguments that are left out; the one after them is read */
const SILENT_ARGUMENTS: Record<string, number> = {
  textcolor: 1,
  colorbox: 1,
  fcolorbox: 2,
  hyperref: 0,
  foreignlanguage: 1,
  textlang: 1,
  multicolumn: 2,
  multirow: 2,
  parbox: 1,
  raisebox: 1,
  scalebox: 1,
  resizebox: 2,
  rotatebox: 1,
  texorpdfstring: 1,
  hyperlink: 1,
  hypertarget: 1,
  captionof: 1,
  setlength: 2,
  addtolength: 2,
  settowidth: 2,
  setcounter: 2,
  addtocounter: 2,
  definecolor: 3,
  colorlet: 2,
  fontsize: 2,
  rule: 2,
  markboth: 2,
  addcontentsline: 3,
  newtheorem: 2,
  newenvironment: 3,
  renewenvironment: 3,
  DeclareMathOperator: 2,
  titleformat: 5,
  titlespacing: 4,
  input: 1,
  include: 1,
  subfile: 1,
  includeonly: 1,
  import: 2,
  subimport: 2,
  label: 1,
  tag: 1,
  vspace: 1,
  hspace: 1,
  includegraphics: 1,
  includepdf: 1,
  includesvg: 1,
  qrcode: 1,
  documentclass: 1,
  usepackage: 1,
  RequirePackage: 1,
  usetheme: 1,
  usecolortheme: 1,
  usefonttheme: 1,
  usetikzlibrary: 1,
  tikzset: 1,
  pgfplotsset: 1,
  hypersetup: 1,
  captionsetup: 1,
  geometry: 1,
  lstset: 1,
  sisetup: 1,
  setbeamertemplate: 2,
  setbeamercolor: 2,
  setbeamerfont: 2,
  graphicspath: 1,
  bibliography: 1,
  bibliographystyle: 1,
  addbibresource: 1,
  nocite: 1,
  index: 1,
  glossary: 1,
  pagestyle: 1,
  thispagestyle: 1,
  pagenumbering: 1,
  color: 1,
  pagecolor: 1,
  selectlanguage: 1,
  setmainfont: 1,
  setsansfont: 1,
  setmonofont: 1,
  phantom: 1,
  hphantom: 1,
  vphantom: 1,
  hyphenation: 1,
  todo: 1,
  thanks: 1,
  marginnote: 1,
  author: 1,
  date: 1,
  institute: 1,
  linespread: 1,
  setstretch: 1,
  columnwidth: 0,
}

/** Commands whose argument is a line of its own, and what is said before it */
const OWN_LINE: Record<string, string> = {
  caption: 'Caption: ',
  captionof: 'Caption: ',
  subcaption: 'Caption: ',
  title: '',
  subtitle: '',
  frametitle: '',
  framesubtitle: '',
  paragraph: '',
  subparagraph: '',
}

const WORDS: Record<string, string> = {
  LaTeX: 'LaTeX',
  LaTeXe: 'LaTeX',
  TeX: 'TeX',
  XeLaTeX: 'XeLaTeX',
  LuaLaTeX: 'LuaLaTeX',
  BibTeX: 'BibTeX',
  today: "today's date",
  ldots: '…',
  dots: '…',
  textellipsis: '…',
  textbackslash: 'backslash',
  textendash: '–',
  textemdash: '—',
  textquoteright: '’',
  textquoteleft: '‘',
  textquotedblleft: '“',
  textquotedblright: '”',
  textdegree: '°',
  degree: '°',
  textmu: 'µ',
  pounds: '£',
  euro: '€',
  texteuro: '€',
  rupee: '₹',
  textrupee: '₹',
  copyright: '©',
  S: 'section ',
  P: 'paragraph ',
  slash: '/',
  ss: 'ß',
  ae: 'æ',
  AE: 'Æ',
  oe: 'œ',
  OE: 'Œ',
  aa: 'å',
  AA: 'Å',
  o: 'ø',
  O: 'Ø',
  l: 'ł',
  L: 'Ł',
  i: 'i',
  j: 'j',
}

const COMBINING: Record<string, string> = {
  "'": '\u0301',
  '`': '\u0300',
  '^': '\u0302',
  '"': '\u0308',
  '~': '\u0303',
  '=': '\u0304',
  '.': '\u0307',
  c: '\u0327',
  v: '\u030c',
  u: '\u0306',
  H: '\u030b',
  k: '\u0328',
  r: '\u030a',
  d: '\u0323',
}

const REFERENCE =
  /^(?:ref|eqref|autoref|[cC]ref|labelcref|[cC]pageref|pageref|nameref|[vV]ref|[fF]ref|subref|thref|[cC]refrange)$/

const UNIT_PREFIX = /^(?:kilo|mega|giga|tera|milli|micro|nano|pico|centi|deci)$/

/** What is spoken, with the place in the source that each character stands for */
class Spoken {
  text: string[] = []
  from: number[] = []
  to: number[] = []

  constructor(private readonly clip: Range | null) {}

  add(text: string, from: number, to: number) {
    const { clip } = this
    if (clip && (to <= clip.from || from >= clip.to)) return
    for (const char of text) {
      const last = this.text.at(-1)
      if (/\s/.test(char) && char !== '\n') {
        if (last === undefined || last === ' ' || last === '\n') continue
      } else if (/[,.;:!?)]/.test(char) && last === ' ') {
        // what stood before the full stop, such as a label, was left out
        this.remove()
      } else if (char === '\n' && last === ' ') {
        this.remove()
      }
      this.text.push(char === '\n' ? char : /\s/.test(char) ? ' ' : char)
      this.from.push(from)
      this.to.push(to)
    }
  }

  /** Text without spaces that is spoken as it stands, letter by letter */
  addPlain(text: string, at: number) {
    const { clip } = this
    let first = true
    for (const letter of text) {
      const end = at + letter.length
      if (first) {
        this.add(letter, at, end)
        first = false
      } else if (!clip || (end > clip.from && at < clip.to)) {
        this.text.push(letter)
        this.from.push(at)
        this.to.push(end)
      }
      at = end
    }
  }

  lineEnd(at: number) {
    const last = this.text.at(-1)
    if (last === undefined || last === '\n') return
    if (last === ' ') this.remove()
    this.text.push('\n')
    this.from.push(at)
    this.to.push(at)
  }

  private remove() {
    this.text.pop()
    this.from.pop()
    this.to.pop()
  }
}

class Reader {
  readonly spoken: Spoken
  readonly headings: Heading[] = []
  private at: number
  private readonly end: number
  /** What to say at the closing bracket of each open group */
  private groups: string[] = []
  private nextGroup = ''
  /** What to say at the closing bracket of a label such as \item[...] */
  private labels = new Map<number, string>()
  private lists: { numbered: boolean; count: number }[] = []
  private macros: Map<string, string>
  private noMathEnd = new Map<string, number>()
  private noClose = new Set<string>()

  constructor(
    private readonly source: string,
    start: number,
    clip: Range | null
  ) {
    this.spoken = new Spoken(clip)
    this.at = start
    this.end = clip ? Math.min(clip.to, source.length) : source.length
    this.macros = textMacros(source)
  }

  read() {
    while (this.at < this.end) {
      const before = this.at
      this.step()
      if (this.at <= before) this.at = before + 1
    }
    this.spoken.lineEnd(this.end)
  }

  private say(text: string, from: number, to = this.at) {
    this.spoken.add(text, from, to)
  }

  private step() {
    const { source } = this
    const start = this.at
    const char = source[start]
    switch (char) {
      case '%':
        this.comment()
        return
      case '\\':
        this.command()
        return
      case '$': {
        const mark = source.startsWith('$$', start) ? '$$' : '$'
        this.math(start + mark.length, mark)
        return
      }
      case '{':
        this.at++
        this.groups.push(this.nextGroup)
        this.nextGroup = ''
        return
      case '}':
        this.at++
        this.close(this.groups.pop() ?? '', start)
        return
      case '~':
        this.at++
        this.say(' ', start)
        return
      case '&':
        this.at++
        this.say(', ', start)
        return
      case '#':
      case '^':
      case '_':
        this.at++
        return
      case '-': {
        const length = /^-+/.exec(source.slice(start, start + 3))![0].length
        this.at += length
        const between =
          length === 2 &&
          /\d/.test(source[start - 1] ?? '') &&
          /\d/.test(source[this.at] ?? '')
        this.say(between ? ' to ' : ['-', '–', '—'][length - 1], start)
        return
      }
      case '`':
      case "'": {
        const double = source[start + 1] === char
        this.at += double ? 2 : 1
        const marks = char === '`' ? '‘“' : '’”'
        this.say(marks[double ? 1 : 0], start)
        return
      }
      case ']': {
        this.at++
        const label = this.labels.get(start)
        if (label === undefined) this.say(char, start)
        else this.close(label, start)
        return
      }
    }
    if (/\s/.test(char)) {
      const space = this.match(/\s+/y)!
      if ((space.match(/\n/g) ?? []).length > 1) this.spoken.lineEnd(start)
      else this.say(' ', start)
      return
    }
    const text = this.match(/[^\\%${}~&#^_\-`'\]\s]+/y)
    if (text) this.spoken.addPlain(text, start)
  }

  /** Reads on over what the sticky pattern matches here */
  private match(pattern: RegExp): string | null {
    pattern.lastIndex = this.at
    const found = pattern.exec(this.source)
    if (!found) return null
    this.at += found[0].length
    return found[0]
  }

  private close(words: string, at: number) {
    if (words.endsWith('\n')) {
      this.say(words.slice(0, -1), at)
      this.spoken.lineEnd(at)
    } else {
      this.say(words, at)
    }
  }

  private comment() {
    const start = this.at
    this.match(/%[^\n]*(?:\n[ \t]*)?/y)
    // an empty line after a comment still ends the paragraph
    if (this.source[this.at] === '\n') this.spoken.lineEnd(start)
  }

  private math(from: number, mark: string) {
    const start = this.at
    if (from < (this.noMathEnd.get(mark) ?? 0)) {
      this.at = from
      return
    }
    const { end, limit } = findMathEnd(this.source, from, mark)
    if (end === -1) {
      this.noMathEnd.set(mark, limit)
      this.at = from
      return
    }
    this.at = end + mark.length
    this.sayFormula(this.source.slice(from, end), start)
  }

  private sayFormula(tex: string, start: number) {
    const words = sayMath(tex)
    if (words === null) {
      this.say('formula', start)
      return
    }
    // m$^2$ is "m squared", and $n$th stays one word
    const attached = /^\s*[\^_]/.test(tex) && !/^(?:st|nd|rd|th)$/.test(words)
    this.say(attached ? ` ${words}` : words, start)
  }

  private command() {
    const { source } = this
    const start = this.at
    const name = /^[a-zA-Z@]+/.exec(source.slice(start + 1, start + 41))?.[0]
    if (!name) {
      this.symbol(start)
      return
    }
    this.at += name.length + 1
    if (source[this.at] === '*') this.at++

    if (name === 'begin' || name === 'end') {
      this.block(name, start)
    } else if (Object.hasOwn(LEVELS, name)) {
      this.heading(name, start)
    } else if (name === 'verb' || name === 'Verb') {
      this.inlineCode(start)
    } else if (name === 'lstinline' || name === 'mintinline') {
      this.optional()
      if (name === 'mintinline') this.argument()
      this.inlineCode(start)
    } else if (name === 'item') {
      this.item(start)
    } else if (name === 'par') {
      this.spoken.lineEnd(start)
    } else if (name === 'iffalse') {
      if (!this.noClose.has('\\fi')) {
        const end = source.indexOf('\\fi', this.at)
        if (end === -1) this.noClose.add('\\fi')
        else this.at = end + 3
      }
    } else if (/cite/i.test(name) && name !== 'nocite') {
      this.optional()
      this.optional()
      if (this.argument() !== null) this.say('citation', start)
    } else if (REFERENCE.test(name)) {
      const argument = this.argument()
      if (name === 'crefrange' || name === 'Crefrange') this.argument()
      if (argument !== null) this.say('reference', start)
    } else if (/^(?:url|path|nolinkurl)$/.test(name)) {
      if (this.address()) this.say('web address', start)
    } else if (name === 'href') {
      this.optional()
      this.address()
    } else if (name === 'footnote' || name === 'footnotetext') {
      this.optional()
      this.say(' (footnote: ', start)
      this.nextGroup = ') '
    } else if (/^(?:SI|si|qty|unit|num|ang)$/.test(name)) {
      this.quantity(name, start)
    } else if (/^(?:re|provide)?newcommand$|^def$/.test(name)) {
      this.definition(name)
    } else if (/^[hv]skip$|^kern$/.test(name)) {
      this.match(/\s*-?[\d.]+\s*[a-z]{2}/y)
    } else if (Object.hasOwn(WORDS, name)) {
      this.match(/\{\}/y)
      this.say(WORDS[name], start)
    } else if (Object.hasOwn(COMBINING, name)) {
      this.accent(name, start)
    } else if (this.macros.has(name)) {
      this.match(/\{\}/y)
      this.say(this.macros.get(name)!, start)
    } else {
      this.otherCommand(name, start)
    }
  }

  private otherCommand(name: string, start: number) {
    this.overlay()
    if (this.source[this.at] === '[') {
      const afterName = this.at
      this.optional()
      this.optional()
      if (
        this.source[this.at] !== '{' &&
        !Object.hasOwn(SILENT_ARGUMENTS, name)
      ) {
        this.at = afterName
      }
    }
    if (Object.hasOwn(SILENT_ARGUMENTS, name)) {
      for (let i = 0; i < SILENT_ARGUMENTS[name]; i++) {
        if (this.argument() === null) break
        this.optional()
      }
    } else if (this.source[this.at] === '{') {
      // of an unknown command with several arguments, the last is most often
      // the text
      let last = this.at
      while (this.source[this.at] === '{' && this.argument() !== null) {
        if (this.source[this.at] === '{') last = this.at
      }
      this.at = last
    }
    if (Object.hasOwn(OWN_LINE, name)) {
      this.spoken.lineEnd(start)
      this.say(OWN_LINE[name], start)
      this.nextGroup = '\n'
    }
  }

  private symbol(start: number) {
    const { source } = this
    const char = source[start + 1] ?? ''
    this.at += 2
    if (char === '(' || char === '[') {
      this.at = start
      this.math(start + 2, char === '(' ? '\\)' : '\\]')
    } else if (char === '\\') {
      this.match(/\*?(?:\[[^\]\n]*\])?/y)
      this.say(' ', start)
    } else if (/[%&$#_{}]/.test(char)) {
      this.say(char, start)
    } else if (Object.hasOwn(COMBINING, char)) {
      this.accent(char, start)
    } else if (/[\s,;:>]/.test(char)) {
      this.say(' ', start)
    }
  }

  private accent(mark: string, start: number) {
    const found = this.match(/\s*(?:\{\s*\\?(\p{L})\s*\}|\\([ij])|(\p{L}))/uy)
    const letter = found?.replace(/[\s{}\\]/g, '')
    if (letter) this.say((letter + COMBINING[mark]).normalize('NFC'), start)
  }

  private heading(name: string, start: number) {
    const [level, words] = LEVELS[name]
    this.optional()
    this.match(/\s*(?=\{)/y)
    if (this.source[this.at] !== '{') return
    this.headings.push({ level, from: start })
    this.spoken.lineEnd(start)
    this.say(`${words}: `, start)
    this.nextGroup = '\n'
  }

  private item(start: number) {
    this.spoken.lineEnd(start)
    this.overlay()
    const list = this.lists.at(-1)
    if (this.label(': ')) return
    if (list?.numbered) {
      list.count++
      this.say(`${list.count}: `, start)
    }
  }

  /** Reads an optional argument aloud, with the words given after it */
  private label(after: string) {
    const from = /^\s*/.exec(this.source.slice(this.at, this.at + 40))![0]
    const open = this.at + from.length
    if (this.source[open] !== '[') return false
    const close = findClose(this.source, open, '[', ']')
    if (close === -1) return false
    this.labels.set(close, after)
    this.at = open + 1
    return true
  }

  private block(name: 'begin' | 'end', start: number) {
    const block = this.match(/\s*\{([^{}\n]*)\}/y)?.replace(/[\s{}]/g, '')
    if (block === undefined) return
    if (name === 'end') {
      if (block === 'document') this.at = this.end
      if (isList(block)) this.lists.pop()
      if (!MATH_BLOCKS.test(block)) this.spoken.lineEnd(start)
      return
    }
    if (MATH_BLOCKS.test(block)) {
      const close = `\\end{${block}}`
      const end = this.noClose.has(close)
        ? -1
        : this.source.indexOf(close, this.at)
      if (end === -1) {
        this.noClose.add(close)
        return
      }
      const from = this.at
      this.at = end + close.length
      this.sayFormula(this.source.slice(from, end), start)
      return
    }
    this.spoken.lineEnd(start)
    if (SKIPPED_BLOCKS.test(block)) {
      this.at = this.endOfBlock(block)
      return
    }
    if (isList(block)) {
      this.lists.push({ numbered: /^enumerate/.test(block), count: 0 })
    }
    this.overlay()
    if (NAMED_BLOCKS.test(block)) {
      const title = block.replace('*', '')
      this.say(title[0].toUpperCase() + title.slice(1), start)
      if (this.source[this.at] === '[') this.say(', ', start)
      if (!this.label('\n')) this.spoken.lineEnd(start)
    } else if (/^(?:frame|block|alertblock|exampleblock)$/.test(block)) {
      this.optional()
      if (this.source[this.at] === '{') this.nextGroup = '\n'
    } else {
      while (/[[{]/.test(this.source[this.at] ?? '')) {
        if (!this.optional() && this.argument() === null) break
      }
    }
  }

  private endOfBlock(block: string) {
    const close = `\\end{${block}}`
    if (this.noClose.has(close)) return this.at
    const first = this.source.indexOf(close, this.at)
    if (first === -1) {
      this.noClose.add(close)
      return this.at
    }
    let depth = 1
    // blocks of code do not nest; tables may
    const nests = /^(?:tab|long|array|tblr)/.test(block)
    if (!nests) return first + close.length
    const marks = new RegExp(
      `\\\\(begin|end)\\{${block.replace('*', '\\*')}\\}`,
      'g'
    )
    marks.lastIndex = this.at
    for (let m = marks.exec(this.source); m; m = marks.exec(this.source)) {
      depth += m[1] === 'begin' ? 1 : -1
      if (depth === 0) return m.index + m[0].length
    }
    return this.at
  }

  private inlineCode(start: number) {
    if (this.source[this.at] === '{') {
      if (this.argument() !== null) this.say('code', start)
      return
    }
    const mark = this.source[this.at]
    const end = mark ? this.source.indexOf(mark, this.at + 1) : -1
    const line = this.source.indexOf('\n', this.at)
    if (end !== -1 && (line === -1 || end < line)) {
      this.at = end + 1
      this.say('code', start)
    }
  }

  private quantity(name: string, start: number) {
    this.optional()
    const first = this.argument()
    if (first === null) return
    const number = first.replace(
      /(\d)\s*[eE]\s*(-?\d+)/,
      '$1 times 10 to the $2'
    )
    if (name === 'num') this.say(number, start)
    else if (name === 'ang') this.say(`${number} degrees`, start)
    else if (name === 'si' || name === 'unit') this.say(sayUnit(first), start)
    else this.say(`${number} ${sayUnit(this.argument() ?? '')}`, start)
  }

  private definition(name: string) {
    if (name === 'def') {
      this.match(/\s*\\[a-zA-Z@]+[#\d]*/y)
    } else {
      if (!this.match(/\s*\\[a-zA-Z@]+/y)) this.argument()
      this.optional()
      this.optional()
    }
    this.argument()
  }

  /** Beamer: \item<2->, \only<1,3> */
  private overlay() {
    this.match(/<[\d+.,\-|a-z: ]*[\d+.][^<>\n]*>/y)
  }

  private optional() {
    if (this.source[this.at] !== '[') return false
    const close = findClose(this.source, this.at, '[', ']')
    if (close === -1) return false
    this.at = close + 1
    return true
  }

  /** Reads on over {...} with a web address, where % begins no comment */
  private address() {
    return (
      this.match(/\s*\{(?:[^{}\n\\]|\\.|\{[^{}\n]*\})*\}/y) !== null ||
      this.argument() !== null
    )
  }

  /** Reads on over {...} and gives what is in it; null when there is none */
  private argument(): string | null {
    const space = /^\s*/.exec(this.source.slice(this.at, this.at + 40))![0]
    const open = this.at + space.length
    if (this.source[open] !== '{') return null
    const close = findClose(this.source, open, '{', '}')
    if (close === -1) return null
    this.at = close + 1
    return this.source.slice(open + 1, close)
  }
}

const isList = (block: string) =>
  /^(?:itemize|enumerate|description|compactitem|compactenum|inparaenum)\*?$/.test(
    block
  )

function sayUnit(unit: string) {
  return unit
    .replace(/\\([a-zA-Z]+)\s*/g, (_, name: string) =>
      UNIT_PREFIX.test(name)
        ? name
        : name === 'degreeCelsius'
          ? 'degrees Celsius '
          : `${name} `
    )
    .replace(/[~{}]/g, ' ')
    .trim()
}

/** The matching bracket, or -1. Gives up at the second empty line. */
function findClose(source: string, open: number, left: string, right: string) {
  let depth = 0
  let braces = 0
  const limit = Math.min(source.length, open + 20000)
  for (let i = open; i < limit; i++) {
    const char = source[i]
    if (char === '\\') i++
    else if (char === '%') {
      const line = source.indexOf('\n', i)
      if (line === -1) return -1
      i = line
    } else if (char === left && braces === 0) depth++
    else if (char === right && braces === 0) {
      if (--depth === 0) return i
    } else if (left !== '{' && char === '{') braces++
    else if (left !== '{' && char === '}' && --braces < 0) return -1
  }
  return -1
}

/** Where the formula ends; it can't go on over an empty line */
function findMathEnd(source: string, from: number, mark: string) {
  for (let i = from; i < source.length; i++) {
    if (source.startsWith(mark, i)) return { end: i, limit: i }
    const char = source[i]
    if (char === '\\') i++
    else if (char === '\n' && /^\n[ \t]*\n/.test(source.slice(i, i + 80))) {
      return { end: -1, limit: i }
    }
  }
  return { end: -1, limit: source.length }
}

/** Commands without arguments that stand for plain text */
function textMacros(source: string) {
  const macros = new Map<string, string>()
  for (const [, name, text] of source.matchAll(
    /\\(?:(?:re|provide)?newcommand\*?\s*\{?|def)\s*\\([a-zA-Z]+)\s*\}?\s*\{([^\\{}$%#\n]+?)(?:\\xspace)?\}/g
  )) {
    macros.set(name, text)
  }
  return macros
}

/** The text after \begin{document}, or the whole of a chapter file */
function bodyStart(source: string) {
  const begin = /^[^%\n]*?\\begin\{document\}/m.exec(source)
  return begin ? begin.index + begin[0].length : 0
}

/**
 * The sentences to speak, in the order of the source, and the headings. With
 * a range, only what stands in it.
 */
export function speakable(source: string, clip: Range | null = null) {
  const body = bodyStart(source)
  const reader = new Reader(source, clip && clip.from < body ? 0 : body, clip)
  reader.read()
  const { text, from, to } = reader.spoken
  const sentences: Sentence[] = splitSentences(text).map(([first, last]) => ({
    text: text.slice(first, last).join(''),
    from: from[first],
    to: to.slice(first, last).reduce((most, end) => Math.max(most, end)),
  }))
  return { sentences, headings: reader.headings, body }
}

/** From the sentence at the cursor to the end of its section */
export function rangeAtCursor(source: string, cursor: number): Range | null {
  const { sentences, headings, body } = speakable(source)
  const at = Math.max(cursor, body)
  // the heading that the cursor stands before, on its line, counts as reached
  const lineStart = source.lastIndexOf('\n', at - 1) + 1
  const isBefore = ({ from }: Heading) =>
    from <= at || /^[ \t]*$/.test(source.slice(lineStart, from))
  const current = headings.filter(isBefore).at(-1)
  const next = headings.find(
    heading =>
      !isBefore(heading) && (!current || heading.level <= current.level)
  )
  const section = {
    from: current?.from ?? body,
    to: next?.from ?? source.length,
  }
  const inSection = sentences.filter(
    ({ from, to }) => from < section.to && to > section.from
  )
  // at the very end of a section there is nothing left: read it from its start
  const first = inSection.find(({ to }) => to > at) ?? inSection[0]
  if (first) return { from: first.from, to: section.to }
  // in the preamble, or before the first heading: the next section
  const later = sentences.find(({ from }) => from >= at) ?? sentences.at(-1)
  return later ? rangeAtCursor(source, later.from) : null
}
