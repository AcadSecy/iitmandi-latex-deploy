// Finds places for shapes: the next one in a chart that grows, and a tidy
// layout of the whole chart in layers.
import {
  Chart,
  GRID,
  Kind,
  Point,
  runsToTheRight,
  Shape,
  shapeBox,
  shapeSize,
  Side,
  snap,
} from './chart'

export type Direction = 'down' | 'right'

const GAP_DOWN = 0.9
const GAP_ACROSS = 1.1
const MARGIN = 0.4

const snapUp = (value: number) => Math.ceil(value / GRID - 0.001) * GRID

function isFree(shapes: Shape[], candidate: Shape) {
  const box = shapeBox(candidate)
  return shapes.every(shape => {
    const other = shapeBox(shape)
    return (
      box.left >= other.right + MARGIN - 0.001 ||
      box.right <= other.left - MARGIN + 0.001 ||
      box.top >= other.bottom + MARGIN - 0.001 ||
      box.bottom <= other.top - MARGIN + 0.001
    )
  })
}

/** The nearest free place to `shape`, going down in steps */
export function freePlace(shapes: Shape[], shape: Shape): Point {
  for (let step = 0; step < 200; step++) {
    const y = shape.y + step * GRID
    if (isFree(shapes, { ...shape, y })) return { x: shape.x, y }
  }
  return { x: shape.x, y: shape.y }
}

/**
 * A sensible free place for a new shape: ahead of `near` in the direction in
 * which the chart runs, then beside it, or on the given side of it. Without
 * `near` it goes below everything else.
 */
export function nextPlace(
  chart: Chart,
  shape: Pick<Shape, 'kind' | 'label' | 'width'>,
  near: Shape | null,
  side: Side | null = null
): Point {
  const added: Shape = { ...shape, id: '', colour: 'plain', x: 0, y: 0 }
  if (chart.shapes.length === 0) return { x: 0, y: 0 }
  const size = shapeSize(added)
  if (!near) {
    const lowest = Math.max(
      ...chart.shapes.map(shape => shapeBox(shape).bottom)
    )
    return {
      x: chart.shapes[0].x,
      y: snapUp(lowest + GAP_DOWN + size.halfHeight),
    }
  }
  const nearSize = shapeSize(near)
  const down = snapUp(nearSize.halfHeight + GAP_DOWN + size.halfHeight)
  const across = snapUp(
    nearSize.halfWidth + nearSize.lean + GAP_ACROSS + size.halfWidth + size.lean
  )
  const right = runsToTheRight(chart)
  const steps: Record<Side, Point> = {
    south: { x: 0, y: down },
    north: { x: 0, y: -down },
    east: { x: across, y: 0 },
    west: { x: -across, y: 0 },
  }
  const [ahead, ...beside]: Side[] = right
    ? ['east', 'south', 'north']
    : ['south', 'east', 'west']
  const candidates: Point[] = []
  if (side) {
    candidates.push(steps[side])
  } else {
    candidates.push(steps[ahead])
    if (near.kind === 'decision') {
      candidates.push(...beside.map(side => steps[side]))
    }
  }
  const main = steps[side ?? ahead]
  const level = main.y === 0
  for (let far = 1; far <= 6; far++) {
    for (const [away, aside] of [
      [1, far],
      [1, -far],
      [far + 1, 0],
    ]) {
      candidates.push({
        x: level ? main.x * away : steps.east.x * aside,
        y: level ? steps.south.y * aside : main.y * away,
      })
    }
  }
  const at = (step: Point) => ({
    x: snap(near.x) + step.x,
    y: snap(near.y) + step.y,
  })
  const free = candidates
    .map(at)
    .find(place => isFree(chart.shapes, { ...added, ...place }))
  return free ?? freePlace(chart.shapes, { ...added, ...at(main) })
}

/** The arrows that lead on, without the ones that lead back into a loop */
function forwardLinks({ shapes, arrows }: Chart) {
  const next = new Map<string, string[]>(shapes.map(({ id }) => [id, []]))
  const incoming = new Set<string>()
  for (const { from, to } of arrows) {
    if (from === to || !next.has(from) || !next.has(to)) continue
    if (!next.get(from)!.includes(to)) next.get(from)!.push(to)
    incoming.add(to)
  }
  const isSource = ({ id }: Shape) => !incoming.has(id)
  const byPosition = [...shapes].sort((a, b) => a.y - b.y || a.x - b.x)
  const order = [
    ...byPosition.filter(shape => isSource(shape)),
    ...byPosition.filter(shape => !isSource(shape) && shape.kind === 'start'),
    ...byPosition,
  ]
  const state = new Map<string, 'open' | 'done'>()
  const visit = (id: string) => {
    state.set(id, 'open')
    const targets = next.get(id)!.filter(to => state.get(to) !== 'open')
    next.set(id, targets)
    for (const to of targets) if (!state.has(to)) visit(to)
    state.set(id, 'done')
  }
  for (const { id } of order) if (!state.has(id)) visit(id)
  return next
}

