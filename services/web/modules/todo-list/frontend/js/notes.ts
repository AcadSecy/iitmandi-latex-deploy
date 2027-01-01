// Finds the notes that people leave for themselves in a document: comments
// with TODO, FIXME, XXX or NOTE, and \todo and its relatives.
import {
  argumentAt,
  groupEnd,
  maskLatex,
  skipSpace,
  withoutDefinitions,
} from '../../../submit-check/frontend/js/document-text'
import { plainText } from '../../../project-map/frontend/js/latex-scan'
import type { Yield } from '../../../project-map/frontend/js/read-document'
import {
  headingPath,
  lineStarts,
  lastUpTo,
  movedTo,
  readHeadings,
  readWholeDocument,
  verbatimsOf,
  type Files,
} from './whole-document'

export type Change = { from: number; to: number; insert: string }

/**
 * comment: % TODO. command: \todo{...}. figure: \missingfigure. highlight:
 * \hl{...}. text: the word TODO in the printed text, whose end nobody knows.
 */
export type NoteKind = 'comment' | 'command' | 'figure' | 'highlight' | 'text'

export type Note = {
  id: string
  kind: NoteKind
  /** TODO, FIXME, XXX, TBD or NOTE */
  word: string
  /** whose it is, or empty */
  person: string
  text: string
  path: string
  line: number
  /** the headings above it, the last one the nearest */
  section: string[]
  /** before \begin{document} */
  inPreamble: boolean
  /** in a file that the document does not read */
  isOutside: boolean
  /** the note as it stands in the file */
  from: number
  to: number
  source: string
}

export type Notes = {
  notes: Note[]
  files: Files
  hasDocument: boolean
}

const MAX_TEXT = 300

const clean = (text: string) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > MAX_TEXT ? `${line.slice(0, MAX_TEXT - 1)}…` : line
}

// Words that stand before a colon and are nobody's name
const NO_NAME =
  /^(?:abstract|add|also|and|appendix|ask|bug|chapter|check|conclusions?|discussion|equations?|eqn?|example|figures?|fig|fix|idea|important|intro|introduction|later|literature|maybe|methods?|methodology|note|notes|optional|part|plots?|question|references?|refs?|remember|results?|review|sections?|see|sec|tables?|tab|then|this|title|todo|fixme|urgent|warning|write|high|low|medium|priority)$/i

const NAME = String.raw`\p{L}[\p{L}\p{M}.'’-]*`
const PERSON = new RegExp(
  [
    // TODO(Asha), TODO [Asha], TODO @asha
    String.raw`^\s*[([]\s*@?(?<inside>${NAME}(?: ${NAME})?)\s*[)\]]\s*:?`,
    String.raw`^\s*@(?<at>[\p{L}\d_.-]+)\s*:?`,
    // TODO Asha: or TODO Asha Rao:
    String.raw`^\s+(?<plain>${NAME}(?: ${NAME})?)\s*:(?!\S*//)`,
  ].join('|'),
  'u'
)

