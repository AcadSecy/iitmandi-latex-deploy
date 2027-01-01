import { diffArrays } from 'diff'
import {
  documentBodyStart,
  ensurePackage,
  hasPackage,
  maskComments,
} from '../../../page-setup/frontend/js/preamble'
import { compare, Pause } from './compare'
import { lineUnits, Unit } from './units'

/** A piece of a paragraph that is marked as a whole or not at all */
type Atom = {
  text: string
  /** The space before it */
  gap: string
  /** text: may be struck out; whole: may have a colour; fixed: stays as it is */
  kind: 'text' | 'whole' | 'fixed'
}
export type Paragraph = { from: number; to: number; text: string }

/** Places where a paragraph is nothing but text */
const TEXT_PLACES = new Set(
  'document abstract itemize enumerate quote quotation flushleft theorem lemma corollary proposition definition remark example proof frame block acknowledgements'.split(
    ' '
  )
)
/** Commands inside of a sentence, with the number of their arguments */
const INSIDE: Record<string, number> = {}
for (const [count, names] of [
  [
    0,
    'LaTeX TeX LaTeXe ldots dots textellipsis textendash textemdash textbackslash textasciitilde textdegree copyright quad qquad ss o O ae AE oe OE aa AA l L i S P pounds textquotesingle textless textgreater',
  ],
  [
    1,
    'textbf textit emph texttt textsc textsf textrm textmd textup textsl underline textsuperscript textsubscript cite citep citet citeauthor citeyear parencite textcite autocite footcite supercite ref eqref pageref autoref nameref cref Cref url nolinkurl footnote num si unit gls Gls glspl ac acs acl mbox enquote texthindi',
  ],
  [2, 'href SI qty textcolor'],
] as [number, string][]) {
  for (const name of names.split(' ')) INSIDE[name] = count
}
const HIDDEN = new Set(['label', 'index', 'noindent', 'par', 'item'])

const WORD =
  /^(?:\\[%&_#${}]|\\['"`^~=.](?:\{[a-zA-Z]\}|[a-zA-Z])|\\[cvuHdbrk]\{[a-zA-Z]\}|[\p{L}\p{M}\p{N}\u200c\u200d]|(?<=[\p{L}\p{N}])['’-](?=[\p{L}\p{N}]))+/u

/** Where the group that opens at `at` closes, or -1 */
function groupEnd(text: string, at: number, open: string, close: string) {
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === open) depth++
    else if (text[i] === close && --depth === 0) return i + 1
  }
  return -1
}

