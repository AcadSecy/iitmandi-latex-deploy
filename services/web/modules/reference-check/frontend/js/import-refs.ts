// Entries from other programs: RIS, PubMed (.nbib), EndNote (.enw) and BibTeX
import {
  BibBlock,
  BibEntry as ParsedEntry,
  BibParseError,
  parseBib,
} from '../../../bib-tidy/frontend/js/bib-parser'
import { formatEntry } from '../../../bib-tidy/frontend/js/bib-format'
import { plainText } from '../../../project-map/frontend/js/latex-scan'
import { shortAuthors } from '../../../project-map/frontend/js/bib-scan'
import {
  INVISIBLE,
  MATH_SIGNS,
} from '../../../text-converter/frontend/js/signs'
import { lostCapitals } from './capitals'
import { BibFile, hasSmallTitle, normalDoi, workOf } from './checks'

export type NewEntry = {
  type: string
  /** the key that it brings along, or '' */
  key: string
  /** in the order of the file, as they are typed in BibTeX */
  fields: [string, string][]
}

export type Import =
  | {
      entries: NewEntry[]
      /** @string lines that they use */ strings: string[]
    }
  | { problem: 'unknown' | 'empty' }
  | { problem: 'broken'; line: number }

export const MAX_TEXT = 2 * 1024 * 1024

const TAGS: Record<string, string> = {
  i: '\\emph{',
  em: '\\emph{',
  sub: '\\textsubscript{',
  sup: '\\textsuperscript{',
}

/** Signs of a title that stop pdfLaTeX in text: Greek letters and a few more */
const SIGNS =
  /[\u0391-\u03c9\u2190\u2192\u2212\u221e\u223c\u2248\u2260\u2264\u2265]/g

/** BibTeX counts a brace behind a backslash too: each needs its partner */
function hasPairs(text: string) {
  let depth = 0
  for (const char of text) {
    if (char === '{') depth++
    else if (char === '}' && --depth < 0) return false
  }
  return depth === 0
}

const ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '^': '\\textasciicircum{}',
  '~': '\\textasciitilde{}',
}
const LONE_BRACES: Record<string, string> = {
  '{': '\\textbraceleft{}',
  '}': '\\textbraceright{}',
}

