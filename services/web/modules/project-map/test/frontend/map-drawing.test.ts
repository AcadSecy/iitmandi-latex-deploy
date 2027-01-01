import { expect } from 'chai'
import { buildGraph, ITEM_KINDS, MAX_NODES } from '../../frontend/js/map-graph'
import type { Graph } from '../../frontend/js/map-graph'
import { MapLayout } from '../../frontend/js/map-layout'
import {
  chapterColour,
  convexHull,
  fitCamera,
  itemAt,
  nextInDirection,
  shorten,
  type MapColours,
} from '../../frontend/js/map-drawing'
import { brightAround, search } from '../../frontend/js/map-focus'
import {
  drawPicture,
  pictureName,
  type Picture,
} from '../../frontend/js/map-picture'
import { SvgPen } from '../../frontend/js/map-pens'
import { readDocument, type Kind } from '../../frontend/js/read-document'
import { sampleThesis } from './sample-thesis'

const everything = new Set<Kind>(ITEM_KINDS)
const colours: MapColours = {
  background: '#ffffff',
  text: '#101010',
  muted: '#777777',
  line: '#dddddd',
  accent: '#0000ff',
  danger: '#ff0000',
  chapters:
    '#257de0,#f47230,#00b894,#f2a600,#ee7fac,#008a17,#6a4ce2,#ec4647'.split(
      ','
    ),
}
const thesis = (size = {}) => readDocument(sampleThesis(size), 'main.tex')
const without = (...kinds: Kind[]) =>
  new Set([...everything].filter(kind => !kinds.includes(kind)))
const countOf = (graph: Graph, kind: Kind) =>
  graph.nodes.filter(node => node.kind === kind).length

describe('project map: graph', function () {
  it('shows every item once, joined to its heading', async function () {
    const map = await thesis()
    const graph = buildGraph(map, everything)
    expect(graph.nodes).to.have.length(map.nodes.length)
    const figure = graph.nodes.findIndex(node => node.kind === 'figure')
    const parent = graph.shownAs.get(graph.nodes[figure].parent!)!
    expect(graph.edges).to.deep.include({
      from: parent,
      to: figure,
      kind: 'contains',
      count: 1,
    })
    expect(graph.neighbours[parent].has(figure)).to.equal(true)
  })

  it('leaves out hidden kinds and moves their lines to the heading above', async function () {
    const map = await readDocument(
      new Map([
        [
          'main.tex',
          `\\documentclass{report}\\begin{document}\\chapter{A}\\section{B}
\\begin{figure}\\caption{F \\cite{k}}\\label{f}\\end{figure}\\ref{f}\\end{document}`,
        ],
      ]),
      'main.tex'
    )
    const graph = buildGraph(map, without('section', 'figure'))
    expect(graph.nodes.map(node => node.kind)).to.deep.equal([
      'document',
      'section',
      'paper',
    ])
    expect(graph.edges.map(edge => [edge.from, edge.to, edge.kind])).to.eql([
      [0, 1, 'contains'],
      [1, 2, 'cites'],
    ])
    // A hidden section is found at its chapter
    const section = map.nodes.find(node => node.title === 'B')!
    expect(graph.shownAs.get(section.id)).to.equal(1)
  })

  it('puts many items into one dot when there are too many', async function () {
    const map = await thesis({
      chapters: 14,
      sections: 9,
      figures: 260,
      papers: 600,
    })
    expect(map.nodes.length).to.be.greaterThan(MAX_NODES)
    const graph = buildGraph(map, everything)
    expect(graph.nodes.length).to.be.at.most(MAX_NODES)
    expect(countOf(graph, 'figure')).to.equal(260)
    const group = graph.nodes.find(node => !node.node)!
    expect(group.members.length).to.be.greaterThan(2)
    expect(graph.nodes[graph.shownAs.get(group.members[0].id)!]).to.equal(group)
    const tiny = buildGraph(map, everything, 60)
    expect(tiny.nodes.length).to.be.lessThan(120)
    for (const node of map.nodes) {
      expect(tiny.shownAs.has(node.id), node.id).to.equal(true)
    }
  })

  it('makes longer chapters larger', async function () {
    const graph = buildGraph(await thesis(), everything)
    const [long, short] = ['Results', 'Conclusions and future work'].map(
      title => graph.nodes.find(node => node.node?.title === title)!.r
    )
    expect(long).to.be.greaterThan(short * 1.2)
  })
})

