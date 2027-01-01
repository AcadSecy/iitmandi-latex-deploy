// Turns the document into what is drawn: which items are shown, how large
// they are, and one dot for many when there are too many to see.
import type { DocumentMap, EdgeKind, Kind, MapNode } from './read-document'

export const ITEM_KINDS = [
  'section',
  'figure',
  'table',
  'equation',
  'theorem',
  'listing',
  'paper',
] as const
export type ItemKind = (typeof ITEM_KINDS)[number]

export type GraphNode = {
  id: string
  kind: Kind
  /** the item itself, or null for a group */
  node: MapNode | null
  /** a group's items */
  members: MapNode[]
  isChapter: boolean
  /** position of its chapter in the document, -1 for what is shared */
  chapter: number
  parent: string | null
  r: number
}

export type GraphEdge = {
  from: number
  to: number
  kind: EdgeKind
  count: number
}

export type Graph = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  /** where every item of the document is shown, if it is */
  shownAs: Map<string, number>
  neighbours: Set<number>[]
}

export const MAX_NODES = 600

// The steps that make a graph smaller, one after the other until it fits
const GROUPED: { kinds: Kind[]; by: 'parent' | 'chapter' }[] = [
  { kinds: ['paper'], by: 'parent' },
  { kinds: ['paper'], by: 'chapter' },
  {
    kinds: ['paper', 'equation', 'theorem', 'listing', 'figure', 'table'],
    by: 'parent',
  },
  {
    kinds: ['paper', 'equation', 'theorem', 'listing', 'figure', 'table'],
    by: 'chapter',
  },
]

export function buildGraph(
  map: DocumentMap,
  shownKinds: ReadonlySet<Kind>,
  limit = MAX_NODES
): Graph {
  let graph = build(map, shownKinds, 0, false)
  for (let step = 1; graph.nodes.length > limit; step++) {
    if (step > GROUPED.length + 1) break
    graph = build(
      map,
      shownKinds,
      Math.min(step, GROUPED.length),
      step > GROUPED.length
    )
  }
  return graph
}

