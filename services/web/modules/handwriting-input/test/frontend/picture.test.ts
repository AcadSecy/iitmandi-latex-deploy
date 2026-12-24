import { expect } from 'chai'
import {
  areaBetween,
  greyOf,
  shrinkFor,
  toBase64,
} from '../../frontend/js/picture'

describe('handwriting photo', function () {
  it('turns colours into grey, and clear parts into white paper', function () {
    const rgba = Uint8ClampedArray.from([
      ...[255, 255, 255, 255],
      ...[0, 0, 0, 255],
      ...[0, 0, 255, 255],
      ...[0, 0, 0, 0],
    ])
    expect([...greyOf(rgba)]).to.deep.equal([255, 0, 29, 255])
  })

  it('encodes more pixels than one call can take', function () {
    const bytes = Uint8Array.from({ length: 100000 }, (_, i) => i % 256)
    expect(toBase64(bytes)).to.equal(Buffer.from(bytes).toString('base64'))
  })

  it('shrinks a phone photo to what the recognizer accepts', function () {
    const scale = shrinkFor(4000, 3000)
    expect(4000 * 3000 * scale * scale).to.be.at.most(1_000_001)
    expect(shrinkFor(9000, 60) * 9000).to.equal(3000)
    expect(shrinkFor(300, 100)).to.equal(1)
  })

  it('keeps a dragged box inside the photo, whichever way it is dragged', function () {
    const size = { width: 100, height: 50 }
    expect(
      areaBetween({ x: 120, y: 40 }, { x: 20, y: -5 }, size)
    ).to.deep.equal({ x: 20, y: 0, width: 80, height: 40 })
  })
})
