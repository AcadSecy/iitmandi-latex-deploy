// What is wrong or missing in the entries of the .bib files
import { plainText } from '../../../project-map/frontend/js/latex-scan'
import { resolvePath } from '../../../project-map/frontend/js/read-document'
import type {
  Place,
  Yield,
} from '../../../project-map/frontend/js/read-document'
import { shortAuthors } from '../../../project-map/frontend/js/bib-scan'
import { readText } from '../../../submit-check/frontend/js/document-text'
import { calmedTitle, lostCapitals } from './capitals'
import { Cite, Cited, findCites } from './cites'
import { BibEntry, Fix, readBib, valueOf } from './read-bib'

/** In the order of the window: what breaks the list comes first */
export const KINDS = [
  'broken',
  'not-in-bib',
  'same-key',
  'type',
  'missing',
  'names',
  'year',
  'pages',
  'twice',
  'shouting',
  'small',
  'never-cited',
  'nice',
] as const
export type Kind = (typeof KINDS)[number]

/** Worth a look, but the list is printed well without */
export const MINOR: ReadonlySet<Kind> = new Set<Kind>(['never-cited', 'nice'])

export type Finding = {
  id: string
  kind: Kind
  /** the key of the entry, or the one that is cited */
  key: string
  place: Place
  /** the source in a few words */
  about: string
  /** missing: the fields, where "author|editor" means one of them */
  fields?: string[]
  /** what is there now, and how it should be, as plain words or as typed */
  now?: string
  better?: string
  /** small: the words that lose their capitals */
  words?: string[]
  /** other entries with the same work or key, or the key that was meant */
  others?: { key: string; place: Place }[]
  why?:
    | 'doi'
    | 'title'
    | 'future'
    | 'old'
    | 'no-year'
    | 'backwards'
    | 'short'
    | 'sign'
    | 'half'
  fix?: Fix
}

export type Source = {
  id: string
  key: string
  about: string
  title: string
  place: Place
  cites: Cite[]
  /** it is in a .bib file that the document does not load */
  isOutside: boolean
}

export type BibFile = {
  path: string
  isLoaded: boolean
  entries: { key: string; doi: string; work: string }[]
}

export type Report = {
  hasDocument: boolean
  files: BibFile[]
  sources: Source[]
  findings: Finding[]
  citeCount: number
}

// [required, nice to have]; "a|b" is satisfied by either
const FIELDS: Record<string, [string[], string[]]> = {
  article: [
    ['author', 'title', 'journal|journaltitle', 'year|date'],
    ['volume', 'pages|eid|number|doi'],
  ],
  book: [['author|editor', 'title', 'publisher', 'year|date'], []],
  inbook: [
    [
      'author|editor',
      'title',
      'chapter|pages|booktitle',
      'publisher',
      'year|date',
    ],
    [],
  ],
  incollection: [
    ['author', 'title', 'booktitle', 'publisher', 'year|date'],
    ['pages'],
  ],
  inproceedings: [
    ['author', 'title', 'booktitle', 'year|date'],
    ['pages|doi|eid'],
  ],
  phdthesis: [['author', 'title', 'school|institution', 'year|date'], []],
  techreport: [['author', 'title', 'institution', 'year|date'], ['number|url']],
  manual: [['title'], ['organization|author', 'year|date']],
  misc: [
    ['title', 'author|editor|organization|howpublished|publisher|url'],
    ['year|date', 'url|howpublished|doi|note|eprint'],
  ],
  online: [
    ['title', 'url'],
    ['author|editor|organization', 'year|date|urldate'],
  ],
  unpublished: [['author', 'title', 'note'], ['year|date']],
  proceedings: [['title', 'year|date'], []],
  booklet: [['title'], ['author', 'year|date']],
  patent: [['author', 'title', 'number', 'year|date'], []],
}
const ALIASES: Record<string, string> = {
  conference: 'inproceedings',
  mastersthesis: 'phdthesis',
  thesis: 'phdthesis',
  report: 'techreport',
  electronic: 'online',
  www: 'online',
  webpage: 'online',
  collection: 'book',
  mvbook: 'book',
  reference: 'book',
  inreference: 'incollection',
  suppbook: 'inbook',
  bookinbook: 'inbook',
  periodical: 'proceedings',
  mvcollection: 'book',
  mvproceedings: 'proceedings',
  software: 'misc',
  dataset: 'misc',
  standard: 'misc',
  video: 'misc',
  audio: 'misc',
  image: 'misc',
  artwork: 'misc',
}
/** Kinds of biblatex that hold no source, or any fields */
const ANY = new Set([
  'set',
  'xdata',
  'customa',
  'customb',
  'customc',
  'ieeetranbstctl',
  'control',
])

