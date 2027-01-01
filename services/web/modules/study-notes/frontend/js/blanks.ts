import {
  endOfEnvironment,
  findFile,
  folderOf,
  INPUT,
  maskVerbatim,
  readGroup,
  TEX_FILE,
} from '../../../revision-cards/frontend/js/notes-reader'
import {
  collectMacros,
  Macro,
} from '../../../revision-cards/frontend/js/macros'
import { declaredEnvironments } from '../../../revision-cards/frontend/js/cards'
import {
  DISPLAY_MATH,
  plainText,
} from '../../../revision-cards/frontend/js/latex-text'
import {
  documentBodyStart,
  maskComments,
} from '../../../page-setup/frontend/js/preamble'
import { documentEnd } from '../../../iitmandi-logo/frontend/js/logo-insertion'
import { isBalanced } from '../../../slides-maker/frontend/js/latex-clean'
import type { Files } from './lecture'

// Finds the words and the parts of formulas in the notes that can be left
// out, and writes a copy of the notes with lines in their place.

/** The notes as one text, every \input written out */
export type WholeNotes = {
  /** As it is in the main file, up to \begin{document} */
  preamble: string
  body: string
  /** The commands that the project defines */
  macros: Macro[]
  isSlides: boolean
}

export type BlankKind = 'term' | 'word' | 'formula'

export type Blank = {
  id: string
  kind: BlankKind
  /** The places in the body; the same word may stand in its title as well */
  ranges: { from: number; to: number }[]
  /** What belongs on the line, in LaTeX */
  answer: string
  /** Whether the answer is a part of a formula */
  isMath: boolean
  /** The LaTeX around it, to show in the dialog */
  before: string
  after: string
  /** Whether it is a good one to begin with */
  suggested: boolean
  /** The nearest heading, in LaTeX */
  heading: string
}

/** A chapter or section that can have a file of its own */
export type Part = { title: string; from: number; to: number }

const MAX_DEPTH = 10
const mask = (text: string) => maskVerbatim(maskComments(text))

/** The main file with the files it reads in their places; null without one */
export function wholeNotes(
  files: Files,
  main: string | null
): WholeNotes | null {
  const text = main === null ? undefined : files.get(main)
  if (main === null || !text) return null
  const start = documentBodyStart(text)
  const end = start === -1 ? -1 : documentEnd(text, start)
  if (start === -1 || end === -1) return null
  const root = folderOf(main)

  const writeOut = (path: string, text: string, open: string[]): string => {
    const scan = mask(text)
    let result = ''
    let done = 0
    for (const match of scan.matchAll(INPUT)) {
      const [whole, command, braced, bare, folder, imported] = match
      if (bare && command !== 'input') continue
      const next = folder === undefined ? '' : `${folder.replace(/\/$/, '')}/`
      const file = findFile(
        files,
        braced ?? bare ?? imported,
        next
          ? [folderOf(path) + next, root + next]
          : [root, '', folderOf(path)],
        ['.tex', '', '.ltx']
      )
      if (
        !file ||
        !TEX_FILE.test(file) ||
        open.includes(file) ||
        open.length > MAX_DEPTH
      ) {
        continue
      }
      const inner = files.get(file) ?? ''
      // a file that can also stand alone
      const innerStart = documentBodyStart(inner)
      const innerEnd = innerStart === -1 ? -1 : documentEnd(inner, innerStart)
      const content =
        innerEnd === -1
          ? inner
          : inner.slice(inner.indexOf('}', innerStart) + 1, innerEnd)
      result +=
        text.slice(done, match.index) +
        writeOut(file, content, [...open, file]).trim()
      done = match.index + whole.length
    }
    return result + text.slice(done)
  }

  const preamble = text.slice(0, start)
  const body = writeOut(main, text.slice(text.indexOf('}', start) + 1, end), [
    main,
  ])
  const own = [...files]
    .filter(([path]) => /\.(?:sty|cls)$/i.test(path))
    .map(([, text]) => maskComments(text))
  const inPreamble = Array.from(mask(preamble).matchAll(INPUT), match => {
    const file = findFile(
      files,
      match[2] ?? match[3] ?? '',
      [root, ''],
      ['.tex', '']
    )
    return file ? maskComments(files.get(file) ?? '') : ''
  })
  return {
    preamble,
    body,
    macros: collectMacros(
      [...own, ...inPreamble, mask(preamble), mask(body)].join('\n')
    ),
    isSlides: /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{beamer\}/.test(
      mask(preamble)
    ),
  }
}

