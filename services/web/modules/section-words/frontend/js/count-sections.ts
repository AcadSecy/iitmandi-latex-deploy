// The words of each part of the document, counted by the "Word count" window's
// own counter. The counter gets a copy of each file with marks at the start of
// every part, and the marks say which part a counted word belongs to. Nothing
// is counted a second way, so the sum is always that window's number.
import type { SyntaxNode } from '@lezer/common'
import type { WordCountData } from '@/features/word-count-modal/components/word-count-data'
import { countWordsInFile } from '@/features/word-count-modal/utils/count-words-in-file'
import { findPreambleExtent } from '@/features/word-count-modal/utils/find-preamble-extent'
import { maskUnprinted } from '@/features/word-count-modal/utils/mask-unprinted'
import type { Segmenters } from '@/features/word-count-modal/utils/segmenters'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import type { IncludedFileSnapshot } from '@/features/source-editor/utils/walk-included-files'
import { plainText } from '../../../project-map/frontend/js/latex-scan'

/** As the "Word count" window calls them */
export const WORD_KINDS = [
  'text',
  'headers',
  'abstract',
  'captions',
  'footnotes',
  'other',
] as const
export type WordKind = (typeof WORD_KINDS)[number]
export type KindWords = Record<WordKind, number>

const KIND_OF: Partial<Record<keyof WordCountData, WordKind>> = {
  textWords: 'text',
  headWords: 'headers',
  abstractWords: 'abstract',
  captionWords: 'captions',
  footnoteWords: 'footnotes',
  otherWords: 'other',
}

/**
 * front: what comes before the first heading. rest: words that could not be
 * given to any part.
 */
type PartType = 'front' | 'heading' | 'abstract' | 'acknowledgements' | 'rest'

export type Part = {
  type: PartType
  /** 0 part, 1 chapter, 2 section, 3 subsection, 4 subsubsection */
  level: number
  title: string
  path: string
  /** counted from 1 */
  line: number
  /** the words of this part alone, without the headings below it */
  own: KindWords
}

export type SectionCount = { rootPath: string; parts: Part[]; total: KindWords }

type Yield = () => Promise<void> | void

const LEVELS: Record<string, number> = {
  Book: 0,
  Part: 0,
  Chapter: 1,
  Section: 2,
  SubSection: 3,
  SubSubSection: 4,
}
// Environments that print a heading of their own
const PART_ENVS: Record<string, PartType> = {
  abstract: 'abstract',
  acknowledgement: 'acknowledgements',
  acknowledgements: 'acknowledgements',
  acknowledgment: 'acknowledgements',
  acknowledgments: 'acknowledgements',
  frontchapter: 'heading',
}

// More files than this are files that include each other over and over
const MAX_VISITS = 5000

export const noWords = (): KindWords => ({
  text: 0,
  headers: 0,
  abstract: 0,
  captions: 0,
  footnotes: 0,
  other: 0,
})

type Point = { at: number } & (
  | { type: 'heading'; level: number; title: string; line: number }
  | {
      type: 'env-start'
      part: PartType
      level: number
      title: string
      line: number
    }
  | { type: 'env-end' }
  | { type: 'include'; end: number; resume: boolean }
  | { type: 'resume' }
)

// Characters for private use, so that no text can hold a mark by chance
const OPEN = '\uE0F0'
const CLOSE = '\uE0F1'
const MARK = new RegExp(` ?${OPEN}(\\d+)${CLOSE}`, 'g')
const INCLUDE_MARK = new RegExp(`^${OPEN}(\\d+)${CLOSE}`)

/** A mark in each kind of text that the counter keeps apart */
const markText = (id: number) => {
  const mark = `${OPEN}${id}${CLOSE}`
  return ` \\relax{${mark}}\\caption{${mark}}\\footnote{${mark}}\\thanks{${mark}}\\subparagraph{${mark}}\\relax{}`
}

const RUNNING_TEXT =
  /^(?:LaTeX|Text|Content|KnownEnvironment|DocumentEnvironment|Environment|FigureEnvironment|ListEnvironment|TableEnvironment|Book|Part|Chapter|Section|SubSection|SubSubSection|Paragraph|SubParagraph|Group|Command|KnownCommand|Input|Include|Subfile)$/

/** Whether a mark, which holds a heading, is allowed at this place */
function inRunningText(node: SyntaxNode) {
  for (let at: SyntaxNode | null = node; at; at = at.parent) {
    if (!RUNNING_TEXT.test(at.type.name)) return false
  }
  return true
}