describe('project map: layout', function () {
  it('settles, keeps items apart and chapters on their own ground', async function () {
    const graph = buildGraph(await thesis(), everything)
    const layout = new MapLayout(graph)
    let steps = 0
    while (layout.run(5)) steps++
    expect(steps).to.be.lessThan(400)
    expect(layout.settled).to.equal(true)
    const { x, y } = layout
    let overlaps = 0
    graph.nodes.forEach((a, i) => {
      expect(Number.isFinite(x[i]) && Number.isFinite(y[i])).to.equal(true)
      graph.nodes.forEach((b, j) => {
        if (j > i && Math.hypot(x[i] - x[j], y[i] - y[j]) < (a.r + b.r) * 0.8) {
          overlaps++
        }
      })
    })
    expect(overlaps).to.be.lessThan(4)
    const centre = (chapter: number) => {
      const own = graph.nodes.flatMap((n, i) =>
        n.chapter === chapter ? [i] : []
      )
      return {
        x: own.reduce((sum, i) => sum + x[i], 0) / own.length,
        y: own.reduce((sum, i) => sum + y[i], 0) / own.length,
      }
    }
    const centres = [0, 1, 2, 3, 4, 5, 6, 7].map(centre)
    const astray = graph.nodes.filter((node, i) => {
      if (node.chapter < 0) return false
      const far = centres.map(c => Math.hypot(c.x - x[i], c.y - y[i]))
      return far.indexOf(Math.min(...far)) !== node.chapter
    })
    expect(astray.length).to.be.lessThan(12)
  })

  it('gives the same map every time and stays put when a filter changes', async function () {
    const map = await thesis({ chapters: 3, figures: 9, papers: 12 })
    const graph = buildGraph(map, everything)
    const one = new MapLayout(graph)
    const two = new MapLayout(graph)
    one.finish()
    two.finish()
    expect([...one.x]).to.deep.equal([...two.x])
    const fewer = buildGraph(map, without('paper'))
    const next = new MapLayout(fewer, one.positions())
    const chapter = map.chapters[0]
    expect(next.positions().get(chapter)).to.deep.equal(
      one.positions().get(chapter)
    )
  })

  it('has nothing to do for one dot', async function () {
    const graph = buildGraph(await readDocument(new Map(), null), everything)
    const layout = new MapLayout(graph)
    layout.finish()
    expect(layout.run(1)).to.equal(false)
    expect(fitCamera(graph, layout, 300, 200).zoom).to.be.greaterThan(0)
  })
})

describe('project map: drawing', function () {
  const picture = async (size = {}): Promise<Picture> => {
    const map = await thesis(size)
    map.nodes[1].title = 'Less < more & "all"'
    const graph = buildGraph(map, everything)
    const layout = new MapLayout(graph)
    layout.finish()
    return {
      graph,
      points: layout,
      colours,
      font: '"Noto Sans", sans-serif',
      title: map.title,
      summary: '12 words',
      chapters: map.chapters,
      kinds: ITEM_KINDS.map(kind => ({ kind, name: kind })),
      credit: 'Made here',
      label: node => node.node?.title ?? 'group',
    }
  }

  it('writes a well-formed SVG file', async function () {
    const pen = new SvgPen((text, size) => text.length * size * 0.5)
    drawPicture(pen, await picture())
    const svg = pen.finish(1600, 1200, '"Noto Sans", sans-serif', 'A & B')
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
    expect(parsed.querySelector('parsererror')).to.equal(null)
    expect(parsed.querySelector('title')!.textContent).to.equal('A & B')
    const texts = Array.from(parsed.querySelectorAll('text'), text =>
      text.textContent!.trim()
    )
    expect(texts).to.include('Landslides in the Western Himalaya')
    expect(texts).to.include('Less < more & "all"')
    expect(svg).not.to.match(/NaN|undefined|Infinity/)
  })

  it('has other colours after the eighth chapter', function () {
    const seen = new Set(
      Array.from({ length: 24 }, (_, i) => chapterColour(colours, i))
    )
    expect(seen.size).to.equal(24)
    expect(chapterColour(colours, -1)).to.equal(colours.muted)
  })

  it('finds the item below the pointer and the next one for an arrow key', async function () {
    const graph = {
      nodes: [{ r: 10 }, { r: 10 }, { r: 10 }],
    } as unknown as Graph
    const points = { x: [0, 100, 0], y: [0, 5, 100] }
    const camera = { x: 0, y: 0, zoom: 2 }
    expect(itemAt(graph, points, camera, 400, 400, 200, 215)).to.equal(0)
    expect(itemAt(graph, points, camera, 400, 400, 200, 230)).to.equal(-1)
    expect(itemAt(graph, points, camera, 400, 400, 395, 205)).to.equal(1)
    expect(nextInDirection(points, 3, 0, 1, 0)).to.equal(1)
    expect(nextInDirection(points, 3, 0, 0, 1)).to.equal(2)
    expect(nextInDirection(points, 3, 0, 0, -1)).to.equal(-1)
  })

  it('draws an outline around points', function () {
    expect(
      convexHull([
        [0, 0],
        [4, 0],
        [2, 2],
        [4, 4],
        [0, 4],
      ])
    ).to.have.length(4)
  })

  it('shortens names at a space and makes file names', function () {
    expect(shorten('A long name of a chapter', 14)).to.equal('A long name…')
    expect(shorten('Short', 14)).to.equal('Short')
    expect(pictureName('Übung: ../x\\y')).to.equal('U-bung-x-y-map')
    expect(pictureName('हिमालय')).to.match(/-map$/)
    expect(pictureName('...')).to.equal('document-map')
  })
})

describe('project map: search and light', function () {
  it('finds items by any of their words', async function () {
    const map = await thesis()
    const find = (query: string) =>
      search(map, query, node => (node.kind === 'figure' ? 'Figure' : ''))
    expect(find('  ')).to.equal(null)
    expect(find('RESULTS')!.map(node => node.title)).to.deep.equal(['Results'])
    expect(find('figure season 12')!.map(n => n.title)).to.deep.equal([
      'Movement of the slope in season 12',
    ])
    expect(find('fig:3')!.length).to.be.greaterThan(5)
    expect(find('nothing like this')).to.deep.equal([])
  })

  it('lights up a chapter with what is in it and what it refers to', async function () {
    const map = await thesis()
    const graph = buildGraph(map, everything)
    const chapter = graph.shownAs.get(map.chapters[2])!
    const { bright, core } = brightAround(graph, chapter)
    graph.nodes.forEach((node, i) => {
      if (node.node?.chapter === map.chapters[2]) {
        expect(bright.has(i), node.id).to.equal(true)
      }
    })
    expect(bright.size).to.be.lessThan(graph.nodes.length)
    expect(core.has(chapter)).to.equal(true)
    expect(core.size).to.be.lessThan(bright.size)
  })
})
