// Everything that can be seen in the project's text alone. Read once when the
// window opens; what the last compile says is added in findings.ts.
import {
  readDocument,
  type DocumentMap,
  type MapNode,
  type Place,
  type Yield,
} from '../../../project-map/frontend/js/read-document'
import { plainText } from '../../../project-map/frontend/js/latex-scan'
import {
  argumentAt,
  groupEnd,
  readText,
  skipSpace,
  type DocumentText,
} from './document-text'
import {
  findLeftovers,
  findPrintedNotes,
  noteInComment,
  type Leftover,
} from './leftovers'

export type Spot = { place: Place; text: string }

export type FigureGap = 'caption' | 'mention' | 'label'

export type Report = {
  rootPath: string
  /** nothing between \begin{document} and \end{document} */
  isEmpty: boolean
  kind: 'paper' | 'slides'
  words: number
  title: { text: string; place: Place } | null
  author: string
  date: { text: string } | 'today' | 'none' | null
  hasTitlePage: boolean
  /** a title page that LaTeX or the portal's own class makes */
  knownTitlePage: boolean
  titlePagePlace: Place | null
  abstract: { words: number; place: Place } | null
  expectsAbstract: boolean
  leftovers: (Spot & { kind: Leftover['kind'] })[]
  notes: (Spot & { kind: 'comment' | 'todo' | 'list' | 'missing-figure' })[]
  settings: (Spot & { kind: 'includeonly' | 'draft' | 'watermark' | 'marks' })[]
  emptySections: Spot[]
  /** \label with the same key: all places of each */
  repeatedLabels: { key: string; places: Place[] }[]
  missingReferences: { key: string; places: Place[] }[]
  missingCitations: { key: string; places: Place[] }[]
  /** "Figure ??" that somebody typed */
  typedQuestions: Spot[]
  figures: (Spot & {
    kind: 'figure' | 'table'
    id: string
    gaps: FigureGap[]
  })[]
  figureCount: number
  missingPictures: (Spot & { otherCase: string | null })[]
  missingParts: Spot[]
  lineAt: (place: Place) => string
  /** the file whose text has one of these words from this line on */
  fileWith: (words: string[], line: number, likely: string) => string
}

const PICTURES = [
  '.pdf',
  '.png',
  '.jpg',
  '.mps',
  '.jpeg',
  '.jbig2',
  '.jb2',
  '.PDF',
  '.PNG',
  '.JPG',
  '.JPEG',
  '.JBIG2',
  '.JB2',
  '.eps',
  '.EPS',
  '.ps',
  '.svg',
  '.bmp',
  '.BMP',
]

const short = (text: string, max = 110) => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

const folderOf = (path: string) =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