function findPoints(source: string): Point[] {
  const content = maskUnprinted(source)
  const tree = LaTeXLanguage.parser.parse(content)
  const points: Point[] = []

  let line = 1
  let counted = 0
  const lineAt = (at: number) => {
    for (; counted < at; counted++) {
      if (content.charCodeAt(counted) === 10) line++
    }
    return line
  }
  const inside = (node: SyntaxNode | null | undefined) =>
    node ? source.slice(node.from + 1, node.to - 1) : ''

  const preamble = findPreambleExtent(tree).to
  let start = preamble
  const ends: Point[] = []
  tree.iterate({
    enter(nodeRef) {
      const { name } = nodeRef.type
      const { node } = nodeRef
      if (name === 'Comment') {
        if (
          /^%+TC:\s*endignore/i.test(content.slice(node.from, node.to)) &&
          node.parent &&
          inRunningText(node.parent)
        ) {
          points.push({ type: 'resume', at: node.to })
        }
        return false
      }
      if (name === 'Maketitle' && node.from === preamble) {
        start = node.to
        return false
      }
      if (
        /^(?:NewCommand|RenewCommand|Def|NewEnvironment|RenewEnvironment)$/.test(
          name
        )
      ) {
        return false
      }
      if (name in LEVELS) {
        const command = node.getChild('SectioningCommand')
        const title = command?.getChild('SectioningArgument')
        if (!command || !title) return
        points.push({
          type: 'heading',
          at: node.from,
          level: LEVELS[name],
          title: plainText(inside(title)),
          line: lineAt(node.from),
        })
        return
      }
      if (/^(?:Input|Include|Subfile)Argument$/.test(name)) {
        const path =
          node.getChild('FilePathArgument')?.getChild('LiteralArgContent') ??
          node
            .getChild('BareFilePathArgument')
            ?.getChild('SpaceDelimitedLiteralArgContent')
        if (path) {
          points.push({
            type: 'include',
            at: path.from,
            end: node.to,
            resume: inRunningText(node.parent!),
          })
        }
        return false
      }
      if (name === 'Environment') {
        const begin = node.getChild('BeginEnv')
        const envName = begin?.getChild('EnvNameGroup')?.getChild('EnvName')
        const env =
          envName && content.slice(envName.from, envName.to).replace(/\*$/, '')
        const part = env && Object.hasOwn(PART_ENVS, env) && PART_ENVS[env]
        const body = node.getChild('Content')
        if (!begin || !part || !node.parent || !inRunningText(node.parent)) {
          return
        }
        points.push({
          type: 'env-start',
          part,
          level: 1,
          at: body?.from ?? begin.to,
          title:
            part === 'heading'
              ? plainText(inside(begin.getChild('TextArgument')))
              : '',
          line: lineAt(node.from),
        })
        ends.push({ type: 'env-end', at: node.to })
      }
    },
  })
  points.push({ type: 'resume', at: start })
  return (
    [...points, ...ends]
      .map((point, index) => ({ point, index }))
      // What ends at a place comes before what starts there
      .sort(
        (a, b) =>
          a.point.at - b.point.at ||
          Number(b.point.type === 'env-end') -
            Number(a.point.type === 'env-end') ||
          Number(b.point.type === 'resume') -
            Number(a.point.type === 'resume') ||
          a.index - b.index
      )
      .map(({ point }) => point)
  )
}

type Visit = {
  path: string
  points: { point: Point; id: number }[]
  included: Map<number, Visit>
}

/** Puts the marks in and remembers which file was read from where */
class MarkingSnapshot implements IncludedFileSnapshot {
  root: Visit | null = null
  private nextId = 1
  private visits = 0
  private points = new Map<string, Point[]>()
  private owners = new Map<number, Visit>()
  private cameFrom = 0

  constructor(private files: IncludedFileSnapshot) {}

  locateFile(path: string, base: string) {
    const mark = INCLUDE_MARK.exec(path)
    this.cameFrom = mark ? Number(mark[1]) : 0
    return this.files.locateFile(mark ? path.slice(mark[0].length) : path, base)
  }

  getDocContents(path: string) {
    const content = this.files.getDocContents(path)
    if (!content || ++this.visits > MAX_VISITS) return null
    let points = this.points.get(path)
    if (!points) {
      points = findPoints(content)
      this.points.set(path, points)
    }
    const visit: Visit = { path, points: [], included: new Map() }
    this.owners.get(this.cameFrom)?.included.set(this.cameFrom, visit)
    this.root ??= visit

    const inserts: { at: number; text: string }[] = []
    for (const point of points) {
      const id = this.nextId++
      visit.points.push({ point, id })
      if (point.type === 'include') {
        this.owners.set(id, visit)
        inserts.push({ at: point.at, text: `${OPEN}${id}${CLOSE}` })
        // What follows belongs to the last heading of the included file
        if (point.resume) {
          const after = this.nextId++
          visit.points.push({
            point: { type: 'resume', at: point.end },
            id: after,
          })
          inserts.push({ at: point.end, text: markText(after) })
        }
      } else {
        inserts.push({ at: point.at, text: markText(id) })
      }
    }
    inserts.sort((a, b) => a.at - b.at)
    let text = ''
    let from = 0
    for (const insert of inserts) {
      text += content.slice(from, insert.at) + insert.text
      from = insert.at
    }
    return text + content.slice(from)
  }
}

