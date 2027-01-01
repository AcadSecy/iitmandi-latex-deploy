import {
  endOfEnvironment,
  NotesDocument,
  readGroup,
  readNotes,
} from './notes-reader'
import { documentMacros, Macro, writeOutShortcuts } from './macros'
import { labelWords, listItems, plainText } from './latex-text'

// Finds what is worth learning in the notes: definitions, theorems and the
// like, the terms of description lists, titled blocks of slides and numbered
// equations. Each becomes a card with a question side and an answer side.

/** The kinds that the dialog has a name for in the reader's language */
export const KNOWN_KINDS = [
  'definition',
  'theorem',
  'lemma',
  'corollary',
  'proposition',
  'example',
  'remark',
  'block',
  'term',
  'equation',
] as const

export type KnownKind = (typeof KNOWN_KINDS)[number]

export type Heading = { title: string; level: number; at: number }

export type CardSection = {
  /** The same as long as the heading stays, to remember a choice */
  key: string
  /** The heading in LaTeX; empty for text before the first heading */
  title: string
  path: string
}

export type Card = {
  /** Made from the text, so that an edited card starts anew */
  id: string
  /** A KnownKind, or the name that the notes give, such as Axiom */
  kind: string
  /** LaTeX: what is asked for. Empty when the notes give no name */
  title: string
  /** LaTeX for the question side: how an unnamed statement begins, or a task */
  prompt: string
  /** Whether the prompt is only the beginning */
  promptIsCut: boolean
  statement: string
  extra: { type: 'proof' | 'solution'; text: string } | null
  section: CardSection
  /** The nearest heading, in LaTeX */
  heading: string
  path: string
  line: number
  /** The index of its document in the notes */
  document: number
}

export type Notes = {
  documents: NotesDocument[]
  /** The macros of each document */
  macros: Macro[][]
  cards: Card[]
  /** The titles of labelled statements, in LaTeX, to show in references */
  labels: Map<string, string>
}

type EnvironmentKind = {
  kind: string
  /** Whether it asks for something that an answer follows */
  task?: boolean
  /** How the title is given: [Title], or as the arguments of a tcbtheorem */
  style?: 'tcb'
  /** Arguments in braces; the first one is the title */
  args?: number
}

const WORDS: Record<KnownKind, string[]> = {
  definition: ['definition', 'defn', 'defi', 'dfn', 'def', 'defin', 'defs'],
  theorem: ['theorem', 'thm', 'theo', 'thrm'],
  lemma: ['lemma', 'lem', 'lma'],
  corollary: ['corollary', 'cor', 'coro', 'corol'],
  proposition: ['proposition', 'prop', 'propn'],
  example: ['example', 'examples', 'ex', 'exa', 'exam', 'exmp', 'expl', 'eg'],
  remark: ['remark', 'remarks', 'rem', 'rmk', 'rk', 'note', 'notes'],
  block: ['block', 'alertblock', 'exampleblock'],
  term: [],
  equation: [],
}

const KIND_OF_WORD = new Map<string, string>(
  Object.entries(WORDS).flatMap(([kind, words]) =>
    words.map((word): [string, string] => [word, kind])
  )
)

/** Statements that the dialog names as the notes do */
const OTHER_KINDS: Record<string, string> = {
  axiom: 'Axiom',
  ax: 'Axiom',
  postulate: 'Postulate',
  law: 'Law',
  principle: 'Principle',
  claim: 'Claim',
  clm: 'Claim',
  conjecture: 'Conjecture',
  conj: 'Conjecture',
  hypothesis: 'Hypothesis',
  property: 'Property',
  fact: 'Fact',
  observation: 'Observation',
  obs: 'Observation',
  notation: 'Notation',
  convention: 'Convention',
  result: 'Result',
  criterion: 'Criterion',
  assumption: 'Assumption',
  theoremdefinition: 'Theorem and definition',
}

const TASKS: Record<string, string> = {
  exercise: 'Exercise',
  exer: 'Exercise',
  exo: 'Exercise',
  problem: 'Problem',
  prob: 'Problem',
  question: 'Question',
  ques: 'Question',
  quest: 'Question',
}

