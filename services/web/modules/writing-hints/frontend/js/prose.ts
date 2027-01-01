import { maskVerbatim } from '../../../revision-cards/frontend/js/notes-reader'

// Finds the words of a LaTeX file. The result is as long as the file, so that
// every position in it is a position in the file.

/** Stands for a formula, a number with a unit or an abbreviation: one word */
export const THING = '\uE000'
/** Stands for a citation or a reference: no word, but not nothing either */
export const MARK = '\uE001'
/** Ends a piece of text, such as a heading or an item of a list */
export const BREAK = '\uE003'

export type Link = { from: number; command: string }

export type Prose = {
  /** The text, and then the footnotes, each with the other one blanked */
  streams: string[]
  /** Where \cite and \ref commands stand */
  links: Link[]
}

const HIDDEN =
  /^(?:verbatim|Verbatim|BVerbatim|LVerbatim|lstlisting|minted|alltt|comment|filecontents|tcblisting|algorithm|algorithm2e|algorithmic|algorithmicx|pseudocode|tikzpicture|circuitikz|tikzcd|pspicture|picture|forest|ganttchart|axis|tabular|tabularx|tabulary|tblr|longtblr|longtable|array|tabbing|thebibliography|equation|align|alignat|flalign|gather|multline|eqnarray|IEEEeqnarray|displaymath|math|dmath|subequations|prooftree|titlepage|otherlanguage|hindi|sanskrit|nomenclature|abbreviations|acronym|CJK|tabu|longtabu|xltabular|supertabular|mpsupertabular|NiceTabular|NiceTabularX|NiceArray|empheq|numcases|subnumcases|dgroup|dseries|darray|code|Code|CodeInput|CodeOutput|Highlighting|python|pycode|pyconsole|pyblock|pyverbatim|sageblock|sagesilent|sageexample|Sinput|Soutput|jllisting|textblock)\*?$/

/** The environments for code that a document defines itself */
export function codeEnvironments(source: string): Set<string> {
  const names = new Set<string>()
  for (const [, name] of source.matchAll(
    /\\(?:lstnewenvironment|newtcblisting|NewTCBListing|DeclareTCBListing|DefineVerbatimEnvironment)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/g
  )) {
    names.add(name.trim())
  }
  for (const [, name, language] of source.matchAll(
    /\\newminted\s*(?:\[([^\]]*)\]\s*)?\{([^{}]*)\}/g
  )) {
    names.add(name?.trim() || `${language.trim()}code`)
  }
  return names
}

/** Commands whose arguments are no text, and how many there are */
const SILENT: Record<string, number> = {
  label: 1,
  index: 1,
  input: 1,
  include: 1,
  subfile: 1,
  import: 2,
  subimport: 2,
  includegraphics: 1,
  includesvg: 1,
  includepdf: 1,
  usepackage: 1,
  RequirePackage: 1,
  documentclass: 1,
  bibliography: 1,
  bibliographystyle: 1,
  addbibresource: 1,
  vspace: 1,
  hspace: 1,
  setlength: 2,
  addtolength: 2,
  setcounter: 2,
  addtocounter: 2,
  pagestyle: 1,
  thispagestyle: 1,
  pagenumbering: 1,
  color: 1,
  definecolor: 3,
  colorlet: 2,
  rowcolor: 1,
  cellcolor: 1,
  hypersetup: 1,
  geometry: 1,
  graphicspath: 1,
  captionsetup: 1,
  lstset: 1,
  lstinputlisting: 1,
  inputminted: 2,
  tikzset: 1,
  pgfplotsset: 1,
  usetikzlibrary: 1,
  sisetup: 1,
  newcommand: 2,
  renewcommand: 2,
  providecommand: 2,
  DeclareMathOperator: 2,
  newenvironment: 3,
  renewenvironment: 3,
  newtheorem: 2,
  theoremstyle: 1,
  newcounter: 1,
  newlength: 1,
  addcontentsline: 3,
  addtocontents: 2,
  hyphenation: 1,
  rule: 2,
  todo: 1,
  selectlanguage: 1,
  foreignlanguage: 2,
  texthindi: 1,
  nocite: 1,
  pdfbookmark: 2,
  hypertarget: 1,
  tag: 1,
  fontsize: 2,
  hyperlink: 1,
  author: 1,
  affil: 1,
  email: 1,
  date: 1,
  institute: 1,
  newacronym: 3,
  newglossaryentry: 2,
  acro: 2,
  acrodef: 2,
  DeclareSIUnit: 2,
  fontspec: 1,
  setmainfont: 1,
  setsansfont: 1,
  setmonofont: 1,
  newfontfamily: 2,
  orcid: 1,
  eqref: 0,
  addplot: 0,
  rotatebox: 1,
  resizebox: 2,
  scalebox: 1,
  IEEEauthorblockN: 1,
  IEEEauthorblockA: 1,
}