function join(folder: string, path: string) {
  const parts: string[] = []
  for (const part of `${folder}/${path}`.split('/')) {
    if (part === '..') {
      if (parts.pop() === undefined) return null
    } else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

const samePlace = (a: Place, b: Place) => a.path === b.path && a.line === b.line

// ---------------------------------------------------------------- headings

const HEADING =
  /\\(part|addpart|chapter|addchap|section|addsec|subsection|subsubsection)(?![a-zA-Z@])/g
const LEVELS: Record<string, number> = {
  part: 0,
  addpart: 0,
  chapter: 1,
  addchap: 1,
  section: 2,
  addsec: 2,
  subsection: 3,
  subsubsection: 4,
}

type Heading = { pos: number; end: number; level: number; title: string }

function readHeadings(doc: DocumentText) {
  const headings: Heading[] = []
  for (const match of doc.plain.matchAll(HEADING)) {
    if (match.index < doc.bodyStart) continue
    const title = argumentAt(doc.plain, match.index + match[0].length)
    if (!title) continue
    headings.push({
      pos: match.index,
      end: title.end,
      level: LEVELS[match[1]],
      title: plainText(title.text),
    })
  }
  return headings
}

// What a section may hold and still be empty
const NO_CONTENT =
  /\\(?:label|vspace|hspace|addcontentsline|addtocontents|markboth|markright|thispagestyle|pagestyle|setcounter|setlength)\*?\s*(?:\[[^\]]*\]\s*)?(?:\{[^{}]*\}\s*)*|\\(?:newpage|clearpage|cleardoublepage|pagebreak|noindent|par|centering|bigskip|medskip|smallskip|vfill|appendix|backmatter|mainmatter|frontmatter|FloatBarrier|null|phantomsection|relax|maketitle)(?![a-zA-Z@])|\\end\s*\{document\}|[\s~{}]+|\\\\/g

function findEmptySections(doc: DocumentText, headings: Heading[]) {
  const empty: Spot[] = []
  headings.forEach((heading, index) => {
    const next = headings[index + 1]
    // "Chapter 2" that goes straight on with "2.1" is fine
    if (next && next.level > heading.level) return
    if (/^\s*$/.test(heading.title)) return
    const until = next?.pos ?? doc.plain.length
    const inside = doc.plain.slice(
      heading.end,
      Math.min(until, heading.end + 4000)
    )
    if (inside.replace(NO_CONTENT, '') !== '') return
    empty.push({ place: doc.placeAt(heading.pos), text: heading.title })
  })
  return empty
}

// ---------------------------------------------------------------- abstract

const countWords = (latex: string) => {
  const text = latex
    .replace(/\\(?:begin|end)\s*\{[^{}]*\}(?:\[[^\]]*\])?/g, ' ')
    .replace(
      /\\(?:[a-zA-Z]*cite[a-zA-Z]*|[a-zA-Z]*ref|label|vspace|hspace|setlength|setstretch|fontsize|addcontentsline|markboth|thispagestyle|pagestyle|input)\*?\s*(?:\[[^\]]*\]\s*)*(?:\{[^{}]*\}\s*)*/g,
      ' '
    )
    .replace(/\$[^$]{0,500}\$|\\\([\s\S]{0,500}?\\\)/g, ' x ')
    .replace(/\\(?:[a-zA-Z@]+|[\s\S])/g, ' ')
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’.,-]*/gu) ?? []).length
}

const ABSTRACT_NAME =
  /^(?:(?:english |thesis |extended )?abstract|summary|synopsis|सार|सारांश|resumen|résumé|zusammenfassung|kurzfassung)$/i
