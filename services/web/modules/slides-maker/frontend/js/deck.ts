// Turns a report into a list of slides to choose from, and picks the ones for
// a talk of some minutes.
import { escapeLatex, isBalanced, Point } from './latex-clean'
import type {
  Details,
  Equation,
  Figure,
  Report,
  Section,
  Statement,
  Table,
} from './report'

export type Line = Point & { on: boolean }

type Common = {
  id: string
  /** LaTeX */
  title: string
  /** Index of the chapter or main section it belongs to, -1 for none */
  group: number
  on: boolean
  /** How much a short talk needs it */
  weight: number
}

export type Slide = Common &
  (
    | { kind: 'title' | 'outline' | 'references' | 'end' }
    | { kind: 'points'; lines: Line[] }
    | { kind: 'list'; lines: Line[]; lead: Point | null; numbered: boolean }
    | { kind: 'figure'; figure: Figure }
    | { kind: 'table'; table: Table }
    | { kind: 'equation'; equation: Equation }
    | { kind: 'statement'; statement: Statement }
  )

export type Deck = {
  details: Details
  /** The titles of the chapters or main sections, in LaTeX */
  groups: string[]
  slides: Slide[]
}

export type Minutes = 5 | 10 | 15
export const LENGTHS: Minutes[] = [5, 10, 15]

/** Slides of each length, the first and the last one included */
const BUDGET: Record<Minutes, number> = { 5: 7, 10: 12, 15: 18 }
const LINES: Record<Minutes, number> = { 5: 3, 10: 4, 15: 4 }
/** Characters of text that one slide takes without looking full */
const ROOM = 520
const MAX_LINE = 230
const MAX_LINES = 8
const MAX_ITEMS = 7
export const MAX_SLIDES = 150

const IMPORTANT =
  /\b(?:we (?:show|propose|present|find|found|introduce|develop|designed?|built|measured?)|this (?:work|report|thesis|paper|project)|aims?|goals?|objectives?|contributions?|results?|shows?|found|improves?|increases?|decreases?|reduces?|conclude|therefore|in summary|important|main|key|because|problem)\b|\d\s?(?:\\?%|percent)/i
const ABOUT_THE_TEXT =
  /\b(?:(?:this|the (?:next|following|previous|present)) (?:chapter|section|appendix)|rest of (?:this|the)|is organi[sz]ed|are (?:listed|given|shown|described|discussed) (?:in|below)|as follows|see (?:also )?(?:chapter|section|figure|table)|will be (?:discussed|described))\b/i

const wordsIn = (title: string, pattern: RegExp) => pattern.test(title)

/** How much the heading says that its slides matter */
function headingWeight(title: string) {
  if (
    wordsIn(
      title,
      /\b(?:results?|findings|conclusions?|summary|observations)\b/i
    )
  )
    return 3
  if (
    wordsIn(
      title,
      /\b(?:introduction|aims?|objectives?|motivation|problem|abstract)\b/i
    )
  )
    return 2.5
  if (
    wordsIn(
      title,
      /\b(?:methods?|methodology|design|approach|implementation|model|proposed|procedure|theory|discussion|calculations?)\b/i
    )
  )
    return 2
  if (
    wordsIn(
      title,
      /\b(?:future|limitations?|apparatus|background|related|literature)\b/i
    )
  )
    return 1
  return 1.5
}

function lineScore(point: Point, first: boolean) {
  let score = first ? 3 : 1
  if (IMPORTANT.test(point.plain)) score += 1.5
  if (ABOUT_THE_TEXT.test(point.plain)) score -= 4
  if (point.refers) score -= 2.5
  if (point.plain.length > 170) score -= 1
  // "It is ..." and "These ..." lean on the sentence before
  if (
    /^(?:It|They|These|Those|This|He|She|Such|However|Also|Then|Thus|Hence|But|And|Moreover|Furthermore|Therefore|In contrast|On the other hand)\b/.test(
      point.plain
    )
  )
    score -= 1.5
  return score
}

/** The best sentences of a section, in their order, with some switched on */
function pickLines(section: Section, most: number): Line[] {
  const all = section.items.flatMap(item =>
    item.type === 'text'
      ? item.points.map((point, index) => ({
          point,
          score: lineScore(point, index === 0),
        }))
      : []
  )
  const order = all.map((_, index) => index)
  const best = [...order]
    .filter(index => all[index].point.plain.length <= MAX_LINE * 1.4)
    .sort((a, b) => all[b].score - all[a].score || a - b)
    .slice(0, MAX_LINES)
  const on = new Set<number>()
  let room = ROOM
  for (const index of best) {
    const { point, score } = all[index]
    if (on.size >= most) break
    if (on.size > 0 && score < 0) break
    if (
      on.size > 0 &&
      (point.plain.length > room || point.plain.length > MAX_LINE)
    )
      continue
    on.add(index)
    room -= point.plain.length
  }
  return best
    .sort((a, b) => a - b)
    .map(index => ({ ...all[index].point, on: on.has(index) }))
}

