// Goes through the text of a document and collects hints about the writing.
// It would rather miss something than be wrong.
import { endOfSentence } from '../../../slides-maker/frontend/js/sentences'
import { resolvePath } from '../../../project-map/frontend/js/read-document'
import {
  codeEnvironments,
  isEnglish,
  MARK,
  Piece,
  pieces,
  Prose,
  readProse,
  THING,
} from './prose'
import {
  COMPOUNDS,
  FILLERS,
  IZE,
  MAY_REPEAT,
  PREFIX,
  SPELLINGS,
  UNITS,
} from './word-lists'

export const KINDS = [
  'doubled',
  'long',
  'filler',
  'spelling',
  'hyphen',
  'figure',
  'quotes',
  'spacing',
  'dots',
] as const
export type Kind = (typeof KINDS)[number]

export type Edit = { from: number; to: number; insert: string }

export type Hint = {
  id: string
  kind: Kind
  path: string
  line: number
  /** The part of the file that the hint is about */
  from: number
  to: number
  text: string
  /** What makes it right, or none when only the writer can know */
  edits: Edit[]
  /** Words in a long sentence */
  words?: number
}

export type TextFile = {
  path: string
  text: string
  /** Settings and commands, with no words of the text */
  isSetup?: boolean
}

export const MOST_WORDS = 40

type File = TextFile & { prose: Prose; parts: Piece[]; starts: number[] }
type Found = Omit<Hint, 'id' | 'path' | 'line' | 'text'>

const TEX = /\.(?:tex|ltx)$/i
const folderOf = (path: string) =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

