import {
  Group,
  readGroup,
} from '../../../revision-cards/frontend/js/notes-reader'
import type { Macro } from '../../../revision-cards/frontend/js/macros'
import { plainText } from '../../../revision-cards/frontend/js/latex-text'
import { FORMULA, FORMULA_END } from './sentences'

/** What the text says about a paper that it cites */
export type Paper = {
  authors: string
  year: string
  title: string
  /** The whole entry, when the report has no .bib file */
  entry?: string
}

export type Target = { word: string; number: string }

export type Point = {
  /** Ready for a slide */
  tex: string
  plain: string
  /** The papers that it cites */
  cites: string[]
  /** Whether it points to another place of the report */
  refers: boolean
}

export type CleanContext = {
  macros: Map<string, Macro>
  papers: Map<string, Paper>
  targets: Map<string, Target>
}

export function escapeLatex(text: string) {
  return text.replace(/[\\{}$&#^_%~]/g, char => {
    if (char === '\\') return '\\textbackslash{}'
    if (char === '^') return '\\textasciicircum{}'
    if (char === '~') return '\\textasciitilde{}'
    return `\\${char}`
  })
}

/** Text of a .bib file, with the quotes that LaTeX wants */
export const escapeEntry = (text: string) =>
  escapeLatex(text)
    .replace(/"([^"]*)"/g, "``$1''")
    .replace(/ et al\./g, ' et~al.')

/** Whether braces and dollar signs come in pairs */
export function isBalanced(tex: string) {
  let depth = 0
  let math = false
  for (let i = 0; i < tex.length; i++) {
    const char = tex[i]
    if (char === '\\') i++
    else if (char === '$') math = !math
    else if (char === '{') depth++
    else if (char === '}' && --depth < 0) return false
  }
  return depth === 0 && !math
}

/** The arguments of a command that stand at `at`: options and braces */
export function readArguments(tex: string, at: number, braces: number) {
  const options: string[] = []
  const groups: string[] = []
  let next = at
  if (tex[next] === '*') next++
  const text = (group: Group) => tex.slice(group.start, group.end)
  while (groups.length < braces) {
    const option = groups.length === 0 ? readGroup(tex, next, '[', ']') : null
    const group = option ?? readGroup(tex, next)
    if (!group) break
    if (option) options.push(text(option))
    else groups.push(text(group))
    next = group.next
  }
  return { options, groups, next }
}

/** Replaces a command and its arguments, in braces that may hold others */
export function replaceCommand(
  tex: string,
  name: RegExp,
  braces: number,
  replace: (options: string[], groups: string[], command: string) => string
) {
  const command = new RegExp(`\\\\(${name.source})(?![a-zA-Z@])`, 'g')
  let result = ''
  let done = 0
  for (let match = command.exec(tex); match; match = command.exec(tex)) {
    const { options, groups, next } = readArguments(
      tex,
      command.lastIndex,
      braces
    )
    if (groups.length < braces) continue
    result += tex.slice(done, match.index) + replace(options, groups, match[1])
    done = next
    command.lastIndex = next
  }
  return result + tex.slice(done)
}

const WITHOUT_ARGUMENT =
  /\\(?:noindent|indent|par|medskip|bigskip|smallskip|newpage|clearpage|cleardoublepage|centering|raggedright|justifying|phantomsection|footnotemark|sloppy|fussy|FloatBarrier|hfill|vfill|linebreak|nolinebreak|pagebreak|nopagebreak|allowbreak|break|onehalfspacing|doublespacing|singlespacing|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|protect|leavevmode|maketitle|tableofcontents|listoffigures|listoftables|printbibliography|frontmatter|mainmatter|backmatter|glsresetall)(?![a-zA-Z])\s*(?:\[\d\])?/g

