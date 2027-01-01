// A small force simulation. Every item keeps near its heading, chapters keep
// apart from each other, and a paper ends up between the chapters that cite it.
import type { Graph } from './map-graph'

const LINK = {
  contains: { gap: 9, strength: 0.7 },
  refers: { gap: 70, strength: 0.03 },
  cites: { gap: 16, strength: 0.5 },
}
const START = 1
const STOP = 0.012
const TICKS = 220
const COOLING = 1 - (STOP / START) ** (1 / TICKS)

export class MapLayout {
  readonly x: Float64Array
  readonly y: Float64Array
  private readonly vx: Float64Array
  private readonly vy: Float64Array
  private readonly r: Float64Array
  private readonly charge: Float64Array
  private readonly degree: Float64Array
  private heat = START
  private held = -1
  /** the radius of the space in the middle, for what the chapters share */
  private middle = 0
  /** chapter by chapter: its items, and the room that they need */
  private readonly clusters: { members: number[]; radius: number }[] = []

  constructor(
    private readonly graph: Graph,
    /** keeps what was on the screen where it was */
    before?: Map<string, { x: number; y: number }>,
    /** how much wider than high the space for the map is */
    private readonly aspect = 1.5
  ) {
    const count = graph.nodes.length
    this.x = new Float64Array(count)
    this.y = new Float64Array(count)
    this.vx = new Float64Array(count)
    this.vy = new Float64Array(count)
    this.r = Float64Array.from(graph.nodes, node => node.r)
    this.degree = new Float64Array(count)
    this.charge = Float64Array.from(graph.nodes, node =>
      node.isChapter || node.kind === 'document' ? 300 : 30 + node.r * 8
    )
    for (const edge of graph.edges) {
      this.degree[edge.from]++
      this.degree[edge.to]++
    }
    graph.nodes.forEach((node, index) => {
      if (node.chapter < 0) return
      const cluster = (this.clusters[node.chapter] ??= {
        members: [],
        radius: 0,
      })
      cluster.members.push(index)
    })
    for (const cluster of this.clusters) {
      if (!cluster) continue
      let area = 0
      for (const index of cluster.members) area += (this.r[index] + 7) ** 2
      cluster.radius = 14 + 1.45 * Math.sqrt(area)
    }
    let shared = 0
    for (const node of graph.nodes) {
      if (node.chapter < 0) shared += (node.r + 5) ** 2
    }
    this.middle = 14 + Math.sqrt(shared)
    this.place(before)
  }

  private place(before?: Map<string, { x: number; y: number }>) {
    const { nodes, edges, shownAs } = this.graph
    const clusters = this.clusters.filter(Boolean)
    const around = clusters.reduce((sum, c) => sum + c.radius * 2 + 20, 0)
    const ring = Math.max(120, around / (2 * Math.PI))
    const wide = Math.sqrt(this.aspect)
    let angle = -Math.PI / 2
    const angles: number[] = []
    this.clusters.forEach((cluster, chapter) => {
      const share = ((cluster.radius * 2 + 20) / around) * 2 * Math.PI
      if (chapter > 0) angle += share / 2
      angles[chapter] = angle
      angle += share / 2
    })
    const children = new Map<string, number>()
    nodes.forEach((node, index) => {
      if (node.kind === 'document') return
      if (node.isChapter) {
        this.x[index] = Math.cos(angles[node.chapter]) * ring * wide
        this.y[index] = (Math.sin(angles[node.chapter]) * ring) / wide
        return
      }
      if (node.kind === 'paper' && !node.parent) return
      const parent = shownAs.get(node.parent ?? '') ?? 0
      const nth = children.get(node.parent ?? '') ?? 0
      children.set(node.parent ?? '', nth + 1)
      // The golden angle spreads any number of children evenly
      const turn = (angles[node.chapter] ?? 0) + nth * 2.39996
      const far = this.r[parent] + this.r[index] + 10 + 7 * Math.sqrt(nth)
      this.x[index] = this.x[parent] + Math.cos(turn) * far
      this.y[index] = this.y[parent] + Math.sin(turn) * far
    })
    const sums = new Map<number, { x: number; y: number; n: number }>()
    for (const { from, to, kind } of edges) {
      if (kind !== 'cites') continue
      const sum = sums.get(to) ?? { x: 0, y: 0, n: 0 }
      sum.x += this.x[from]
      sum.y += this.y[from]
      sum.n++
      sums.set(to, sum)
    }
    for (const [index, { x, y, n }] of sums) {
      const turn = index * 2.39996
      const out = n === 1 ? 1.12 : 0.8
      this.x[index] = (x / n) * out + Math.cos(turn) * 24
      this.y[index] = (y / n) * out + Math.sin(turn) * 24
    }
    if (before) {
      let known = 0
      nodes.forEach((node, index) => {
        const at = before.get(node.id)
        if (!at) return
        known++
        this.x[index] = at.x
        this.y[index] = at.y
      })
      if (known > nodes.length / 2) this.heat = 0.35
    }
  }

  get settled() {
    return this.heat < STOP && this.held < 0
  }

  /** Works for about this many milliseconds; true when there is more to do */
  run(milliseconds: number) {
    const end = performance.now() + milliseconds
    do {
      if (this.settled) return false
      this.tick()
    } while (performance.now() < end)
    return !this.settled
  }

  finish() {
    while (this.heat >= STOP) this.tick()
  }

  hold(index: number, x: number, y: number, moveOthers = true) {
    this.held = index
    this.x[index] = x
    this.y[index] = y
    if (moveOthers) this.heat = Math.max(this.heat, 0.12)
  }

