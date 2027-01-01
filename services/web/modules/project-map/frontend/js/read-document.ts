// Puts the files together in the order of the printed document and finds out
// what is in it and what refers to what.
import {
  emptyDefinitions,
  PART_ENVS,
  readDefinitions,
  scanLatex,
  type Definitions,
  type EnvKind,
  type ScanEvent,
} from './latex-scan'
import { scanBib, type BibEntry } from './bib-scan'

export type Kind =
  | 'document'
  | 'section'
  | 'figure'
  | 'table'
  | 'equation'
  | 'theorem'
  | 'listing'
  | 'paper'

export type Place = { path: string; line: number }

export type MapNode = {
  id: string
  kind: Kind
  /** headings: 0 part, 1 chapter, 2 section ...; -1 for everything else */
  level: number
  /** "3.2", or empty when LaTeX prints none or it cannot be known */
  number: string
  title: string
  /** the kind as the document calls it, such as "Lemma" */
  kindName: string
  labels: string[]
  place: Place | null
  /** the words of a heading's own text, and with all that is below it */
  words: number
  allWords: number
  parent: string | null
  /** the chapter, or top section, that it belongs to */
  chapter: string | null
  /** where its pictures may be, the most likely places first */
  images: string[]
  source: string
  hasCaption: boolean
  authors: string
  year: string
  /** papers: how often each is cited; others: how often they are referred to */
  mentions: number
  /** where it is mentioned first */
  firstMention: Place | null
}

export type EdgeKind = 'contains' | 'refers' | 'cites'
export type MapEdge = {
  from: string
  to: string
  kind: EdgeKind
  count: number
}

export type MissingKey = { key: string; places: Place[]; from: string }

export type DocumentMap = {
  rootPath: string | null
  title: string
  nodes: MapNode[]
  edges: MapEdge[]
  chapters: string[]
  /** entries of the .bib files that the text never cites */
  uncited: { entry: BibEntry; place: Place }[]
  missingReferences: MissingKey[]
  missingCitations: MissingKey[]
  /** .tex files that the main file never reads */
  unusedFiles: string[]
  fileCount: number
}

type Files = Map<string, string>

const MAX_DEPTH = 20
const MAX_VISITS = 2000
const FORMULA_LENGTH = 1500

function normalise(path: string) {
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') {
      if (parts.pop() === undefined) return null
    } else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

const folderOf = (path: string) =>
  path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''

export function resolvePath(
  files: { has: (path: string) => boolean },
  folders: string[],
  path: string,
  extensions: string[]
) {
  for (const folder of folders) {
    const joined = normalise(`${folder}/${path}`)
    if (!joined) continue
    for (const extension of [...extensions, '']) {
      if (files.has(joined + extension)) return joined + extension
    }
  }
  return null
}

/** The main file, when the project's settings do not say which it is */
export function guessRoot(files: Files) {
  const candidates = [...files.keys()].filter(
    path =>
      /\.(?:tex|ltx|rnw)$/i.test(path) &&
      /^[^%\n]*\\documentclass/m.test(files.get(path)!) &&
      !/^[^%\n]*\\documentclass\s*\[[^\]]*\]\s*\{subfiles\}/m.test(
        files.get(path)!
      )
  )
  return (
    candidates.sort(
      (a, b) =>
        a.split('/').length - b.split('/').length ||
        Number(!/main|thesis/i.test(a)) - Number(!/main|thesis/i.test(b)) ||
        a.localeCompare(b)
    )[0] ?? null
  )
}

const letters = (n: number) => {
  let text = ''
  for (; n > 0; n = Math.floor((n - 1) / 26)) {
    text = String.fromCharCode(65 + ((n - 1) % 26)) + text
  }
  return text
}

export type Yield = () => Promise<void> | void

/**
 * Reads the document. `pause` is awaited now and then, so that the page can
 * draw and answer in between.
 */
