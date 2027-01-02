import { expect } from 'chai'
import {
  boxOf,
  classesOf,
  quartiles,
  sharesOf,
  summary,
} from '../../frontend/js/statistics'

describe('chart statistics', function () {
  it('finds the mean and the standard deviation of a sample', function () {
    const { count, mean, spread } = summary([2, 4, 4, 4, 5, 5, 7, 9])
    expect([count, mean]).to.deep.equal([8, 5])
    expect(spread).to.be.closeTo(2.1380899, 1e-7)
    expect(summary([3]).spread).to.equal(null)
  })

  it('finds quartiles as QUARTILE.INC does', function () {
    // the values that Microsoft's help page for QUARTILE.INC shows
    expect(quartiles([1, 2, 4, 7, 8, 9, 10, 12], 'inclusive')).to.deep.equal([
      3.5, 7.5, 9.25,
    ])
    expect(quartiles([1, 2, 3, 4], 'inclusive')).to.deep.equal([
      1.75, 2.5, 3.25,
    ])
  })

  it('finds quartiles from the two halves', function () {
    expect(quartiles([1, 2, 3, 4, 5, 6, 7], 'halves')).to.deep.equal([2, 4, 6])
    expect(
      quartiles([6, 7, 15, 36, 39, 40, 41, 42, 43, 47, 49], 'halves')
    ).to.deep.equal([15, 40, 43])
    expect(quartiles([7, 15, 36, 39, 40, 41], 'halves')).to.deep.equal([
      15, 37.5, 40,
    ])
  })

  it('draws whiskers to the last reading that is near', function () {
    const box = boxOf([10, 1, 12, 11, 13, 14, 12, 30, 30], 'inclusive', false)
    expect(box).to.deep.equal({
      count: 9,
      low: 10,
      q1: 11,
      median: 12,
      q3: 14,
      high: 14,
      far: [1, 30],
    })
    expect(boxOf([10, 1, 12, 30], 'inclusive', true)).to.include({
      low: 1,
      high: 30,
    })
  })

  it('works with readings as small as the charge of an electron', function () {
    const values = [1.6, 3.2, 4.8, 1.61, 1.58, 99].map(v => Number(`${v}e-19`))
    expect(boxOf(values, 'inclusive', false).far).to.deep.equal([99e-19])
    expect(
      classesOf(values.slice(0, 5), null)!.counts.length
    ).to.be.greaterThan(2)
  })

  it('chooses classes with easy edges', function () {
    const heights = [
      151, 154, 156, 158, 159, 160, 161, 162, 163, 163, 164, 165, 165, 166, 167,
      168, 169, 171, 173, 178,
    ]
    const classes = classesOf(heights, null)!
    expect(classes).to.deep.equal({
      start: 150,
      width: 5,
      counts: [2, 3, 6, 6, 2, 1],
    })
  })

  it('counts every reading once, and one on an edge above it', function () {
    const classes = classesOf([0.1, 0.2, 0.3, 0.3, 0.6, 0.7, 0.9], 3)!
    expect(classes.counts).to.have.length(3)
    expect(classes.counts.reduce((a, b) => a + b)).to.equal(7)
    const tens = classesOf([10, 12, 20, 25, 30, 39], 3)!
    expect(tens).to.deep.equal({ start: 10, width: 10, counts: [2, 2, 2] })
  })

  it('gives any wanted number of classes with the ends in use', function () {
    const values = Array.from({ length: 60 }, (_, i) => Math.sqrt(i * 7.3) + 3)
    for (let n = 1; n <= 40; n++) {
      const { start, width, counts } = classesOf(values, n)!
      expect(counts, `${n}`).to.have.length(n)
      expect(counts.reduce((a, b) => a + b)).to.equal(60)
      expect(start).to.be.at.most(Math.min(...values))
      expect(start + n * width).to.be.above(Math.max(...values))
      expect(counts[0], `${n} first`).to.be.above(0)
      expect(counts[n - 1], `${n} last`).to.be.above(0)
    }
  })

  it('gives whole numbers a class each', function () {
    const dice = [1, 2, 2, 3, 3, 3, 4, 4, 5, 6, 6, 1, 5, 4]
    expect(classesOf(dice, null)).to.deep.equal({
      start: 0.5,
      width: 1,
      counts: [2, 2, 3, 3, 2, 2],
    })
  })

  it('has no classes for equal readings', function () {
    expect(classesOf([2, 2, 2], null)).to.equal(null)
    expect(classesOf([2], null)).to.equal(null)
  })

  it('makes shares that add up to 100', function () {
    expect(sharesOf([1, 1, 1], 1)).to.deep.equal([33.4, 33.3, 33.3])
    expect(sharesOf([1, 1, 1], 0)).to.deep.equal([34, 33, 33])
    for (let n = 2; n < 12; n++) {
      const values = Array.from({ length: n }, (_, i) => 1 + ((i * 37) % 11))
      const sum = sharesOf(values, 1).reduce((a, b) => a + b * 10, 0)
      expect(Math.round(sum)).to.equal(1000)
    }
  })
})
