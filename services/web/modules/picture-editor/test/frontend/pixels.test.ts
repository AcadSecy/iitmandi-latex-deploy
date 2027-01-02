import { expect } from 'chai'
import {
  applyLight,
  fieldSize,
  lightTable,
  NO_LIGHT,
} from '../../frontend/js/pixels'

const pixels = (...colours: number[][]) =>
  new Uint8ClampedArray(colours.flatMap(colour => [...colour, 255]))

describe('light of a picture', function () {
  it('changes nothing without a change', function () {
    const table = lightTable(NO_LIGHT)
    for (let i = 0; i < 256; i++) expect(table[i]).to.equal(i)
  })

  it('keeps black black and white white when it brightens', function () {
    const table = lightTable({ brightness: 50, contrast: 0 })
    expect(table[0]).to.equal(0)
    expect(table[255]).to.equal(255)
    expect(table[100]).to.be.above(130)
    expect(lightTable({ brightness: -50, contrast: 0 })[100]).to.be.below(70)
  })

  it('moves light and dark apart with more contrast', function () {
    const table = lightTable({ brightness: 0, contrast: 50 })
    expect(table[80]).to.be.below(60)
    expect(table[180]).to.be.above(200)
    const less = lightTable({ brightness: 0, contrast: -50 })
    expect(less[0]).to.be.above(40)
  })

  it('makes greys as bright as the colours look', function () {
    const data = pixels([255, 0, 0], [0, 255, 0], [10, 10, 10])
    applyLight(data, 3, 1, { ...NO_LIGHT, grey: true }, 8)
    expect([...data]).to.deep.equal([
      76, 76, 76, 255, 150, 150, 150, 255, 10, 10, 10, 255,
    ])
  })

  it('leaves what is see-through as it is', function () {
    const data = new Uint8ClampedArray([100, 100, 100, 7])
    applyLight(data, 1, 1, { ...NO_LIGHT, brightness: 20 }, 8)
    expect(data[3]).to.equal(7)
  })

  // paper that gets darker from left to right, yellow lamp light, and lines
  // of ink 45% as bright as the paper under them
  function page(width: number, height: number) {
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const light = 240 - (x / width) * 130
        const isInk = y % 20 < 3 && x % 15 < 9
        const value = isInk ? light * 0.45 : light
        const at = (y * width + x) * 4
        data.set([value, value * 0.95, value * 0.8, 255], at)
      }
    }
    return data
  }

  it('whitens paper in the shade, and keeps the ink dark', function () {
    const [width, height] = [480, 320]
    const data = page(width, height)
    applyLight(data, width, height, { ...NO_LIGHT, page: true }, fieldSize(480))
    for (const x of [30, 240, 450]) {
      const paper = (110 * width + x) * 4
      const ink = (101 * width + x) * 4
      for (let channel = 0; channel < 3; channel++) {
        expect(data[paper + channel], `paper at ${x}`).to.be.above(245)
        expect(data[ink + channel], `ink at ${x}`).to.be.below(110)
      }
    }
  })

  it('keeps a large black part black', function () {
    const [width, height] = [480, 320]
    const data = page(width, height)
    for (let y = 100; y < 160; y++) {
      for (let x = 200; x < 260; x++) {
        data.set([12, 12, 12, 255], (y * width + x) * 4)
      }
    }
    applyLight(data, width, height, { ...NO_LIGHT, page: true }, fieldSize(480))
    expect(data[(130 * width + 230) * 4]).to.be.below(40)
  })
})