const PROOF = /^(?:proof|pf|prf|sketch|proofsketch)\*?$/i
const SOLUTION = /^(?:solution|soln?|answer|ans)\*?$/i

const HEADING_LEVELS: Record<string, number> = {
  part: 0,
  chapter: 1,
  lecture: 1,
  section: 2,
  subsection: 3,
  subsubsection: 4,
  frametitle: 5,
}

/** How far a proof may be from its statement, for a line of text between */
const MAX_GAP = 400

/** The kind for the name of an environment or its printed name */
function kindOf(name: string): EnvironmentKind | null {
  const word = name.toLowerCase().replace(/[^a-z]/g, '')
  for (const candidate of [
    word,
    // names such as defbox, mydefinition and theoremenv
    word.replace(/^(?:my|the)/, '').replace(/(?:box|env|environment|tcb)$/, ''),
  ]) {
    const known = KIND_OF_WORD.get(candidate)
    if (known) return { kind: known }
    if (Object.hasOwn(OTHER_KINDS, candidate)) {
      return { kind: OTHER_KINDS[candidate] }
    }
    if (Object.hasOwn(TASKS, candidate)) {
      return { kind: TASKS[candidate], task: true }
    }
  }
  return null
}

const capitalized = (name: string) =>
  name.charAt(0).toUpperCase() + name.slice(1)

/** The environments that the project declares with \newtheorem and the like */
export function declaredEnvironments(code: string, macros: Macro[] = []) {
  const found = new Map<string, EnvironmentKind>()
  const declare = (name: string, title: string, more?: EnvironmentKind) => {
    const clean = name.trim()
    const printed = plainText(title, macros) || capitalized(clean)
    if (!clean || PROOF.test(clean) || SOLUTION.test(clean)) return
    const kind = kindOf(printed) ?? kindOf(clean)
    found.set(clean, {
      ...(kind ?? { kind: printed }),
      ...more,
      // the name in the notes, where it is not one of the known kinds
      kind:
        kind && (KNOWN_KINDS as readonly string[]).includes(kind.kind)
          ? kind.kind
          : printed,
    })
  }
  const text = (group: { start: number; end: number }) =>
    code.slice(group.start, group.end)

  const commands =
    /\\(newtheorem|spnewtheorem|newmdtheoremenv|newshadetheorem|newframedtheorem|declaretheorem|newtcbtheorem|NewTcbTheorem|DeclareTcbTheorem|newtcolorbox|newenvironment|NewDocumentEnvironment)(?![a-zA-Z])\*?/g
  for (const match of code.matchAll(commands)) {
    const command = match[1]
    const from = match.index + match[0].length
    const before = readGroup(code, from, '[', ']')
    const name = readGroup(code, before?.next ?? from)
    if (!name) continue
    const option = readGroup(code, name.next, '[', ']')

    if (command === 'declaretheorem') {
      const options = [before, option].map(group => (group ? text(group) : ''))
      const title =
        /(?:^|,)\s*(?:name|title)\s*=\s*(?:\{([^{}]*)\}|([^,]*))/.exec(
          options.join(',')
        )
      for (const one of text(name).split(',')) {
        declare(one, title ? (title[1] ?? title[2]) : '')
      }
    } else if (/tcbtheorem$/i.test(command)) {
      const title = readGroup(code, name.next)
      if (title) {
        for (const one of [text(name), `${text(name)}*`]) {
          declare(one, text(title), { kind: '', style: 'tcb' })
        }
      }
    } else if (
      /^(?:newtcolorbox|newenvironment|NewDocumentEnvironment)$/.test(command)
    ) {
      const own = kindOf(text(name))
      const args = option ? parseInt(text(option), 10) || 0 : 0
      const optional = option && readGroup(code, option.next, '[', ']')
      if (own) {
        found.set(text(name).trim(), {
          ...own,
          args: Math.max(0, args - (optional ? 1 : 0)),
        })
      }
    } else {
      const title = readGroup(code, option?.next ?? name.next)
      if (title) declare(text(name), text(title))
    }
  }
  return found
}