/** The pieces of a paragraph, or null when something else than text is in it */
export function atomsOf(text: string): Atom[] | null {
  const atoms: Atom[] = []
  let gap = ''
  const add = (length: number, kind: Atom['kind']) => {
    atoms.push({ text: text.slice(at, at + length), gap, kind })
    gap = ''
    at += length
  }
  let at = 0
  while (at < text.length) {
    const rest = text.slice(at)
    const char = text[at]
    const space = /^[\s~]+/.exec(rest)
    if (space) {
      gap += space[0]
      at += space[0].length
      continue
    }
    const word = WORD.exec(rest)
    if (word) {
      add(word[0].length, 'text')
      continue
    }
    const math = /^\$[^$]+\$(?!\$)|^\\\([^]*?\\\)/.exec(rest)
    if (math) {
      add(math[0].length, 'whole')
      continue
    }
    if (char === '\\') {
      const broken = /^\\\\\*?(?:\s*\[[^\]]*\])?/.exec(rest)
      if (broken) {
        add(broken[0].length, 'fixed')
        continue
      }
      const thin = /^\\[ ,;:!/-]/.exec(rest)
      if (thin) {
        add(2, 'fixed')
        continue
      }
      const name = /^\\([a-zA-Z]+)\*?/.exec(rest)
      if (!name) return null
      const isHidden = HIDDEN.has(name[1])
      const count = isHidden
        ? /^(?:label|index)$/.test(name[1])
          ? 1
          : 0
        : Object.hasOwn(INSIDE, name[1])
          ? INSIDE[name[1]]
          : -1
      if (count === -1) return null
      let end = at + name[0].length
      if (name[1] === 'item' && /^\s*[<[]/.test(text.slice(end))) {
        if (!/^\s*\[/.test(text.slice(end))) return null
        end = groupEnd(text, text.indexOf('[', end), '[', ']')
        if (end === -1) return null
      }
      if (count > 0) {
        while (text[end] === '[') {
          end = groupEnd(text, end, '[', ']')
          if (end === -1) return null
        }
        for (let i = 0; i < count; i++) {
          if (text[end] !== '{') return null
          end = groupEnd(text, end, '{', '}')
          if (end === -1) return null
        }
        if (/\\verb(?![a-zA-Z])|\n\s*\n/.test(text.slice(at, end))) return null
      } else if (text.startsWith('{}', end)) end += 2
      // the space after a command without an argument belongs to it
      else if (!isHidden) end += /^\s*/.exec(text.slice(end))![0].length
      add(end - at, isHidden ? 'fixed' : 'whole')
      continue
    }
    if (char === '{') {
      const end = groupEnd(text, at, '{', '}')
      if (end === -1 || /[\\$]/.test(text.slice(at, end))) return null
      add(end - at, 'whole')
      continue
    }
    if (/[$}&#^_%]/.test(char)) return null
    const run = /^(?:-+|`+|'+|\.+|[^])/u.exec(rest)![0]
    add(run.length, 'text')
  }
  return atoms
}

const OPENS = /\\(begin|end)\s*\{([^{}]*)\}/g
const LITERAL_PLACE =
  /^(?:verbatim|Verbatim|BVerbatim|LVerbatim|lstlisting|minted|comment|filecontents|tcblisting|alltt)\*?$/
const STARTS_TEXT = new RegExp(
  `^\\s*(?:[^\\\\\\s%&]|\\\\(?:[%&_#$'"\`^~=.(]|(?:${[
    ...Object.keys(INSIDE),
    'item',
    'noindent',
  ].join('|')})(?![a-zA-Z])))`,
  'u'
)

/** The paragraphs of a file that are plain text, and nothing that is unsure */
export function plainParagraphs(text: string): Paragraph[] {
  const start = documentBodyStart(text)
  if (start === -1) return []
  const code = maskComments(text)
  const result: Paragraph[] = []
  const places = ['document']
  let literal: string | null = null
  let depth = 0
  let isFormula = false
  let open: { from: number; to: number } | null = null
  const flush = () => {
    if (open) {
      const { from, to } = open
      const part = text.slice(from, to)
      const atoms = atomsOf(part)
      if (atoms?.some(({ kind }) => kind === 'text')) {
        result.push({ from, to, text: part })
      }
    }
    open = null
  }
  let at = text.indexOf('}', start) + 1
  while (at < text.length) {
    const newline = text.indexOf('\n', at)
    const end = newline === -1 ? text.length : newline
    const line = code.slice(at, end)
    const startedLiteral = literal !== null
    const isPlain =
      !startedLiteral &&
      depth === 0 &&
      !isFormula &&
      TEXT_PLACES.has(places[places.length - 1].replace(/\*$/, '')) &&
      // a comment in it
      text.slice(at, end) === line &&
      STARTS_TEXT.test(line) &&
      !/\\(?:begin|end)\s*\{|\\\[|\\\]|\$\$/.test(line)
    if (!isPlain || /^\s*\\item(?![a-zA-Z])/.test(line)) flush()
    for (const [, command, name] of line.matchAll(OPENS)) {
      if (literal !== null) {
        if (command === 'end' && name === literal) {
          literal = null
          if (places.length > 1) places.pop()
        }
        continue
      }
      if (command === 'begin') {
        places.push(name)
        if (LITERAL_PLACE.test(name)) literal = name
      } else if (places.length > 1) places.pop()
      else return result
    }
    if (!startedLiteral && literal === null) {
      for (const [token] of line.matchAll(/\\[^]|\$\$|[{}]/g)) {
        if (token === '{') depth++
        else if (token === '}') depth--
        else if (token === '\\[') isFormula = true
        else if (token === '\\]') isFormula = false
        else if (token === '$$') isFormula = !isFormula
      }
    }
    if (isPlain) {
      // a group may go on in the next lines
      if (open) (open as { to: number }).to = end
      else open = { from: at + /^\s*/.exec(line)![0].length, to: end }
      if (depth !== 0) {
        open = null
      }
    }
    if (
      literal === null &&
      !startedLiteral &&
      /\\end\s*\{document\}/.test(line)
    )
      break
    at = end + 1
  }
  flush()
  return result
}

const ADDED = '\\addedtext'
const REMOVED = '\\removedtext'

const join = (atoms: Atom[]) =>
  atoms.map(({ text, gap }, i) => (i === 0 ? text : gap + text)).join('')

/** Colours the new words. What stays fixed, such as \item, is left alone. */
function addedLatex(atoms: Atom[]) {
  let result = ''
  let run: Atom[] = []
  const flush = () => {
    if (run.length > 0) result += `${run[0].gap}${ADDED}{${join(run)}}`
    run = []
  }
  for (const atom of atoms) {
    if (atom.kind === 'fixed') {
      flush()
      result += atom.gap + atom.text
    } else run.push(atom)
  }
  flush()
  return result
}

/** The old words, without formulas and commands, which may no longer exist */
function removedLatex(atoms: Atom[], count: () => void) {
  const words: Atom[] = []
  for (const atom of atoms) {
    const gap = atom.gap.replace(/\s+/g, ' ')
    if (atom.kind === 'text') words.push({ ...atom, gap })
    else if (atom.kind === 'whole') {
      if (words.at(-1)?.text !== '[...]') {
        words.push({ text: '[...]', gap, kind: 'text' })
      }
      count()
    }
  }
  return words.length > 0 ? `${REMOVED}{${join(words)}}` : ''
}

export type Marked = {
  latex: string
  /** Paragraphs with marks */
  shown: number
  /** Changes outside of plain paragraphs, which have no marks */
  others: number
  /** Formulas and commands of the old text, of which only [...] is shown */
  hidden: number
}
export type MarkedProblem = 'no-document' | 'marked'

/** The new file with its changes marked for the PDF */
export async function markChanges(
  before: string,
  after: string,
  pause: Pause = async () => {}
): Promise<Marked | MarkedProblem> {
  const a = before.replace(/\r\n?/g, '\n')
  const b = after.replace(/\r\n?/g, '\n')
  if (documentBodyStart(a) === -1 || documentBodyStart(b) === -1) {
    return 'no-document'
  }
  if (b.includes(ADDED) || b.includes(REMOVED)) return 'marked'
  const oldOnes = plainParagraphs(a)
  const newOnes = plainParagraphs(b)
  const units = (paragraphs: Paragraph[]): Unit[] =>
    paragraphs.map(({ text }, line) => ({
      text,
      key: text.replace(/\s+/g, ' ').trim(),
      line,
    }))
  const { parts } = await compare(units(oldOnes), units(newOnes), pause)
  const changes: { from: number; to: number; insert: string }[] = []
  let hidden = 0
  let shown = 0
  const count = () => {
    hidden++
  }
  let last: Paragraph | null = null
  const rows = parts.flatMap(({ isSame, rows }) =>
    rows.map(row => ({ ...row, isSame }))
  )
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (i % 20 === 0) await pause()
    const old = row.a === null ? null : oldOnes[row.a]
    const now = row.b === null ? null : newOnes[row.b]
    if (!row.isSame && now) {
      const insert = old
        ? changedLatex(atomsOf(old.text)!, atomsOf(now.text)!, count)
        : addedLatex(atomsOf(now.text)!)
      changes.push({ from: now.from, to: now.to, insert })
      shown++
    } else if (!row.isSame && old) {
      const struck = removedLatex(
        atomsOf(old.text)!.filter(({ kind }) => kind !== 'fixed'),
        count
      )
      const next = rows.slice(i + 1).find(({ b }) => b !== null)
      if (struck && last) {
        changes.push({ from: last.to, to: last.to, insert: `\n\n${struck}` })
        shown++
      } else if (struck && next) {
        const { from } = newOnes[next.b!]
        // in front of an \item there is no place for words
        if (!/^\\item/.test(newOnes[next.b!].text)) {
          changes.push({ from, to: from, insert: `${struck}\n\n` })
          shown++
        }
      }
    }
    if (now) last = now
  }
  const rest = (text: string, paragraphs: Paragraph[]) => {
    let result = ''
    let from = 0
    for (const paragraph of paragraphs) {
      result += `${text.slice(from, paragraph.from)}\n`
      from = paragraph.to
    }
    return lineUnits(
      (result + text.slice(from)).replace(/\n\s*\n/g, '\n'),
      true
    ).filter(({ key }) => key)
  }
  const other = await compare(rest(a, oldOnes), rest(b, newOnes), pause)

  let latex = b
  // changes at one place keep their order
  changes
    .map((change, index) => ({ ...change, index }))
    .sort((x, y) => y.from - x.from || y.to - x.to || y.index - x.index)
    .forEach(({ from, to, insert }) => {
      latex = latex.slice(0, from) + insert + latex.slice(to)
    })
  return {
    latex: withCommands(latex),
    shown,
    others: other.added + other.removed + other.changed,
    hidden,
  }
}

function changedLatex(old: Atom[], now: Atom[], count: () => void) {
  const changes = diffArrays(
    old.map(({ text }) => text),
    now.map(({ text }) => text),
    { maxEditLength: 1500 } as object
  ) as { count?: number; added?: boolean; removed?: boolean }[] | undefined
  if (!changes) {
    return `${removedLatex(old, count)} ${addedLatex(now)}`.trim()
  }
  let result = ''
  let x = 0
  let y = 0
  for (const { count: length = 0, added, removed } of changes) {
    if (removed) {
      const atoms = old.slice(x, (x += length))
      const struck = removedLatex(
        atoms.filter(({ kind }) => kind !== 'fixed'),
        count
      )
      if (struck) {
        const gap =
          result || x > length ? atoms[0].gap.replace(/\s+/g, ' ') : ''
        result += gap + struck
        // the next word must not stick to it
        const next = now[y]
        if (next && !next.gap && /^[\p{L}\p{N}\\$]/u.test(next.text)) {
          result += ' '
        }
      }
    } else {
      const atoms = now.slice(y, (y += length))
      if (added) result += addedLatex(atoms)
      else {
        x += length
        for (const { gap, text } of atoms) result += gap + text
      }
    }
  }
  return result
}

const COMMANDS = [
  '% Changes: new words are blue, old words are red and struck out.',
  `\\newcommand{${ADDED}}[1]{{\\color[RGB]{0, 84, 200}#1}}`,
  `\\newcommand{${REMOVED}}[1]{{\\color[RGB]{190, 30, 30}\\sout{#1}}}`,
]

function withCommands(latex: string) {
  let text = ensurePackage(latex, 'xcolor', [])
  const at = documentBodyStart(text)
  const lines = [
    // ulem would underline what \emph prints
    ...(hasPackage(text, ['ulem']) ? [] : ['\\usepackage[normalem]{ulem}']),
    ...COMMANDS,
  ]
  const lineStart = text.lastIndexOf('\n', at - 1) + 1
  const isAlone = text.slice(lineStart, at).trim() === ''
  const place = isAlone ? lineStart : at
  text = `${text.slice(0, place)}${isAlone ? '' : '\n'}${lines.join('\n')}\n${text.slice(place)}`
  return text
}