/** The same snapshot, but it gives up on files that include each other */
function limited(files: IncludedFileSnapshot): IncludedFileSnapshot {
  let visits = 0
  return {
    locateFile: (path, base) => files.locateFile(path, base),
    getDocContents: path =>
      ++visits > MAX_VISITS ? null : files.getDocContents(path),
  }
}

const emptyData = (): WordCountData => ({
  encode: 'ascii',
  textWords: 0,
  textCharacters: 0,
  headWords: 0,
  headCharacters: 0,
  abstractWords: 0,
  abstractCharacters: 0,
  captionWords: 0,
  captionCharacters: 0,
  footnoteWords: 0,
  footnoteCharacters: 0,
  outside: 0,
  otherWords: 0,
  otherCharacters: 0,
  headers: 0,
  elements: 0,
  mathInline: 0,
  mathDisplay: 0,
  errors: 0,
  messages: '',
})

const noCharacters: Segmenters['character'] = {
  segment: () => [][Symbol.iterator](),
}

/** The number that the "Word count" window shows for each kind of text */
function countAll(
  files: IncludedFileSnapshot,
  rootPath: string,
  segmenters: Segmenters
): KindWords {
  const data = emptyData()
  countWordsInFile(data, limited(files), rootPath, '/', {
    word: segmenters.word,
    character: noCharacters,
  })
  const total = noWords()
  for (const [key, kind] of Object.entries(KIND_OF)) {
    total[kind] = data[key as 'textWords']
  }
  return total
}

export async function countSections(
  files: IncludedFileSnapshot,
  rootPath: string,
  segmenters: Segmenters,
  pause: Yield = () => {}
): Promise<SectionCount> {
  const total = countAll(files, rootPath, segmenters)
  await pause()

  const marking = new MarkingSnapshot(files)
  const counted = new Map<number, KindWords>()
  let mark = 0
  // The counter adds one right after it was given a word
  const data = new Proxy(emptyData(), {
    set(target, key, value) {
      const kind = KIND_OF[key as keyof WordCountData]
      if (kind && value > target[key as 'textWords']) {
        let words = counted.get(mark)
        if (!words) counted.set(mark, (words = noWords()))
        words[kind]++
      }
      return Reflect.set(target, key, value)
    },
  })
  countWordsInFile(data, marking, rootPath, '/', {
    word: {
      *segment(text: string) {
        const starts: { at: number; id: number }[] = []
        let removed = 0
        const clean = text.replace(MARK, (found, id, at) => {
          starts.push({ at: at - removed, id: Number(id) })
          removed += found.length
          return ''
        })
        let next = 0
        let at = 0
        mark = 0
        for (const segment of segmenters.word.segment(clean)) {
          // Only Intl.Segmenter leaves nothing out
          const index = (segment as { index?: number }).index
          at = index ?? clean.indexOf(segment.segment, at)
          while (next < starts.length && starts[next].at <= at) {
            mark = starts[next++].id
          }
          yield segment
          at += segment.segment.length
        }
      },
    },
    character: noCharacters,
  })
  await pause()

  const parts: Part[] = []
  const front: Part = {
    type: 'front',
    level: 1,
    title: '',
    path: rootPath,
    line: 1,
    own: noWords(),
  }
  const give = (part: Part, id: number) => {
    const words = counted.get(id)
    if (!words) return
    for (const kind of WORD_KINDS) part.own[kind] += words[kind]
  }
  give(front, 0)
  const walk = (visit: Visit, current: Part): Part => {
    const around: Part[] = []
    for (const { point, id } of visit.points) {
      switch (point.type) {
        case 'heading':
        case 'env-start':
          if (point.type === 'env-start') around.push(current)
          current = {
            type: point.type === 'heading' ? 'heading' : point.part,
            level: point.level,
            title: point.title,
            path: visit.path,
            line: point.line,
            own: noWords(),
          }
          parts.push(current)
          break
        case 'env-end':
          current = around.pop() ?? current
          break
        case 'include': {
          const file = visit.included.get(id)
          if (file) current = walk(file, current)
        }
      }
      give(current, id)
    }
    return current
  }
  if (marking.root) walk(marking.root, front)
  if (sum(front.own) > 0) parts.unshift(front)

  // The marks must never change a number. If broken LaTeX makes them, the
  // total of the "Word count" window stays right and the difference is shown.
  const rest: Part = { ...front, type: 'rest', own: noWords() }
  for (const kind of WORD_KINDS) {
    let missing = total[kind]
    for (const part of parts) missing -= part.own[kind]
    for (const part of [...parts].sort((a, b) => b.own[kind] - a.own[kind])) {
      if (missing >= 0) break
      const less = Math.min(-missing, part.own[kind])
      part.own[kind] -= less
      missing += less
    }
    rest.own[kind] = missing
  }
  if (sum(rest.own) > 0) parts.push(rest)
  return { rootPath, parts, total }
}

export const sum = (
  words: KindWords,
  kinds: readonly WordKind[] = WORD_KINDS
) => kinds.reduce((all, kind) => all + words[kind], 0)