/** The files of the document in their order, or every one without a main file */
export function documentFiles(
  files: Map<string, string>,
  root: string | null
): TextFile[] {
  const all = [...files.keys()].filter(path => TEX.test(path)).sort()
  if (!root || !files.has(root)) {
    return all.map(path => ({ path, text: files.get(path)! }))
  }
  const found = new Map<string, TextFile>()
  const visit = (path: string, isSetup = false) => {
    if (found.has(path)) return
    const text = files.get(path)!
    found.set(path, { path, text, ...(isSetup ? { isSetup } : {}) })
    const code = text.replace(/(^|[^\\])%[^\n]*/gm, '$1')
    const begin = code.search(/\\begin\s*\{document\}/)
    for (const match of code.matchAll(
      /\\(?:input|include|subfile|subfileinclude|(?:sub)?import\*?\s*\{([^{}]*)\})\s*\{([^{}]*)\}/g
    )) {
      const next = resolvePath(
        files,
        [
          folderOf(root),
          folderOf(path),
          ...(match[1] ? [`${folderOf(path)}/${match[1]}`, match[1]] : []),
          '',
        ],
        match[2].trim(),
        ['.tex']
      )
      if (next && TEX.test(next)) visit(next, isSetup || match.index < begin)
    }
  }
  visit(root)
  for (const path of files.keys()) {
    if (/\.(?:sty|cls)$/i.test(path)) visit(path, true)
  }
  return [...found.values()]
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
/** A word in the shape of another one: Colour, COLOUR or colour */
function likeCase(word: string, model: string) {
  if (model.length > 1 && model === model.toUpperCase()) {
    return word.toUpperCase()
  }
  return /^\p{Lu}/u.test(model) ? capital(word) : word
}

/** Whether a new sentence or piece begins at `at` */
const beginsSentence = (text: string, at: number) =>
  /(?:^|[.!?:\uE003]['")\]]*)\s*$/.test(text.slice(Math.max(0, at - 30), at)) ||
  text.slice(0, at).trim() === ''

const inBrackets = (text: string, at: number) => {
  const before = text.slice(Math.max(0, at - 160), at)
  return before.lastIndexOf('(') > before.lastIndexOf(')')
}

function doubled({ from, text }: Piece, source: string): Found[] {
  const found: Found[] = []
  if (text.length < 3) return found
  for (const match of text.matchAll(
    /(?<![\p{L}\p{N}\-'’.\\/\uE001])(\p{L}+)(\s+)(\1)(?![\p{L}\p{N}\-'’/\uE001])/giu
  )) {
    const [whole, first, gap, second] = match
    const word = first.toLowerCase()
    if (MAY_REPEAT.has(word) || (word.length === 1 && word !== 'a')) continue
    // "AC ac" and "in In" are two words
    if (second !== first && (second !== word || first !== capital(word))) {
      continue
    }
    // names such as "Baden Baden", and "A a" in a list of letters
    if (/^\p{Lu}/u.test(second) && (word.length > 3 || word.length === 1)) {
      continue
    }
    const at = from + match.index
    const between = source.slice(
      at + first.length,
      at + first.length + gap.length
    )
    if (!/^[\s~]+$/.test(between)) continue
    found.push({
      kind: 'doubled',
      from: at,
      to: at + whole.length,
      edits: [{ from: at + first.length, to: at + whole.length, insert: '' }],
    })
  }
  return found
}

function long({ from, text }: Piece): Found[] {
  const found: Found[] = []
  if (text.length < MOST_WORDS * 2) return found
  let start = 0
  const check = (end: number, closed: boolean) => {
    const sentence = text.slice(start, end)
    const words = sentence.match(
      /[\p{L}\p{N}](?:[\p{L}\p{N}'’.,\-–]*[\p{L}\p{N}])?|\uE000+/gu
    )
    if (closed && words && words.length > MOST_WORDS) {
      const first = start + sentence.search(/\S/)
      found.push({
        kind: 'long',
        from: from + first,
        to: from + end,
        edits: [],
        words: words.length,
      })
    }
    start = end
  }
  for (let i = 0; i < text.length; i++) {
    if (!/[.!?]/.test(text[i])) continue
    const end = endOfSentence(text, i)
    if (end !== -1) check(end, true)
  }
  return found
}

const BEFORE_THE =
  /^\s+(?:the|these|those|our|its|their|them|all|this|his|her|my|your)\b/i
/** What "most" and "many" cannot stand before, or after */
const NOT_A_GROUP =
  /^\s+(?:wh\w+|us|it|you|each|what|votes?|one|\p{L}+['’]s?)(?![\p{L}\p{N}])|^\s+[^\s\p{L}]/iu
const BEFORE_A_GROUP = /(?<!\p{L})(?:such|too|so|by|simple|absolute)\s+$/iu
const FILLER_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{N}\\-'’])(${[...FILLERS]
    .sort((a, b) => b.words.length - a.words.length)
    .map(({ words }) => words.replaceAll(' ', '\\s+'))
    .join('|')})(?![\\p{L}\\p{N}\\-'’])`,
  'giu'
)
const FILLER_OF = new Map(FILLERS.map(filler => [filler.words, filler]))

function filler({ from, text }: Piece, source: string): Found[] {
  const found: Found[] = []
  if (text.length < 10) return found
  for (const match of text.matchAll(FILLER_PATTERN)) {
    const at = from + match.index
    // the change before takes the first letter of this one
    if (at < (found.at(-1)?.to ?? 0)) continue
    let end = at + match[0].length
    const written = source.slice(at, end)
    const entry = FILLER_OF.get(match[0].toLowerCase().replace(/\s+/g, ' '))
    // a command or a comment in the middle
    if (
      !entry ||
      written.replace(/[\s~]+/g, ' ') !== match[0].replace(/\s+/g, ' ')
    ) {
      continue
    }
    const rest = text.slice(match.index + match[0].length)
    if (
      entry.beforeThe &&
      (NOT_A_GROUP.test(rest) ||
        BEFORE_A_GROUP.test(
          text.slice(Math.max(0, match.index - 20), match.index)
        ))
    ) {
      continue
    }
    let insert = likeCase(
      entry.beforeThe && BEFORE_THE.test(rest) ? entry.beforeThe : entry.short,
      // "In order to" gives "To"
      /^\p{Lu}/u.test(written) ? 'Xx' : 'xx'
    )
    if (!entry.short) {
      // not pH or mRNA, which begin no sentence as PH
      const next = /^\s+(\p{L})(?!\p{Ll}*\p{Lu})/u.exec(rest)
      if (!next) continue
      const letter = source[end + next[0].length - 1]
      if (letter !== next[1]) continue
      end += next[0].length
      insert = /^\p{Lu}/u.test(written) ? letter.toUpperCase() : letter
    }
    found.push({
      kind: 'filler',
      from: at,
      to: end,
      edits: [{ from: at, to: end, insert }],
    })
  }
  return found
}

function quotes({ from, text }: Piece): Found[] {
  if (!text.includes('"')) return []
  const marks = Array.from(text.matchAll(/"/g), match => match.index)
  // an odd number, or inches: nobody can tell which ones belong together
  if (marks.length % 2 === 1 || marks.length > 40) return []
  if (
    marks.some(
      at => /\d/.test(text[at - 1] ?? '') && !/\p{L}/u.test(text.slice(0, at))
    )
  ) {
    return []
  }
  const found: Found[] = []
  for (let i = 0; i < marks.length; i += 2) {
    const [open, close] = [marks[i], marks[i + 1]]
    const inner = text.slice(open + 1, close)
    if (
      !/^(?:|.*[\s([\-–—/\uE001])$/su.test(
        text.slice(Math.max(0, open - 1), open)
      ) ||
      !/^\S/.test(inner) ||
      !/\S$/.test(inner) ||
      /^[\p{L}\p{N}]/u.test(text.slice(close + 1, close + 2))
    ) {
      return []
    }
    found.push({
      kind: 'quotes',
      from: from + open,
      to: from + close + 1,
      edits: [
        { from: from + open, to: from + open + 1, insert: '``' },
        { from: from + close, to: from + close + 1, insert: "''" },
      ],
    })
  }
  return found
}

function units({ from, text }: Piece, source: string): Found[] {
  if (text.length < 3 || !/\d/.test(text)) return []
  const found = Array.from(
    text.matchAll(
      new RegExp(
        `(?<![\\p{L}\\p{N}.,\\-_/:=+\\uE000\\uE001])(\\d+(?:[.,]\\d+)?)(${UNITS})(?![\\p{L}\\p{N}\\-_])`,
        'gu'
      )
    ),
    (match): Found => {
      const at = from + match.index
      const unit = at + match[1].length
      return {
        kind: 'spacing',
        from: at,
        to: at + match[0].length,
        edits: [{ from: unit, to: unit, insert: '~' }],
      }
    }
  )
  return found.filter(({ from, to }) => {
    const before = source.slice(Math.max(0, from - 40), from)
    // a length for TeX, such as \vskip 5mm or {5mm}
    return !(
      /\\(?!item)[a-zA-Z@]+\s*$/.test(before) ||
      (/[{([,]\s*$/.test(before) &&
        /[cm]m$/.test(source.slice(from, to)) &&
        /^\s*[}\]),]/.test(source.slice(to, to + 9)))
    )
  })
}

function dots({ from, text }: Piece): Found[] {
  if (!text.includes('...')) return []
  return Array.from(text.matchAll(/(?<!\.)\.\.\.(?!\.)/g), (match): Found => {
    const at = from + match.index
    const next = text[match.index + 3] ?? ''
    return {
      kind: 'dots',
      from: at,
      to: at + 3,
      edits: [
        {
          from: at,
          to: at + 3,
          // without the braces TeX eats the space after it
          insert: /[\s\p{L}]/u.test(next) ? '\\dots{}' : '\\dots',
        },
      ],
    }
  })
}

const OTHER_SUPERSCRIPT =
  /\\setcitestyle\s*\{[^{}]*super|(?:style|citestyle)\s*=\s*(?:nature|science|chem-|phys|numeric-super)|autocite\s*=\s*(?:superscript|footnote)|\\bibliographystyle\s*\{(?:naturemag|achemso|unsrtnat-super|nature)/

function hasPackage(
  source: string,
  command: string,
  options: RegExp,
  name: RegExp
) {
  const opener = new RegExp(`\\\\${command}\\s*\\[`, 'g')
  let close = -2
  let badClose = -2
  for (const match of source.matchAll(opener)) {
    const start = match.index + match[0].length
    if (close < start) {
      close = source.indexOf(']', start)
      if (close === -1) return false
      const tail = /^\s*\{([^{}]*)\}/.exec(source.slice(close + 1, close + 200))
      if (!tail || !name.test(tail[1])) badClose = close
    }
    if (close === badClose) continue
    if (close - start <= 2000 && options.test(source.slice(start, close))) {
      return true
    }
  }
  return false
}

function hasSuperscript(source: string) {
  if (OTHER_SUPERSCRIPT.test(source)) return true
  if (hasPackage(source, 'usepackage', /super/, /(?:natbib|cite|biblatex)/)) {
    return true
  }
  for (const match of source.matchAll(
    /\\documentclass(?:\s*\[[^\]]{0,200}\])?\s*\{([^{}]{0,60})/g
  )) {
    if (/^(?:achemso|nature|sn-jnl|rsc|wlscirep)/.test(match[1])) return true
  }
  return false
}

function links({ text, prose }: File, superscript: boolean): Found[] {
  return prose.links.flatMap(({ from, command }): Found[] => {
    if (text[from - 1] === undefined) return []
    const before = text.slice(Math.max(0, from - 24), from)
    const isCite = /cite/i.test(command)
    if (isCite) {
      if (
        superscript ||
        /^(?:footcite|supercite|nocite|smartcite)/.test(command)
      ) {
        return []
      }
      if (!/[\p{L}\p{N})]$/u.test(before)) return []
    } else if (
      command === 'hyperref' ||
      !/(?:^|[^\p{L}\\])(?:\p{L}{3,}|(?:[Ff]igs?|[Ee]qs?|[Ss]ecs?|[Tt]ab|[Cc]h)\.)$/u.test(
        before
      )
    ) {
      return []
    }
    // a command of the project, such as \see\cite{...}
    if (/\\[a-zA-Z]+$/.test(before)) return []
    const word = /[^\s~{}]*$/.exec(before)![0]
    const end = text.indexOf('}', from) + 1
    if (end === 0 || end - from > 200 || text.slice(from, end).includes('\n'))
      return []
    return [
      {
        kind: 'spacing',
        from: from - word.length,
        to: end,
        edits: [{ from, to: from, insert: '~' }],
      },
    ]
  })
}

type Use = { file: File; from: number; to: number; word: string }

/** The side that is used more; the one that comes first when they are equal */
const mostUsed = <T>(a: T[], b: T[], aFirst: boolean) =>
  a.length === b.length ? aFirst : a.length > b.length

type Collector = (file: File, hint: Found) => void

function spelling(files: File[], add: Collector) {
  const american = new Map(
    [...SPELLINGS].map(([british, us]): [string, string] => [us, british])
  )
  const british: Use[] = []
  const us: Use[] = []
  const ise: Use[] = []
  const ize: Use[] = []
  const order: Use[] = []
  eachPiece(files, (file, { from, text }) => {
    if (text.length < 4) return
    const quoted: [number, number][] = []
    if (text.includes('"') || text.includes('``')) {
      for (const q of text.matchAll(
        /``(?:(?!'')[^\n]){1,120}''|"[^"\n]{1,120}"/g
      )) {
        quoted.push([q.index, q.index + q[0].length])
      }
    }
    let qAt = 0
    for (const match of text.matchAll(
      /(?<![\p{L}\p{N}\-_/])[a-zA-Z][a-zA-Z-]*[a-zA-Z](?![\p{L}\p{N}_/])/gu
    )) {
      while (qAt < quoted.length && quoted[qAt][1] <= match.index) qAt++
      if (qAt < quoted.length && match.index >= quoted[qAt][0]) continue
      const word = match[0]
      const lower = word.toLowerCase()
      const ending = IZE.exec(lower)
      const list = SPELLINGS.has(lower)
        ? british
        : american.has(lower)
          ? us
          : ending
            ? ending[2] === 'is'
              ? ise
              : ize
            : null
      if (!list) continue
      // the Gray code has its name from a person
      if (
        /^(?:Gr[ae]y$|gr[ae]y\s+codes?\b)/.test(
          text.slice(match.index, match.index + (/^G/.test(word) ? 4 : 12))
        )
      )
        continue
      // "Centre for ..." and "Department of Defense" are names
      if (/^[A-Z]/.test(word) && !beginsSentence(text, match.index)) continue
      if (
        /^(?:Cent(?:er|re)|Defen[cs]e|Labou?r|Organi[sz]ation)$/.test(word) &&
        /^\s+(?:(?:for|of)\s+\p{Lu}|(?:Department|Ministry|Board|Commission|Institute|Bureau|Agency|Council)\b)/u.test(
          text.slice(match.index + word.length, match.index + word.length + 30)
        )
      ) {
        continue
      }
      const use = {
        file,
        from: from + match.index,
        to: from + match.index + word.length,
        word,
      }
      list.push(use)
      order.push(use)
    }
  })
  const suggest = (uses: Use[], other: (word: string) => string) => {
    for (const { file, from, to, word } of uses) {
      const insert = likeCase(other(word.toLowerCase()), word)
      add(file, {
        kind: 'spelling',
        from,
        to,
        edits: [{ from, to, insert }],
      })
    }
  }
  const toIze = (word: string) => word.replace(IZE, '$1iz$3')
  const toIse = (word: string) => word.replace(IZE, '$1is$3')
  const isBritish =
    british.length + us.length === 0 ||
    mostUsed(
      british,
      us,
      order.find(use => british.includes(use) || us.includes(use)) ===
        british[0]
    )
  if (british.length > 0 && us.length > 0) {
    if (isBritish) suggest(us, word => american.get(word)!)
    else suggest(british, word => SPELLINGS.get(word)!)
  }
  if (ise.length > 0 && !isBritish) {
    // American texts only have -ize; British ones may have either
    suggest(ise, toIze)
  } else if (ise.length > 0 && ize.length > 0) {
    const first = order.find(use => ise.includes(use) || ize.includes(use))
    if (mostUsed(ise, ize, first === ise[0])) suggest(ize, toIse)
    else suggest(ise, toIze)
  }
}

const SMALL_WORDS = new Set(
  'the a an of and or to in on at by for with from as is are was were be been has have had that which who this these those it its their our we they but than then if when while can may will would could should not no so also'.split(
    ' '
  )
)
/** With a hyphen they mean something else: re-form, co-op, un-ionized */
const OTHER_MEANING =
  /^(?:re-|co-?op$|un-ion|under-way|every-day|some-time|all-together|all-ready|may-be|any-way|any-one|every-one|no-one)/

const singular = (word: string) =>
  word.length > 3 ? word.replace(/(?<!s)s$/, '') : word

function hyphens(files: File[], add: Collector) {
  // "low-pass filter" and "low pass filter", by all their letters
  const withNext = new Map<string, { hyphen: Use[]; open: Use[] }>()
  const joined = new Map<string, { hyphen: Use[]; one: Use[] }>()
  const isPlain = (word: string) => word === word.toLowerCase()
  eachPiece(files, (file, { from, text }) => {
    if (!text.includes('-')) return
    for (const match of text.matchAll(
      /(?<![\p{L}\p{N}\-_.])(\p{L}{2,})-(\p{L}{3,})(?![\p{L}\p{N}\-_])(?:\s+(\p{L}{3,})(?![\p{L}\-]))?/gu
    )) {
      const [, a, b, next] = match
      const word = `${a}-${b}`
      const first = a.charAt(0).toLowerCase() + a.slice(1)
      if (!isPlain(first + b) || OTHER_MEANING.test(word.toLowerCase()))
        continue
      const at = from + match.index
      const use = { file, from: at, to: at + word.length, word }
      const together = (first + b).toLowerCase()
      if (PREFIX.test(first) || COMPOUNDS.has(together)) {
        if (!joined.has(together)) {
          joined.set(together, { hyphen: [], one: [] })
        }
        joined.get(together)!.hyphen.push(use)
      }
      if (next && !SMALL_WORDS.has(next.toLowerCase())) {
        const key = `${first} ${b} ${singular(next.toLowerCase())}`
        if (!withNext.has(key)) withNext.set(key, { hyphen: [], open: [] })
        withNext.get(key)!.hyphen.push(use)
      }
    }
  })
  if (joined.size + withNext.size === 0) return
  const seconds = new Set([...withNext.keys()].map(key => key.split(' ')[1]))
  eachPiece(files, (file, { from, text }) => {
    for (const match of text.matchAll(
      /(?<![\p{L}\p{N}\-_])\p{L}{5,}(?![\p{L}\p{N}\-_])/gu
    )) {
      const entry = joined.get(match[0].toLowerCase())
      if (!entry) continue
      const at = from + match.index
      entry.one.push({
        file,
        from: at,
        to: at + match[0].length,
        word: match[0],
      })
    }
    if (seconds.size === 0) return
    for (const match of text.matchAll(
      /(?<![\p{L}\p{N}\-_])(\p{L}{2,})(\s+)(?=(\p{L}{3,})\s+(\p{L}{3,})(?![\p{L}\-]))/gu
    )) {
      const [, a, gap, b, next] = match
      if (!seconds.has(b)) continue
      const first = a.charAt(0).toLowerCase() + a.slice(1)
      const entry = withNext.get(
        `${first} ${b} ${singular(next.toLowerCase())}`
      )
      const at = from + match.index
      const to = at + a.length + gap.length + b.length
      if (!entry || !/^[^\\{}%]*$/.test(file.text.slice(at, to))) continue
      entry.open.push({ file, from: at, to, word: `${a} ${b}` })
    }
  })
  const suggest = (uses: Use[], write: (use: Use) => string) => {
    for (const use of uses) {
      add(use.file, {
        kind: 'hyphen',
        from: use.from,
        to: use.to,
        edits: [{ from: use.from, to: use.to, insert: write(use) }],
      })
    }
  }
  const done = new Set<Use>()
  for (const { hyphen, one } of joined.values()) {
    if (one.length === 0) continue
    hyphen.forEach(use => done.add(use))
    if (hyphen.length > one.length) {
      const at = hyphen[0].word.indexOf('-')
      suggest(one, ({ word }) => `${word.slice(0, at)}-${word.slice(at)}`)
    } else {
      suggest(hyphen, ({ word }) => word.replace('-', ''))
    }
  }
  // in front of a noun the hyphen is right, so it wins
  for (const { hyphen, open } of withNext.values()) {
    if (open.length === 0 || hyphen.some(use => done.has(use))) continue
    // one hyphen among many without is the one that is wrong, or a name
    if (open.length > hyphen.length) continue
    suggest(open, ({ word }) => word.replace(' ', '-'))
  }
}

const SHORT_FORMS: [string, string][] = [
  ['Fig', 'Figure'],
  ['Eq', 'Equation'],
  ['Sec', 'Section'],
  ['Tab', 'Table'],
]

/** "Fig. 2" here and "Figure 3" there, where the sentence does not begin */
function figureWords(files: File[], add: Collector) {
  for (const [short, full] of SHORT_FORMS) {
    const shorts: Use[] = []
    const fulls: Use[] = []
    let first: Use | null = null
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])(?:(${short}s?\\.)|(${full}s?))(?=[\\s~]*(?:\\uE001|\\d))`,
      'gu'
    )
    eachPiece(files, (file, { from, text }) => {
      if (!text.includes(short) && !text.includes(full)) return
      for (const match of text.matchAll(pattern)) {
        // at the start of a sentence, and in brackets, styles ask for
        // another form than in the text
        if (
          beginsSentence(text, match.index) ||
          inBrackets(text, match.index)
        ) {
          continue
        }
        const at = from + match.index
        const use = { file, from: at, to: at + match[0].length, word: match[0] }
        first ??= use
        ;(match[1] ? shorts : fulls).push(use)
      }
    })
    if (shorts.length === 0 || fulls.length === 0) continue
    const keepFull = mostUsed(fulls, shorts, first === fulls[0])
    for (const { file, from, to, word } of keepFull ? shorts : fulls) {
      const many = /s\.?$/.test(word) ? 's' : ''
      add(file, {
        kind: 'figure',
        from,
        to,
        edits: [
          { from, to, insert: keepFull ? full + many : `${short}${many}.` },
        ],
      })
    }
  }
}

function eachPiece(files: File[], visit: (file: File, piece: Piece) => void) {
  for (const file of files) for (const piece of file.parts) visit(file, piece)
}

function lineAt(starts: number[], position: number) {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (starts[middle] <= position) low = middle
    else high = middle - 1
  }
  return low + 1
}

/** Languages where " is a shorthand, so a straight quote is right */
const SHORTHAND_LANGS =
  /german|austrian|dutch|danish|norwegian|swedish|polish|czech|portuguese|catalan/

function hasShorthands(source: string) {
  if (/\\MakeOuterQuote/.test(source)) return true
  if (hasPackage(source, 'usepackage', SHORTHAND_LANGS, /babel/)) return true
  return (
    /\\MakeAutoQuote/.test(source) &&
    hasPackage(source, 'usepackage', /[\s\S]*/, /csquotes/)
  )
}

/**
 * All hints of a document, in the order of its files. `pause` is awaited
 * between files, so that the page can answer.
 */
export async function findHints(
  texts: TextFile[],
  off: ReadonlySet<Kind> = new Set(),
  pause: () => Promise<void> | void = () => {}
): Promise<Hint[]> {
  const everything = texts.map(({ text }) => text).join('\n')
  const code = codeEnvironments(everything)
  const files: File[] = []
  for (const { path, text, isSetup } of texts) {
    if (isSetup) continue
    const prose = readProse(text, code)
    const starts = [0]
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
      starts.push(i + 1)
    }
    files.push({
      path,
      text,
      prose,
      starts,
      parts: prose.streams
        .flatMap(pieces)
        .filter(piece => isEnglish(piece.text)),
    })
    await pause()
  }

  const hints: Hint[] = []
  const add: Collector = (file, found) => {
    if (off.has(found.kind)) return
    hints.push({
      ...found,
      id: `${found.kind}:${file.path}:${found.from}`,
      path: file.path,
      line: lineAt(file.starts, found.from),
      text: file.text.slice(found.from, found.to),
    })
  }
  const superscript = hasSuperscript(everything)
  const shorthands = hasShorthands(everything)
  for (const file of files) {
    for (const piece of file.parts) {
      for (const found of [
        ...doubled(piece, file.text),
        ...long(piece),
        ...filler(piece, file.text),
        ...(shorthands ? [] : quotes(piece)),
        ...units(piece, file.text),
        ...dots(piece),
      ]) {
        add(file, found)
      }
    }
    for (const found of links(file, superscript)) add(file, found)
    await pause()
  }
  if (!off.has('spelling')) spelling(files, add)
  await pause()
  if (!off.has('hyphen')) hyphens(files, add)
  if (!off.has('figure')) figureWords(files, add)

  const order = new Map(files.map(({ path }, index) => [path, index]))
  return hints.sort(
    (a, b) =>
      KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
      order.get(a.path)! - order.get(b.path)! ||
      a.from - b.from
  )
}

export { MARK, THING }