const LEVELS = ['part', 'chapter', 'section']

/** The chapters, or the sections, that can have a file of their own */
export function partsOf({ body }: WholeNotes): Part[] {
  const scan = mask(body)
  const headings = Array.from(
    scan.matchAll(/\\(part|chapter|section)(?![a-zA-Z])\*?/g),
    match => {
      const option = readGroup(scan, match.index + match[0].length, '[', ']')
      const group = readGroup(
        scan,
        option?.next ?? match.index + match[0].length
      )
      return {
        level: LEVELS.indexOf(match[1]),
        at: match.index,
        title: group ? body.slice(group.start, group.end).trim() : '',
      }
    }
  ).filter(({ title, level }) => title && level > 0)
  const top = Math.min(...headings.map(({ level }) => level))
  const tops = headings.filter(({ level }) => level === top)
  if (tops.length < 2) return []
  return tops
    .map(({ at, title }, index) => ({
      title,
      from: at,
      to: tops[index + 1]?.at ?? endOfText(scan, at),
    }))
    .filter(({ from, to }) => environmentsMatch(scan.slice(from, to)))
}

/** Where the references or the appendix begin after a place, or the end */
function endOfText(scan: string, from = 0) {
  const match =
    /\\(?:appendix|backmatter|bibliography(?:style)?|printbibliography|printindex)(?![a-zA-Z])|\\begin\s*\{thebibliography\}/.exec(
      scan.slice(from)
    )
  return match ? from + match.index : scan.length
}

function environmentsMatch(scan: string) {
  const open: string[] = []
  for (const [, tag, name] of scan.matchAll(/\\(begin|end)\s*\{([^{}]*)\}/g)) {
    if (tag === 'begin') open.push(name)
    else if (open.pop() !== name) return false
  }
  return open.length === 0
}

const WORD_COMMANDS = [
  'emph',
  'textbf',
  'textit',
  'textsl',
  'alert',
  'structure',
  'defn',
  'dfn',
  'term',
  'newterm',
  'defterm',
  'keyword',
  'vocab',
]

/** Arguments and environments that cannot hold a line to fill in */
const NO_PLACE =
  /\\(?:part|chapter|section|subsection|subsubsection|paragraph|subparagraph|frametitle|framesubtitle|caption|captionof|title|subtitle|author|date|institute|footnote|footnotetext|label|index|includegraphics|hypersetup|newcommand|renewcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|newtheorem|def|url|href|lstinputlisting|bibitem|markboth|markright|thanks|todo)(?![a-zA-Z])\*?/g
const DRAWING =
  /^(?:tikzpicture|tikzcd|circuitikz|pspicture|picture|axis|forest|algorithm|algorithmic|ganttchart|thebibliography|filecontents)\*?$/

const THEOREMS =
  /^(?:definition|defn|defi|dfn|theorem|thm|lemma|lem|corollary|cor|proposition|prop|axiom|law|principle|property|postulate)\*?$/i

/** Words that are set in bold but are no answer to anything */
const NOT_A_TERM =
  /^(?:not|and|or|if|only|only if|then|iff|if and only if|any|every|all|some|one|unique|exactly|same|note|remark|proof|solution|definition|theorem|lemma|example|warning|important|both|always|never|must|is|the|a|an|for all|there exists|\W*|[a-zA-Z0-9])$/i

type Range = { from: number; to: number }

