/**
 * Compares two formulas by their look. Both are typeset by MathJax as SVG, and
 * what is compared are the drawn shapes with their places and sizes, so that
 * every spelling with the same result counts, such as x^2 and x^{2}, or
 * \frac{a}{b} and {a \over b}.
 */

type Transform = { sx: number; sy: number; x: number; y: number }

type Shape = {
  /** What is drawn: the outline of the letter, or the kind of line */
  key: string
  x: number
  y: number
  sx: number
  sy: number
  width: number
  height: number
  /** The groups of the formula around it, the outermost first */
  path: { id: number; kind: string }[]
}

export type Drawing = Shape[]

export type Match =
  /** Both look the same */
  | 'same'
  /** The same symbols, in other places or sizes */
  | 'symbols'
  | 'different'

export type Comparison = {
  match: Match
  /** How many of the symbols of the first formula the second one has */
  found: number
  total: number
}

// In units of 1/1000 em
const SAME_PLACE = 12
// Up to \; between two symbols (278) counts as the same look: students write
// \,dx or dx, and \left( or (
const SAME_GAP = 300
// \begin{array} has some room at its sides that \begin{matrix} has not
const SAME_TABLE_GAP = 600
// One character may stand for several primes, as in f'' and f^{\prime\prime}
const PRIMES: Record<string, number> = { 2032: 1, 2033: 2, 2034: 3, 2057: 4 }
const PRIME_WIDTH = 275

// The parts of these stand side by side, with room that may differ a little.
// The parts of the others (a fraction, a power, a matrix) have fixed places.
const ROWS = new Set([
  'math',
  'mrow',
  'TeXAtom',
  'mstyle',
  'mpadded',
  'mtext',
  'mtd',
  'mo',
  'mi',
  'mn',
])

const number = (element: Element, name: string) =>
  Number.parseFloat(element.getAttribute(name) ?? '') || 0

function applyTransform(outer: Transform, value: string | null): Transform {
  let { sx, sy, x, y } = outer
  for (const [, name, list] of (value ?? '').matchAll(/(\w+)\(([^)]*)\)/g)) {
    const [a = 0, b] = list.split(/[\s,]+/).map(Number)
    if (name === 'translate') {
      x += sx * a
      y += sy * (b ?? 0)
    } else if (name === 'scale') {
      sx *= a
      sy *= b ?? a
    }
  }
  return { sx, sy, x, y }
}

/** The shapes of a formula that MathJax typeset as SVG, in reading order */
export function drawingOf(container: Element): Drawing {
  const outlines = new Map<string, string>()
  for (const path of container.querySelectorAll('defs path[id]')) {
    outlines.set(path.id, path.getAttribute('d') ?? '')
  }
  const shapes: Drawing = []
  let groups = 0

  const add = (
    key: string,
    { sx, sy, x, y }: Transform,
    path: Shape['path'],
    width = 0,
    height = 0
  ) =>
    shapes.push({
      key,
      x,
      y,
      sx,
      sy,
      width: Math.abs(width * sx),
      height: Math.abs(height * sy),
      path,
    })

  const visit = (element: Element, outer: Transform, path: Shape['path']) => {
    const place = applyTransform(outer, element.getAttribute('transform'))
    const at = (x: number, y: number): Transform => ({
      ...place,
      x: place.x + place.sx * x,
      y: place.y + place.sy * y,
    })
    const children = (inner: Transform, innerPath: Shape['path']) => {
      for (const child of element.children) visit(child, inner, innerPath)
    }
    switch (element.tagName.toLowerCase()) {
      case 'defs':
      case 'title':
        return
      case 'use': {
        const primes = PRIMES[element.getAttribute('data-c') ?? '']
        if (primes) {
          for (let i = 0; i < primes; i++) {
            add('prime', at(i * PRIME_WIDTH, 0), path)
          }
          return
        }
        const id =
          element.getAttribute('xlink:href') ??
          element.getAttribute('href') ??
          ''
        const outline = outlines.get(id.slice(1))
        // a space draws nothing
        if (outline !== '') add(outline ?? id, place, path)
        return
      }
      case 'path':
        if (element.getAttribute('d')) {
          add(element.getAttribute('d')!, place, path)
        }
        return
      case 'text':
        if (element.textContent?.trim()) {
          add(`text ${element.textContent}`, place, path)
        }
        return
      case 'rect':
        if (element.hasAttribute('data-background')) return
        add(
          'bar',
          at(number(element, 'x'), number(element, 'y')),
          path,
          number(element, 'width'),
          number(element, 'height')
        )
        return
      case 'line':
        add(
          'line',
          at(number(element, 'x1'), number(element, 'y1')),
          path,
          number(element, 'x2') - number(element, 'x1'),
          number(element, 'y2') - number(element, 'y1')
        )
        return
      case 'svg': {
        const [left, top, width, height] = (
          element.getAttribute('viewBox') ?? '0 0 1 1'
        )
          .split(/[\s,]+/)
          .map(Number)
        const inner = at(number(element, 'x'), number(element, 'y'))
        const sx = (inner.sx * number(element, 'width')) / (width || 1)
        const sy = (inner.sy * number(element, 'height')) / (height || 1)
        children(
          { sx, sy, x: inner.x - left * sx, y: inner.y - top * sy },
          path
        )
        return
      }
      default: {
        const kind = element.getAttribute('data-mml-node')
        children(place, kind ? [...path, { id: groups++, kind }] : path)
      }
    }
  }

  // the outer svg only says how large the picture is
  const svg = container.matches('svg')
    ? container
    : container.querySelector('svg')
  for (const child of svg?.children ?? []) {
    visit(child, { sx: 1, sy: 1, x: 0, y: 0 }, [])
  }
  return shapes
}