/** Commands that print one thing that is not prose */
const THINGS: Record<string, number> = {
  SI: 2,
  si: 1,
  num: 1,
  qty: 2,
  unit: 1,
  ang: 1,
  SIrange: 3,
  qtyrange: 3,
  numrange: 2,
  ce: 1,
  ch: 1,
  texttt: 1,
  url: 1,
  path: 1,
  nolinkurl: 1,
  code: 1,
  textsubscript: 1,
  textsuperscript: 1,
  ensuremath: 1,
  gls: 1,
  Gls: 1,
  glspl: 1,
  Glspl: 1,
  acrshort: 1,
  acrlong: 1,
  acrfull: 1,
  ac: 1,
  acs: 1,
  acl: 1,
  acf: 1,
  acp: 1,
  mathrm: 1,
  nicefrac: 2,
  sfrac: 2,
  today: 0,
  LaTeX: 0,
  TeX: 0,
  BibTeX: 0,
  LaTeXe: 0,
  XeLaTeX: 0,
  LuaLaTeX: 0,
  KwData: 1,
}

const HEADINGS =
  /^(?:part|chapter|section|subsection|subsubsection|paragraph|subparagraph|addchap|addsec|title|subtitle|caption|captionof|frametitle|item|bibitem|maketitle|tableofcontents|newpage|clearpage|cleardoublepage|par|bigskip|medskip|smallskip|centering|hline|hrule|printbibliography|appendix|frontmatter|mainmatter|backmatter|newline)$/
const CITES = /^(?:[a-zA-Z]*[cC]ite(?!style|setup)[a-zA-Z]*)$/
const REFS =
  /^(?:ref|eqref|autoref|Autoref|cref|Cref|pageref|nameref|vref|subref|labelcref|crefrange|Crefrange|figref|tabref|secref|hyperref)$/

/** Commands that change the look of words, which stay part of the text */
const LOOKS =
  /^(?:emph|text(?:bf|it|sl|sc|sf|rm|up|md|normal|color)|uline|underline|sout|hl|mbox|enquote|MakeUppercase|MakeLowercase|centerline|so|ul)$/

const skipSpace = (text: string, at: number) => {
  while (/[ \t\n]/.test(text[at] ?? '')) at++
  return at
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
    else if (char === '{') stack.push(i)
    else if (char === '}' && stack.length > 0) pairs.set(stack.pop()!, i + 1)
  }
  return pairs
}

/** The end of the group that opens at `at`, after its closing bracket, or -1 */
function groupEnd(
  text: string,
  at: number,
  open: string,
  close: string,
  cache?: CloseCache
) {
  let depth = 0
  const limit = Math.min(text.length, at + 20_000)
  if (cache?.pairs && open === '{') {
    const end = cache.pairs.get(at)
    return end !== undefined && end <= limit ? end : -1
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
    else if (char === open) depth++
    else if (char === close && --depth === 0) return i + 1
  }
  if (cache && open === '{' && limit - at > 1000) {
    cache.pairs = bracePairs(text)
  }
  return -1
}

/** Past the options and `count` arguments that stand at `at` */
function pastArguments(
  text: string,
  at: number,
  count: number,
  cache?: CloseCache
) {
  let next = text[at] === '*' ? at + 1 : at
  let left = count
  for (;;) {
    const start = skipSpace(text, next)
    const char = text[start]
    if (char === '[' && (left > 0 || next === start)) {
      const end = groupEnd(text, start, '[', ']', cache)
      if (end === -1) return next
      next = end
    } else if (char === '{' && left > 0) {
      const end = groupEnd(text, start, '{', '}', cache)
      if (end === -1) return next
      next = end
      left--
    } else if (char === '\\' && left > 0) {
      // \setlength\parindent{0pt}
      const command = /^\\[a-zA-Z@]+/.exec(text.slice(start, start + 60))
      if (!command) return next
      next = start + command[0].length
      left--
    } else {
      return next
    }
  }
}

