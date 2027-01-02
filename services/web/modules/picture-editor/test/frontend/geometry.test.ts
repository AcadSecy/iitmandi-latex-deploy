import { expect } from 'chai'
import {
  cropOfShape,
  dragEdge,
  fitted,
  frameSize,
  fromFrame,
  moveCrop,
  toFrame,
  turnCrop,
  WHOLE,
} from '../../frontend/js/geometry'

const PHOTO = { width: 400, height: 300 }

describe('picture geometry', function () {
  it('keeps very large photos to a size that browsers can hold', function () {
    const size = fitted({ width: 8064, height: 6048 }, 4096, 12e6)
    expect(size.width).to.be.at.most(4096)
    expect(size.width * size.height).to.be.at.most(12.01e6)
    expect(size.width / size.height).to.be.closeTo(4 / 3, 0.001)
    expect(fitted(PHOTO, 4096)).to.deep.equal(PHOTO)
  })

  it('swaps the sides for a turn by 90 degrees', function () {
    expect(frameSize(PHOTO, { quarter: 1, tilt: 0 })).to.deep.equal({
      width: 300,
      height: 400,
    })
  })

  it('leaves no empty corners when a picture is straightened', function () {
    for (const tilt of [-20, -3.5, 1, 12]) {
      const turn = { quarter: 0, tilt }
      const { width, height } = frameSize(PHOTO, turn)
      expect(width / height).to.be.closeTo(4 / 3, 1e-9)
      const corners = [0, 1].flatMap(x =>
        [0, 1].map(y => fromFrame({ x, y }, PHOTO, turn))
      )
      for (const { x, y } of corners) {
        expect(x).to.be.within(-1e-9, 1 + 1e-9)
        expect(y).to.be.within(-1e-9, 1 + 1e-9)
      }
      // as large as possible: some corner is on the edge
      const gaps = corners.flatMap(({ x, y }) => [x, 1 - x, y, 1 - y])
      expect(Math.min(...gaps)).to.be.closeTo(0, 1e-9)
    }
  })

  it('finds a point of the picture again after every turn', function () {
    const point = { x: 0.2, y: 0.7 }
    for (const quarter of [0, 1, 2, 3]) {
      const turn = { quarter, tilt: 7 }
      const back = fromFrame(toFrame(point, PHOTO, turn), PHOTO, turn)
      expect(back.x).to.be.closeTo(point.x, 1e-9)
      expect(back.y).to.be.closeTo(point.y, 1e-9)
    }
    // the top left corner goes to the top right
    const corner = toFrame({ x: 0, y: 0 }, PHOTO, { quarter: 1, tilt: 0 })
    expect(corner.x).to.be.closeTo(1, 1e-9)
    expect(corner.y).to.be.closeTo(0, 1e-9)
  })

  it('turns the crop with the picture', function () {
    const crop = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 }
    const turned = turnCrop(crop, true)
    expect(turned.x).to.be.closeTo(0.4, 1e-9)
    expect(turned.y).to.be.closeTo(0.1, 1e-9)
    expect(turned).to.include({ width: 0.4, height: 0.3 })
    const back = turnCrop(turned, false)
    expect(back.x).to.be.closeTo(crop.x, 1e-9)
    expect(back.y).to.be.closeTo(crop.y, 1e-9)
  })

  it('keeps the crop inside, and not too small', function () {
    const crop = { x: 0.5, y: 0.5, width: 0.3, height: 0.3 }
    expect(moveCrop(crop, 9, -9)).to.deep.include({ x: 0.7, y: 0 })
    const tiny = dragEdge(crop, 'nw', { x: 2, y: 2 }, null)
    expect(tiny.width).to.be.above(0.02)
    expect(tiny.x + tiny.width).to.be.closeTo(0.8, 1e-9)
    const out = dragEdge(crop, 'se', { x: 2, y: 2 }, null)
    expect(out).to.deep.equal({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 })
  })

  it('keeps a shape at every edge and corner', function () {
    const ratio = 1.5
    const crop = cropOfShape(WHOLE, ratio)
    expect(crop.width / crop.height).to.be.closeTo(ratio, 1e-9)
    for (const edge of ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'] as const) {
      for (const point of [
        { x: 0.3, y: 0.4 },
        { x: 0.95, y: 0.02 },
        { x: 3, y: 3 },
      ]) {
        const next = dragEdge(crop, edge, point, ratio)
        expect(next.width / next.height, edge).to.be.closeTo(ratio, 1e-6)
        expect(next.x).to.be.at.least(-1e-9)
        expect(next.y).to.be.at.least(-1e-9)
        expect(next.x + next.width).to.be.at.most(1 + 1e-9)
        expect(next.y + next.height).to.be.at.most(1 + 1e-9)
      }
    }
  })
})