/** What the slides say of themselves, in the language of the report */
function ownWords({ details, sections }: Report) {
  const headings = [details.title, ...sections.map(({ plain }) => plain)].join(
    ''
  )
  const hindi = headings.match(/[\u0900-\u097f]/g)?.length ?? 0
  return hindi > headings.length / 2
    ? { outline: 'रूपरेखा', references: 'संदर्भ', end: 'धन्यवाद' }
    : { outline: 'Outline', references: 'References', end: 'Thank you' }
}

export function makeDeck(report: Report): Deck {
  const sections = report.sections.slice()
  const levels = sections
    .filter(({ level, plain }) => level > 0 && plain !== 'Abstract')
    .map(({ level }) => level)
  const top = Math.min(...levels, 4)
  const groups: string[] = []
  const slides: Slide[] = []
  let group = -1
  let groupTitle = ''
  let id = 0
  const add = (slide: Slide) => {
    if (slides.length < MAX_SLIDES) slides.push(slide)
  }
  const common = (title: string, weight: number): Common => ({
    id: `slide-${++id}`,
    title,
    group,
    on: false,
    weight,
  })

  const words = ownWords(report)
  add({ ...common(report.details.title, 99), kind: 'title', on: true })
  add({ ...common(words.outline, 50), kind: 'outline', on: true })

  for (const section of sections) {
    const isAbstract = section.plain === 'Abstract'
    if (section.level <= top || isAbstract) {
      if (section.level > 0 && !isAbstract && !section.aside && section.title) {
        groups.push(section.title)
        group = groups.length - 1
        groupTitle = section.plain
      } else {
        group = -1
        groupTitle = section.plain
      }
    }
    const title = section.title || report.details.title
    const aside = section.aside ? -6 : 0
    const weight =
      Math.max(headingWeight(section.plain), headingWeight(groupTitle) - 0.5) +
      aside
    const lines = pickLines(section, 4)
    const list = section.items.find(({ type }) => type === 'list')
    // one sentence that only leads to what follows makes no slide
    if (lines.length > 0) {
      // such as "The rest of this report is organised as follows."
      const empty = lines.every(({ plain }) => ABOUT_THE_TEXT.test(plain))
        ? 8
        : 0
      const thin = lines.length === 1 && section.items.length > 1
      add({
        ...common(
          title,
          weight +
            (isAbstract ? 0 : 1) -
            (thin ? 1 : 0) -
            (list && thin ? 1 : 0) -
            empty
        ),
        kind: 'points',
        lines,
      })
    }
    for (const item of section.items) {
      if (item.type === 'list' && item.points.length > 1) {
        let room = ROOM
        add({
          ...common(title, weight + 0.8),
          kind: 'list',
          lead: item.lead,
          numbered: item.numbered,
          lines: item.points.slice(0, 20).map((point, index) => {
            room -= point.plain.length
            return {
              ...point,
              on: index === 0 || (index < MAX_ITEMS && room > 0),
            }
          }),
        })
      } else if (item.type === 'figure') {
        add({
          ...common(title, weight + 1.2),
          kind: 'figure',
          figure: item.figure,
        })
      } else if (item.type === 'table') {
        add({ ...common(title, weight + 1), kind: 'table', table: item.table })
      } else if (item.type === 'equation') {
        add({
          ...common(title, weight + (item.equation.lead ? 0.5 : 0)),
          kind: 'equation',
          equation: item.equation,
        })
      } else if (item.type === 'statement') {
        add({
          ...common(title, weight + 0.4),
          kind: 'statement',
          statement: item.statement,
        })
      }
    }
  }
  group = -1
  const last: Slide[] = [
    { ...common(words.references, 40), kind: 'references', on: true },
    { ...common(words.end, 98), kind: 'end', on: true },
  ]
  return choose(
    { details: report.details, groups, slides: [...slides, ...last] },
    10
  )
}

const isContent = (slide: Slide) =>
  !['title', 'outline', 'references', 'end'].includes(slide.kind)

/**
 * Ticks the slides for a talk of some minutes: first one for each chapter,
 * the most telling chapters before the others, then the best of the rest with
 * an eye on not taking everything from one place.
 */