/** Places items side by side: as near to their wishes as the gaps allow */
function spread(
  wishes: { wish: number; half: number; weight: number }[],
  gap: number
) {
  // blocks of items that touch each other move together
  type Block = {
    items: number[]
    offsets: number[]
    at: number
    weight: number
  }
  const blocks: Block[] = []
  const end = (block: Block) =>
    block.at +
    block.offsets[block.offsets.length - 1] +
    wishes[block.items[block.items.length - 1]].half
  const start = (block: Block) => block.at - wishes[block.items[0]].half
  wishes.forEach(({ wish, weight }, index) => {
    blocks.push({ items: [index], offsets: [0], at: wish, weight })
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1]
      const before = blocks[blocks.length - 2]
      if (start(last) >= end(before) + gap - 0.001) break
      const shift =
        before.offsets[before.offsets.length - 1] +
        wishes[before.items[before.items.length - 1]].half +
        gap +
        wishes[last.items[0]].half
      const weight = before.weight + last.weight
      before.at =
        (before.at * before.weight + (last.at - shift) * last.weight) / weight
      before.weight = weight
      before.items.push(...last.items)
      before.offsets.push(...last.offsets.map(offset => offset + shift))
      blocks.pop()
    }
  })
  const result: number[] = []
  for (const block of blocks) {
    block.items.forEach((item, index) => {
      result[item] = block.at + block.offsets[index]
    })
  }
  return result
}

/**
 * Every shape in a layer after the ones that lead to it, the layers in order
 * from top to bottom or from left to right
 */
export function tidyLayout(chart: Chart, direction: Direction): Chart {
  const { shapes } = chart
  if (shapes.length === 0) return chart
  const right = direction === 'right'
  const byId = new Map(shapes.map(shape => [shape.id, shape]))
  const next = forwardLinks(chart)
  const previous = new Map<string, string[]>(shapes.map(({ id }) => [id, []]))
  for (const [from, targets] of next) {
    for (const to of targets) previous.get(to)!.push(from)
  }

  // the longest way from the start decides the layer
  const layerOf = new Map<string, number>()
  const layer = (id: string): number => {
    if (!layerOf.has(id)) {
      layerOf.set(id, Math.max(-1, ...previous.get(id)!.map(layer)) + 1)
    }
    return layerOf.get(id)!
  }
  const layers: string[][] = []
  const wasAcross = ({ x, y }: Shape) => (right ? y : x)
  for (const { id } of [...shapes].sort(
    (a, b) => wasAcross(a) - wasAcross(b)
  )) {
    ;(layers[layer(id)] ??= []).push(id)
  }

  const mean = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length
  // within a layer, shapes stand in the order of what they are connected to
  for (let round = 0; round < 6; round++) {
    const links = round % 2 === 0 ? previous : next
    const order = round % 2 === 0 ? layers : [...layers].reverse()
    const place = new Map<string, number>()
    for (const ids of layers) {
      ids.forEach((id, index) => place.set(id, index - (ids.length - 1) / 2))
    }
    for (const ids of order) {
      const wish = new Map(
        ids.map(id => {
          const linked = links.get(id)!
          return [
            id,
            linked.length > 0
              ? mean(linked.map(other => place.get(other)!))
              : place.get(id)!,
          ]
        })
      )
      ids.sort((a, b) => wish.get(a)! - wish.get(b)!)
      ids.forEach((id, index) => place.set(id, index - (ids.length - 1) / 2))
    }
  }

  const halfAcross = (id: string) => {
    const size = shapeSize(byId.get(id)!)
    return right ? size.halfHeight : size.halfWidth + size.lean
  }
  const halfAlong = (id: string) => {
    const size = shapeSize(byId.get(id)!)
    return right ? size.halfWidth + size.lean : size.halfHeight
  }
  const gap = right ? 0.7 : 0.9
  const across = new Map<string, number>()
  for (const ids of layers) {
    spread(
      ids.map(id => ({ wish: 0, half: halfAcross(id), weight: 1 })),
      gap
    ).forEach((value, index) => across.set(ids[index], value))
  }
  for (let round = 0; round < 9; round++) {
    const downwards = round % 2 === 0
    const links = downwards ? previous : next
    for (const ids of downwards ? layers : [...layers].reverse()) {
      const wishes = ids.map(id => {
        const linked = links.get(id)!
        return {
          wish:
            linked.length > 0
              ? mean(linked.map(other => across.get(other)!))
              : across.get(id)!,
          half: halfAcross(id),
          weight: linked.length > 0 ? 1 : 0.1,
        }
      })
      spread(wishes, gap).forEach((value, index) =>
        across.set(ids[index], value)
      )
    }
  }

  // a label needs room on the line between two layers next to each other
  const gapBefore = (index: number) => {
    if (!right) return GAP_DOWN
    const isLabelled = chart.arrows.some(
      ({ from, to, label }) =>
        label.trim() !== '' &&
        layerOf.get(from) === index - 1 &&
        layerOf.get(to) === index
    )
    return isLabelled ? 1.2 : 0.8
  }
  const along = new Map<string, number>()
  let at = 0
  layers.forEach((ids, index) => {
    const half = Math.max(...ids.map(halfAlong))
    if (index > 0) {
      const before = Math.max(...layers[index - 1].map(halfAlong))
      at = snapUp(at + before + gapBefore(index) + half)
    }
    for (const id of ids) along.set(id, at)
  })
  // shapes that nothing moves to one side start in the middle of the grid
  const origin = across.get(layers[0][0])!
  // rounding keeps shapes under each other that were, and may cost the gap
  // half a step
  const placeAcross = (id: string) => snap(across.get(id)! - origin)

  return {
    ...chart,
    shapes: shapes.map(shape => ({
      ...shape,
      x: right ? along.get(shape.id)! : placeAcross(shape.id),
      y: right ? placeAcross(shape.id) : along.get(shape.id)!,
    })),
  }
}

let counter = 0
/** An id that no shape or arrow has yet */
export const newId = (prefix: Kind | 'arrow') => `${prefix}:${++counter}`
