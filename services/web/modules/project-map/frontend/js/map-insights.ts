// What a student may want to look at: things that are never mentioned, papers
// that are hardly used, parts that are much longer or shorter than the others.
import type { DocumentMap, MapNode, MissingKey } from './read-document'
import type { BibEntry } from './bib-scan'
import type { Place } from './read-document'

export type Insights = {
  /** figures and tables that the text never refers to */
  unmentioned: MapNode[]
  uncited: { entry: BibEntry; place: Place }[]
  citedOnce: MapNode[]
  long: { node: MapNode; times: number }[]
  short: { node: MapNode; times: number }[]
  empty: MapNode[]
  missingReferences: MissingKey[]
  missingCitations: MissingKey[]
  unusedFiles: string[]
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2
}

export function findInsights(map: DocumentMap): Insights {
  const byId = new Map(map.nodes.map(node => [node.id, node]))
  const chapters = map.chapters.map(id => byId.get(id)!)
  const hasContent = new Set(
    map.nodes.filter(node => node.parent).map(node => node.parent)
  )

  const long: Insights['long'] = []
  const short: Insights['short'] = []
  // An abstract or the thanks are short for a reason: only what has a number
  // is compared, or everything when nothing has one
  const numbered = chapters.filter(node => node.number)
  const compared = (numbered.length ? numbered : chapters).filter(
    node => node.allWords > 0
  )
  if (compared.length >= 3) {
    const usual = median(compared.map(node => node.allWords))
    for (const node of compared) {
      const difference = Math.abs(node.allWords - usual)
      if (difference < 250) continue
      if (node.allWords > usual * 2) {
        long.push({ node, times: node.allWords / usual })
      } else if (node.allWords < usual * 0.4) {
        short.push({ node, times: node.allWords / usual })
      }
    }
  }
  const below = map.nodes.filter(
    node =>
      node.kind === 'section' &&
      node.chapter !== node.id &&
      node.level === (chapters[0]?.level ?? 1) + 1 &&
      node.allWords > 0
  )
  if (below.length >= 5) {
    const usual = median(below.map(node => node.allWords))
    // A long chapter is one finding, not one more for each of its sections
    const said = new Set(long.map(({ node }) => node.id))
    for (const node of below) {
      if (said.has(node.chapter ?? '')) continue
      if (node.allWords > usual * 3 && node.allWords - usual > 600) {
        long.push({ node, times: node.allWords / usual })
      }
    }
  }
  long.sort((a, b) => b.times - a.times)

  return {
    unmentioned: map.nodes.filter(
      node =>
        (node.kind === 'figure' || node.kind === 'table') &&
        node.hasCaption &&
        node.mentions === 0
    ),
    uncited: map.uncited,
    citedOnce: map.nodes.filter(
      node => node.kind === 'paper' && node.mentions === 1
    ),
    long,
    short,
    empty: map.nodes.filter(
      node =>
        node.kind === 'section' &&
        node.allWords === 0 &&
        !hasContent.has(node.id)
    ),
    missingReferences: map.missingReferences,
    missingCitations: map.missingCitations,
    unusedFiles: map.unusedFiles,
  }
}

export type ChapterRow = {
  node: MapNode
  words: number
  sections: MapNode[]
  figures: number
  tables: number
  equations: number
  citations: number
}

/** One row for each chapter. Citations are counted as often as they appear. */
export function chapterRows(map: DocumentMap): ChapterRow[] {
  const rows = new Map<string, ChapterRow>()
  const byId = new Map(map.nodes.map(node => [node.id, node]))
  for (const id of map.chapters) {
    const node = byId.get(id)!
    rows.set(id, {
      node,
      words: node.allWords,
      sections: [],
      figures: 0,
      tables: 0,
      equations: 0,
      citations: 0,
    })
  }
  for (const node of map.nodes) {
    const row = node.chapter ? rows.get(node.chapter) : undefined
    if (!row) continue
    if (node.kind === 'figure') row.figures++
    else if (node.kind === 'table') row.tables++
    else if (node.kind === 'equation') row.equations++
    else if (node.kind === 'section' && node.parent === row.node.id) {
      row.sections.push(node)
    }
  }
  for (const edge of map.edges) {
    if (edge.kind !== 'cites') continue
    const row = rows.get(byId.get(edge.from)!.chapter ?? '')
    if (row) row.citations += edge.count
  }
  return [...rows.values()]
}
