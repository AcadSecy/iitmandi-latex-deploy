// The live map on the screen: moves the layout along, the view and the light
// on what is looked at, and draws. It does nothing while nothing changes.
import {
  drawMap,
  fitCamera,
  itemAt,
  nextInDirection,
  toScreen,
  type Camera,
  type Focus,
  type MapColours,
} from './map-drawing'
import type { Graph, GraphNode } from './map-graph'
import type { MapLayout } from './map-layout'
import { CanvasPen } from './map-pens'

const LAYOUT_TIME = 7
const MIN_ZOOM = 0.12
const MAX_ZOOM = 6

export type StageData = {
  graph: Graph
  layout: MapLayout
  colours: MapColours
  font: string
  label: (node: GraphNode, long: boolean) => string
}

export class MapStage {
  private frame = 0
  private width = 1
  private height = 1
  private camera: Camera = { x: 0, y: 0, zoom: 1 }
  private target: Camera | null = null
  /** follows the whole map until the person moves it */
  private follows = true
  private started = false
  private pen: CanvasPen
  private bright: Set<number> | null = null
  private lastBright: Set<number> | null = null
  private core = new Set<number>()
  private selected = -1
  private hovered = -1
  private fade = 0

  constructor(
    private canvas: HTMLCanvasElement,
    private data: StageData,
    private still: boolean
  ) {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('no canvas')
    this.pen = new CanvasPen(context, data.font)
  }

  setData(data: StageData) {
    this.data = data
    this.hovered = -1
    this.pen = new CanvasPen(this.canvas.getContext('2d')!, data.font)
    this.request()
  }

  resize(width: number, height: number) {
    if (width < 1 || height < 1) return
    const density = Math.min(3, window.devicePixelRatio || 1)
    this.width = width
    this.height = height
    this.canvas.width = Math.round(width * density)
    this.canvas.height = Math.round(height * density)
    this.canvas.getContext('2d')!.setTransform(density, 0, 0, density, 0, 0)
    this.pen = new CanvasPen(this.canvas.getContext('2d')!, this.data.font)
    // At once, or the canvas would be empty for a moment
    this.draw()
  }

  setFocus(bright: Set<number> | null, core: Set<number>, selected: number) {
    this.bright = bright
    this.core = core
    if (bright) this.lastBright = bright
    this.selected = selected
    this.request()
  }

  setHovered(index: number) {
    if (this.hovered === index) return
    this.hovered = index
    this.request()
  }

  stop() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
  }

  request() {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      if (this.step()) this.request()
    })
  }

  private step() {
    const { layout, graph } = this.data
    let more = false
    if (this.still) {
      // Nothing moves by itself: the map appears when it is ready
      more = layout.run(12)
      if (more && !this.started) return true
    } else {
      if (!this.started) layout.run(30)
      more = layout.run(LAYOUT_TIME)
    }

    if (this.follows) {
      this.target = fitCamera(graph, layout, this.width, this.height)
    }
    if (this.target) {
      const { camera, target } = this
      const speed = this.still || !this.started ? 1 : 0.22
      camera.x += (target.x - camera.x) * speed
      camera.y += (target.y - camera.y) * speed
      camera.zoom *= (target.zoom / camera.zoom) ** speed
      const near =
        Math.abs(target.x - camera.x) * camera.zoom < 0.3 &&
        Math.abs(target.y - camera.y) * camera.zoom < 0.3 &&
        Math.abs(target.zoom / camera.zoom - 1) < 0.002
      if (near) {
        this.camera = { ...target }
        this.target = null
      } else more = true
    }

    const goal = this.bright || this.hovered >= 0 ? 1 : 0
    if (this.fade !== goal) {
      const by = this.still ? 1 : 0.16
      this.fade =
        goal > this.fade
          ? Math.min(goal, this.fade + by)
          : Math.max(goal, this.fade - by)
      if (this.fade !== goal) more = true
    }
    this.started = true
    this.draw()
    return more
  }

  private draw() {
    if (!this.started) return
    const context = this.canvas.getContext('2d')!
    context.globalAlpha = 1
    context.clearRect(0, 0, this.width, this.height)
    let { bright, core } = this
    if (this.hovered >= 0) {
      core = new Set([this.hovered])
      bright = new Set(this.data.graph.neighbours[this.hovered])
      bright.add(this.hovered)
      if (this.selected >= 0) bright.add(this.selected)
      this.lastBright = bright
    }
    const focus: Focus = {
      // While the light comes back, what was bright stays bright
      bright: bright ?? (this.fade > 0 ? this.lastBright : null),
      core,
      selected: this.selected,
      hovered: this.hovered,
      fade: this.fade,
    }
    drawMap(this.pen, {
      graph: this.data.graph,
      points: this.data.layout,
      camera: this.camera,
      width: this.width,
      height: this.height,
      colours: this.data.colours,
      label: this.data.label,
      focus,
    })
  }

  // ------------------------------------------------------- moving the view

  private limit(zoom: number) {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
  }

  pan(dx: number, dy: number) {
    this.follows = false
    this.target = null
    this.camera.x -= dx / this.camera.zoom
    this.camera.y -= dy / this.camera.zoom
    this.request()
  }

  /** Around a point of the screen that stays where it is */
  zoomAt(factor: number, px: number, py: number, smooth = false) {
    this.follows = false
    const from = smooth && this.target ? this.target : this.camera
    const zoom = this.limit(from.zoom * factor)
    const x = from.x + (px - this.width / 2) * (1 / from.zoom - 1 / zoom)
    const y = from.y + (py - this.height / 2) * (1 / from.zoom - 1 / zoom)
    if (smooth) this.target = { x, y, zoom }
    else {
      this.target = null
      this.camera = { x, y, zoom }
    }
    this.request()
  }

  zoomBy(factor: number) {
    this.zoomAt(factor, this.width / 2, this.height / 2, true)
  }

  showAll() {
    this.follows = true
    this.request()
  }

  /** Brings an item into view, and closer when it is too small to see */
  show(index: number) {
    const { layout, graph } = this.data
    const [x, y] = toScreen(
      this.camera,
      this.width,
      this.height,
      layout.x[index],
      layout.y[index]
    )
    const margin = Math.min(90, this.width / 5)
    const seen =
      x > margin &&
      y > margin &&
      x < this.width - margin &&
      y < this.height - margin
    const large = graph.nodes[index].r * this.camera.zoom > 5
    if (seen && large) return
    this.follows = false
    this.target = {
      x: layout.x[index],
      y: layout.y[index],
      zoom: large ? this.camera.zoom : this.limit(9 / graph.nodes[index].r),
    }
    this.request()
  }

  // ---------------------------------------------------------------- items

  itemAt(px: number, py: number, reach?: number) {
    const { graph, layout } = this.data
    const { camera, width, height } = this
    return itemAt(graph, layout, camera, width, height, px, py, reach)
  }

  next(from: number, dx: number, dy: number) {
    const { graph, layout } = this.data
    if (from < 0) return graph.nodes.length > 1 ? 1 : 0
    return nextInDirection(layout, graph.nodes.length, from, dx, dy)
  }

  drag(index: number, px: number, py: number) {
    const { camera } = this
    this.follows = false
    this.data.layout.hold(
      index,
      (px - this.width / 2) / camera.zoom + camera.x,
      (py - this.height / 2) / camera.zoom + camera.y,
      !this.still
    )
    this.request()
  }

  drop() {
    this.data.layout.release()
    this.request()
  }
}