/** The title in an optional argument, which may be a list of options */
function titleOf(option: string) {
  const named =
    /(?:^|,)\s*(?:name|title)\s*=\s*(?:\{((?:[^{}]|\{[^{}]*\})*)\}|([^,]*))/.exec(
      option
    )
  if (named) return (named[1] ?? named[2]).trim()
  if (
    /^\s*(?:label|restate|style|numbered|colback|colframe|breakable|enhanced|unnumbered)\b/.test(
      option
    )
  ) {
    return ''
  }
  // \begin{theorem}[\cite{knuth}] names a source, not the theorem
  const title = option
    .replace(/\\[a-zA-Z]*cite[a-zA-Z]*\s*(?:\[[^\]]*\]\s*)*\{[^{}]*\}/g, '')
    .replace(/^[\s,;]+|[\s,;]+$/g, '')
  const braced = readGroup(title, 0)
  return braced?.next === title.length
    ? title.slice(braced.start, braced.end).trim()
    : title
}

const NOT_A_TERM =
  /^(?:not|and|or|if|only|only if|then|iff|if and only if|any|every|all|some|one|unique|uniquely|exactly|same|note|remark|proof|solution|definition|theorem|lemma|example|warning|important|both|always|never|must|is|the|a|an|for all|there exists|\W*|[a-zA-Z0-9])$/i

/** The term that a definition explains: the first one that it sets apart */
export function definedTerm(statement: string, macros: Macro[] = []) {
  const own = macros
    .filter(
      macro =>
        macro.args > 0 &&
        /^[a-zA-Z]+$/.test(macro.name) &&
        /\\(?:emph|textbf|textit)\s*\{[^{}]*#1/.test(macro.body)
    )
    .map(macro => macro.name)
  const names = [
    'emph',
    'textbf',
    'textit',
    'textsl',
    'defn',
    'dfn',
    'term',
    'definiendum',
    'newterm',
    'defterm',
    'keyword',
    'vocab',
    ...own,
  ]
  const marks = new RegExp(
    `\\\\(?:${names.join('|')})(?![a-zA-Z])\\*?|\\{\\s*\\\\(?:em|it|bf|sl|itshape|bfseries|slshape)(?![a-zA-Z])`,
    'g'
  )
  for (const mark of statement.matchAll(marks)) {
    const group =
      mark[0][0] === '{'
        ? readGroup(statement, mark.index)
        : readGroup(statement, mark.index + mark[0].length)
    if (!group) continue
    const from = mark[0][0] === '{' ? mark.index + mark[0].length : group.start
    const term = statement
      .slice(from, group.end)
      .trim()
      .replace(/[\s.,:;]+$/, '')
    const plain = plainText(term, macros)
    if (plain.length > 80 || NOT_A_TERM.test(plain)) continue
    return term
  }
  return ''
}

const PROMPT_WORDS = 7

/**
 * The first words of a statement, formulas counted as one word. Empty when
 * that would be all of it, or when it begins with a list or a display.
 */
export function openingWords(statement: string) {
  const text = statement.replace(
    /^(?:\s|\\label\s*\{[^{}]*\}|\\noindent\b)+/,
    ''
  )
  const tokens =
    /\$(?:[^$\\]|\\[^])+\$|\\\((?:[^\\]|\\[^)])*\\\)|\\[a-zA-Z]+\*?|\\[^]|\{|\s+|[^\s$\\{]+|[^]/g
  let words = 0
  let inWord = false
  for (let token = tokens.exec(text); token; token = tokens.exec(text)) {
    const [part] = token
    const stop =
      /^\\(?:begin|item|\[|par|\\)/.test(part) ||
      (part === '$' && text[tokens.lastIndex] === '$') ||
      (/^\s/.test(part) && part.split('\n').length > 2)
    if (part === '{') {
      const group = readGroup(text, token.index)
      if (!group) return ''
      tokens.lastIndex = group.next
    }
    if (/^\s/.test(part)) {
      inWord = false
      if (words >= PROMPT_WORDS || stop) {
        return finish(text.slice(0, token.index), text.slice(token.index))
      }
    } else if (stop) {
      return finish(text.slice(0, token.index), text.slice(token.index))
    } else if (!inWord) {
      inWord = true
      words++
    }
  }
  return ''
}

function finish(opening: string, rest: string) {
  const words = plainText(opening).split(/\s+/).filter(Boolean)
  // the answer must hold clearly more than the question
  return words.length >= 2 && plainText(rest).length > opening.length / 2
    ? opening.trim().replace(/[\s,;:]+$/, '')
    : ''
}

/** The sentence that leads to a displayed equation */
function leadIn(text: string) {
  const paragraph =
    text
      .slice(-600)
      .split(
        /\n\s*\n|\\(?:begin|end)\s*\{[^{}]*\}|\\(?:chapter|(?:sub){0,2}section|paragraph)\*?\s*\{(?:[^{}]|\{[^{}]*\})*\}|\\\]|\$\$|\\par\b/
      )
      .at(-1) ?? ''
  const clean = paragraph.replace(/\\label\s*\{[^{}]*\}/g, '').trim()
  const sentence = clean.split(/(?<=[a-z)}$][.?!])\s+(?=[A-Z\\$])/).at(-1) ?? ''
  const dollars = sentence.match(/(?<!\\)\$/g)?.length ?? 0
  const plain = plainText(sentence)
  return dollars % 2 === 0 &&
    readGroup(`{${sentence}}`, 0)?.next === sentence.length + 2 &&
    plain.length >= 12 &&
    plain.length <= 220
    ? sentence.replace(/[\s,;:]+$/, '')
    : ''
}