// The words after them are no part of the abstract
const KEYWORDS =
  /\\(?:keywords|begin\s*\{(?:keywords|IEEEkeywords|keyword)\})|(?:\\(?:textbf|textit|emph|textsc)\s*\{\s*|\{\\(?:bfseries|itshape|bf|it)\s+)?(?:Key\s?words|Index Terms)\b/i

function findAbstract(doc: DocumentText, headings: Heading[]) {
  const { plain } = doc
  const own = (from: number, to: number) => {
    const body = plain.slice(from, to)
    const keywords = KEYWORDS.exec(body)
    return countWords(keywords ? body.slice(0, keywords.index) : body)
  }
  const begin = /\\begin\s*\{([aA]bstract\*?|synopsis)\}/.exec(plain)
  if (begin) {
    const from = begin.index + begin[0].length
    const end = plain.indexOf(`\\end{${begin[1]}}`, from)
    return {
      words: own(from, end < 0 ? from : end),
      place: doc.placeAt(begin.index),
    }
  }
  // Classes of publishers and of other institutes: \abstract{...}
  for (const match of plain.matchAll(/\\abstract(?![a-zA-Z@])/g)) {
    const group = argumentAt(plain, match.index + match[0].length)
    if (group) {
      return {
        words: own(group.start + 1, group.end - 1),
        place: doc.placeAt(match.index),
      }
    }
  }
  const index = headings.findIndex(h => ABSTRACT_NAME.test(h.title.trim()))
  if (index >= 0) {
    return {
      words: own(headings[index].end, headings[index + 1]?.pos ?? plain.length),
      place: doc.placeAt(headings[index].pos),
    }
  }
  // \begin{frontchapter}{Abstract} and the like
  for (const match of plain.matchAll(
    /\\begin\s*\{([a-zA-Z]+\*?)\}\s*(?:\[[^\]]*\]\s*)?\{([^{}]{3,40})\}/g
  )) {
    if (!ABSTRACT_NAME.test(match[2].trim())) continue
    const from = match.index + match[0].length
    const end = plain.indexOf(`\\end{${match[1]}}`, from)
    return {
      words: own(from, end < 0 ? from : end),
      place: doc.placeAt(match.index),
    }
  }
  // "\begin{center}\textbf{Abstract}\end{center}" and everything else that
  // prints the word on a line of its own: there is one, its end is not known
  const bold =
    /\\(?:textbf|textsc|centerline|MakeUppercase|(?:bf|bfseries|Large|large|LARGE|huge|Huge))\s*\{?\s*(?:\\[a-zA-Z]+\s*\{?\s*)*abstract\b/i.exec(
      plain
    )
  return bold ? { words: -1, place: doc.placeAt(bold.index) } : null
}

// -------------------------------------------------------------- title page

const KNOWN_CLASS =
  /^(?:(?:ext)?article|(?:ext)?report|(?:ext)?book|scr(?:artcl|reprt|book)|memoir|amsart|amsbook|IEEEtran|beamer|tikzposter|iitmandi-thesis)$/

function readTitle(doc: DocumentText, documentClass: string) {
  const { plain } = doc
  const command = (names: string) => {
    const pattern = new RegExp(`\\\\(?:${names})(?![a-zA-Z@])`, 'g')
    let last: { text: string; pos: number } | null = null
    for (const match of plain.matchAll(pattern)) {
      const group = argumentAt(plain, match.index + match[0].length)
      if (group) last = { text: group.text, pos: match.index }
    }
    return last as { text: string; pos: number } | null
  }
  const title = command('title')
  const author = command('author')
  const date = command('date|submitted')
  const page = /\\(?:maketitle|titlepage)(?![a-zA-Z@])/.exec(
    plain.slice(doc.bodyStart)
  )
  const standard = KNOWN_CLASS.test(documentClass)
  return {
    title: title && {
      text: plainText(title.text.replace(/\\\\(?:\[[^\]]*\])?/g, ' ')).replace(
        /\s+/g,
        ' '
      ),
      place: doc.placeAt(title.pos),
    },
    author: author
      ? plainText(
          author.text
            .replace(/\\(?:thanks|footnote|inst)\s*\{[^{}]*\}/g, '')
            .replace(/\\\\(?:\[[^\]]*\])?|\\and(?![a-zA-Z])/g, ', ')
        )
          .replace(/(?:\s*,)+\s*$|(?:,\s*)+(?=,)/g, '')
          .replace(/\s+/g, ' ')
          .replace(/ ,/g, ',')
          .trim()
      : '',
    date: date
      ? /^\s*$/.test(date.text)
        ? ('none' as const)
        : /\\today/.test(date.text)
          ? ('today' as const)
          : { text: plainText(date.text) }
      : page && standard && !/iitmandi|poster/.test(documentClass)
        ? ('today' as const)
        : null,
    hasTitlePage: page != null,
    knownTitlePage: standard && !/\\begin\s*\{titlepage\}/.test(plain),
    titlePagePlace: page ? doc.placeAt(doc.bodyStart + page.index) : null,
  }
}

// ---------------------------------------------------------------- settings

const options = (text: string | undefined) =>
  (text ?? '').split(',').map(option => option.replace(/\s+/g, ''))

function findSettings(doc: DocumentText) {
  const found: Report['settings'] = []
  const head = doc.plain.slice(0, doc.bodyStart || doc.plain.length)
  const add = (
    kind: Report['settings'][number]['kind'],
    pos: number,
    text: string
  ) => found.push({ kind, place: doc.placeAt(pos), text: short(text, 80) })

  const wanted = Array.from(doc.parts, part => part.replace(/\.tex$/, ''))
  for (const match of head.matchAll(/\\includeonly(?![a-zA-Z@])\s*\{/g)) {
    const end = groupEnd(head, match.index + match[0].length - 1)
    if (end < 0) continue
    const text = head.slice(match.index, end)
    const kept = text
      .slice(match[0].length, -1)
      .split(',')
      .map(part => part.trim().replace(/\.tex$/, ''))
    if (wanted.some(part => !kept.includes(part))) {
      add('includeonly', match.index, text)
    }
  }
  for (const match of head.matchAll(
    /\\(documentclass|usepackage|RequirePackage|PassOptionsToPackage|PassOptionsToClass)\s*(?:\[([^\]]*)\]|\{([^{}]*)\})?\s*\{([^{}]*)\}/g
  )) {
    const names = match[4].split(',').map(name => name.trim())
    const own = options(match[2] ?? match[3])
    if (
      own.some(option => /^draft(?:=true)?$/.test(option)) &&
      (match[1].includes('lass') ||
        names.some(name => /^(?:graphicx?|hyperref)$/.test(name)))
    ) {
      add('draft', match.index, match[0])
    } else if (
      names.some(name => /^(?:draftwatermark|draftcopy)$/.test(name)) &&
      !own.some(option => /^(?:final|nostamp|stamp=false)$/.test(option))
    ) {
      add('watermark', match.index, match[0])
    } else if (
      names.some(name => /^(?:showkeys|showlabels|showframe)$/.test(name))
    ) {
      if (!own.includes('final')) add('marks', match.index, match[0])
    } else if (
      names.includes('geometry') &&
      own.some(o => /^showframe(?:=true)?$/.test(o))
    ) {
      add('marks', match.index, match[0])
    }
  }
  const rule = /\\overfullrule\s*=?\s*([1-9][\d.]*\s*[a-z]{2})/.exec(head)
  if (rule) add('marks', rule.index, rule[0])
  return found
}

// ---------------------------------------------------------------- pictures

function findMissingPictures(
  doc: DocumentText,
  allPaths: ReadonlySet<string>
): Report['missingPictures'] {
  const lower = new Map<string, string>()
  for (const path of allPaths) lower.set(path.toLowerCase(), path)
  const rootFolder = folderOf(doc.rootPath)
  let graphicFolders: string[] = []
  let svgFolders: string[] = []
  const missing: Report['missingPictures'] = []
  for (const match of doc.plain.matchAll(
    /\\(graphicspath|svgpath|includegraphics|includesvg|includepdf)(?![a-zA-Z@])/g
  )) {
    const group = argumentAt(doc.plain, match.index + match[0].length)
    if (!group) continue
    if (match[1].endsWith('path')) {
      const list = Array.from(group.text.matchAll(/\{([^{}]*)\}/g), item =>
        item[1].trim()
      )
      if (match[1] === 'svgpath') svgFolders = list
      else graphicFolders = list
      continue
    }
    const name = group.text.replace(/^\s*"(.*)"\s*$/, '$1').trim()
    // The name comes from a command, or is no name at all
    if (!name || /[\\#{}$~]/.test(name) || /^(?:https?:|\/)/.test(name))
      continue
    if (/^example-(?:image|grid)/.test(name)) continue
    const place = doc.placeAt(match.index)
    const folders = match[1] === 'includesvg' ? svgFolders : graphicFolders
    const candidates: string[] = []
    for (const folder of [
      rootFolder,
      ...folders.map(f => `${rootFolder}/${f}`),
      folderOf(place.path),
    ]) {
      const joined = join(folder, name)
      if (joined)
        candidates.push(joined, ...PICTURES.map(ending => joined + ending))
    }
    if (candidates.some(path => allPaths.has(path))) continue
    if (
      missing.some(item => item.text === name && samePlace(item.place, place))
    )
      continue
    const other = candidates.find(path => lower.has(path.toLowerCase()))
    missing.push({
      place,
      text: name,
      otherCase: other ? lower.get(other.toLowerCase())! : null,
    })
  }
  return missing
}

// -------------------------------------------------- labels, figures, tables

function findLabels(doc: DocumentText) {
  const places = new Map<string, Place[]>()
  for (const match of doc.plain.matchAll(/\\label\s*\{([^{}\\#]+)\}/g)) {
    if (match.index < doc.bodyStart) continue
    const key = match[1].trim()
    const place = doc.placeAt(match.index)
    const known = places.get(key)
    if (!known) places.set(key, [place])
    else if (!known.some(other => samePlace(other, place))) known.push(place)
  }
  return places
}

/** "Figures 2 to 5", written with the first and the last label */
function findRanges(doc: DocumentText) {
  const ranges: [string, string][] = []
  for (const match of doc.plain.matchAll(
    /\\[a-zA-Z]*refrange\*?\s*\{([^{}]*)\}\s*\{([^{}]*)\}|ref\*?\s*\{([^{}]*)\}\)?\s*(?:--?-?|–|to|until|through|और|से)[\s~]*(?:(?:Figure|Fig\.|Table)s?[\s~]*)?\(?\\[a-zA-Z]*ref\*?\s*\{([^{}]*)\}/g
  )) {
    ranges.push([(match[1] ?? match[3]).trim(), (match[2] ?? match[4]).trim()])
  }
  return ranges
}

function findFigures(
  doc: DocumentText,
  map: DocumentMap,
  lineAt: Report['lineAt']
) {
  const nodes = map.nodes.filter(
    (node): node is MapNode & { place: Place } =>
      (node.kind === 'figure' || node.kind === 'table') && node.place != null
  )
  const mentioned = new Set<MapNode>(nodes.filter(node => node.mentions > 0))
  const withKey = new Map<string, MapNode>()
  for (const node of nodes)
    for (const key of node.labels) withKey.set(key, node)
  for (const [from, to] of findRanges(doc)) {
    const first = withKey.get(from)
    const last = withKey.get(to)
    if (!first || !last || first.kind !== last.kind) continue
    nodes
      .slice(
        nodes.findIndex(node => node === first),
        nodes.findIndex(node => node === last) + 1
      )
      .filter(node => node.kind === first.kind)
      .forEach(node => mentioned.add(node))
  }
  // A command that this reader does not know may still hold the key
  const keysUsed = new Set<string>()
  for (const match of doc.text.matchAll(
    /\\(label\s*)?[a-zA-Z@]+\*?\s*(?:\[[^\]]{0,500}\]\s*)?\{([^{}\\]{1,300})\}/g
  )) {
    if (match[0].startsWith('\\label')) continue
    for (const key of match[2].split(',')) keysUsed.add(key.trim())
  }
  // "Figure 3", written by hand
  const byHand = {
    figure:
      /\b(?:Figures?|Figs?\.?|fig(?:ure)?s?\.?)[\s~]*(?:\\,)?\(?[A-Z]?\.?\d|चित्र[\s~]*\d/.test(
        doc.plain
      ),
    table:
      /\b(?:Tables?|Tabs?\.|tables?)[\s~]*(?:\\,)?\(?[A-Z]?\.?\d|(?:तालिका|सारणी)[\s~]*\d/.test(
        doc.plain
      ),
  }

  const list: Report['figures'] = []
  for (const node of nodes) {
    const kind = node.kind as 'figure' | 'table'
    const line = lineAt(node.place)
    // Long tables and bare blocks are often used for lists and for layout
    const isLayout = /\{(?:longtable|longtblr|threeparttable)\*?\}/.test(line)
    const onTitlePage = node.parent === 'document:0'
    const gaps: FigureGap[] = []
    if (!node.hasCaption) {
      if (isLayout || onTitlePage) continue
      gaps.push('caption')
    }
    const isMentioned =
      mentioned.has(node) || node.labels.some(key => keysUsed.has(key))
    if (!isMentioned) {
      if (node.labels.length) gaps.push('mention')
      else if (!byHand[kind] && node.hasCaption) gaps.push('label')
    }
    if (!gaps.length) continue
    const name =
      node.title || node.labels[0] || node.images[0]?.split('/').at(-1) || ''
    list.push({
      kind,
      gaps,
      place: node.place,
      text: short(name),
      id: node.labels[0] ?? name,
    })
  }
  return { list, count: nodes.length }
}

// -------------------------------------------------------------- everything

export async function readReport(
  files: Map<string, string>,
  allPaths: ReadonlySet<string>,
  root: string | null,
  pause: Yield = () => {},
  signal?: AbortSignal
): Promise<Report | null> {
  const doc = await readText(files, root, pause, signal)
  if (!doc) return null
  const map = await readDocument(files, doc.rootPath, pause, signal)
  const step = async () => {
    await pause()
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  }

  const sources = new Map<string, string[]>()
  const lineAt = ({ path, line }: Place) => {
    let lines = sources.get(path)
    if (!lines) {
      lines = (files.get(path) ?? '').split('\n')
      sources.set(path, lines)
    }
    return lines[line - 1] ?? ''
  }

  // A paragraph that ends a file is set after LaTeX has closed the file, and
  // the log then seems to speak of the file around it
  const fileWith: Report['fileWith'] = (words, line, likely) => {
    const has = (path: string) => {
      let near = ''
      for (let i = 0; i < 8; i++)
        near += `${lineAt({ path, line: line + i })}\n`
      return words.some(word => near.includes(word))
    }
    if (!words.length || has(likely)) return likely
    return doc.paths.find(has) ?? likely
  }

  const documentClass =
    /\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/
      .exec(doc.plain)?.[1]
      .trim() ?? ''
  const isSlides = /beamer|poster|powerdot|slides/i.test(documentClass)
  const headings = readHeadings(doc)
  await step()

  // One line for the sentences of a template in one section: a list of every
  // sentence of an untouched chapter would only frighten
  const leftovers: Report['leftovers'] = []
  const sections = new Set<string>()
  for (const item of findLeftovers(doc.text)) {
    const place = doc.placeAt(item.pos)
    if (leftovers.some(other => samePlace(other.place, place))) continue
    // The same number again, as in an address of the same letter
    if (
      item.kind === 'number' &&
      leftovers.some(
        other =>
          other.kind === 'number' &&
          other.text.toLowerCase() === item.text.toLowerCase()
      )
    ) {
      continue
    }
    if (item.kind === 'sentence') {
      const section = headings.findLastIndex(h => h.pos <= item.pos)
      const id = `${section}:${place.path}`
      if (sections.has(id)) continue
      sections.add(id)
    }
    leftovers.push({ kind: item.kind, text: short(item.text), place })
  }
  await step()

  const notes: Report['notes'] = []
  for (const { text, place } of doc.remarks) {
    const note = noteInComment(text)
    if (note) notes.push({ kind: 'comment', text: short(note), place })
  }
  for (const note of findPrintedNotes(doc.plain)) {
    notes.push({
      kind: note.kind,
      text: short(plainText(note.text)),
      place: doc.placeAt(note.pos),
    })
  }
  await step()

  const typedQuestions = Array.from(
    doc.plain.matchAll(
      /(?<![\p{L}])(?:Figures?|Figs?\.|Tables?|Sections?|Sec\.|Chapters?|Equations?|Eqs?\.|Appendix|Refs?\.)[\s~]*[([]?\?\?+/gu
    ),
    match => ({
      place: doc.placeAt(match.index),
      text: match[0].replace(/[\s~]+/g, ' '),
    })
  )
  const emptySections = findEmptySections(doc, headings)
  await step()
  const labels = findLabels(doc)
  const figures = findFigures(doc, map, lineAt)
  await step()
  const missingPictures = findMissingPictures(doc, allPaths)
  await step()

  const body = doc.plain.slice(doc.bodyStart)
  const words = map.nodes[0].allWords
  const abstract = findAbstract(doc, headings)
  const title = readTitle(doc, documentClass)
  const hasChapters = headings.some(heading => heading.level === 1)
  const cites = map.nodes.filter(node => node.kind === 'paper').length

  return {
    rootPath: doc.rootPath,
    isEmpty: body.replace(NO_CONTENT, '') === '',
    kind: isSlides ? 'slides' : 'paper',
    words,
    ...title,
    abstract,
    // Assignments, letters and notes have none, and need none
    expectsAbstract:
      !isSlides &&
      title.hasTitlePage &&
      words > 300 &&
      (hasChapters
        ? !/book|memoir/i.test(documentClass)
        : cites >= 3 && headings.length >= 4),
    leftovers,
    notes,
    settings: findSettings(doc),
    emptySections,
    repeatedLabels: [...labels]
      .filter(([, places]) => places.length > 1)
      .map(([key, places]) => ({ key, places })),
    missingReferences: map.missingReferences,
    missingCitations: map.missingCitations,
    typedQuestions,
    figures: isSlides ? [] : figures.list,
    figureCount: isSlides ? 0 : figures.count,
    missingPictures,
    missingParts: doc.missingParts.map(({ name, place }) => ({
      place,
      text: name,
    })),
    lineAt,
    fileWith,
  }
}