function build(
  map: DocumentMap,
  shownKinds: ReadonlySet<Kind>,
  step: number,
  foldSections: boolean
): Graph {
  const byId = new Map(map.nodes.map(node => [node.id, node]))
  const chapterIndex = new Map(map.chapters.map((id, index) => [id, index]))
  const grouping = step > 0 ? GROUPED[step - 1] : null

  // Papers have no place in the document: they belong to who cites them
  const citedBy = new Map<string, Set<string>>()
  for (const edge of map.edges) {
    if (edge.kind !== 'cites') continue
    const chapter = byId.get(edge.from)!.chapter ?? edge.from
    const chapters = citedBy.get(edge.to)
    if (chapters) chapters.add(chapter)
    else citedBy.set(edge.to, new Set([chapter]))
  }
  const citedIn = new Map<string, string>()
  for (const edge of map.edges) {
    if (edge.kind !== 'cites') continue
    citedIn.set(edge.to, citedIn.has(edge.to) ? '' : edge.from)
  }

  const isShown = (node: MapNode) => {
    if (node.kind === 'document') return true
    if (node.kind === 'section') {
      return (
        chapterIndex.has(node.id) ||
        (shownKinds.has('section') && !foldSections)
      )
    }
    return shownKinds.has(node.kind)
  }
  /** the nearest item above that is shown */
  const above = (id: string | null): string | null => {
    let node = id ? byId.get(id) : undefined
    while (node && !(isHeading(node) && isShown(node))) {
      node = node.parent ? byId.get(node.parent) : undefined
    }
    return node?.id ?? null
  }

  // Groups: the items of one kind below one heading
  const groups = new Map<string, MapNode[]>()
  if (grouping) {
    for (const node of map.nodes) {
      if (!grouping.kinds.includes(node.kind) || !isShown(node)) continue
      let owner: string | null
      if (node.kind === 'paper') {
        const chapters = citedBy.get(node.id)
        const single = citedIn.get(node.id)
        if (step === 1) owner = single ? above(single) : null
        else owner = chapters?.size === 1 ? [...chapters][0] : 'shared'
      } else {
        owner =
          grouping.by === 'parent' ? above(node.parent) : (node.chapter ?? '')
      }
      if (owner == null) continue
      const key = `${node.kind}|${owner}`
      const group = groups.get(key)
      if (group) group.push(node)
      else groups.set(key, [node])
    }
  }

  const nodes: GraphNode[] = []
  const shownAs = new Map<string, number>()
  const isGrouped = new Set<string>()
  for (const [key, members] of groups) {
    if (members.length < 3) groups.delete(key)
    else for (const member of members) isGrouped.add(member.id)
  }

  const most = (level: (node: MapNode) => boolean) =>
    Math.max(1, ...map.nodes.filter(level).map(node => node.allWords))
  const mostInChapter = most(node => chapterIndex.has(node.id))
  const mostInSection = most(
    node => node.kind === 'section' && !chapterIndex.has(node.id)
  )

  const chapterOf = (node: MapNode) => {
    if (node.kind === 'paper') {
      const chapters = citedBy.get(node.id)
      return chapters?.size === 1
        ? (chapterIndex.get([...chapters][0]) ?? -1)
        : -1
    }
    return chapterIndex.get(node.chapter ?? '') ?? -1
  }

  const radius = (node: MapNode) => {
    switch (node.kind) {
      case 'document':
        return 20
      case 'section':
        if (chapterIndex.has(node.id)) {
          return 17 + 19 * Math.sqrt(node.allWords / mostInChapter)
        }
        if (node.level === 0) return 16
        return Math.max(
          4,
          5 + 10 * Math.sqrt(node.allWords / mostInSection) - (node.level - 2)
        )
      case 'paper':
        return Math.min(11, 3 + 1.5 * Math.sqrt(node.mentions))
      case 'equation':
        return Math.min(9, 4.5 + 0.8 * Math.sqrt(node.mentions))
      default:
        return Math.min(11, 5.5 + 0.8 * Math.sqrt(node.mentions))
    }
  }

  for (const node of map.nodes) {
    if (!isShown(node) || isGrouped.has(node.id)) continue
    shownAs.set(node.id, nodes.length)
    nodes.push({
      id: node.id,
      kind: node.kind,
      node,
      members: [],
      isChapter: chapterIndex.has(node.id),
      chapter: chapterOf(node),
      parent: node.kind === 'paper' ? null : above(node.parent),
      r: radius(node),
    })
  }
  const groupOwners: [number, string][] = []
  for (const [key, members] of groups) {
    const owner = key.slice(key.indexOf('|') + 1)
    for (const member of members) shownAs.set(member.id, nodes.length)
    if (byId.has(owner)) groupOwners.push([nodes.length, owner])
    nodes.push({
      id: `group:${key}`,
      kind: members[0].kind,
      node: null,
      members,
      isChapter: false,
      chapter: chapterOf(members[0]),
      parent: byId.has(owner) ? owner : null,
      r: Math.min(24, 6 + 2 * Math.sqrt(members.length)),
    })
  }

  // What is hidden is shown by the heading that it is in
  for (const node of map.nodes) {
    if (shownAs.has(node.id) || node.kind === 'paper') continue
    if (isHeading(node)) {
      const index = shownAs.get(above(node.id) ?? '')
      if (index != null) shownAs.set(node.id, index)
    }
  }
  const sourceOf = (id: string) => {
    const own = shownAs.get(id)
    if (own != null) return own
    return shownAs.get(above(id) ?? '')
  }

  const edges = new Map<string, GraphEdge>()
  const connect = (
    from: number | undefined,
    to: number | undefined,
    kind: EdgeKind,
    count: number
  ) => {
    if (from == null || to == null || from === to) return
    const key = `${from}>${to}>${kind}`
    const edge = edges.get(key)
    if (edge) edge.count += count
    else edges.set(key, { from, to, kind, count })
  }
  nodes.forEach((node, index) => {
    if (node.parent && node.kind !== 'paper') {
      connect(shownAs.get(node.parent), index, 'contains', 1)
    }
  })
  for (const edge of map.edges) {
    if (edge.kind === 'contains') continue
    connect(sourceOf(edge.from), shownAs.get(edge.to), edge.kind, edge.count)
  }

  const neighbours: Set<number>[] = nodes.map(() => new Set())
  for (const { from, to } of edges.values()) {
    neighbours[from].add(to)
    neighbours[to].add(from)
  }
  return { nodes, edges: [...edges.values()], shownAs, neighbours }
}

const isHeading = (node: MapNode) =>
  node.kind === 'section' || node.kind === 'document'