function hash(text: string) {
  let value = 0xcbf29ce484222325n
  for (let i = 0; i < text.length; i++) {
    value ^= BigInt(text.charCodeAt(i))
    value = (value * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return value.toString(36)
}

/** The headings of a document's text, with where they are */
export function readHeadings({ source, bodyStart, bodyEnd }: NotesDocument) {
  const { scan, code } = source
  const headings: Heading[] = []
  const commands =
    /\\(part|chapter|lecture|section|subsection|subsubsection|frametitle)(?![a-zA-Z])\*?|\\begin\s*\{frame\}/g
  commands.lastIndex = bodyStart
  for (
    let match = commands.exec(scan);
    match && match.index < bodyEnd;
    match = commands.exec(scan)
  ) {
    let next = commands.lastIndex
    for (const [open, close] of ['<>', '[]', '[]']) {
      next = readGroup(scan, next, open, close)?.next ?? next
    }
    // \begin{frame}{Title}, on the same line
    if (!match[1] && !/^[ \t]*\{/.test(scan.slice(next, next + 50))) continue
    const group = readGroup(scan, next)
    if (!group) continue
    headings.push({
      title: cleanHeading(code.slice(group.start, group.end)),
      level: match[1] ? HEADING_LEVELS[match[1]] : 5,
      at: match.index,
    })
  }
  return headings
}

function cleanHeading(title: string) {
  return title
    .replace(
      /\\(?:label|footnote|index|thanks)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g,
      ''
    )
    .replace(/\\[a-zA-Z]*(?:cite|ref)[a-zA-Z]*\s*\{[^{}]*\}/g, '')
    .replace(
      /\\texorpdfstring\s*\{((?:[^{}]|\{[^{}]*\})*)\}\s*\{(?:[^{}]|\{[^{}]*\})*\}/g,
      '$1'
    )
    .replace(/\\(?:\\|newline(?![a-zA-Z]))/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** For a position, the nearest heading and the one that names its section */
export function headingFinder(document: NotesDocument) {
  const headings = readHeadings(document)
  const chapters = headings.some(({ level }) => level === 1)
  const top = chapters ? 1 : headings.some(({ level }) => level === 2) ? 2 : 5
  return (position: number) => {
    let nearest: Heading | null = null
    let section: Heading | null = null
    for (const heading of headings) {
      if (heading.at > position) break
      if (heading.level <= top) section = heading
      if (heading.title) nearest = heading
    }
    return { nearest: nearest?.title ?? '', section: section?.title ?? '' }
  }
}

/** A longer text is a mistake in the source, not something to learn */
const MAX_STATEMENT = 20_000

const NUMBERED = /^(?:equation|align|gather|multline|flalign|eqnarray|alignat)$/

function readCards(
  document: NotesDocument,
  macros: Macro[],
  index: number,
  titles: Map<string, string>
) {
  const { source, bodyStart, bodyEnd } = document
  const { code, scan } = source
  const kinds = declaredEnvironments(
    document.preamble + code.slice(bodyStart, bodyEnd),
    macros
  )
  const headingAt = headingFinder(document)
  const labels = new Map<string, Card>()
  const cards: (Card & { end: number })[] = []

  const add = (
    at: number,
    end: number,
    card: Pick<Card, 'kind' | 'statement'> & Partial<Card>
  ) => {
    if (card.statement.length > MAX_STATEMENT) return
    const { nearest, section } = headingAt(at)
    const place = source.locate(at)
    const title = card.title ?? ''
    const text = `${card.kind}|${title}|${card.statement}`
    const made = {
      title,
      prompt: '',
      promptIsCut: false,
      extra: null,
      ...card,
      id: hash(text.replace(/\s+/g, '')),
      heading: nearest,
      section: {
        key: `${document.path}|${section}`,
        title: section,
        path: document.path,
      },
      ...place,
      document: index,
      end,
    }
    cards.push(made)
    for (const [, label] of card.statement.matchAll(
      /\\label\s*\{([^{}]*)\}/g
    )) {
      labels.set(label, made)
      if (title) titles.set(label, title)
    }
  }

  const begins = /\\begin\s*\{([^{}]+)\}/g
  begins.lastIndex = bodyStart
  for (
    let match = begins.exec(scan);
    match && match.index < bodyEnd;
    match = begins.exec(scan)
  ) {
    const name = match[1].trim()
    const from = begins.lastIndex
    const start = match.index

    if (PROOF.test(name) || SOLUTION.test(name)) {
      const end = endOfEnvironment(scan, match[1], from)
      if (end === -1) continue
      const option = readGroup(scan, from, '[', ']')
      const text = code.slice(option?.next ?? from, end).trim()
      const type = PROOF.test(name) ? 'proof' : 'solution'
      const reference =
        option &&
        /\\[a-zA-Z]*ref\s*\{([^{}]*)\}/.exec(
          code.slice(option.start, option.end)
        )
      const before = cards.at(-1)
      const gap = before ? scan.slice(before.end, start) : ''
      const near =
        before &&
        gap.length <= MAX_GAP &&
        !/\\(?:chapter|section|subsection|frametitle)\b/.test(gap) &&
        // only a task or an example has a solution
        (type === 'solution' ||
          !/^(?:definition|term|equation)$/.test(before.kind))
          ? before
          : null
      const card = (reference && labels.get(reference[1])) || near
      if (card && !card.extra && text) card.extra = { type, text }
      begins.lastIndex = end
      continue
    }

    if (/^description\*?$/.test(name)) {
      const end = endOfEnvironment(scan, match[1], from)
      if (end === -1) continue
      const contentStart = readGroup(scan, from, '[', ']')?.next ?? from
      for (const item of listItems(code.slice(contentStart, end))) {
        const term = (item.term ?? '').trim().replace(/[\s:.]+$/, '')
        if (!/\p{L}{2}/u.test(plainText(term, macros)) || !item.text) continue
        const at = contentStart + item.start
        add(at, at, { kind: 'term', title: term, statement: item.text })
      }
      begins.lastIndex = end
      continue
    }

    const plainName = name.replace(/\*$/, '')
    if (NUMBERED.test(name)) {
      const end = endOfEnvironment(scan, match[1], from)
      if (end === -1) continue
      const body = code.slice(from, end)
      const label = /\\label\s*\{([^{}]*)\}/.exec(body)?.[1] ?? ''
      const words = labelWords(label)
      const title = /\p{L}{3}/u.test(words) ? capitalized(words) : ''
      const prompt = leadIn(code.slice(bodyStart, start))
      if (
        (title || prompt) &&
        body.replace(/\\label\s*\{[^{}]*\}/g, '').trim()
      ) {
        add(start, end, {
          kind: 'equation',
          title,
          prompt,
          statement: `\\begin{${name}}${body}\\end{${name}}`,
        })
      }
      begins.lastIndex = end
      continue
    }

    const kind = kinds.get(name) ?? kinds.get(plainName) ?? kindOf(plainName)
    if (!kind) continue
    const end = endOfEnvironment(scan, match[1], from)
    if (end === -1) continue

    let next = readGroup(scan, from, '<', '>')?.next ?? from
    let title = ''
    const option = readGroup(scan, next, '[', ']')
    if (option && option.next <= end) {
      title = titleOf(code.slice(option.start, option.end))
      next = readGroup(scan, option.next, '<', '>')?.next ?? option.next
    }
    const isBlock = kind.kind === 'block' && !kinds.has(name)
    const args = isBlock
      ? 1
      : kind.style === 'tcb'
        ? name.endsWith('*')
          ? 1
          : 2
        : (kind.args ?? 0)
    for (let n = 0; n < args; n++) {
      const argument = readGroup(scan, next)
      if (!argument) break
      if (n === 0) {
        title ||= titleOf(code.slice(argument.start, argument.end))
      }
      next = argument.next
    }

    const statement = code.slice(next, end).trim()
    // a block without a title has nothing to ask
    if (isBlock && !title) continue
    begins.lastIndex = end
    if (!statement.replace(/\\label\s*\{[^{}]*\}/g, '').trim()) continue
    if (kind.task) {
      // the solution is inside the exercise or follows it
      const inside = /\\begin\s*\{(solution|soln?|answer|ans)\}/i.exec(
        statement
      )
      const insideEnd = inside
        ? endOfEnvironment(
            statement,
            inside[1],
            inside.index + inside[0].length
          )
        : -1
      const solved = inside && insideEnd !== -1
      add(start, end, {
        kind: kind.kind,
        title,
        prompt: solved ? statement.slice(0, inside.index).trim() : statement,
        statement: '',
        extra: solved
          ? {
              type: 'solution',
              text: statement
                .slice(inside.index + inside[0].length, insideEnd)
                .trim(),
            }
          : null,
      })
      continue
    }
    if (!title && kind.kind === 'definition') {
      title = definedTerm(statement, macros).replace(
        /^[a-z](?=[a-z])/,
        letter => letter.toUpperCase()
      )
    }
    const prompt = title ? '' : openingWords(statement)
    add(start, end, {
      kind: kind.kind,
      title,
      prompt,
      promptIsCut: Boolean(prompt),
      statement,
    })
  }

  return cards.flatMap(({ end, ...card }): Card[] => {
    if (card.statement) return [card]
    // a task is a card only with its answer
    return card.extra
      ? [
          {
            ...card,
            id: hash(card.prompt.replace(/\s+/g, '')),
            statement: card.extra.text,
            extra: null,
          },
        ]
      : []
  })
}

/** Everything that the two tools need from a project's files */
export function readProject(
  files: Map<string, string>,
  mainPath: string | null
): Notes {
  const documents: NotesDocument[] = []
  const macros: Macro[][] = []
  const cards = new Map<string, Card>()
  const labels = new Map<string, string>()
  for (const document of readNotes(files, mainPath)) {
    const own = documentMacros(document)
    const readable = writeOutShortcuts(document, own)
    for (const card of readCards(readable, own, documents.length, labels)) {
      // the same text in an old copy of a file makes no second card
      if (!cards.has(card.id)) cards.set(card.id, card)
    }
    documents.push(readable)
    macros.push(own)
  }
  return { documents, macros, cards: [...cards.values()], labels }
}