/** "Asha: add the units" -> whose note it is, and what it says */
export function splitPerson(rest: string): { person: string; text: string } {
  const match = PERSON.exec(rest)
  const { inside, at, plain } = match?.groups ?? {}
  const person = (inside ?? at ?? plain ?? '').replace(/[.'’-]+$/, '')
  // a name starts with a capital, where its script has any
  const isName =
    person !== '' &&
    (at !== undefined || !/^\p{Ll}/u.test(person)) &&
    !person.split(' ').some(word => NO_NAME.test(word))
  const after = isName ? rest.slice(match![0].length) : rest
  return {
    person: isName ? person : '',
    text: clean(
      after.replace(/^\s*[:;,.–—-]*\s*/, '').replace(/\\([%&_#$])/g, '$1')
    ),
  }
}

const COMMENT_WORD =
  /(?<![\p{L}\d\\])(?:TODO|FIXME|XXX)(?![\p{L}\d])|(?<![\p{L}\d\\])(?:to-?do|fix ?me)(?=\s*(?:[([@][\p{L}][^:]*)?:)|(?<=^[^\p{L}\d\\]*)(?:NOTE|TBD)(?![\p{L}\d])/iu
const CAPITALS = /^(?:TODO|FIXME|XXX|NOTE|TBD)$/

const wordOf = (found: string) => {
  const word = found.toUpperCase().replace(/[^A-Z]/g, '')
  return word === 'FIXME' || word === 'XXX' || word === 'NOTE' || word === 'TBD'
    ? word
    : 'TODO'
}

/** What a comment reminds of; `at` is where the note starts in it */
export function readComment(comment: string) {
  const match = COMMENT_WORD.exec(comment)
  if (!match) return null
  // In small letters only with a colon: "what to do" is no note
  const after = comment.slice(match.index + match[0].length)
  if (
    !CAPITALS.test(match[0]) &&
    !(/^(?:to|fix)/i.test(match[0]) && /^\s*(?:[([@][^:]*)?:/.test(after))
  ) {
    return null
  }
  const before = comment.slice(0, match.index)
  return {
    word: wordOf(match[0]),
    ...splitPerson(after.replace(/\s+[%=*#-]+\s*$/, '')),
    // "% old text TODO: check it": the old text is no part of the note
    at: /[\p{L}\d\\]/u.test(before) ? match.index : 0,
  }
}

const KNOWN_COMMANDS: Record<string, string> = {
  todo: 'TODO',
  missingfigure: 'TODO',
  fixme: 'FIXME',
  fxnote: 'FIXME',
  fxwarning: 'FIXME',
  fxerror: 'FIXME',
  fxfatal: 'FIXME',
  hl: 'TODO',
}

/** \newcommand{\asha}[1]{\todo[color=red]{Asha: #1}} and the like */
export function ownNoteCommands(texts: Iterable<string>) {
  const own = new Map<string, { person: string; arguments: number }>()
  for (const text of texts) {
    if (!/\\(?:todo|fx(?:note|warning|error|fatal))/.test(text)) continue
    for (const match of text.matchAll(
      /\\(?:(?:re|provide)?newcommand|providecommand|DeclareRobustCommand)\*?\s*(?:\{\s*\\([a-zA-Z]+)\s*\}|\\([a-zA-Z]+))\s*\[([12])\](\s*\[[^\]]*\])?\s*(?=\{)/g
    )) {
      const name = match[1] ?? match[2]
      const start = match.index + match[0].length
      const end = groupEnd(text, start)
      if (end < 0) continue
      const body = text.slice(start + 1, end - 1)
      if (
        !/\\(?:todo|fx(?:note|warning|error|fatal))(?![a-zA-Z])/.test(body) ||
        !/#\d/.test(body)
      ) {
        continue
      }
      const author = /author\s*=\s*\{?([^,{}\]]+)/.exec(body)?.[1]
      const before = /\{([^{}#]*?)\s*:\s*\}?\s*#\d/.exec(body)?.[1]
      const person = splitPerson(` ${author ?? before ?? ''}:`).person
      const byName = name.replace(
        /^(?:todo|note|fix|comment)|(?:todo|note|fix|comment)$/gi,
        ''
      )
      own.set(name, {
        person:
          person ||
          (/^[a-z]{2,}$/i.test(byName) && !NO_NAME.test(byName)
            ? byName[0].toUpperCase() + byName.slice(1)
            : ''),
        // without the one in square brackets
        arguments: Number(match[3]) - (match[4] ? 1 : 0),
      })
    }
  }
  return own
}

// In the name of a label, a source or a file it is no note
const IN_NAME =
  /\\(?:label|input|include[a-zA-Z]*|url|href|[a-zA-Z]*(?:ref|cite|gls|ac)[a-zA-Z]*)\*?\s*(?:\[[^\]]*\]\s*)*\{[^{}]*$/

type Found = Pick<Note, 'kind' | 'word' | 'person' | 'text'> & {
  pos: number
  end: number
}

/** The notes in a text without comments and verbatim */
function findCommands(
  text: string,
  own: ReturnType<typeof ownNoteCommands>
): Found[] {
  const names = [...Object.keys(KNOWN_COMMANDS), ...own.keys()]
  const found: Found[] = []
  const covered: [number, number][] = []
  const isCovered = (at: number) =>
    covered.some(([from, to]) => at >= from && at < to)
  for (const match of text.matchAll(
    new RegExp(`\\\\(${names.join('|')})(?![a-zA-Z@])`, 'g')
  )) {
    const name = match[1]
    if (isCovered(match.index)) continue
    const after = match.index + match[0].length
    const first = argumentAt(text, after)
    // \note{Asha}{check this}
    const hasTwo = own.get(name)?.arguments === 2
    const inner = first && hasTwo ? argumentAt(text, first.end) : first
    if (!first || !inner) continue
    covered.push([match.index, inner.end])
    const options = text.slice(after, first.start)
    const author = /author\s*=\s*\{?([^,{}\]]+)/.exec(options)?.[1]
    const said = plainText(inner.text, MAX_TEXT)
    const split = splitPerson(
      hasTwo ? ` ${plainText(first.text, 60)}: ${said}` : ` ${said}`
    )
    found.push({
      kind:
        name === 'missingfigure'
          ? 'figure'
          : name === 'hl'
            ? 'highlight'
            : 'command',
      word: KNOWN_COMMANDS[name] ?? 'TODO',
      ...(name === 'hl' ? { person: '', text: said } : split),
      ...(author ? { person: author.trim(), text: said } : {}),
      ...(own.get(name)?.person && !split.person
        ? { person: own.get(name)!.person, text: said }
        : {}),
      pos: match.index,
      end: inner.end,
    })
  }
  for (const match of text.matchAll(
    /(?<![\p{L}\d\\:_-])(?:TODO|FIXME)(?![\p{L}\d_-])/gu
  )) {
    const at = match.index
    if (isCovered(at)) continue
    if (IN_NAME.test(text.slice(Math.max(0, at - 120), at))) continue
    const line = text.indexOf('\n', at)
    const end = line < 0 ? text.length : line
    const rest = text
      .slice(at + match[0].length, Math.min(end, at + MAX_TEXT))
      .replace(/[}\]\s\\]+$/, '')
    const { person, text: said } = splitPerson(rest)
    found.push({
      kind: 'text',
      word: match[0],
      person,
      text: plainText(said, MAX_TEXT),
      pos: at,
      end: at + match[0].length,
    })
  }
  return found
}

const TEX = /\.(?:tex|ltx|rnw)$/i

export async function readNotes(
  files: Files,
  root: string | null,
  pause: Yield = () => {},
  signal?: AbortSignal
): Promise<Notes> {
  const notes: Note[] = []
  const counts = new Map<string, number>()
  const add = (note: Omit<Note, 'id' | 'source'>) => {
    const source = files.get(note.path)!.slice(note.from, note.to)
    const base = `${note.path}|${source}`
    const times = (counts.get(base) ?? 0) + 1
    counts.set(base, times)
    notes.push({ ...note, source, id: `${base}|${times}` })
  }
  const step = async () => {
    await pause()
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  }
  const own = ownNoteCommands(files.values())
  await step()

  const document = await readWholeDocument(files, root, pause, signal)
  const known = new Set(document?.paths)
  if (document) {
    const headings = readHeadings(document)
    const found: (Omit<Note, 'id' | 'source' | 'line' | 'section'> & {
      pos: number
    })[] = []
    const inPreamble = (pos: number) => pos < document.bodyStart
    for (const { pos, path, from, to } of document.comments) {
      const note = readComment(files.get(path)!.slice(from + 1, to))
      if (!note) continue
      const { at, ...rest } = note
      found.push({
        kind: 'comment',
        ...rest,
        pos,
        path,
        from: at ? from + 1 + at : from,
        to,
        inPreamble: inPreamble(pos),
        isOutside: false,
      })
    }
    await step()
    const twice = new Set<string>()
    for (const { pos, end, ...rest } of findCommands(document.plain, own)) {
      const { path, offset } = document.spotAt(pos)
      // its argument ends in the same file, or it is no argument
      const last = document.spotAt(end - 1)
      if (last.path !== path || last.offset < offset) continue
      if (twice.has(`${path}:${offset}`)) continue
      twice.add(`${path}:${offset}`)
      if (inPreamble(pos)) continue
      found.push({
        ...rest,
        pos,
        path,
        from: offset,
        to: last.offset + 1,
        inPreamble: false,
        isOutside: false,
      })
    }
    await step()
    found.sort((a, b) => a.pos - b.pos)
    for (const { pos, ...note } of found) {
      add({
        ...note,
        line: document.spotAt(pos).line,
        section: headingPath(headings, pos),
      })
    }
  }

  // Chapters that are not in the document yet, or not any more
  const verbatims = verbatimsOf(files)
  for (const [path, source] of files) {
    if (known.has(path) || !TEX.test(path)) continue
    const { text, comments } = maskLatex(source, verbatims)
    const starts = lineStarts(source)
    const found: (Found & { from: number })[] = []
    for (const { pos, text } of comments) {
      const note = readComment(text)
      if (!note) continue
      const { at, ...rest } = note
      const from = at ? pos + 1 + at : pos
      const end = pos + 1 + text.length
      found.push({ kind: 'comment', ...rest, pos, from, end })
    }
    for (const note of findCommands(withoutDefinitions(text), own)) {
      found.push({ ...note, from: note.pos })
    }
    found.sort((a, b) => a.pos - b.pos)
    for (const { pos, from, end, ...note } of found) {
      add({
        ...note,
        path,
        line: lastUpTo(starts, pos) + 1,
        section: [],
        inPreamble: false,
        isOutside: true,
        from,
        to: end,
      })
    }
    await step()
  }
  return { notes, files, hasDocument: document !== null }
}

/** The change that takes a note out of its file, as the file is now */
export function removalOf(
  note: Pick<Note, 'kind' | 'path' | 'from' | 'to' | 'source'>,
  before: string,
  now: string
): Change | null {
  if (note.kind === 'text') return null
  const from = movedTo(before, now, note.from, note.to)
  if (from === null) return null
  const to = from + note.to - note.from
  if (now.slice(from, to) !== note.source) return null

  // "\item\todo{x}First" must not become "\itemFirst"
  const isGlued = (next: string) =>
    /(?<!\\)(?:\\\\)*\\[a-zA-Z@]+$/.test(
      now.slice(Math.max(0, from - 60), from)
    ) && /^[a-zA-Z@]/.test(next)

  if (note.kind === 'highlight') {
    const inner = argumentAt(now, from + '\\hl'.length)
    if (!inner) return null
    const space = isGlued(inner.text || now.slice(to, to + 1)) ? ' ' : ''
    return { from, to, insert: space + inner.text }
  }

  const lineStart = now.lastIndexOf('\n', from - 1) + 1
  const newline = now.indexOf('\n', to)
  const lineEnd = newline < 0 ? now.length : newline
  const left = now.slice(lineStart, from)
  const right = now.slice(to, lineEnd)
  if (/^\s*$/.test(left) && /^\s*%?\s*$/.test(right)) {
    // Alone on its line: the line goes, and one of two blank lines around it
    const isLast = newline < 0
    const blankBefore = /(?:^|\n)[ \t]*\n$/.test(now.slice(0, lineStart))
    const blankAfter = /^[ \t]*\n/.exec(now.slice(lineEnd + 1))
    return {
      from: isLast && lineStart > 0 ? lineStart - 1 : lineStart,
      to: isLast
        ? lineEnd
        : lineEnd + 1 + (blankBefore && blankAfter ? blankAfter[0].length : 0),
      insert: '',
    }
  }
  if (note.kind === 'comment') {
    const spaces = /[ \t]*$/.exec(left)![0].length
    // in the middle of a comment: what was before it stays a comment
    if (!note.source.startsWith('%')) {
      return { from: from - spaces, to, insert: '' }
    }
    // The % right after a word keeps the next line on to that word
    if (spaces === 0) return { from, to, insert: '%' }
    return { from: from - spaces, to, insert: '' }
  }
  // "one \todo{x} two" leaves one space
  const isBetween = /[ \t]$/.test(left) && /^[ \t]/.test(right)
  const endsLine = /^[ \t]*$/.test(right)
  const spaces = isBetween || endsLine ? /[ \t]*$/.exec(left)![0].length : 0
  return { from: from - spaces, to, insert: isGlued(right) ? ' ' : '' }
}

export const WORDS = ['TODO', 'FIXME', 'NOTE'] as const

/** The comment line for a new note; line breaks and edges are taken out */
export function noteLine(word: string, person: string, text: string) {
  const who = person.replace(/[\s:%]+/g, ' ').trim()
  return `% ${word}${who ? ` ${who}` : ''}: ${text.replace(/\s+/g, ' ').trim()}`
}

/**
 * Where a new comment line can go: above the line of the cursor, or after the
 * verbatim block that the cursor is in, where a % would be printed.
 */
export function insertionOf(
  now: string,
  cursor: number,
  line: string,
  verbatims?: ReadonlySet<string>
): Change | null {
  const isRead = (at: number) => {
    const next = `${now.slice(0, at)}${line}\n${now.slice(at)}`
    return maskLatex(next, verbatims).comments.some(({ pos }) => pos === at)
  }
  const startOf = (at: number) => now.lastIndexOf('\n', at - 1) + 1
  let at = startOf(Math.min(cursor, now.length))
  const ends = /\n[^\n]*\\end\s*\{[^{}\n]*\}[^\n]*/g
  ends.lastIndex = at
  for (let tries = 0; !isRead(at); tries++) {
    const end = tries < 30 ? ends.exec(now) : null
    if (!end) {
      // after \end{document}, which ends the document
      const last = now.search(/\\end\s*\{document\}/)
      if (last < 0 || !isRead(startOf(last))) return null
      at = startOf(last)
      break
    }
    const after = now.indexOf('\n', end.index + 1)
    if (after < 0) return null
    at = after + 1
  }
  const next = now.indexOf('\n', at)
  const current = now.slice(at, next < 0 ? now.length : next)
  const indent = /^[ \t]*/.exec(current)![0]
  return { from: at, to: at, insert: `${indent}${line}\n` }
}

/** Notes that hold every word that was typed, and belong to the person */
export function filterNotes(notes: Note[], search: string, person = '') {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  return notes.filter(note => {
    if (person && note.person !== person) return false
    const all =
      `${note.word} ${note.person} ${note.text} ${note.path} ${note.section.join(' ')}`.toLowerCase()
    return words.every(word => all.includes(word))
  })
}

/** The list for a mail or a message */
export function listAsText(
  notes: Note[],
  heading: string,
  groupOf: (note: Note) => string,
  lineWords: (line: number) => string,
  noWords: string
) {
  const lines = [heading]
  let group: string | null = null
  for (const note of notes) {
    const name = groupOf(note)
    if (name !== group) lines.push('', name)
    group = name
    const who = note.person ? ` ${note.person}` : ''
    lines.push(
      `[ ] ${note.word}${who}: ${note.text || noWords} (${lineWords(note.line)})`
    )
  }
  return lines.join('\n') + '\n'
}
