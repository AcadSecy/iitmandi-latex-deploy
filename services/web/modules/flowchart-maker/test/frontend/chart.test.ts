import { expect } from 'chai'
import {
  arrowLabelBox,
  Chart,
  chartBox,
  port,
  routeArrows,
  runsToTheRight,
  shapeAt,
  shapeSize,
} from '../../frontend/js/chart'
import { arrow, chart, shape } from './helpers'

const way = (chart: Chart, id: string) => {
  const route = routeArrows(chart).get(id)!
  return `${route.way} ${route.fromSide} ${route.toSide}`
}

describe('flowchart geometry', function () {
  it('gives shapes the size that TikZ gives them', function () {
    // measured in a real document, without the half line width
    const size = (change: Parameters<typeof shape>[1]) =>
      shapeSize(shape('a', change))
    expect(size({ label: 'Step' })).to.deep.include({
      halfWidth: 1.5,
      halfHeight: 0.5,
    })
    expect(size({ label: 'Step one\ntwo\nthree' }).halfHeight).to.be.closeTo(
      0.7,
      0.04
    )
    const decision = size({ kind: 'decision', label: 'Ready?' })
    expect(decision.halfWidth).to.be.closeTo(1.487, 0.02)
    expect(decision.halfHeight).to.be.closeTo(0.743, 0.02)
    expect(size({ kind: 'data', label: 'Input' }).halfWidth).to.be.closeTo(
      1.424,
      0.02
    )
    expect(size({ kind: 'state', label: 'abc' }).halfWidth).to.be.closeTo(
      0.7,
      0.02
    )
  })

  it('draws a straight line to a shape below', function () {
    const c = chart([shape('a'), shape('b', { y: 2 })], [arrow('a', 'b')])
    const route = routeArrows(c).get('a>b')!
    expect(route.way).to.equal('direct')
    expect(route.points).to.deep.equal([
      { x: 0, y: 0.5 },
      { x: 0, y: 1.5 },
    ])
  })

  it('leaves a decision at the side and turns down', function () {
    const c = chart(
      [
        shape('q', { kind: 'decision', label: 'Ok?' }),
        shape('a', { x: 0, y: 2.5 }),
        shape('b', { x: 4, y: 2.5 }),
      ],
      [arrow('q', 'a'), arrow('q', 'b')]
    )
    expect(way(c, 'q>a')).to.equal('direct south north')
    expect(way(c, 'q>b')).to.equal('corner east north')
  })

  it('goes around for a way back', function () {
    const c = chart(
      [shape('a'), shape('b', { y: 2 }), shape('c', { y: 4 })],
      [arrow('a', 'b'), arrow('b', 'c'), arrow('c', 'a')]
    )
    const route = routeArrows(c).get('c>a')!
    expect(route.way).to.equal('detour')
    expect(route.fromSide).to.equal(route.toSide)
    expect(route.fromSide).to.be.oneOf(['east', 'west'])
    // outside of the shape in between
    expect(Math.abs(route.points[1].x)).to.be.greaterThan(1.7)
  })

  it('does not lay two ways back on each other', function () {
    const c = chart(
      [
        shape('a'),
        shape('b', { y: 2 }),
        shape('c', { y: 4 }),
        shape('d', { y: 6 }),
      ],
      [
        arrow('a', 'b'),
        arrow('b', 'c'),
        arrow('c', 'd'),
        arrow('d', 'a', { fromSide: 'east', toSide: 'east' }),
        arrow('c', 'b', { fromSide: 'east', toSide: 'east' }),
      ]
    )
    const routes = routeArrows(c)
    expect(
      Math.abs(routes.get('d>a')!.points[1].x - routes.get('c>b')!.points[1].x)
    ).to.be.greaterThan(0.3)
  })

  it('writes a label where the line has room for it', function () {
    const c = chart(
      [
        shape('q', { kind: 'decision', label: 'Ok?' }),
        shape('b', { x: 5, y: 1 }),
      ],
      [arrow('q', 'b', { label: 'No', fromSide: 'south', toSide: 'west' })]
    )
    const route = routeArrows(c).get('q>b')!
    expect(route.labelLast).to.be.true
    expect(route.labelSide).to.equal('above')
    expect(route.labelAt.y).to.equal(1)
  })

  it('does not cross other arrows when there is another way', function () {
    // the answer No leads to a step further down that leads back up
    const c = chart(
      [
        shape('a'),
        shape('q', { kind: 'decision', label: 'Ok?', y: 2.5 }),
        shape('b', { y: 5 }),
        shape('c', { x: 6, y: 5 }),
      ],
      [
        arrow('a', 'q'),
        arrow('q', 'b'),
        arrow('q', 'c', { label: 'No' }),
        arrow('c', 'a'),
      ]
    )
    expect(way(c, 'q>c')).to.equal('corner east north')
    expect(way(c, 'c>a')).to.equal('detour east east')
  })

  it('keeps the sides that were chosen', function () {
    const c = chart(
      [shape('a'), shape('b', { x: 5, y: 3 })],
      [arrow('a', 'b', { fromSide: 'east', toSide: 'north' })]
    )
    expect(way(c, 'a>b')).to.equal('corner east north')
  })

  it('draws slanted lines from border to border', function () {
    const c = chart(
      [
        shape('a', { kind: 'state', label: 'a' }),
        shape('b', { kind: 'decision', label: 'b', x: 6, y: 6 }),
      ],
      [arrow('a', 'b', { straight: true, label: 'x' })]
    )
    const { points, labelSide } = routeArrows(c).get('a>b')!
    const radius = shapeSize(c.shapes[0]).halfWidth
    expect(Math.hypot(points[0].x, points[0].y)).to.be.closeTo(radius, 0.001)
    const { halfWidth, halfHeight } = shapeSize(c.shapes[1])
    expect(
      (6 - points[1].x) / halfWidth + (6 - points[1].y) / halfHeight
    ).to.be.closeTo(1, 0.001)
    expect(labelSide).to.equal('above right')
  })

  it('knows which way the chart runs', function () {
    const row = [shape('a'), shape('b', { x: 4 }), shape('c', { x: 8 })]
    const arrows = [arrow('a', 'b'), arrow('b', 'c')]
    expect(runsToTheRight(chart(row, arrows))).to.be.true
    expect(
      runsToTheRight(
        chart(
          row.map(s => ({ ...s, x: 0, y: s.x / 2 })),
          arrows
        )
      )
    ).to.be.false
  })

  it('measures the whole chart with its labels', function () {
    const c = chart(
      [shape('a'), shape('b', { y: 2 })],
      [arrow('a', 'b', { label: 'a rather long label here' })]
    )
    const box = chartBox(c)!
    expect(box.left).to.equal(-1.5)
    expect(box.right).to.be.greaterThan(2)
    expect(box.bottom).to.equal(2.5)
    expect(chartBox(chart([]))).to.be.null
    expect(arrowLabelBox('', routeArrows(c).get('a>b')!)).to.be.null
  })

  it('finds the shape at a point, the upper one first', function () {
    const c = chart([shape('a'), shape('b', { x: 1 })])
    expect(shapeAt(c, { x: 1, y: 0 })?.id).to.equal('b')
    expect(shapeAt(c, { x: -1, y: 0 })?.id).to.equal('a')
    expect(shapeAt(c, { x: 9, y: 0 })).to.be.undefined
    expect(port(c.shapes[0], 'west')).to.deep.equal({ x: -1.5, y: 0 })
  })
})
