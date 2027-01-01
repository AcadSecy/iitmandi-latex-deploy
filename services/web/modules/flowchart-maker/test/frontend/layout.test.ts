import { expect } from 'chai'
import { Chart, shapeBox } from '../../frontend/js/chart'
import { freePlace, nextPlace, tidyLayout } from '../../frontend/js/layout'
import { starterChart, STARTERS } from '../../frontend/js/starters'
import { arrow, chart, english, shape } from './helpers'

function expectNoOverlap({ shapes }: Chart) {
  const boxes = shapes.map(shapeBox)
  boxes.forEach((a, i) =>
    boxes.slice(0, i).forEach((b, j) => {
      const apart =
        a.left >= b.right ||
        b.left >= a.right ||
        a.top >= b.bottom ||
        b.top >= a.bottom
      expect(apart, `${shapes[i].id} and ${shapes[j].id}`).to.be.true
    })
  )
}

const at = (chart: Chart, id: string) => {
  const { x, y } = chart.shapes.find(shape => shape.id === id)!
  return { x, y }
}

describe('flowchart layout', function () {
  describe('the next place', function () {
    const step = { kind: 'process', label: 'Step', width: 'normal' } as const

    it('starts in the middle and goes down', function () {
      expect(nextPlace(chart([]), step, null)).to.deep.equal({ x: 0, y: 0 })
      const a = shape('a')
      expect(nextPlace(chart([a]), step, a)).to.deep.equal({ x: 0, y: 2 })
    })

    it('puts the second way of a decision beside it', function () {
      const q = shape('q', { kind: 'decision', label: 'Ok?' })
      const c = chart([q, shape('a', { y: 2.5 })], [arrow('q', 'a')])
      const place = nextPlace(c, step, q)
      expect(place.y).to.equal(0)
      expect(place.x).to.be.greaterThan(3)
    })

    it('goes on to the right in a chart that runs to the right', function () {
      const b = shape('b', { x: 4 })
      const c = chart([shape('a'), b], [arrow('a', 'b')])
      const place = nextPlace(c, step, b)
      expect(place.y).to.equal(0)
      expect(place.x).to.be.greaterThan(7)
    })

    it('takes the side that was asked for', function () {
      const a = shape('a')
      expect(nextPlace(chart([a]), step, a, 'west').x).to.be.lessThan(-3)
      expect(nextPlace(chart([a]), step, a, 'north').y).to.equal(-2)
    })

    it('never covers another shape', function () {
      let c = chart([shape('a')])
      for (let i = 0; i < 30; i++) {
        const added = shape(`s${i}`)
        c = {
          ...c,
          shapes: [
            ...c.shapes,
            { ...added, ...nextPlace(c, added, c.shapes[0]) },
          ],
        }
      }
      expectNoOverlap(c)
      expect(freePlace(c.shapes, shape('x'))).to.not.deep.equal({ x: 0, y: 0 })
    })
  })

  describe('tidy up', function () {
    it('puts a chain in one line', function () {
      const c = tidyLayout(
        chart(
          [
            shape('a', { x: 3, y: 7 }),
            shape('b', { x: -2, y: 1 }),
            shape('c', { x: 9 }),
          ],
          [arrow('a', 'b'), arrow('b', 'c')]
        ),
        'down'
      )
      expect(at(c, 'a')).to.deep.equal({ x: 0, y: 0 })
      expect(at(c, 'b')).to.deep.equal({ x: 0, y: 2 })
      expect(at(c, 'c')).to.deep.equal({ x: 0, y: 4 })
    })

    it('runs to the right too', function () {
      const c = tidyLayout(
        chart([shape('a'), shape('b', { y: 3 })], [arrow('a', 'b')]),
        'right'
      )
      expect(at(c, 'a').y).to.equal(at(c, 'b').y)
      expect(at(c, 'b').x).to.be.greaterThan(3.5)
    })

    it('spreads the ways of a decision and joins them again', function () {
      const c = tidyLayout(
        chart(
          [
            shape('q', { kind: 'decision', label: 'Ok?' }),
            shape('a'),
            shape('b', { x: 1 }),
            shape('end', { kind: 'start' }),
          ],
          [
            arrow('q', 'a'),
            arrow('q', 'b'),
            arrow('a', 'end'),
            arrow('b', 'end'),
          ]
        ),
        'down'
      )
      expectNoOverlap(c)
      expect(at(c, 'a').y).to.equal(at(c, 'b').y)
      expect(at(c, 'a').x).to.be.lessThan(at(c, 'q').x)
      expect(at(c, 'b').x).to.be.greaterThan(at(c, 'q').x)
      expect(at(c, 'end').x).to.be.closeTo(at(c, 'q').x, 0.5)
    })

    it('leaves loops where they lead back', function () {
      const c = tidyLayout(
        chart(
          [shape('a', { kind: 'start' }), shape('b'), shape('c')],
          [arrow('a', 'b'), arrow('b', 'c'), arrow('c', 'b'), arrow('c', 'a')]
        ),
        'down'
      )
      expect(at(c, 'a').y).to.be.lessThan(at(c, 'b').y)
      expect(at(c, 'b').y).to.be.lessThan(at(c, 'c').y)
    })

    it('covers nothing in larger charts, whatever they look like', function () {
      let seed = 7
      const random = (n: number) => {
        seed = (seed * 16807) % 2147483647
        return seed % n
      }
      for (let round = 0; round < 15; round++) {
        const kinds = ['start', 'process', 'decision', 'data', 'state'] as const
        const shapes = Array.from({ length: 4 + random(30) }, (_, i) =>
          shape(`s${i}`, {
            kind: kinds[random(5)],
            label: 'word '.repeat(1 + random(9)),
            width: (['narrow', 'normal', 'wide'] as const)[random(3)],
            x: random(20),
            y: random(20),
          })
        )
        const arrows = Array.from({ length: random(45) }, (_, i) => ({
          ...arrow(`s${random(shapes.length)}`, `s${random(shapes.length)}`),
          id: `arrow${i}`,
        }))
        for (const direction of ['down', 'right'] as const) {
          const c = tidyLayout(chart(shapes, arrows), direction)
          expectNoOverlap(c)
          expect(
            c.shapes.every(
              ({ x, y }) =>
                x * 2 === Math.round(x * 2) && y * 2 === Math.round(y * 2)
            )
          ).to.be.true
        }
      }
    })

    it('changes nothing in an empty chart', function () {
      expect(tidyLayout(chart([]), 'down').shapes).to.deep.equal([])
    })
  })

  it('has starters without overlaps and with real texts', function () {
    for (const starter of STARTERS) {
      const c = starterChart(starter, english)
      expectNoOverlap(c)
      for (const { label } of c.shapes) expect(label, starter).to.be.a('string')
    }
  })
})