/** The kinds whose title BibTeX prints in small letters */
const SMALL_TITLES = new Set([
  'article',
  'inproceedings',
  'conference',
  'incollection',
  'mastersthesis',
  'techreport',
  'misc',
  'unpublished',
  'online',
  'electronic',
  'www',
])

export const hasSmallTitle = (type: string) => SMALL_TITLES.has(type)

/** biblatex keeps the capitals, but for a few styles */
const makesSmall = (cited: Cited | null) =>
  !cited?.usesBiblatex ||
  /^(?:apa|ieee|nature|science|chem-|phys|vancouver|nejm|ama)/.test(cited.style)

export function missingFields(entry: BibEntry, parent?: BibEntry) {
  const kind = Object.hasOwn(ALIASES, entry.type)
    ? ALIASES[entry.type]
    : entry.type
  const rules = Object.hasOwn(FIELDS, kind) ? FIELDS[kind] : undefined
  if (!rules) return { required: [], nice: [] }
  const has = (names: string) => {
    const list = names.split('|')
    return Boolean(
      valueOf(entry, ...list) ||
      (parent &&
        (valueOf(parent, ...list) ||
          // the title of the proceedings is the book title of a paper in them
          (list.includes('booktitle') && valueOf(parent, 'title'))))
    )
  }
  const [required, nice] = rules
  return {
    required: required.filter(names => !has(names)),
    nice: nice.filter(names => !has(names)),
  }
}

export const normalDoi = (doi: string) =>
  doi
    .toLowerCase()
    .replace(/^.*?doi\.org\/|^doi:\s*/, '')
    .replace(/[\\{}\s]/g, '')
    .replace(/[.,;]+$/, '')

const yearOf = (entry: BibEntry) =>
  /\d{4}/.exec(valueOf(entry, 'year', 'date'))?.[0] ?? ''

const lettersOf = (title: string) =>
  plainText(title, 400)
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

/** The same for two entries about one work: title and year */
export function workOf(title: string, year: string) {
  const letters = lettersOf(title)
  // "Introduction" or "Editorial" say too little
  return letters.length >= 12 && year ? `${letters}|${year}` : ''
}

const workOfEntry = (entry: BibEntry) =>
  workOf(valueOf(entry, 'title'), yearOf(entry))

export function checkYear(entry: BibEntry, now: number) {
  const name = valueOf(entry, 'year') ? 'year' : 'date'
  const value = valueOf(entry, name)
  if (!value) return null
  const words = plainText(value, 60)
  if (
    /press|appear|forthcoming|submitted|n\.?\s?d\.?|accepted|preprint/i.test(
      words
    )
  ) {
    return null
  }
  const years = words.match(/\d+/g) ?? []
  const first = years.find(digits => digits.length === 4)
  if (
    name === 'year' ? !/^\D{0,4}\d{4}(?:\D.*)?$/.test(words) || !first : !first
  ) {
    return { why: 'no-year' as const, now: words }
  }
  const year = Number(first)
  if (year > now + 1) return { why: 'future' as const, now: words }
  if (year < 1450 && !/BC|CE/i.test(words)) {
    return { why: 'old' as const, now: words }
  }
  return null
}

/** What looks wrong in the pages, with the right form when it is clear */
export function checkPages(value: string) {
  const words = value.trim()
  const sign = /^(?:pp?\.?|pages?)\s*(?=\d)/i.exec(words)
  const bare = sign ? words.slice(sign[0].length) : words
  const range =
    /^(\d+)\s*(?:-{1,3}|–|—|\\textendash\s*(?:\{\})?)\s*(\d*)$/.exec(bare)
  if (range) {
    const [, from, to] = range
    if (!to) return { why: 'half' as const }
    if (Number(to) < Number(from)) {
      const full = from.slice(0, from.length - to.length) + to
      return to.length < from.length && Number(full) > Number(from)
        ? { why: 'short' as const, better: `${from}--${full}` }
        : { why: 'backwards' as const }
    }
  }
  return sign ? { why: 'sign' as const, better: bare } : null
}