/** In these a percent sign begins no comment */
const COMMENT_TOKEN =
  /\\(?:verb|lstinline)\*?([^\sa-zA-Z*{[])|\\(?:url|path|nolinkurl|href)\s*\{[^{}\n]*\}|(^|[^\\])((?:\\\\\\\\)*)%[^\n]*/gm

/** Blanks comments; a line with nothing else does not end a paragraph */
function withoutComments(text: string) {
  const missingMarks = new Set<string>()
  let lineEnd = -2
  const out: string[] = []
  let done = 0
  const pattern = new RegExp(COMMENT_TOKEN.source, 'gm')
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const [whole, mark, before, slashes] = match
    if (mark !== undefined) {
      if (missingMarks.has(mark)) continue
      const from = pattern.lastIndex
      if (lineEnd < from) lineEnd = text.indexOf('\n', from)
      const close = text.indexOf(mark, from)
      if (close === -1) {
        missingMarks.add(mark)
      } else if (lineEnd === -1 || close < lineEnd) {
        pattern.lastIndex = close + 1
      }
      continue
    }
    if (before === undefined) continue
    const offset = match.index
    const start = text.lastIndexOf('\n', offset + before.length) + 1
    const alone =
      text.slice(start, offset + before.length + slashes.length).trim() === ''
    const keep = offset + before.length + slashes.length
    out.push(
      text.slice(done, keep),
      (alone ? '\uE005' : ' ').padEnd(offset + whole.length - keep, ' ')
    )
    done = offset + whole.length
  }
  if (done === 0) return text
  out.push(text.slice(done))
  return out.join('')
}

// What looks like words, but would break with another letter in it: addresses,
// names of files, and names with an underscore, which stands here as " _"
const NAMES =
  /(?:https?:\/\/|www\.)[^\s\uE000-\uE005]*[^\s\uE000-\uE005.,;:!?)]|(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+|(?<![\w-])[\w-]*(?: _[\w-]+)+(?:\.\w+)*|(?<![\w/.~-])(?:~|\.{1,2})?(?:\/?[\w-]+\/)*[\w-]{2,}(?:\.\w+)*\.[a-z][a-z0-9]{1,4}(?![\p{L}\p{N}_-])/gu

export function readProse(
  source: string,
  code: ReadonlySet<string> = new Set()
): Prose {
  const text = withoutComments(source)
  const main = text.split('')
  const notes: string[] = Array.from({ length: text.length }, (_, i) =>
    text[i] === '\n' ? '\n' : BREAK
  )
  const links: Link[] = []
  const fill = (from: number, to: number, char: string) => {
    for (let i = from; i < to; i++) main[i] = char
  }

  // code that a text shows is no preamble
  const visible = maskVerbatim(text)
  const begin = /\\begin\s*\{document\}/.exec(visible)
  let start = 0
  if (begin) start = begin.index + begin[0].length
  else if (
    /\\(?:documentclass|usepackage|ProvidesPackage|ProvidesClass)/.test(
      visible.split(/\\(?:chapter|section)(?![a-zA-Z])/)[0]
    )
  ) {
    start = text.length
  }
  const last = visible.indexOf('\\end{document}', start)
  const end = last === -1 ? text.length : last
  fill(0, start, BREAK)
  fill(end, text.length, BREAK)

  const closeCache = makeCloseCache()
  let noCloseParen = false
  let noCloseBracket = false
  let noSemicolon = false
  const missingMarks = new Set<string>()
  const ranges: [number, number][] = []
  const tokens = /\\(?:([a-zA-Z@]+)|([^a-zA-Z@]))|\$\$?|[{}~&]/g
  const scan = (start: number, end: number) => {
    tokens.lastIndex = start
    for (
      let token = tokens.exec(text);
      token && token.index < end;
      token = tokens.exec(text)
    ) {
      const at = token.index
      const next = tokens.lastIndex
      const [whole, name, symbol] = token
      const hide = (to: number, char: string) => {
        fill(at, to, char)
        tokens.lastIndex = to
      }

      if (whole[0] === '$') {
        let close = next
        for (;;) {
          close = text.indexOf(whole, close)
          if (close === -1 || text[close - 1] !== '\\') break
          close++
        }
        // a dollar sign that nothing closes ends with its paragraph
        const blank = text
          .slice(next, close === -1 ? end : close)
          .search(/\n\s*\n/)
        if (close === -1 || blank !== -1) {
          hide(blank === -1 ? end : next + blank, BREAK)
        } else {
          hide(close + whole.length, whole === '$$' ? BREAK : THING)
        }
        continue
      }
      if (whole === '&') {
        main[at] = BREAK
        continue
      }
      if (whole.length === 1) {
        main[at] = ' '
        continue
      }
      if (symbol !== undefined) {
        if (symbol === '(' || symbol === '[') {
          const isParen = symbol === '('
          let close = -1
          if (isParen ? !noCloseParen : !noCloseBracket) {
            close = text.indexOf(isParen ? '\\)' : '\\]', next)
            if (close === -1) {
              if (isParen) noCloseParen = true
              else noCloseBracket = true
            }
          }
          hide(close === -1 ? next : close + 2, isParen ? THING : BREAK)
        } else if (symbol === '\\') {
          hide(pastArguments(text, next, 0, closeCache), ' ')
        } else if (/[%&#_$]/.test(symbol)) {
          main[at] = ' '
        } else if (/[`'^"~=.]/.test(symbol)) {
          // an accent: the word goes on
          hide(next, MARK)
        } else {
          fill(at, next, ' ')
        }
        continue
      }

      if (name === 'begin') {
        const env = /^\s*\{([^{}]*)\}/.exec(text.slice(next, next + 80))
        if (!env) continue
        const inner = next + env[0].length
        if (HIDDEN.test(env[1].trim()) || code.has(env[1].trim())) {
          const tag = `\\end{${env[1]}}`
          const close = text.indexOf(tag, inner)
          hide(close === -1 ? end : close + tag.length, BREAK)
        } else {
          let past = pastArguments(
            text,
            inner,
            /^(?:minipage|multicols|spacing|wrapfigure|subfigure|column|adjustwidth|tcolorbox)$/.test(
              env[1]
            )
              ? 2
              : 0,
            closeCache
          )
          // widths and the like, such as {r}{5cm}
          while (text[past] === '{') {
            const close = groupEnd(text, past, '{', '}', closeCache)
            if (close === -1 || /\s/.test(text.slice(past, close))) break
            past = pastArguments(text, close, 0, closeCache)
          }
          hide(past, BREAK)
        }
      } else if (name === 'end') {
        hide(pastArguments(text, next, 1, closeCache), BREAK)
      } else if (
        name === 'verb' ||
        name === 'lstinline' ||
        name === 'mintinline'
      ) {
        let from = text[next] === '*' ? next + 1 : next
        if (name !== 'verb')
          from = pastArguments(
            text,
            from,
            name === 'mintinline' ? 1 : 0,
            closeCache
          )
        const mark = text[from]
        let close = 0
        if (mark === '{') {
          close = groupEnd(text, from, '{', '}', closeCache)
        } else if (mark && !missingMarks.has(mark)) {
          close = text.indexOf(mark, from + 1) + 1
          if (close === 0) missingMarks.add(mark)
        }
        hide(close > from ? close : next, THING)
      } else if (name === 'iffalse') {
        const close = text.indexOf('\\fi', next)
        hide(close === -1 ? end : close + 3, BREAK)
      } else if (name === 'def' || name === 'gdef' || name === 'let') {
        const line = text.indexOf('\n', next)
        hide(line === -1 ? end : line, BREAK)
      } else if (name === 'foreach') {
        const list = /^[^{}]*?\sin\s*(?=\{)/.exec(text.slice(next, next + 200))
        const open = next + (list?.[0].length ?? 0)
        const close = list ? groupEnd(text, open, '{', '}', closeCache) : -1
        hide(close === -1 ? next : close, BREAK)
      } else if (name === 'tikz') {
        const open = skipSpace(text, pastArguments(text, next, 0, closeCache))
        let close = 0
        if (text[open] === '{') {
          close = groupEnd(text, open, '{', '}', closeCache)
        } else if (!noSemicolon) {
          close = text.indexOf(';', open) + 1
          if (close === 0) noSemicolon = true
        }
        hide(close > open ? close : next, THING)
      } else if (name === 'tt' || name === 'ttfamily') {
        // to the end of the group or the paragraph
        let close = next
        let depth = 0
        for (; close < end; close++) {
          const char = text[close]
          if (char === '\\') close++
          else if (char === '{') depth++
          else if (char === '}' && --depth < 0) break
          else if (/^\n[ \t]*\n/.test(text.slice(close, close + 40))) break
        }
        hide(Math.min(close, end), THING)
      } else if (CITES.test(name) || REFS.test(name)) {
        links.push({ from: at, command: name })
        const count = /range$/.test(name) ? 2 : /cites$/.test(name) ? 9 : 1
        hide(pastArguments(text, next, count, closeCache), MARK)
      } else if (
        name === 'footnote' ||
        name === 'footnotetext' ||
        name === 'thanks'
      ) {
        const open = pastArguments(text, next, 0, closeCache)
        const close =
          text[open] === '{' ? groupEnd(text, open, '{', '}', closeCache) : -1
        fill(at, close === -1 ? next : open + 1, MARK)
        if (close !== -1) {
          ranges.push([open + 1, close - 1])
          tokens.lastIndex = open + 1
        }
      } else if (name in THINGS) {
        hide(pastArguments(text, next, THINGS[name], closeCache), THING)
      } else if (name in SILENT) {
        hide(pastArguments(text, next, SILENT[name], closeCache), MARK)
      } else if (HEADINGS.test(name)) {
        hide(
          pastArguments(text, next, name === 'captionof' ? 1 : 0, closeCache),
          BREAK
        )
        // what follows the heading is a text of its own
        const open = skipSpace(text, tokens.lastIndex)
        if (text[open] === '{' && name !== 'item') {
          const close = groupEnd(text, open, '{', '}', closeCache)
          if (close !== -1) ranges.push([-1, close - 1])
        }
      } else if (/^(?:l?dots|textellipsis)$/.test(name)) {
        hide(next, MARK)
      } else if (name === 'href' || name === 'textcolor') {
        hide(pastArguments(text, next, 1, closeCache), ' ')
      } else {
        hide(pastArguments(text, next, 0, closeCache), ' ')
        if (LOOKS.test(name)) continue
        // what other commands get may be a name or a length, unless it is long
        for (let open = tokens.lastIndex; text[open] === '{'; ) {
          const close = groupEnd(text, open, '{', '}', closeCache)
          if (close === -1) break
          const group = text.slice(open, close)
          const words = group.match(/\p{L}{2,}/gu)
          // but not a list of settings
          if (words && words.length > 3 && !/^\{\s*[\w\s/.-]+=/.test(group))
            break
          hide(close, MARK)
          // from where it is on, not from the command again
          fill(at, open, ' ')
          open = close
        }
      }
    }
  }
  // the title stands in the preamble, and nobody reads it twice
  for (const title of visible
    .slice(0, start)
    .matchAll(/\\title\s*(?:\[[^\]]*\]\s*)?\{/g)) {
    const from = title.index + title[0].length
    const to = groupEnd(text, from - 1, '{', '}', closeCache) - 1
    if (to < from || to > start || /#\d/.test(text.slice(from, to))) continue
    for (let i = from; i < to; i++) main[i] = text[i]
    scan(from, to)
  }
  scan(start, end)

  // footnotes interrupt a sentence, so they are read after the text
  for (const [from, to] of ranges) {
    if (from === -1) {
      main[to] = BREAK
      continue
    }
    for (let i = from; i < to; i++) {
      notes[i] = main[i]
      main[i] = MARK
    }
    main[to] = MARK
  }
  const streams = [
    main,
    ...(ranges.some(([from]) => from !== -1) ? [notes] : []),
  ]
  return {
    streams: streams.map(stream =>
      // the line of a comment goes on in the next one
      stream
        .join('')
        .replace(/\uE005[^\n]*\n?/g, line => ' '.repeat(line.length))
        .replace(NAMES, name => THING.repeat(name.length))
    ),
    links,
  }
}

export type Piece = { from: number; text: string }

/** Paragraphs, headings, items and captions, each with its place */
export function pieces(stream: string): Piece[] {
  const result: Piece[] = []
  const gap = /\uE003+|\n[ \t]*\n\s*/g
  let from = 0
  const add = (to: number) => {
    const text = stream.slice(from, to)
    if (/\p{L}/u.test(text)) result.push({ from, text })
  }
  for (let match = gap.exec(stream); match; match = gap.exec(stream)) {
    add(match.index)
    from = gap.lastIndex
  }
  add(stream.length)
  return result
}

const COMMON = new Set(
  'the of and to in is are was were be been a an for that this with on as by it we from at or which not can has have its our their than these will but if when between such'.split(
    ' '
  )
)

/** Whether a piece of text is in English; short ones get the benefit of the doubt */
export function isEnglish(text: string) {
  const letters = text.match(/\p{L}/gu)?.length ?? 0
  const latin = text.match(/[a-zA-Z]/g)?.length ?? 0
  if (latin < letters * 0.8) return false
  const words = text.toLowerCase().match(/[a-zà-ÿ]+/g) ?? []
  if (words.length < 14) return true
  return words.filter(word => COMMON.has(word)).length >= words.length * 0.12
}
