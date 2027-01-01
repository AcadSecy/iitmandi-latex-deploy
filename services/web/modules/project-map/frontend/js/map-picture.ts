import {
  drawMap,
  drawPaper,
  chapterColour,
  drawShape,
  fitCamera,
  NO_FOCUS,
  shorten,
} from './map-drawing'
import type { MapColours, Points } from './map-drawing'
import type { Graph, GraphNode } from './map-graph'
import { CanvasPen, SvgPen, type Pen } from './map-pens'
import type { Kind } from './read-document'

export type Picture = {
  graph: Graph
  points: Points
  colours: MapColours
  font: string
  title: string
  /** one line of figures below the title */
  summary: string
  chapters: string[]
  kinds: { kind: Kind; name: string }[]
  credit: string
  label: (node: GraphNode, long: boolean) => string
}

export const PICTURE_WIDTH = 1600
const MAP_HEIGHT = 1000
const HEAD = 96
const COLUMNS = 4
const ROW = 26

const pictureHeight = (picture: Picture) =>
  HEAD +
  MAP_HEIGHT +
  34 +
  Math.ceil(picture.chapters.length / COLUMNS) * ROW +
  52

export function drawPicture(pen: Pen, picture: Picture) {
  const { graph, points, colours, chapters, kinds } = picture
  const height = pictureHeight(picture)
  const width = PICTURE_WIDTH
  pen.path(
    [
      ['M', 0, 0],
      ['L', width, 0],
      ['L', width, height],
      ['L', 0, height],
      ['Z'],
    ],
    { fill: colours.background }
  )
  // The map is drawn into its own part of the picture
  const camera = fitCamera(graph, points, width, MAP_HEIGHT, 30)
  drawMap(pen, {
    graph,
    points,
    camera: { ...camera, y: camera.y - HEAD / 2 / camera.zoom },
    width,
    height: MAP_HEIGHT + HEAD,
    colours,
    focus: NO_FOCUS,
    label: picture.label,
  })
  pen.text(shorten(picture.title, 90), 40, 42, {
    size: 28,
    bold: true,
    colour: colours.text,
    halo: colours.background,
  })
  pen.text(picture.summary, 40, 74, {
    size: 16,
    colour: colours.muted,
    halo: colours.background,
  })

  let y = HEAD + MAP_HEIGHT + 34
  const column = (width - 80) / COLUMNS
  chapters.forEach((name, i) => {
    const x = 40 + (i % COLUMNS) * column
    const row = y + Math.floor(i / COLUMNS) * ROW
    pen.circle(x + 6, row, 6, { fill: chapterColour(colours, i) })
    pen.text(shorten(name, 46), x + 20, row, {
      size: 14,
      colour: colours.text,
    })
  })
  y += Math.ceil(chapters.length / COLUMNS) * ROW + 14
  let x = 40
  for (const { kind, name } of kinds) {
    if (kind === 'paper') drawPaper(pen, x + 6, y, 5.5, colours.muted, 1)
    else drawShape(pen, kind, x + 6, y, 6, { fill: colours.muted })
    pen.text(name, x + 20, y, { size: 13, colour: colours.muted })
    x += pen.measure(name, 13) + 44
  }
  pen.text(picture.credit, width - 40, y, {
    size: 13,
    align: 'end',
    colour: colours.muted,
  })
}

const measuringPen = (font: string) => {
  const context = document.createElement('canvas').getContext('2d')
  return context ? new CanvasPen(context, font) : null
}

export function pictureAsSvg(picture: Picture) {
  const ruler = measuringPen(picture.font)
  const pen = new SvgPen(
    (text, size, bold) =>
      ruler?.measure(text, size, bold) ?? text.length * size * 0.55
  )
  drawPicture(pen, picture)
  const svg = pen.finish(
    PICTURE_WIDTH,
    pictureHeight(picture),
    picture.font,
    picture.title
  )
  return new Blob([svg], { type: 'image/svg+xml' })
}

export async function pictureAsPng(picture: Picture) {
  // Safari on phones refuses canvases above about 16 million pixels
  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = PICTURE_WIDTH * scale
  canvas.height = pictureHeight(picture) * scale
  const context = canvas.getContext('2d')
  if (!context) throw new Error('no canvas')
  context.scale(scale, scale)
  drawPicture(new CanvasPen(context, picture.font), picture)
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('no picture'))),
      'image/png'
    )
  )
}

export function pictureName(title: string) {
  const name = title
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `${name || 'document'}-map`
}