export async function readDocument(
  files: Files,
  root: string | null,
  pause: Yield = () => {},
  signal?: AbortSignal
): Promise<DocumentMap> {
  const checkAborted = () => {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  }
  const definitions: Definitions = emptyDefinitions()
  const texPaths = [...files.keys()].filter(path =>
    /\.(?:tex|ltx|rnw|tikz)$/i.test(path)
  )
  const rootPath = root && files.has(root) ? root : guessRoot(files)
  for (const path of files.keys()) {
    if (/\.(?:tex|ltx|rnw|sty|cls)$/i.test(path)) {
      readDefinitions(files.get(path)!, definitions)
      await pause()
      checkAborted()
    }
  }

  const scanned = new Map<string, ScanEvent[]>()
  const eventsOf = (path: string) => {
    let events = scanned.get(path)
    if (!events) {
      events = scanLatex(files.get(path)!, definitions)
      scanned.set(path, events)
    }
    return events
  }

  const starts = new Map<string, number[]>()
  const place = (path: string, pos: number): Place => {
    let lines = starts.get(path)
    if (!lines) {
      const text = files.get(path)!
      lines = [0]
      for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
        lines.push(i + 1)
      }
      starts.set(path, lines)
    }
    let low = 0
    let high = lines.length - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (lines[middle] <= pos) low = middle
      else high = middle - 1
    }
    return { path, line: low + 1 }
  }

  const nodes: MapNode[] = []
  const byId = new Map<string, MapNode>()
  const targets = new Map<string, MapNode>()
  const mentions: {
    type: 'ref' | 'cite' | 'nocite'
    key: string
    from: MapNode
    place: Place
  }[] = []
  const bibPaths: string[] = []
  let bibNamed = false
  const bibitems: { key: string; text: string; place: Place }[] = []
  let graphicFolders: string[] = []
  let unclearLabels = false
  let unclearIncludes = false

  const add = (kind: Kind, fields: Partial<MapNode>): MapNode => {
    const node: MapNode = {
      id: `${kind}:${nodes.length}`,
      kind,
      level: -1,
      number: '',
      title: '',
      kindName: '',
      labels: [],
      place: null,
      words: 0,
      allWords: 0,
      parent: null,
      chapter: null,
      images: [],
      source: '',
      hasCaption: false,
      authors: '',
      year: '',
      mentions: 0,
      firstMention: null,
      ...fields,
    }
    nodes.push(node)
    byId.set(node.id, node)
    return node
  }

  const documentNode = add('document', {
    level: -1,
    place: rootPath ? { path: rootPath, line: 1 } : null,
  })

  // Where the reading is
  const headings: MapNode[] = []
  const open: {
    env: string
    kind: EnvKind
    node: MapNode | null
    /** the labelled formulas of an equation environment */
    formulas: MapNode[]
    from: number
    path: string
  }[] = []
  /** figures that only have the caption of a part so far */
  const namedByPart = new Set<MapNode>()
  let inBody = false
  let documentClass = ''
  let title = ''
  let numbersOn = true
  let inAppendix = false
  let hasChapters = false
  const counters = [0, 0, 0, 0, 0]
  const floats: Record<string, number> = {}

  const heading = () => headings.at(-1) ?? documentNode
  const innermost = () => {
    for (let i = open.length - 1; i >= 0; i--) {
      if (open[i].node) return open[i].node!
    }
    return heading()
  }
  const addTarget = (key: string, node: MapNode) => {
    node.labels.push(key)
    if (!targets.has(key)) targets.set(key, node)
  }
  const floatNumber = (counter: string) => {
    floats[counter] = (floats[counter] ?? 0) + 1
    const chapter = hasChapters ? headings.find(h => h.level === 1) : undefined
    if (!hasChapters) return String(floats[counter])
    return chapter?.number ? `${chapter.number}.${floats[counter]}` : ''
  }

  const active = new Set<string>()
  const used = new Set<string>()
  let visits = 0
  let documentEnded = false

  const walk = async (path: string, depth: number) => {
    checkAborted()
    // files that each input the next one twice would double with every step
    if (active.has(path) || depth > MAX_DEPTH || visits >= MAX_VISITS) return
    visits++
    active.add(path)
    used.add(path)
    const events = eventsOf(path)
    await pause()
    checkAborted()
    const text = files.get(path)!
    const openBefore = open.length
    const inBodyBefore = inBody
    const begins = events.some(event => event.type === 'begin-document')
    // A chapter with a preamble of its own (subfiles, standalone)
    if (begins) inBody = false

    for (const event of events) {
      if (event.type === 'begin-document') {
        inBody = true
        continue
      }
      if (event.type === 'end-document') {
        if (depth === 0) documentEnded = true
        break
      }
      if (documentEnded) break
      switch (event.type) {
        case 'class':
          if (depth === 0) documentClass = event.name
          break
        case 'title':
          if (!title) title = event.text
          break
        case 'graphics-path':
          graphicFolders = event.paths
          break
        case 'unclear-labels':
          unclearLabels = true
          break
        case 'unclear-include':
          unclearIncludes = true
          break
        case 'bibliography': {
          bibNamed = true
          for (const file of event.files) {
            const found = resolvePath(
              files,
              [folderOf(rootPath ?? ''), folderOf(path), ''],
              file,
              ['.bib']
            )
            if (found && !bibPaths.includes(found)) bibPaths.push(found)
          }
          break
        }
        case 'include': {
          const found = resolvePath(
            files,
            event.base == null
              ? [folderOf(rootPath ?? ''), folderOf(path), '']
              : [
                  normalise(`${folderOf(path)}/${event.base}`) ?? '',
                  event.base,
                ],
            event.path,
            ['.tex']
          )
          if (found && /\.(?:tex|ltx|rnw|tikz|pgf|bbl)$/i.test(found)) {
            await walk(found, depth + 1)
          }
          break
        }
        default:
          if (inBody) read(event, path, text)
      }
    }
    open.length = Math.min(open.length, openBefore)
    if (begins) inBody = inBodyBefore
    active.delete(path)
  }

  const read = (event: ScanEvent, path: string, text: string) => {
    switch (event.type) {
      case 'words':
        heading().words += event.count
        break
      case 'matter':
        numbersOn = event.numbered
        break
      case 'appendix':
        inAppendix = true
        counters.fill(0, 1)
        break
      case 'heading': {
        open.length = 0
        while (headings.length && headings.at(-1)!.level >= event.level) {
          headings.pop()
        }
        if (event.level === 1) {
          hasChapters = true
          for (const counter of Object.keys(floats)) floats[counter] = 0
        }
        let number = ''
        const numbered = event.numbered && numbersOn
        if (numbered) {
          counters[event.level]++
          if (event.level > 0) counters.fill(0, event.level + 1)
          const top = hasChapters ? 1 : 2
          if (event.level === 0) number = ''
          else if (event.level >= top && event.level <= 3) {
            const own = counters.slice(top, event.level + 1)
            const above = headings.find(h => h.level === top)
            // Below a heading without a number, LaTeX's number says little
            if (event.level === top || above?.number) {
              number = own
                .map((n, i) => (i === 0 && inAppendix ? letters(n) : String(n)))
                .join('.')
            }
          }
        }
        const node = add('section', {
          level: event.level,
          number,
          title: event.title,
          place: place(path, event.pos),
          parent: heading().id,
        })
        headings.push(node)
        break
      }
      case 'begin': {
        let node: MapNode | null = null
        if (event.kind !== 'none' && event.kind !== 'equation') {
          const outer = open.find(item => item.node?.kind === event.kind)
          // A figure inside a figure is one figure
          if (event.kind === 'theorem' || !outer) {
            const bare = event.env.replace(/\*$/, '')
            const kindName =
              definitions.theorems.get(event.env) ??
              definitions.theorems.get(bare) ??
              definitions.floats.get(bare)?.name ??
              ''
            node = add(event.kind, {
              title: event.title,
              kindName,
              hasCaption: event.title !== '',
              place: place(path, event.pos),
              parent: heading().id,
            })
            if (event.label) addTarget(event.label, node)
          }
        }
        open.push({
          env: event.env,
          kind: event.kind,
          node,
          formulas: [],
          from: event.pos,
          path,
        })
        if (event.kind === 'equation' && event.label) label(event.label, event)
        break
      }
      case 'end': {
        for (let i = open.length - 1; i >= 0; i--) {
          if (open[i].env !== event.env) continue
          const { node, kind, from, formulas } = open[i]
          if (
            node &&
            kind === 'theorem' &&
            !node.title &&
            open[i].path === path
          ) {
            node.source = text.slice(from, event.pos).slice(0, 600)
          }
          if (kind === 'equation' && open[i].path === path) {
            for (const item of formulas) {
              item.source ||= formula(
                text.slice(from, event.pos),
                item.labels[0]
              )
            }
          }
          open.length = i
          break
        }
        break
      }
      case 'caption-of':
      case 'caption': {
        const index = open.findLastIndex(
          item => item.node && item.kind !== 'theorem'
        )
        let target = open[index]?.node
        const ofPart = open
          .slice(index + 1)
          .some(({ env }) => PART_ENVS.has(env.replace(/\*$/, '')))
        if (!target && event.type === 'caption-of') {
          const kind = event.env === 'table' ? 'table' : 'figure'
          target = add(kind, {
            place: place(path, event.pos),
            parent: heading().id,
          })
          // A \label right after it means this one
          open.push({
            env: `captionof ${event.env}`,
            kind,
            node: target,
            formulas: [],
            from: event.pos,
            path,
          })
        }
        if (target && !target.hasCaption) {
          target.hasCaption = true
          target.title = event.text
          target.number = floatNumber(target.kind + target.kindName)
          if (ofPart) namedByPart.add(target)
        } else if (target && !ofPart && namedByPart.delete(target)) {
          target.title = event.text
        }
        break
      }
      case 'image':
        for (let i = open.length - 1; i >= 0; i--) {
          const node = open[i].node
          if (node) {
            if (node.images.length < 4) node.images.push(event.path)
            break
          }
        }
        break
      case 'label':
        label(event.key, event)
        break
      case 'ref':
      case 'cite':
      case 'nocite':
        for (const key of event.keys) {
          mentions.push({
            type: event.type,
            key,
            from: innermost(),
            place: place(path, event.pos),
          })
        }
        break
      case 'bibitem':
        bibitems.push({
          key: event.key,
          text: event.text,
          place: place(path, event.pos),
        })
        break
    }

    function label(key: string, at: { pos: number }) {
      const inside = open.findLast(item => item.kind !== 'none')
      if (inside?.kind === 'equation') {
        const node = add('equation', {
          title: '',
          place: place(path, at.pos),
          parent: heading().id,
        })
        // The formula itself is read at the end of the environment
        inside.node = node
        inside.formulas.push(node)
        addTarget(key, node)
      } else {
        addTarget(key, innermost())
      }
    }
  }

  if (rootPath) {
    await walk(rootPath, 0)
    // A main file without \begin{document}: everything in it is text
    if (nodes.length === 1 && documentNode.words === 0 && !documentEnded) {
      const begins = eventsOf(rootPath).some(e => e.type === 'begin-document')
      if (!begins) {
        inBody = true
        await walk(rootPath, 0)
      }
    }
  } else {
    // Only parts of a document: read them one after another
    inBody = true
    const included = new Set<string>()
    for (const path of texPaths) {
      for (const event of eventsOf(path)) {
        if (event.type !== 'include') continue
        const found = resolvePath(files, [folderOf(path), ''], event.path, [
          '.tex',
        ])
        if (found) included.add(found)
      }
      await pause()
    }
    for (const path of texPaths.sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    )) {
      if (!included.has(path)) await walk(path, 1)
    }
  }

  const rootFolder = folderOf(rootPath ?? '')
  for (const node of nodes) {
    if (!node.images.length) continue
    const own = folderOf(node.place?.path ?? '')
    node.images = Array.from(
      new Set(
        node.images.flatMap(image =>
          [
            rootFolder,
            ...graphicFolders.map(f => `${rootFolder}/${f}`),
            own,
            '',
          ]
            .map(folder => normalise(`${folder}/${image}`))
            .filter((path): path is string => Boolean(path))
        )
      )
    )
  }

  // ------------------------------------------------------------ the papers

  const entries = new Map<string, { entry: BibEntry; place: Place }>()
  const lowerCase = new Map<string, string>()
  const readBibs = bibNamed
    ? bibPaths
    : [...files.keys()].filter(path => /\.bib$/i.test(path))
  for (const path of readBibs) {
    for (const entry of scanBib(files.get(path)!)) {
      if (entries.has(entry.key)) continue
      entries.set(entry.key, { entry, place: place(path, entry.pos) })
      if (!lowerCase.has(entry.key.toLowerCase())) {
        lowerCase.set(entry.key.toLowerCase(), entry.key)
      }
    }
    await pause()
  }
  for (const { key, text, place: at } of bibitems) {
    if (entries.has(key)) continue
    entries.set(key, {
      entry: {
        key,
        authors: text.length > 48 ? text.slice(0, 48).trimEnd() + '…' : text,
        year: /\b(?:1[5-9]|20)\d\d\b/.exec(text)?.[0] ?? '',
        title: text,
        pos: 0,
      },
      place: at,
    })
  }

  const edges = new Map<string, MapEdge>()
  const connect = (from: string, to: string, kind: EdgeKind) => {
    if (from === to) return
    const id = `${from}>${to}>${kind}`
    const edge = edges.get(id)
    if (edge) edge.count++
    else edges.set(id, { from, to, kind, count: 1 })
  }

  const papers = new Map<string, MapNode>()
  const alsoUsed = new Set<string>()
  let everythingUsed = false
  const missingReferences = new Map<string, MissingKey>()
  const missingCitations = new Map<string, MissingKey>()
  const miss = (
    list: Map<string, MissingKey>,
    key: string,
    at: Place,
    from: string
  ) => {
    const item = list.get(key)
    if (item) item.places.push(at)
    else list.set(key, { key, places: [at], from })
  }

  for (const mention of mentions) {
    const { key, from, place: at } = mention
    if (mention.type === 'ref') {
      const target = targets.get(key)
      if (!target) {
        miss(missingReferences, key, at, from.id)
      } else if (target !== from) {
        target.mentions++
        target.firstMention ??= at
        connect(from.id, target.id, 'refers')
      }
      continue
    }
    const known = entries.has(key) ? key : lowerCase.get(key.toLowerCase())
    if (mention.type === 'nocite') {
      if (key === '*') everythingUsed = true
      else if (known) alsoUsed.add(known)
      continue
    }
    const name = known ?? key
    let paper = papers.get(name)
    if (!paper) {
      const found = known ? entries.get(known) : undefined
      if (!found) miss(missingCitations, key, at, from.id)
      paper = add('paper', {
        title: found?.entry.title || name,
        authors: found?.entry.authors ?? '',
        year: found?.entry.year ?? '',
        labels: [name],
        place: found?.place ?? at,
        source: found ? '' : 'missing',
      })
      papers.set(name, paper)
    } else if (!known) {
      miss(missingCitations, key, at, from.id)
    }
    paper.mentions++
    paper.firstMention ??= at
    connect(from.id, paper.id, 'cites')
  }

  // ---------------------------------------------------- chapters and totals

  const contents = nodes.filter(node => node.parent)
  for (const node of contents) connect(node.parent!, node.id, 'contains')

  let top = Infinity
  if (hasChapters) {
    top = 1
  } else {
    for (const node of nodes) {
      if (node.level > 0 && node.level < top) top = node.level
    }
  }
  const chapters: string[] = []
  for (const node of nodes) {
    if (node.kind === 'section' && node.level === top) {
      node.chapter = node.id
      chapters.push(node.id)
    } else if (node.parent) {
      node.chapter = byId.get(node.parent)!.chapter
    }
  }
  // A section before the first chapter stands on its own
  for (const node of nodes) node.allWords = node.words
  for (let i = nodes.length - 1; i > 0; i--) {
    const node = nodes[i]
    if (node.kind === 'section') {
      byId.get(node.parent!)!.allWords += node.allWords
    }
  }

  if (/IEEE|revtex|beamer/i.test(documentClass)) {
    // They print Roman numbers, letters or none
    for (const node of nodes) if (node.kind === 'section') node.number = ''
  }
  documentNode.title = title

  const isPart = (path: string) =>
    /\.(?:tex|ltx|rnw)$/i.test(path) && !used.has(path)

  return {
    rootPath,
    title,
    nodes,
    edges: [...edges.values()],
    chapters,
    uncited: everythingUsed
      ? []
      : [...entries]
          .filter(([key]) => !papers.has(key) && !alsoUsed.has(key))
          .map(([, value]) => value),
    missingReferences: unclearLabels ? [] : [...missingReferences.values()],
    missingCitations: entries.size === 0 ? [] : [...missingCitations.values()],
    unusedFiles: rootPath && !unclearIncludes ? texPaths.filter(isPart) : [],
    fileCount: used.size,
  }

  function formula(source: string, key: string) {
    let body = source.replace(
      /^\\(?:begin\s*\{(?:IEEEeqnarray|alignat)\*?\}\s*\{[^{}]*\}|begin\s*\{[^{}]*\}|[a-zA-Z]+)/,
      ''
    )
    // Of a formula of several lines, the line that has the label
    if (body.split('\\label').length > 2) {
      const rows = body.split(/\\\\(?:\[[^\]]*\])?/)
      body = rows.find(row => row.includes(`{${key}}`)) ?? body
    }
    return body
      .replace(/(^|[^\\])%[^\n]*/g, '$1')
      .replace(/\\label\s*\{[^{}]*\}|\\(?:nonumber|notag)(?![a-zA-Z])/g, '')
      .trim()
      .slice(0, FORMULA_LENGTH)
  }
}