/** Puts a sign in place of each group in braces, and the groups in a list */
function withoutGroups(text: string, groups: string[], mark: string) {
  let result = ''
  let depth = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === '{' && depth++ === 0) from = i
    if (depth === 0) result += char
    if (char === '}' && depth > 0 && --depth === 0) {
      groups.push(text.slice(from, i + 1))
      result += mark
    }
  }
  return depth > 0 ? result + text.slice(from) : result
}

// "van der Berg, Jan Peter" is one person
const PARTICLE =
  /^(?:\p{Ll}|(?:De|Del|Della|Da|Di|Dos|Du|Van|Von|Der|Den|Ter|La|Le|El|Al|Bin|Ibn|St\.?)\s)/u

/** Authors that are not separated by "and", and "et al." */
export function checkNames(value: string) {
  // what stands in braces is one name, whatever is in it
  const groups: string[] = []
  const cleaned = value.replace(/\s+/g, ' ').trim()
  let mark = '\ue000'
  for (let i = 0; cleaned.includes(mark); i++) mark = `\ue000${i}\ue001`
  const line = withoutGroups(cleaned, groups, mark)
  const isWords = (name: string) => /\S\s+\S/.test(name)
  const isInitials = (name: string) => /^(?:\p{Lu}[.\s-]*){1,4}$/u.test(name)
  let fixed = line
    .replace(/(?:\s+and)?[,;]?\s+et\.?\s+al\b\.?$/i, ' and others')
    .replace(/\s*;\s*(?!$)/g, ' and ')
    .replace(/;$/, '')
  let isUnclear = false
  const names = fixed.split(/\s+and\s+/)
  const partsOf = (name: string) =>
    name
      .split(',')
      .map(part => part.trim())
      .filter(Boolean)
  fixed = names
    .map(name => {
      const parts = partsOf(name)
      if (parts.length < 2) return name
      if (parts.length === 2) {
        if (!parts.every(isWords) || PARTICLE.test(name)) return name
        // "Asha Verma, Ravi Kumar" are two people, "García Márquez, Gabriel
        // José" is one: the other names show how this list is written
        const others = names.filter(
          other => other !== name && other !== 'others'
        )
        if (others.some(other => partsOf(other).length > 1)) return name
        if (others.length > 0) return parts.join(' and ')
        isUnclear = true
        return name
      }
      // Asha Verma, Ravi Kumar, Neha Singh
      if (parts.every(isWords)) return parts.join(' and ')
      // King, Jr., Martin Luther
      if (parts.length === 3 && /^(?:[js]r\.?|[ivx]+)$/i.test(parts[1])) {
        return name
      }
      // Verma, A., Kumar, R.
      if (
        parts.length % 2 === 0 &&
        parts.every((part, i) => i % 2 === 0 || isInitials(part))
      ) {
        return Array.from(
          { length: parts.length / 2 },
          (_, i) => `${parts[2 * i]}, ${parts[2 * i + 1]}`
        ).join(' and ')
      }
      isUnclear = true
      return name
    })
    .join(' and ')
  if (isUnclear) return { better: undefined }
  return fixed === line
    ? null
    : { better: fixed.replaceAll(mark, () => groups.shift() ?? '') }
}

function distance(a: string, b: string, most: number) {
  if (Math.abs(a.length - b.length) > most) return most + 1
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        next[j - 1] + 1,
        row[j] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    }
    row = next
  }
  return row[b.length]
}

/** The key that was probably meant */
export function nearestKey(key: string, keys: string[]) {
  const lower = key.toLowerCase()
  const most = key.length < 6 ? 1 : 2
  let best: string | null = null
  let least = most + 1
  for (const other of keys) {
    const far = distance(lower, other.toLowerCase(), most)
    if (far < least) {
      best = other
      least = far
    }
  }
  return best
}

const TYPES = [...Object.keys(FIELDS), ...Object.keys(ALIASES)]

export function aboutOf(entry: BibEntry) {
  const authors = shortAuthors(
    valueOf(entry, 'author', 'editor', 'organization').replace(/\s+/g, ' ')
  )
  const year = plainText(valueOf(entry, 'year', 'date'), 12)
  return [authors, year].filter(Boolean).join(', ')
}