  release() {
    this.held = -1
  }

  positions() {
    return new Map(
      this.graph.nodes.map((node, i) => [
        node.id,
        { x: this.x[i], y: this.y[i] },
      ])
    )
  }

  private tick() {
    const { x, y, vx, vy, r, charge, degree, heat } = this
    const { edges, nodes } = this.graph
    const count = nodes.length

    for (const { from, to, kind, count: weight } of edges) {
      const { gap, strength } = LINK[kind]
      const dx = x[to] + vx[to] - x[from] - vx[from] || 0.01
      const dy = y[to] + vy[to] - y[from] - vy[from] || 0.01
      const distance = Math.sqrt(dx * dx + dy * dy)
      const isTrunk = from === 0 && kind === 'contains'
      const rest = r[from] + r[to] + (isTrunk ? 90 : gap)
      const pull =
        (isTrunk
          ? 0.01
          : (strength * Math.min(2, Math.sqrt(weight))) /
            Math.min(degree[from], degree[to])) *
        heat *
        ((distance - rest) / distance)
      const share = degree[from] / (degree[from] + degree[to])
      vx[to] -= dx * pull * share
      vy[to] -= dy * pull * share
      vx[from] += dx * pull * (1 - share)
      vy[from] += dy * pull * (1 - share)
    }

    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        let dx = x[j] - x[i]
        const dy = y[j] - y[i]
        let square = dx * dx + dy * dy
        if (square > 160000) continue
        if (square < 0.01) {
          dx = 0.1 * ((i % 3) + 1)
          square = 0.01
        }
        const push = heat / Math.max(square, 60)
        vx[i] -= dx * charge[j] * push * 0.1
        vy[i] -= dy * charge[j] * push * 0.1
        vx[j] += dx * charge[i] * push * 0.1
        vy[j] += dy * charge[i] * push * 0.1
        const room = r[i] + r[j] + 4
        if (square < room * room) {
          const distance = Math.sqrt(square)
          const apart = ((room - distance) / distance) * 0.35
          const mass = (r[j] * r[j]) / (r[i] * r[i] + r[j] * r[j])
          vx[i] -= dx * apart * mass
          vy[i] -= dy * apart * mass
          vx[j] += dx * apart * (1 - mass)
          vy[j] += dy * apart * (1 - mass)
        }
      }
    }

    // Chapters are kept together and apart from each other as wholes
    const centres = this.clusters.map(({ members }) => {
      let cx = 0
      let cy = 0
      for (const i of members) {
        cx += x[i]
        cy += y[i]
      }
      return { x: cx / members.length, y: cy / members.length }
    })
    this.clusters.forEach(({ members, radius }, a) => {
      let moveX = (-centres[a].x * 0.05 * heat) / this.aspect
      let moveY = -centres[a].y * 0.05 * heat * this.aspect
      const fromMiddle = Math.hypot(centres[a].x, centres[a].y) || 1
      const clear = radius + this.middle - fromMiddle
      if (clear > 0) {
        moveX += (centres[a].x / fromMiddle) * clear * 0.12
        moveY += (centres[a].y / fromMiddle) * clear * 0.12
      }
      this.clusters.forEach((other, b) => {
        if (a === b) return
        const dx = centres[a].x - centres[b].x || 0.1
        const dy = centres[a].y - centres[b].y || 0.1
        const distance = Math.hypot(dx, dy)
        const overlap = radius + other.radius + 16 - distance
        if (overlap > 0) {
          moveX += (dx / distance) * overlap * 0.1
          moveY += (dy / distance) * overlap * 0.1
        }
      })
      for (const i of members) {
        vx[i] += moveX
        vy[i] += moveY
        const dx = centres[a].x - x[i]
        const dy = centres[a].y - y[i]
        const distance = Math.hypot(dx, dy) || 1
        const outside = distance - radius + r[i]
        // The heading of the chapter is in the middle of it
        const pull =
          (nodes[i].isChapter ? 0.6 : 0.05) * heat +
          (outside > 0 ? (0.25 * outside) / distance : 0)
        vx[i] += dx * pull
        vy[i] += dy * pull
      }
    })

    for (let i = 0; i < count; i++) {
      if (nodes[i].kind === 'document') {
        vx[i] = -x[i] * 0.2
        vy[i] = -y[i] * 0.2
      } else if (nodes[i].chapter < 0) {
        vx[i] -= x[i] * 0.03 * heat
        vy[i] -= y[i] * 0.03 * heat
        // What chapters share stays in the water between them
        this.clusters.forEach(({ radius }, a) => {
          const dx = x[i] - centres[a].x || 0.1
          const dy = y[i] - centres[a].y || 0.1
          const distance = Math.hypot(dx, dy)
          const inside = radius + r[i] + 4 - distance
          if (inside <= 0) return
          vx[i] += (dx / distance) * inside * 0.25
          vy[i] += (dy / distance) * inside * 0.25
        })
      }
      if (i === this.held) {
        vx[i] = vy[i] = 0
        continue
      }
      vx[i] *= 0.6
      vy[i] *= 0.6
      const speed = Math.hypot(vx[i], vy[i])
      const slow = speed > 60 ? 60 / speed : 1
      x[i] += vx[i] * slow
      y[i] += vy[i] * slow
    }
    this.heat += -this.heat * COOLING
    if (this.held >= 0) this.heat = Math.max(this.heat, 0.1)
  }
}