/** Words of other programs as BibTeX reads them */
export function escapeBib(text: string) {
  const tags: string[] = []
  const braces = hasPairs(text) ? {} : LONE_BRACES
  const escapes: Record<string, string> = { ...ESCAPES, ...braces }
  const tex = text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(INVISIBLE, '')
    .replace(/[\\{}^~%&#_$]/g, char => escapes[char] ?? `\\${char}`)
    .replace(/<(\/?)(i|em|sub|sup|b|strong|scp)>/gi, (_, close, name) => {
      const open = TAGS[name.toLowerCase()]
      if (close) return tags.pop() ?? ''
      tags.push(open ? '}' : '')
      return open ?? ''
    })
    // the usual fonts print other signs for < and > in text
    .replace(/[<>]/g, sign => `$${sign}$`)
    .replace(SIGNS, sign => (MATH_SIGNS[sign] ? `$${MATH_SIGNS[sign]}$` : sign))
    .replace(/\s+/g, ' ')
    .trim()
  return tex + tags.join('')
}

type Record_ = Map<string, string[]>

/** The lines "TAG - value" of a file, with the lines that go on */
function readRecords(
  text: string,
  line: RegExp,
  isStart: (tag: string) => boolean
) {
  const records: Record_[] = []
  let current: Record_ | null = null
  let last: string[] | null = null
  for (const raw of text.split('\n')) {
    const match = line.exec(raw)
    if (match) {
      const [, tag, value] = match
      if (isStart(tag) || !current) records.push((current = new Map()))
      if (tag === 'ER') {
        current = null
        last = null
        continue
      }
      last = current.get(tag) ?? []
      current.set(tag, last)
      last.push(value.trim())
    } else if (last && raw.trim()) {
      last[last.length - 1] += ` ${raw.trim()}`
    }
  }
  return records
}

const first = (record: Record_, ...tags: string[]) => {
  for (const tag of tags) {
    const value = record.get(tag)?.find(Boolean)
    if (value) return value
  }
  return ''
}
const all = (record: Record_, ...tags: string[]) =>
  tags.flatMap(tag => record.get(tag) ?? []).filter(Boolean)

/** "Verma, A. D." from "Verma AD", "Verma, Asha D" and "Asha D Verma" */
const nameOf = (name: string) => {
  const clean = name.replace(/,\s*$/, '').trim()
  const pubmed = /^(.+?)\s+(\p{Lu}{1,3})$/u.exec(clean)
  if (!clean.includes(',') && pubmed && !/^\p{Lu}+$/u.test(pubmed[1])) {
    return `${pubmed[1]}, ${[...pubmed[2]].map(c => `${c}.`).join(' ')}`
  }
  return clean
}
const people = (names: string[]) =>
  names.map(name => escapeBib(nameOf(name))).join(' and ')

const pagesOf = (from: string, to: string) => {
  const range = /^([A-Za-z]?\d+)\s*[-–]+\s*([A-Za-z]?\d+)$/.exec(from)
  if (range) [, from, to] = range
  // PubMed writes 123-30 for 123 to 130
  if (/^\d+$/.test(from) && /^\d+$/.test(to) && to.length < from.length) {
    to = from.slice(0, from.length - to.length) + to
  }
  return to && to !== from ? `${from}--${to}` : from
}

const doiIn = (text: string) =>
  /\b10\.\d{4,9}\/[^\s"<>]+/.exec(text)?.[0].replace(/[.,;]+$/, '') ?? ''

/** The facts of a source, whatever program they come from */
type Facts = {
  type: string
  authors?: string[]
  editors?: string[]
  title?: string
  container?: string
  year?: string
  volume?: string
  number?: string
  pages?: string
  publisher?: string
  place?: string
  edition?: string
  doi?: string
  url?: string
  isbn?: string
}

function entryOf(facts: Facts): NewEntry {
  const { type } = facts
  const fields: [string, string][] = []
  const add = (name: string, value?: string) => {
    if (value) fields.push([name, value])
  }
  const words = (value?: string) => value && escapeBib(value)
  add('author', people(facts.authors ?? []))
  add('title', words(facts.title?.replace(/(?<!\.)\.$/, '')))
  add(
    type === 'article'
      ? 'journal'
      : type === 'misc'
        ? 'howpublished'
        : 'booktitle',
    words(facts.container)
  )
  if (!['article'].includes(type)) add('editor', people(facts.editors ?? []))
  add(
    type === 'phdthesis' || type === 'mastersthesis'
      ? 'school'
      : type === 'techreport'
        ? 'institution'
        : 'publisher',
    type === 'article' ? '' : words(facts.publisher)
  )
  if (type !== 'article') add('address', words(facts.place))
  add('edition', words(facts.edition))
  add('year', /\d{4}/.exec(facts.year ?? '')?.[0])
  add('volume', words(facts.volume))
  add('number', words(facts.number))
  add('pages', facts.pages && words(facts.pages))
  add('isbn', words(facts.isbn))
  add('doi', facts.doi)
  // the DOI leads there already
  if (!facts.doi) add('url', facts.url?.replace(/[{}\\\s]/g, ''))
  return { type, key: '', fields }
}

const RIS_TYPES: Record<string, string> = {
  JOUR: 'article',
  JFULL: 'article',
  EJOU: 'article',
  MGZN: 'article',
  NEWS: 'article',
  INPR: 'article',
  BOOK: 'book',
  EBOOK: 'book',
  EDBOOK: 'book',
  CHAP: 'incollection',
  ECHAP: 'incollection',
  CONF: 'inproceedings',
  CPAPER: 'inproceedings',
  THES: 'phdthesis',
  RPRT: 'techreport',
}

function fromRis(text: string) {
  return readRecords(
    text,
    /^\s*([A-Z][A-Z0-9])\s{1,2}-(?:\s|$)(.*)$/,
    tag => tag === 'TY'
  ).map(record => {
    let type = RIS_TYPES[first(record, 'TY').toUpperCase()] ?? 'misc'
    if (
      type === 'phdthesis' &&
      /master|m\.?\s?(?:tech|sc)/i.test(first(record, 'M3', 'U3'))
    ) {
      type = 'mastersthesis'
    }
    const title = first(record, 'TI', 'T1', 'CT')
    const container = first(record, 'T2', 'JF', 'JO', 'BT', 'JA', 'J2')
    return entryOf({
      type,
      authors: all(record, 'AU', 'A1'),
      editors: all(record, 'ED', 'A2'),
      title: title || (type === 'book' ? first(record, 'BT') : ''),
      container:
        type === 'book' || type === 'phdthesis' || type === 'mastersthesis'
          ? ''
          : container,
      year: first(record, 'PY', 'Y1', 'DA'),
      volume: first(record, 'VL'),
      number: first(record, 'IS'),
      pages: pagesOf(first(record, 'SP'), first(record, 'EP')),
      publisher: first(record, 'PB'),
      place: first(record, 'CY', 'PP'),
      edition: first(record, 'ET'),
      doi: doiIn(all(record, 'DO', 'M3', 'UR', 'L3').join(' ')),
      url: first(record, 'UR', 'L2'),
      isbn: type === 'article' ? '' : first(record, 'SN'),
    })
  })
}

function fromPubmed(text: string) {
  return readRecords(
    text,
    /^([A-Z]{2,4})\s{0,2}-\s(.*)$/,
    tag => tag === 'PMID'
  ).map(record => {
    const kinds = all(record, 'PT').join(' ')
    const isBook = record.has('BTI')
    const title = first(record, 'TI', 'BTI')
    return entryOf({
      type: isBook
        ? record.has('TI')
          ? 'incollection'
          : 'book'
        : /thesis|dissertation/i.test(kinds)
          ? 'phdthesis'
          : 'article',
      authors: record.has('FAU') ? all(record, 'FAU') : all(record, 'AU', 'CN'),
      editors: all(record, 'FED', 'ED'),
      title: title.replace(/^\[(.*)\]\.?$/, '$1'),
      container: isBook
        ? record.has('TI')
          ? first(record, 'BTI')
          : ''
        : first(record, 'JT', 'TA'),
      year: first(record, 'DP', 'DEP'),
      volume: first(record, 'VI'),
      number: first(record, 'IP'),
      pages: pagesOf(first(record, 'PG'), ''),
      publisher: first(record, 'PB'),
      place: isBook ? first(record, 'PL') : '',
      doi: doiIn(
        all(record, 'LID', 'AID')
          .filter(id => /\[doi\]/.test(id))
          .join(' ')
      ),
    })
  })
}

const ENW_TYPES: [RegExp, string][] = [
  [/journal|magazine|newspaper/i, 'article'],
  [/book section/i, 'incollection'],
  [/book/i, 'book'],
  [/conference/i, 'inproceedings'],
  [/thesis/i, 'phdthesis'],
  [/report/i, 'techreport'],
]

function fromEndNote(text: string) {
  return readRecords(text, /^%([A-Z0-9@!])\s(.*)$/, tag => tag === '0').map(
    record => {
      const kind = first(record, '0')
      const type = ENW_TYPES.find(([words]) => words.test(kind))?.[1] ?? 'misc'
      const pages = first(record, 'P')
      return entryOf({
        type,
        authors: all(record, 'A'),
        editors: all(record, 'E'),
        title: first(record, 'T'),
        container: first(record, 'J', 'B'),
        year: first(record, 'D', '8'),
        volume: first(record, 'V'),
        number: first(record, 'N'),
        pages: pagesOf(pages, ''),
        publisher: first(record, 'I'),
        place: first(record, 'C'),
        edition: first(record, '7'),
        doi: doiIn(all(record, 'R', 'U').join(' ')),
        url: first(record, 'U'),
        isbn: type === 'article' ? '' : first(record, '@'),
      })
    }
  )
}

const isEntry = (block: BibBlock): block is ParsedEntry =>
  block.kind === 'entry'

function fromBibtex(text: string): Import {
  let blocks: BibBlock[]
  try {
    blocks = parseBib(text)
  } catch (error) {
    if (error instanceof BibParseError) {
      return { problem: 'broken', line: error.line }
    }
    throw error
  }
  const entries = blocks.filter(isEntry)
  if (entries.length === 0) return { problem: 'empty' }
  return {
    strings: blocks.flatMap(block =>
      block.kind === 'string' ? [block.text] : []
    ),
    entries: entries.map(({ type, key, fields }) => ({
      type: type.toLowerCase(),
      key,
      fields: fields.map(({ name, value }) => [
        name.toLowerCase(),
        // a number, a month or words joined with # stay as they are
        value.length === 1 && ['braced', 'quoted'].includes(value[0].type)
          ? value[0].text
          : RAW +
            value
              .map(part =>
                part.type === 'braced' || part.type === 'quoted'
                  ? `{${part.text}}`
                  : part.text
              )
              .join(' # '),
      ]),
    })),
  }
}

/** Marks a value that is written without braces around it */
const RAW = '\u0000'

/** Reads any of the kinds of files, by what is in it */
export function readImport(source: string): Import {
  const text = source.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')
  if (!text.trim()) return { problem: 'empty' }
  let entries: NewEntry[]
  if (/^\s*TY\s{1,2}-/m.test(text)) entries = fromRis(text)
  else if (/^PMID\s*-/m.test(text)) entries = fromPubmed(text)
  else if (/^%0\s/m.test(text)) entries = fromEndNote(text)
  else if (/@[a-zA-Z]+\s*[{(]/.test(text)) return fromBibtex(text)
  else return { problem: 'unknown' }
  entries = entries.filter(({ fields }) => fields.length > 1)
  return entries.length > 0 ? { entries, strings: [] } : { problem: 'empty' }
}

const fieldOf = (entry: NewEntry, name: string) =>
  entry.fields.find(([other]) => other === name)?.[1].replace(RAW, '') ?? ''

const asciiOf = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss')
    .replace(/[øØ]/g, 'o')
    .replace(/[łŁ]/g, 'l')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase()

const EMPTY_WORDS =
  /^(?:the|and|for|from|with|into|over|using|towards?|about|between|under|new|some|study|analysis|what|how|why|are|does|can|its|their)$/

/** verma2024landslide: the first author, the year, a word of the title */
export function makeKey(entry: NewEntry, taken: ReadonlySet<string>) {
  const authors = fieldOf(entry, 'author') || fieldOf(entry, 'editor')
  const name = shortAuthors(authors.split(/\s+and\s+/)[0] ?? '')
  const year = /\d{4}/.exec(
    fieldOf(entry, 'year') || fieldOf(entry, 'date')
  )?.[0]
  const word = plainText(fieldOf(entry, 'title'))
    .split(/[\s\-–—/:]+/)
    .map(asciiOf)
    .find(word => word.length > 2 && !EMPTY_WORDS.test(word))
  const wanted =
    (asciiOf(name).slice(0, 24) || 'source') +
    (year ?? '') +
    (word ?? '').slice(0, 20)
  return freeKey(wanted, taken)
}

/** BibTeX takes Rao2020 and rao2020 for the same key */
export function freeKey(wanted: string, taken: ReadonlySet<string>) {
  let key = wanted
  for (let n = 0; taken.has(key.toLowerCase()); n++) {
    key = wanted + (n < 25 ? String.fromCharCode(98 + n) : `-${n - 23}`)
  }
  return key
}

export const isGoodKey = (key: string) => /^[^\s,{}()"'=%#~\\@]+$/.test(key)

export type Candidate = {
  entry: NewEntry
  key: string
  /** the key of an entry that is about the same work already */
  already: string | null
  title: string
  about: string
}

/** The entries with good keys, and which of them the project has already */
export function prepare(entries: NewEntry[], files: BibFile[]): Candidate[] {
  const taken = new Set<string>()
  const dois = new Map<string, string>()
  const works = new Map<string, string>()
  for (const { key, doi, work } of files.flatMap(file => file.entries)) {
    taken.add(key.toLowerCase())
    if (doi && !dois.has(doi)) dois.set(doi, key)
    if (work && !works.has(work)) works.set(work, key)
  }
  return entries.map(entry => {
    const doi = normalDoi(fieldOf(entry, 'doi'))
    const year =
      /\d{4}/.exec(fieldOf(entry, 'year') || fieldOf(entry, 'date'))?.[0] ?? ''
    const work = workOf(fieldOf(entry, 'title'), year)
    const already = (doi && dois.get(doi)) || (work && works.get(work)) || null
    const key = isGoodKey(entry.key)
      ? freeKey(entry.key, taken)
      : makeKey(entry, taken)
    taken.add(key.toLowerCase())
    if (doi && !dois.has(doi)) dois.set(doi, key)
    if (work && !works.has(work)) works.set(work, key)
    const title = hasSmallTitle(entry.type)
      ? lostCapitals(fieldOf(entry, 'title'))?.title
      : undefined
    return {
      entry: title
        ? {
            ...entry,
            fields: entry.fields.map(([name, value]): [string, string] =>
              name === 'title' && !value.startsWith(RAW)
                ? [name, title]
                : [name, value]
            ),
          }
        : entry,
      key,
      already,
      title: plainText(fieldOf(entry, 'title'), 200),
      about: [
        shortAuthors(
          (fieldOf(entry, 'author') || fieldOf(entry, 'editor')).replace(
            /\s+/g,
            ' '
          )
        ),
        plainText(
          fieldOf(entry, 'journal') ||
            fieldOf(entry, 'booktitle') ||
            fieldOf(entry, 'publisher'),
          80
        ),
        year,
      ]
        .filter(Boolean)
        .join(', '),
    }
  })
}

/** One entry as it goes into the file, in the form of "Tidy .bib file" */
export const entryText = (entry: NewEntry, key: string) =>
  formatEntry({
    kind: 'entry',
    type: entry.type,
    key,
    line: 1,
    trailingComments: [],
    fields: entry.fields.map(([name, value]) => ({
      name,
      comments: [],
      value: value.startsWith(RAW)
        ? [{ type: 'number', text: value.slice(1) }]
        : [{ type: 'braced', text: value }],
    })),
  })

/** What goes at the end of a file that holds `before` */
export function additionTo(
  before: string,
  chosen: { entry: NewEntry; key: string }[],
  strings: string[]
) {
  const used = strings.filter(line => !before.includes(line))
  const text = [
    ...(used.length ? [used.join('\n')] : []),
    ...chosen.map(({ entry, key }) => entryText(entry, key)),
  ].join('\n\n')
  const gap = !before.trim()
    ? ''
    : before.endsWith('\n\n')
      ? ''
      : before.endsWith('\n')
        ? '\n'
        : '\n\n'
  return `${gap}${text}\n`
}