type Files = Map<string, string>

/** Everything that the window shows */
export async function checkReferences(
  files: Files,
  root: string | null,
  now: number,
  pause: Yield = () => {},
  signal?: AbortSignal
): Promise<Report> {
  const document = await readText(files, root, pause, signal)
  const cited = document && (await findCites(document, pause, signal))
  const bibPaths = [...files.keys()]
    .filter(path => /\.bib$/i.test(path))
    .sort((a, b) => a.localeCompare(b))
  const folder = (path: string) =>
    path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
  const loaded = new Set(
    (cited?.bibNames ?? []).flatMap(name => {
      const found = resolvePath(files, [folder(document!.rootPath), ''], name, [
        '.bib',
      ])
      return found ? [found] : []
    })
  )
  // a document that names none, or none that is there, may use any of them
  const isLoaded = (path: string) => loaded.size === 0 || loaded.has(path)

  const entries: BibEntry[] = []
  for (const path of bibPaths) {
    entries.push(...readBib(files.get(path)!, path))
    await pause()
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  }
  const inUse = entries.filter(entry => isLoaded(entry.path))
  const byKey = new Map<string, BibEntry>()
  for (const entry of inUse) {
    if (!byKey.has(entry.key)) byKey.set(entry.key, entry)
  }

  const findings: Finding[] = []
  const add = (
    kind: Kind,
    key: string,
    place: Place,
    about: string,
    more: Partial<Finding> = {}
  ) =>
    findings.push({
      id: `${kind}:${findings.length}`,
      kind,
      key,
      place,
      about,
      ...more,
    })

  const citesOf = new Map<string, Cite[]>()
  for (const cite of cited?.cites ?? []) {
    for (const key of new Set(cite.keys)) {
      const list = citesOf.get(key)
      if (list) list.push(cite)
      else citesOf.set(key, [cite])
    }
  }
  const parents = new Set<string>()
  for (const entry of inUse) {
    for (const key of valueOf(
      entry,
      'crossref',
      'xref',
      'xdata',
      'entryset',
      'related'
    ).split(',')) {
      if (key.trim()) parents.add(key.trim())
    }
  }
  const small = makesSmall(cited)
  const placeOf = ({ path, line }: BibEntry) => ({ path, line })
  const firstWith = new Map<string, BibEntry>()
  const others = new Map<
    BibEntry,
    { entry: BibEntry; why: 'doi' | 'title' }[]
  >()

  for (const [i, entry] of inUse.entries()) {
    if (i % 40 === 39) {
      await pause()
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    }
    const { key, type } = entry
    const place = placeOf(entry)
    const about = aboutOf(entry)
    const note = (kind: Kind, more?: Partial<Finding>) =>
      add(kind, key, place, about, more)
    if (entry.isOpen || !key) {
      note('broken')
      continue
    }
    const first = byKey.get(key)!
    if (first !== entry) {
      note('same-key', { others: [{ key, place: placeOf(first) }] })
      continue
    }
    if (ANY.has(type)) continue
    if (!TYPES.includes(type)) {
      note('type', {
        now: `@${type}`,
        better: nearestKey(type, TYPES) ?? undefined,
      })
    }
    const parent = byKey.get(valueOf(entry, 'crossref'))
    const { required, nice } = missingFields(entry, parent)
    if (required.length > 0) note('missing', { fields: required })
    if (nice.length > 0) note('nice', { fields: nice })

    const fixOf = (field: string, after: string): Fix | undefined => {
      const now = entry.fields.get(field)
      return now?.inner ? { key, field, before: now.value, after } : undefined
    }
    for (const field of ['author', 'editor']) {
      const value = valueOf(entry, field)
      const names = value && checkNames(value)
      if (names) {
        note('names', {
          now: value.replace(/\s+/g, ' '),
          better: names.better,
          fix: names.better ? fixOf(field, names.better) : undefined,
        })
      }
    }
    const year = checkYear(entry, now)
    if (year) note('year', year)
    const pages = valueOf(entry, 'pages')
    const wrong = pages && checkPages(pages)
    if (wrong) {
      note('pages', {
        now: pages,
        ...wrong,
        fix: wrong.better ? fixOf('pages', wrong.better) : undefined,
      })
    }

    const title = valueOf(entry, 'title')
    const language = valueOf(entry, 'language', 'langid')
    if (title && (!language || /english/i.test(language))) {
      const calm = calmedTitle(title)
      if (calm) {
        note('shouting', {
          now: title,
          better: calm,
          fix: fixOf('title', calm),
        })
      } else if (small && hasSmallTitle(type)) {
        const lost = lostCapitals(title)
        if (lost) {
          note('small', {
            words: lost.words,
            now: title,
            better: lost.title,
            fix: fixOf('title', lost.title),
          })
        }
      }
    }

    const doi = normalDoi(valueOf(entry, 'doi'))
    const marks = [
      ['doi', doi && `doi:${doi}`],
      ['title', workOfEntry(entry)],
    ] as const
    for (const [why, mark] of marks) {
      if (!mark) continue
      const earlier = firstWith.get(mark)
      if (!earlier) firstWith.set(mark, entry)
      else {
        const list = others.get(earlier) ?? []
        if (!list.some(other => other.entry === entry)) {
          list.push({ entry, why })
          others.set(earlier, list)
        }
      }
    }

    const isUsed =
      citesOf.has(key) ||
      cited?.listsAll ||
      cited?.listed.has(key) ||
      parents.has(key) ||
      valueOf(entry, 'ids')
        .split(',')
        .some(id => citesOf.has(id.trim()))
    if (cited && !isUsed) note('never-cited')
  }
  for (const [entry, list] of others) {
    add('twice', entry.key, placeOf(entry), aboutOf(entry), {
      why: list[0].why,
      now: plainText(valueOf(entry, 'title'), 160),
      others: list.map(({ entry }) => ({
        key: entry.key,
        place: placeOf(entry),
      })),
    })
  }

  const items = new Map<string, Cited['bibitems'][number]>()
  for (const item of cited?.bibitems ?? []) {
    const first = items.get(item.key)
    if (first) {
      add('same-key', item.key, item.place, item.text, {
        others: [{ key: item.key, place: first.place }],
      })
      continue
    }
    items.set(item.key, item)
    if (!citesOf.has(item.key)) {
      add('never-cited', item.key, item.place, item.text)
    }
  }

  const ids = new Set(
    inUse.flatMap(entry =>
      valueOf(entry, 'ids')
        .split(',')
        .map(id => id.trim())
    )
  )
  const known = [...byKey.keys(), ...items.keys()]
  for (const [key, list] of citesOf) {
    if (byKey.has(key) || items.has(key) || ids.has(key)) continue
    const outside = entries.find(entry => entry.key === key)
    const nearest = outside ? null : nearestKey(key, known)
    add('not-in-bib', key, list[0].place, '', {
      others: outside
        ? [{ key, place: placeOf(outside) }]
        : nearest
          ? [
              {
                key: nearest,
                place:
                  items.get(nearest)?.place ?? placeOf(byKey.get(nearest)!),
              },
            ]
          : undefined,
    })
  }

  const order = new Map(KINDS.map((kind, i) => [kind, i]))
  findings.sort((a, b) => order.get(a.kind)! - order.get(b.kind)!)

  return {
    hasDocument: document !== null,
    citeCount: cited?.cites.length ?? 0,
    files: bibPaths.map(path => ({
      path,
      isLoaded: isLoaded(path),
      entries: entries
        .filter(entry => entry.path === path)
        .map(entry => ({
          key: entry.key,
          doi: normalDoi(valueOf(entry, 'doi')),
          work: workOfEntry(entry),
        })),
    })),
    sources: [
      ...entries
        .filter(entry => entry.key)
        .map((entry, i) => ({
          id: `entry:${i}`,
          key: entry.key,
          about: aboutOf(entry),
          title: plainText(valueOf(entry, 'title'), 220),
          place: placeOf(entry),
          cites: isLoaded(entry.path) ? (citesOf.get(entry.key) ?? []) : [],
          isOutside: !isLoaded(entry.path),
        })),
      ...[...items.values()].map((item, i) => ({
        id: `item:${i}`,
        key: item.key,
        about: '',
        title: item.text,
        place: item.place,
        cites: citesOf.get(item.key) ?? [],
        isOutside: false,
      })),
    ],
    findings,
  }
}