const near = (a: number, b: number, slack = SAME_PLACE) =>
  Math.abs(a - b) <= slack

const alike = (a: Shape, b: Shape) =>
  a.key === b.key &&
  Math.abs(a.sx - b.sx) < 0.01 &&
  near(a.sy * 1000, b.sy * 1000) &&
  near(a.height, b.height)

/** How two shapes that follow each other stand together */
function neighbours(first: Shape, second: Shape) {
  let common = 0
  while (
    first.path[common] &&
    first.path[common].id === second.path[common]?.id
  ) {
    common++
  }
  if (!ROWS.has(first.path[common - 1]?.kind ?? 'math')) return 'fixed'
  // from a bracket into a table, or out of it
  return [...first.path, ...second.path].some(
    ({ id, kind }) =>
      kind === 'mtable' && !first.path.slice(0, common).some(g => g.id === id)
  )
    ? 'table'
    : 'row'
}

function sameLook(a: Drawing, b: Drawing) {
  if (a.length !== b.length) return false
  const top = a[0].y - b[0].y
  if (!a.every((shape, i) => alike(shape, b[i]))) return false
  if (!a.every((shape, i) => near(shape.y - b[i].y, top))) return false

  // How much each shape is further from the one before it than in the other
  // formula. A little more or less room in a row is fine, and may move the
  // rest by as much; without it every place must be the same.
  let slack = 0
  const fixed: number[] = []
  for (let i = 1; i < a.length; i++) {
    const change = Math.abs(a[i].x - a[i - 1].x - (b[i].x - b[i - 1].x))
    const together = neighbours(a[i - 1], a[i])
    if (together === 'fixed' || neighbours(b[i - 1], b[i]) === 'fixed') {
      fixed.push(change)
    } else if (together === 'table') {
      if (change > SAME_TABLE_GAP) return false
    } else {
      if (change > SAME_GAP * Math.max(Math.abs(a[i].sx), 0.5)) return false
      if (change > SAME_PLACE) slack += change
    }
  }
  return (
    fixed.every(change => change <= slack + SAME_PLACE) &&
    a.every((shape, i) => near(shape.width, b[i].width, slack + SAME_PLACE))
  )
}

// Reading order can differ where the look does not
const byPlace = (drawing: Drawing) =>
  [...drawing].sort(
    (a, b) =>
      Math.round(a.y / 20) - Math.round(b.y / 20) ||
      Math.round(a.x / 20) - Math.round(b.x / 20) ||
      (a.key < b.key ? -1 : 1)
  )

function samePlaces(a: Drawing, b: Drawing) {
  if (a.length !== b.length) return false
  const [first, second] = [byPlace(a), byPlace(b)]
  const left = first[0].x - second[0].x
  const top = first[0].y - second[0].y
  return first.every(
    (shape, i) =>
      alike(shape, second[i]) &&
      near(shape.x - second[i].x, left) &&
      near(shape.y - second[i].y, top) &&
      near(shape.width, second[i].width)
  )
}

/** Compares the formula to write with the one that was written */
export function compareDrawings(goal: Drawing, written: Drawing): Comparison {
  const left = new Map<string, number>()
  for (const { key } of written) left.set(key, (left.get(key) ?? 0) + 1)
  let found = 0
  for (const { key } of goal) {
    const count = left.get(key) ?? 0
    if (!count) continue
    left.set(key, count - 1)
    found++
  }
  const total = goal.length
  if (!total || !written.length) return { match: 'different', found, total }
  if (samePlaces(goal, written) || sameLook(goal, written)) {
    return { match: 'same', found, total }
  }
  return {
    match:
      found === total && written.length === total ? 'symbols' : 'different',
    found,
    total,
  }
}