/** Sorted ranges, with a quick answer to whether a position is in one */
function zones(ranges: Range[]) {
  const sorted = [...ranges].sort((a, b) => a.from - b.from)
  const joined: Range[] = []
  for (const range of sorted) {
    const last = joined.at(-1)
    if (last && range.from <= last.to) last.to = Math.max(last.to, range.to)
    else joined.push({ ...range })
  }
  return (position: number) => {
    let low = 0
    let high = joined.length - 1
    while (low <= high) {
      const middle = (low + high) >> 1
      if (joined[middle].to <= position) low = middle + 1
      else if (joined[middle].from > position) high = middle - 1
      else return true
    }
    return false
  }
}

type MathPart = Range & { display: boolean }

/** The formulas of a text, without their marks */
function mathParts(scan: string): MathPart[] {
  const parts: MathPart[] = []
  const tokens = /\\begin\s*\{([^{}]*)\}|\\([[(])|\\(?:[a-zA-Z@]+|[^])|\$\$?/g
  for (let token = tokens.exec(scan); token; token = tokens.exec(scan)) {
    const from = tokens.lastIndex
    if (token[1] !== undefined) {
      const name = token[1].trim()
      if (DRAWING.test(name)) {
        const end = endOfEnvironment(scan, token[1], from)
        if (end !== -1) tokens.lastIndex = end
      }
      if (!DISPLAY_MATH.test(name)) continue
      const end = endOfEnvironment(scan, token[1], from)
      if (end === -1) continue
      const columns = /^(?:x?alignat)\*?$/.test(name)
        ? readGroup(scan, from)
        : null
      parts.push({
        from: columns?.next ?? from,
        to: end,
        display: name !== 'math',
      })
      tokens.lastIndex = end
    } else if (token[2] || token[0] === '$$') {
      const close = token[2] === '[' ? '\\]' : token[2] ? '\\)' : '$$'
      const end = scan.indexOf(close, from)
      if (end === -1) continue
      parts.push({ from, to: end, display: close !== '\\)' })
      tokens.lastIndex = end + close.length
    } else if (token[0] === '$') {
      for (let i = from; i < scan.length; i++) {
        if (scan[i] === '\\') i++
        // a dollar sign that nothing closes
        else if (
          scan[i] === '\n' &&
          /^\n[ \t]*\n/.test(scan.slice(i, i + 50))
        ) {
          break
        } else if (scan[i] === '$') {
          parts.push({ from, to: i, display: false })
          tokens.lastIndex = i + 1
          break
        }
      }
    }
  }
  return parts
}

const RELATION =
  /^(?:=|<|>|\\(?:le|leq|leqslant|ge|geq|geqslant|approx|equiv|sim|simeq|cong|propto|coloneqq|to|mapsto|Rightarrow|implies|iff|Leftrightarrow|subset|subseteq|in)(?![a-zA-Z]))/
/** Environments whose rows are rows of the formula around them */
const ROWS = /^(?:split|aligned|gathered|alignedat|multlined)$/
const MATH_TOKEN =
  /\\(begin|end)\s*\{([^{}]*)\}|\\(?:left|right)(?![a-zA-Z])|\\(?:[a-zA-Z]+|[^])|[^]/y

/** The right sides of the rows of a formula */
function rightSides(scan: string, { from, to }: Range): Range[] {
  const found: Range[] = []
  let depth = 0
  let start = -1
  const finish = (end: number) => {
    if (start !== -1) {
      const side = trimmed(scan, start, end)
      if (side) found.push(side)
    }
    start = -1
  }
  const tokens = new RegExp(MATH_TOKEN)
  for (let at = from; at < to; ) {
    tokens.lastIndex = at
    const token = tokens.exec(scan)
    if (!token) break
    const [whole, tag, name] = token
    const next = at + whole.length
    if (tag && ROWS.test(name.replace(/\*$/, ''))) {
      // only when it is the whole row, and not in the middle of a right side
      if (tag === 'begin' && depth === 0 && start === -1) {
        const end = endOfEnvironment(scan, name, next)
        if (end === -1 || end > to) return []
        const option = readGroup(scan, next, '[', ']')
        const columns =
          name === 'alignedat' ? readGroup(scan, option?.next ?? next) : null
        found.push(
          ...rightSides(scan, {
            from: columns?.next ?? option?.next ?? next,
            to: end,
          })
        )
        at = end + `\\end{${name}}`.length
        continue
      }
    }
    if (tag === 'begin' || whole === '{' || whole === '\\left') depth++
    else if (tag === 'end' || whole === '}' || whole === '\\right') depth--
    else if (depth === 0 && (whole === '\\\\' || whole === '&')) {
      // &= and =&
      if (whole !== '&' || (start !== -1 && scan.slice(start, at).trim())) {
        finish(at)
      } else if (start !== -1) start = next
    } else if (depth === 0 && start === -1) {
      const relation = RELATION.exec(scan.slice(at, at + 20))
      if (relation) {
        start = at + relation[0].length
        at = start
        continue
      }
    }
    if (depth < 0) return found
    at = next
  }
  finish(to)
  return found
}

const TAIL =
  /(?:\s|[.,;]|\\[,;:! ]|\\(?:q?quad|nonumber|notag|qedhere|hfill)(?![a-zA-Z])|\\(?:label|tag)\*?\s*\{[^{}]*\})+$/

/** Without what belongs to the sentence and the numbers; null for nothing */
function trimmed(scan: string, from: number, to: number): Range | null {
  const text = scan.slice(from, to)
  const lead = /^(?:\s|\\[,;:!]|\{\})*/.exec(text)![0].length
  const rest = text.slice(lead)
  const tail = TAIL.exec(rest)?.[0] ?? ''
  const side = rest.slice(0, rest.length - tail.length)
  // \right. and the like keep their dot
  const dot = /\\(?:right|left|[bB]igg?[lr]?)$/.test(side) ? 1 : 0
  const end = from + lead + side.length + dot
  const words = scan.slice(from + lead, end)
  return words &&
    !/\\(?:label|tag|intertext|shortintertext|footnote|cite|text\s*\{[^{}]{30})/.test(
      words
    ) &&
    !/\n[ \t]*\n/.test(words) &&
    isBalanced(words)
    ? { from: from + lead, to: end }
    : null
}

const MAX_WORDS = 80
const AROUND = 70

/** Everything in the notes that a line can stand for, in its order */
export function findBlanks(notes: WholeNotes): Blank[] {
  const { body, macros } = notes
  const scan = mask(body)
  const maths = mathParts(scan)
  const inMath = zones(maths)

  const closed: Range[] = []
  for (const match of scan.matchAll(NO_PLACE)) {
    let next = match.index + match[0].length
    for (let n = 0; n < 4; n++) {
      const group =
        readGroup(scan, next, '[', ']') ??
        (/^\s*\{/.test(scan.slice(next, next + 20))
          ? readGroup(scan, next)
          : null)
      if (!group) break
      next = group.next
    }
    closed.push({ from: match.index, to: next })
  }
  const begins = /\\begin\s*\{([^{}]*)\}/g
  for (const match of scan.matchAll(begins)) {
    if (!DRAWING.test(match[1])) continue
    const from = match.index + match[0].length
    const end = endOfEnvironment(scan, match[1], from)
    closed.push({ from: match.index, to: end === -1 ? from : end })
  }
  const isClosed = zones(closed)

  const headings = Array.from(
    scan.matchAll(
      /\\(?:chapter|section|subsection|frametitle)(?![a-zA-Z])\*?|\\begin\s*\{frame\}(?:\s*\[[^\]]*\])?(?=\s*\{)/g
    ),
    match => {
      const group = readGroup(scan, match.index + match[0].length)
      return {
        at: match.index,
        title: group ? body.slice(group.start, group.end).trim() : '',
      }
    }
  ).filter(({ title }) => title)
  let heading = 0
  const headingAt = (position: number) => {
    while (headings[heading + 1]?.at <= position) heading++
    return headings[heading]?.at <= position ? headings[heading].title : ''
  }

  type Found = Omit<Blank, 'id' | 'heading' | 'before' | 'after'> & {
    /** The formula that it is a part of */
    part?: MathPart
  }
  const found: Found[] = []
  // the names of definitions, by their words, with the end of the definition
  const titles = new Map<string, { blank: Found; end: number }[]>()
  const add = (
    kind: BlankKind,
    range: Range,
    answer: string,
    part?: MathPart
  ) => {
    const isMath = part !== undefined
    const plain = isMath ? answer : plainText(answer, macros)
    const suggested =
      kind === 'term' ||
      (kind === 'word' && !NOT_A_TERM.test(plain) && !/[.:?!]$/.test(plain))
    const blank = { kind, ranges: [range], answer, isMath, suggested, part }
    found.push(blank)
    return blank
  }
  const isGood = (answer: string) => {
    const plain = plainText(answer, macros)
    return (
      plain.length > 1 &&
      plain.length <= MAX_WORDS &&
      isBalanced(answer) &&
      !/\\(?:\\|item|begin|end|label|[a-zA-Z]*cite|footnote|par|newline|\[|index)(?![a-zA-Z])|\$\$|\n[ \t]*\n/.test(
        mask(answer)
      )
    )
  }

  // the names of definitions and theorems, and of items in a list of terms
  const kinds = declaredEnvironments(mask(notes.preamble), macros)
  for (const match of scan.matchAll(begins)) {
    const name = match[1].trim()
    const from = match.index + match[0].length
    if (name === 'description') {
      const end = endOfEnvironment(scan, match[1], from)
      if (end === -1) continue
      for (const item of scan.slice(from, end).matchAll(/\\item\s*(?=\[)/g)) {
        const term = readGroup(
          scan,
          from + item.index + item[0].length,
          '[',
          ']'
        )
        if (term && !isClosed(term.start)) {
          const answer = body.slice(term.start, term.end)
          if (isGood(answer)) {
            add('term', { from: term.start, to: term.end }, answer)
          }
        }
      }
      continue
    }
    const kind = kinds.get(name)
    if (!kind && !THEOREMS.test(name)) continue
    const title =
      kind?.style === 'tcb'
        ? readGroup(scan, readGroup(scan, from, '[', ']')?.next ?? from)
        : readGroup(scan, from, '[', ']')
    if (!title) continue
    const answer = body.slice(title.start, title.end)
    if (/=|\\[a-zA-Z]*(?:cite|ref)/.test(answer) || !isGood(answer)) continue
    const blank = add('term', { from: title.start, to: title.end }, answer)
    // the same word in the text of the definition would tell the answer
    const end = endOfEnvironment(scan, match[1], title.next)
    const key = plainText(answer, macros).toLowerCase()
    titles.set(key, [...(titles.get(key) ?? []), { blank, end }])
  }

  const own = macros
    .filter(
      macro =>
        macro.args === 1 &&
        /^[a-zA-Z]+$/.test(macro.name) &&
        /\\(?:emph|textbf|textit)\s*\{[^{}]*#1/.test(macro.body)
    )
    .map(macro => macro.name)
  const marks = new RegExp(
    `\\\\(?:${[...WORD_COMMANDS, ...own].join('|')})(?![a-zA-Z])\\*?(?:<[^<>]{0,20}>)?(?=\\s*\\{)|\\{\\s*\\\\(?:em|it|bf|sl|itshape|bfseries|slshape)(?![a-zA-Z])`,
    'g'
  )
  let done = 0
  for (const mark of scan.matchAll(marks)) {
    const at = mark.index
    if (at < done || inMath(at) || isClosed(at)) continue
    const isSwitch = mark[0][0] === '{'
    const group = readGroup(scan, isSwitch ? at : at + mark[0].length)
    if (!group) continue
    const answer = body
      .slice(isSwitch ? at + mark[0].length : group.start, group.end)
      .trim()
    if (!isGood(answer)) continue
    done = group.next
    const range = { from: at, to: group.next }
    const key = plainText(answer, macros).toLowerCase()
    const title = titles
      .get(key)
      ?.find(({ blank, end }) => blank.ranges[0].from < at && at < end)
    if (title) title.blank.ranges.push(range)
    else add('word', range, answer)
  }

  for (const part of maths) {
    if (isClosed(part.from)) continue
    for (const side of rightSides(scan, part)) {
      const answer = body.slice(side.from, side.to)
      // = 0 says too little to ask for it in the middle of a sentence
      if (!part.display && answer.length < 3) continue
      add('formula', side, answer, part)
    }
  }

  // a word inside another one that can be left out
  const sorted = found
    .sort((a, b) => a.ranges[0].from - b.ranges[0].from)
    .filter(
      (blank, index, all) =>
        index === 0 || blank.ranges[0].from >= all[index - 1].ranges[0].to
    )
  const seen = new Map<string, number>()
  return sorted.map(({ kind, ranges, answer, isMath, suggested, part }) => {
    const [{ from, to }] = ranges
    const key = `${kind}|${answer.replace(/\s+/g, '')}`
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    return {
      id: `${key}|${count}`,
      kind,
      ranges,
      answer,
      isMath,
      suggested,
      heading: headingAt(from),
      ...(part
        ? { before: formulaBefore(body, scan, part, from), after: '' }
        : wordsAround(body, scan, { from, to })),
    }
  })
}

/** The row of a formula up to its right side */
const formulaBefore = (
  body: string,
  scan: string,
  part: MathPart,
  from: number
) =>
  body
    .slice(Math.max(part.from, rowStart(scan, from)), from)
    .replace(/&|\\(?:label|tag)\*?\s*\{[^{}]*\}|%[^\n]*/g, '')
    .replace(/\\begin\s*\{(?:split|aligned|gathered)\}/g, '')
    .trim()

function rowStart(scan: string, from: number) {
  const near = Math.max(0, from - 400)
  const text = scan.slice(near, from)
  const row = text.lastIndexOf('\\\\')
  const split = /[^]*\\begin\s*\{(?:split|aligned|gathered)\}/.exec(text)
  return near + Math.max(row === -1 ? 0 : row + 2, split ? split[0].length : 0)
}

/** A few words on both sides, without half a word, command or formula */
function wordsAround(body: string, scan: string, { from, to }: Range) {
  const paragraph =
    /\n[ \t]*\n|\\begin\s*\{tabular[xy*]?\}(?:\{[^{}]*\})+|\\(?:begin|end)\s*\{[^{}]*\}(?:\s*\[[^\]]*\])?|(?<!\\)&|\\item(?![a-zA-Z])|\\\\|\\(?:chapter|section|subsection)\*?\s*\{[^{}]*\}|\\label\s*\{[^{}]*\}|\\\]|\\\[|\$\$/
  const left = body.slice(Math.max(0, from - 400), from)
  const right = body.slice(to, to + 400)
  const clean = (text: string) =>
    text.replace(/(?<!\\)%[^\n]*\n?/g, ' ').replace(/\s+/g, ' ')
  let before = clean(left.split(paragraph).at(-1) ?? '')
  let after = clean(right.split(paragraph)[0])
  const startsInside = scan[from - 1] === '['
  if (startsInside) return { before: '', after: '' }
  while (before.length > AROUND || (before && !isBalanced(before))) {
    const space = before.indexOf(' ', 1)
    if (space === -1)
      return { before: '', after: isBalanced(after) ? after : '' }
    before = before.slice(space + 1)
  }
  while (after.length > AROUND || (after && !isBalanced(after))) {
    const space = after.lastIndexOf(' ', after.length - 2)
    if (space <= 0) {
      after = ''
      break
    }
    after = after.slice(0, space)
  }
  return { before, after }
}

export type BlanksWords = {
  answers: string
  /** The comments of the file */
  made: string
  show: string
}

/** A name for a command that the notes do not use */
function freeCommand(wanted: string[], text: string) {
  return (
    wanted.find(
      name => !new RegExp(`\\\\(?:if)?${name}(?![a-zA-Z])`).test(text)
    ) ?? `${wanted[0]}x`
  )
}

/** The copy of the notes, or of one part, with lines for the chosen ones */
export function blanksFile(
  notes: WholeNotes,
  chosen: Blank[],
  part: Part | null,
  words: BlanksWords
) {
  const { preamble, body, isSlides } = notes
  const everything = preamble + body
  const blank = freeCommand(['blank', 'notesblank', 'wordleftout'], everything)
  const shows = freeCommand(['showanswers', 'notesanswers'], everything)
  const from = part?.from ?? 0
  const to = part?.to ?? body.length
  const inPart = chosen
    .filter(({ ranges: [range] }) => range.from >= from && range.to <= to)
    .sort((a, b) => a.ranges[0].from - b.ranges[0].from)

  const places = inPart
    .flatMap(({ ranges }, index) =>
      ranges.map(range => ({ ...range, number: index + 1 }))
    )
    .sort((a, b) => a.from - b.from)
  let text = ''
  let done = from
  for (const { from, to, number } of places) {
    if (from < done) continue
    text += `${body.slice(done, from)}\\${blank}{${number}}{${body.slice(from, to)}}`
    done = to
  }
  text += body.slice(done, to)

  // the answers go before the references
  const rest = part ? text.length : endOfText(mask(text))
  const answers = inPart.map(({ answer, isMath }) =>
    isMath
      ? `  \\item $${answer.replace(/\s*\n\s*/g, ' ')}$`
      : // a [ would be read as the sign of the item
        `  \\item ${answer[0] === '[' ? '{}' : ''}${answer.replace(/\s*\n\s*/g, ' ')}`
  )
  const list = ['\\begin{enumerate}', ...answers, '\\end{enumerate}']
  const answerPart =
    inPart.length === 0
      ? []
      : isSlides
        ? [
            `\\begin{frame}[allowframebreaks]{${words.answers}}`,
            '\\small',
            ...list,
            '\\end{frame}',
          ]
        : [
            '\\clearpage',
            `\\section*{${words.answers}}`,
            ...(inPart.length > 8
              ? ['\\begin{multicols}{2}', ...list, '\\end{multicols}']
              : list),
          ]

  const scan = mask(preamble)
  const needsColumns =
    inPart.length > 8 && !isSlides && !/\{[^{}]*multicol[^{}]*\}/.test(scan)
  // commands that the text before this part defines
  const before = part
    ? collectMacros(mask(body).slice(0, part.from)).map(({ raw }) => raw)
    : []
  return [
    `% ${words.made}`,
    preamble.trimEnd(),
    ...(needsColumns ? ['\\usepackage{multicol}'] : []),
    ...before,
    '',
    `\\newif\\if${shows}`,
    `% ${words.show} \\${shows}true`,
    `\\${shows}false`,
    // the answer stays in braces while TeX chooses, or the & of a matrix in it
    // would end the cell of the align around it
    '\\makeatletter',
    `\\DeclareRobustCommand{\\${blank}}[2]{\\if${shows}\\expandafter\\@firstoftwo`,
    '  \\else\\expandafter\\@secondoftwo\\fi{#2}{%',
    '  {\\ifmmode\\sbox0{$\\displaystyle #2$}\\else\\sbox0{#2}\\fi',
    '   \\dimen0=1.3\\wd0 \\advance\\dimen0 by 1.5em',
    '   \\ifdim\\dimen0>.7\\linewidth \\dimen0=.7\\linewidth\\fi',
    '   \\rule{0pt}{\\dimexpr\\ht0+1ex\\relax}%',
    '   \\rule[-.3ex]{\\dimen0}{.4pt}}%',
    '  \\ensuremath{{}^{\\scriptscriptstyle #1}}}}',
    '\\makeatother',
    '',
    '\\begin{document}',
    '\\emergencystretch=3em % long lines to fill in do not stick out',
    text.slice(0, rest).trim(),
    '',
    ...answerPart,
    ...(text.slice(rest).trim() ? ['', text.slice(rest).trim()] : []),
    '',
    '\\end{document}',
    '',
  ].join('\n')
}