/** Takes out what has no place on a slide: notes, labels, spacing */
export function withoutNotes(tex: string) {
  let text = tex
    .replace(WITHOUT_ARGUMENT, ' ')
    .replace(/\\\\(?:\[[^\]]*\])?/g, ' ')
  text = replaceCommand(
    text,
    /footnote|footnotetext|thanks|label|index|todo|marginpar|vspace|hspace|vskip|markright|pagestyle|thispagestyle|pagenumbering|bibliographystyle|bibliography|nocite|hypertarget|glsadd|sidenote|color/,
    1,
    () => ''
  )
  text = replaceCommand(
    text,
    /markboth|setcounter|addtocounter|setlength|addtolength|addtocontents/,
    2,
    () => ''
  )
  text = replaceCommand(text, /addcontentsline|pdfbookmark/, 2, () => '')
  text = replaceCommand(text, /texorpdfstring/, 2, (_, [first]) => first)
  return text
    .replace(/(?<!\\[a-zA-Z]+)\{\s*\}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const CITE =
  /(?:[a-zA-Z]*[cC]ite(?:t|p|alt|alp|author|year|yearpar|title|num)?|citet|citep|supercite|autocite|parencite|textcite|footcite)(?:al|s)?/

/** Prints a paper as "Rao et al., 2021", or with the year in brackets */
function paperName(paper: Paper, textual: boolean) {
  const authors = escapeEntry(paper.authors || paper.title)
  if (!paper.year) return authors
  return textual ? `${authors} (${paper.year})` : `${authors}, ${paper.year}`
}

const NOUN_BEFORE =
  /(?:^|[\s~(])(?:in|by|from|of|see|and|to|with|on|as|reference|references|ref\.|refs\.|work|paper|book|article)$/i

/**
 * Writes citations out with the names and years of the .bib file, so that the
 * slides need no bibliography run. Null when a sentence needs a paper that is
 * not known.
 */
function writeOutCitations(tex: string, papers: Map<string, Paper>) {
  const cites: string[] = []
  let failed = false
  const command = new RegExp(`\\\\(${CITE.source})(?![a-zA-Z@])\\*?`, 'g')
  let result = ''
  let done = 0
  for (let match = command.exec(tex); match; match = command.exec(tex)) {
    const { groups, next } = readArguments(tex, command.lastIndex, 1)
    if (groups.length === 0) return null
    const name = match[1].toLowerCase()
    let before = result + tex.slice(done, match.index)
    const keys = groups[0]
      .split(',')
      .map(key => key.trim())
      .filter(Boolean)
    const known = keys.filter(key => papers.has(key))
    const textual = /^(?:textcite|citet|citealt|citeauthor)/.test(name)
    const noun =
      textual ||
      before.trim() === '' ||
      NOUN_BEFORE.test(before.replace(/[\s~]+$/, ''))
    if (known.length === 0) {
      if (noun) failed = true
      before = before.replace(/[\s~]+$/, '')
    } else if (name === 'citeauthor') {
      before += escapeLatex(papers.get(known[0])!.authors)
    } else if (name === 'citeyear') {
      before += papers.get(known[0])!.year
    } else if (noun) {
      before += known
        .map(key => paperName(papers.get(key)!, true))
        .join(', ')
        .replace(/, ([^,]*)$/, known.length > 1 ? ' and $1' : ', $1')
    } else {
      const shown = known
        .slice(0, 3)
        .map(key => paperName(papers.get(key)!, false))
      const more = known.length > 3 ? ' and others' : ''
      before = `${before.replace(/[\s~]+$/, '')} (${shown.join('; ')}${more})`
    }
    cites.push(...known)
    result = before
    done = next
    command.lastIndex = next
  }
  return failed ? null : { tex: result + tex.slice(done), cites }
}

const REF =
  '\\\\(?:ref|eqref|autoref|cref|Cref|pageref|nameref|vref)\\*?\\s*\\{[^{}]*\\}'
const REF_WORD =
  '(?:Figures?|Figs?\\.|Tables?|Tabs?\\.|Sections?|Secs?\\.|Chapters?|Appendix|Equations?|Eqs?\\.|figures?|tables?|sections?|chapters?|equations?)'
/** "(see Figure 2 and Table 3)", which a slide can do without */
const ASIDE = new RegExp(
  `[\\s~]*\\((?:see |cf\\.\\\\? ?|also |e\\.g\\.,?\\\\? )*(?:${REF_WORD}?[\\s~]*(?:${REF}|[()a-z])(?:,? (?:and|or|to) |--|, )?)+\\)`,
  'g'
)

function writeOutReferences(tex: string, targets: Map<string, Target>) {
  let refers = false
  let failed = false
  const text = tex
    .replace(ASIDE, aside => (/\\[a-zA-Z]*ref/.test(aside) ? '' : aside))
    .replace(
      /\\(ref|autoref|cref|Cref)\*?\s*\{([^{}]*)\}/g,
      (_, command, label) => {
        const target = targets.get(label.trim())
        refers = true
        if (!target?.number) failed = true
        else if (command === 'ref') return target.number
        else return `${target.word}~${target.number}`
        return ''
      }
    )
  return failed ? null : { tex: text, refers }
}

const TEXT_COMMANDS = new Set(
  'textbf textit emph texttt textsc textsf textrm textup textmd textnormal underline textsubscript textsuperscript textcolor color text mbox bf it em tt sc rm sf bfseries itshape scshape ttfamily rmfamily sffamily upshape normalfont SI si num qty unit ang numrange qtyrange SIrange numlist ce ch LaTeX TeX LaTeXe XeLaTeX LuaLaTeX BibTeX ldots dots textdegree degree celsius url href enquote ensuremath textendash textemdash textquoteleft textquoteright textquotedblleft textquotedblright textasciitilde textbackslash textless textgreater textbar textmu textohm texteuro textregistered texttrademark copyright pounds dag ddag S P ss o O l L ae AE oe OE aa AA i j c v u H k r b d t quad qquad thinspace and xspace hologo texthindi textsanskrit textmarathi textenglish nicefrac sfrac slash today relax space uline sout hl ul'.split(
    ' '
  )
)

const MATH = /\$[^$]*\$|\\\([^]*?\\\)/g

/** Commands in the words of a text that a slide may not know */
export function unknownCommands(
  tex: string,
  macros: Map<string, Macro>,
  depth = 0
): string[] {
  const words = replaceCommand(
    tex.replace(MATH, ' '),
    /ensuremath/,
    1,
    () => ''
  )
  const unknown: string[] = []
  for (const [, name] of words.matchAll(/\\([a-zA-Z@]+)/g)) {
    if (TEXT_COMMANDS.has(name)) continue
    const macro = macros.get(name)
    if (
      !macro ||
      macro.type === 'environment' ||
      depth > 6 ||
      unknownCommands(macro.body, macros, depth + 1).length > 0
    ) {
      // units such as \kilo inside \SI{1}{\kilo\ohm}
      const units = words.replace(
        /\\(?:SI|si|qty|unit|SIrange|qtyrange)\s*(?:\[[^\]]*\]\s*)?(?:\{[^{}]*\}\s*){1,3}/g,
        ' '
      )
      if (new RegExp(`\\\\${name}(?![a-zA-Z@])`).test(units)) unknown.push(name)
    }
  }
  return unknown
}

/** A sentence or a list item for a slide, or null when it cannot stand there */
export function toPoint(source: string, context: CleanContext): Point | null {
  if (source.includes(FORMULA) || source.includes(FORMULA_END)) return null
  const cited = writeOutCitations(withoutNotes(source), context.papers)
  if (!cited) return null
  const referred = writeOutReferences(cited.tex, context.targets)
  if (!referred) return null
  const tex = referred.tex
    .replace(/(?:\s|~)+([,.;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  if (!tex || !isBalanced(tex)) return null
  // tables, verbatim text and anything else that is more than words
  if (
    /\\(?:begin|end|verb|lstinline|[a-zA-Z]*ref|item|input)(?![a-zA-Z])|(?<!\\)[&#]/.test(
      tex
    )
  ) {
    return null
  }
  if (unknownCommands(tex, context.macros).length > 0) return null
  // as in file_name, which TeX takes for a formula
  const words = replaceCommand(
    tex.replace(MATH, ' '),
    /ensuremath|url|href|ce|ch|SI|si|qty|unit|num|ang/,
    1,
    () => ''
  ).replace(/\\(?:SI|qty)\s*(?:\[[^\]]*\])?(?:\{[^{}]*\}){2}/g, '')
  if (/(?<!\\)[_^]/.test(words)) return null
  const plain = plainText(tex, [...context.macros.values()])
  return plain
    ? { tex, plain, cites: cited.cites, refers: referred.refers }
    : null
}

/** A heading, title or caption: as LaTeX if it can be, else as plain text */
export function toLine(source: string, context: CleanContext) {
  const point = toPoint(source, context)
  if (point) return point.tex
  return escapeLatex(
    plainText(withoutNotes(source), [...context.macros.values()])
  )
}
