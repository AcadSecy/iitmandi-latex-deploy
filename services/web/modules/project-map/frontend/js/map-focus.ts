import type { Graph } from './map-graph'
import type { DocumentMap, MapNode } from './read-document'

/** What stays bright when an item is chosen: itself, what is in it, and
 * everything that it refers to or that refers to it */
export function brightAround(graph: Graph, index: number) {
  const bright = new Set<number>()
  const inside = [index]
  const id = graph.nodes[index].id
  if (graph.nodes[index].kind === 'section') {
    const own = new Set([id])
    // Headings come before what is in them
    graph.nodes.forEach((node, i) => {
      if (node.parent && own.has(node.parent)) {
        own.add(node.id)
        inside.push(i)
      }
    })
  }
  for (const i of inside) {
    bright.add(i)
    for (const other of graph.neighbours[i]) bright.add(other)
  }
  return { bright, core: new Set(inside) }
}

const plain = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

/** Every word of the search must be somewhere in what is known of the item */
export function search(
  map: DocumentMap,
  query: string,
  kindOf: (node: MapNode) => string
) {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (!words.length) return null
  const starts: MapNode[] = []
  const others: MapNode[] = []
  for (const node of map.nodes) {
    if (node.kind === 'document') continue
    const text = plain(
      [
        node.number,
        node.title,
        ...node.labels,
        node.authors,
        node.year,
        kindOf(node),
        node.number,
      ].join(' ')
    )
    if (!words.every(word => text.includes(word))) continue
    const first = plain(node.title).startsWith(words[0])
    ;(first ? starts : others).push(node)
  }
  return [...starts, ...others]
}