export function choose(deck: Deck, minutes: Minutes): Deck {
  const most = LINES[minutes]
  const on = new Set<string>()
  const content = deck.slides.filter(isContent)
  const cites = content.some(slide =>
    pointsOf(slide).some(({ cites }) => cites.length > 0)
  )
  const fixed = (minutes === 5 ? 2 : 3) + (cites ? 1 : 0)
  let left = BUDGET[minutes] - fixed

  const perGroup = new Map<number, Slide[]>()
  for (const slide of content) {
    perGroup.set(slide.group, [...(perGroup.get(slide.group) ?? []), slide])
  }
  const taken = new Map<number, number>()
  const kinds = new Map<string, number>()
  const take = (slide: Slide) => {
    on.add(slide.id)
    taken.set(slide.group, (taken.get(slide.group) ?? 0) + 1)
    kinds.set(slide.kind, (kinds.get(slide.kind) ?? 0) + 1)
    left--
  }
  const firsts = [...perGroup]
    .filter(([group]) => group !== -1 || perGroup.size === 1)
    .map(([, slides]) => {
      const textual = slides.filter(
        ({ kind }) => kind === 'points' || kind === 'list'
      )
      const best = (textual.length > 0 ? textual : slides).reduce((a, b) =>
        b.weight > a.weight ? b : a
      )
      return best
    })
    .filter(({ weight }) => weight > -2)
    .sort((a, b) => b.weight - a.weight)
  // some room stays for pictures and tables
  const shows = content.filter(
    ({ kind, weight }) => (kind === 'figure' || kind === 'table') && weight > -2
  ).length
  const room = left - Math.min(shows, Math.ceil(left / 3))
  for (const slide of firsts.slice(0, Math.max(1, room))) take(slide)

  while (left > 0) {
    let best: Slide | null = null
    let bestScore = -Infinity
    for (const slide of content) {
      if (on.has(slide.id) || slide.weight <= 0) continue
      const score =
        slide.weight -
        (taken.get(slide.group) ?? 0) * 0.6 -
        (slide.kind === 'points' ? 0 : (kinds.get(slide.kind) ?? 0) * 0.45)
      if (score > bestScore) {
        best = slide
        bestScore = score
      }
    }
    if (!best) break
    take(best)
  }

  return {
    ...deck,
    slides: deck.slides.map((slide): Slide => {
      if (slide.kind === 'outline') return { ...slide, on: minutes !== 5 }
      if (!isContent(slide)) return { ...slide, on: true }
      if (slide.kind !== 'points') return { ...slide, on: on.has(slide.id) }
      let count = 0
      return {
        ...slide,
        on: on.has(slide.id),
        // a shorter talk has shorter slides; what is off stays off
        lines: slide.lines.map(line => ({
          ...line,
          on: line.on && ++count <= most,
        })),
      }
    }),
  }
}

/** The keys of the papers that the chosen slides name, in their order */
export function citedPapers(deck: Deck): string[] {
  const keys = new Set<string>()
  for (const slide of deck.slides) {
    if (!slide.on) continue
    for (const point of pointsOf(slide))
      point.cites.forEach(key => keys.add(key))
  }
  return [...keys]
}

export function pointsOf(slide: Slide): Point[] {
  switch (slide.kind) {
    case 'points':
      return slide.lines.filter(({ on }) => on)
    case 'list':
      return [
        ...(slide.lead ? [slide.lead] : []),
        ...slide.lines.filter(({ on }) => on),
      ]
    case 'equation':
      return [slide.equation.lead, slide.equation.after].filter(
        (point): point is Point => point !== null
      )
    default:
      return []
  }
}

/** The slides that will be made, in their order */
export function chosenSlides(deck: Deck): Slide[] {
  const references = citedPapers(deck).length > 0
  return deck.slides.filter(
    slide => slide.on && (slide.kind !== 'references' || references)
  )
}

/** Whether the text of a slide is more than fits without getting small */
export function isFull(slide: Slide) {
  const points = pointsOf(slide)
  const lines = points.reduce(
    (sum, { plain }) => sum + Math.ceil(plain.length / 78) + 0.4,
    0
  )
  return (slide.kind === 'points' || slide.kind === 'list') && lines > 12.5
}

export function move(deck: Deck, id: string, to: number): Deck {
  const from = deck.slides.findIndex(slide => slide.id === id)
  const target = Math.max(0, Math.min(deck.slides.length - 1, to))
  if (from === -1 || from === target) return deck
  const slides = deck.slides.slice()
  const [slide] = slides.splice(from, 1)
  slides.splice(target, 0, slide)
  return { ...deck, slides }
}

export function change(
  deck: Deck,
  id: string,
  update: (slide: Slide) => Slide
): Deck {
  return {
    ...deck,
    slides: deck.slides.map(slide => (slide.id === id ? update(slide) : slide)),
  }
}

/**
 * What somebody typed as a title, in LaTeX: $...$ stays math, everything else
 * is text. Null when dollar signs or the braces in the math do not match.
 */
export function typedToLatex(text: string): string | null {
  const parts = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<!\\)\$/)
  // one dollar sign is an amount of money
  if (parts.length === 2) return escapeLatex(text.trim())
  if (parts.length % 2 === 0) return null
  const tex = parts
    .map((part, index) => (index % 2 ? `$${part}$` : escapeLatex(part)))
    .join('')
  return isBalanced(tex) ? tex : null
}
