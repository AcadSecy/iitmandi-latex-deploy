import { expect } from 'chai'
import {
  anchorPoint,
  bodyPlace,
  edgePoint,
  inclineCorners,
  linkPath,
  slopeLength,
} from '../../frontend/js/model'
import { coilLength, coilsOf, itemText } from '../../frontend/js/layout'
import { block, force, link, pulley, slope } from './helpers'

const near = (
  point: { x: number; y: number } | undefined,
  x: number,
  y: number
) => {
  expect(point?.x).to.be.closeTo(x, 0.01)
  expect(point?.y).to.be.closeTo(y, 0.01)
}

describe('force diagram model', function () {
  it('puts the corners of a slope where trigonometry has them', function () {
    const [sharp, top, end] = inclineCorners(slope())
    near(sharp, 0, 0)
    near(top, 6, 3.464)
    near(end, 6, 0)
    expect(slopeLength(slope())).to.be.closeTo(6.928, 0.001)
    near(inclineCorners(slope({ flip: true }))[1], -6, 3.464)
  })

  it('turns the anchors of a block with it', function () {
    const body = block({ angle: 90 })
    near(anchorPoint(body, 'east'), 3, 4)
    near(anchorPoint(body, 'north'), 2.5, 3)
    near(anchorPoint(pulley(), 'north east'), 3.354, 3.354)
  })

  it('finds where a line to the centre meets the edge', function () {
    near(edgePoint(block(), { x: 3, y: 9 }), 3, 3.5)
    near(edgePoint(block(), { x: 9, y: 9 }), 3.5, 3.5)
    near(edgePoint(pulley(), { x: 0, y: 3 }), 2.5, 3)
  })

  it('lays a rope over the top of a pulley', function () {
    const items = [pulley({ at: { x: 3, y: 5 } })]
    const path = linkPath(
      items,
      link({ x: 2.5, y: 1 }, { x: 3.5, y: 2 }, { over: 5 })
    )
    expect(path?.arc?.start).to.equal(180)
    expect(path?.arc?.end).to.equal(0)
  })

  it('lays a rope under a pulley that hangs in it', function () {
    const items = [pulley({ at: { x: 3, y: 2 } })]
    const arc = linkPath(
      items,
      link({ x: 2.5, y: 6 }, { x: 3.5, y: 6 }, { over: 5 })
    )?.arc
    expect(arc?.start).to.equal(180)
    expect(arc?.end).to.equal(360)
  })

  it('touches the pulley at a right angle to its radius', function () {
    const items = [pulley({ at: { x: 5, y: 5 }, width: 2 })]
    const a = { x: 0, y: 1 }
    const arc = linkPath(items, link(a, { x: 6, y: 0 }, { over: 5 }))!.arc!
    const angle = (arc.start * Math.PI) / 180
    const touch = { x: 5 + Math.cos(angle), y: 5 + Math.sin(angle) }
    const dot =
      (touch.x - a.x) * Math.cos(angle) + (touch.y - a.y) * Math.sin(angle)
    expect(dot).to.be.closeTo(0, 0.02)
  })

  it('has no path for a rope that ends inside its pulley', function () {
    expect(
      linkPath([pulley()], link({ x: 3, y: 3.1 }, { x: 9, y: 0 }, { over: 5 }))
    ).to.equal(null)
  })

  it('moves a label out of the middle when forces start there', function () {
    expect(bodyPlace([block()], block())).to.equal('middle')
    const body = block()
    expect(bodyPlace([body, force()], body)).to.not.equal('middle')
    expect(bodyPlace([body, force()], body)).to.not.equal('below')
    // a force at the edge leaves the middle free
    const atEdge = force({ at: { of: 1, anchor: 'south' } })
    expect(bodyPlace([body, atEdge], body)).to.equal('middle')
  })

  it('fills a spring with whole turns', function () {
    const path = { a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, arc: null }
    const turn = coilLength(path, 12)
    expect(turn * 12.5 + 0.4 + 0.16).to.be.closeTo(4, 0.02)
    expect(coilsOf(path, turn)).to.equal(12)
  })

  it('puts the label of an arrow beyond its tip', function () {
    const items = [block(), force()]
    const text = itemText(items, items[1])!
    near(text, 3, 1)
    expect(text.anchor).to.equal('north')
  })
})
