import { expect } from 'chai'
import {
  Fit,
  fitLine,
  judge,
  Model,
  studentTail,
  valueAt,
} from '../../frontend/js/fit'

// The expected values were worked out outside this code: the normal equations
// in exact fractions, logarithms with 50 digits, and for errors in both x and
// y a search for the least chi squared, which also agrees with the values
// published for Pearson's data with York's weights.

const near = (actual: number | null, expected: number, part = 1e-10) => {
  expect(actual).to.be.a('number')
  expect(
    Math.abs(actual! - expected),
    `${actual} is not ${expected}`
  ).to.be.at.most(part * Math.abs(expected))
}

const readings = (
  x: number[],
  y: number[],
  ey?: (number | null)[],
  ex?: (number | null)[]
) =>
  x.map((value, i) => ({
    x: value,
    y: y[i],
    ex: ex?.[i] ?? null,
    ey: ey?.[i] ?? null,
  }))

const fitOf = (...args: Parameters<typeof fitLine>): Fit => {
  const result = fitLine(...args)
  if ('problem' in result) throw new Error(JSON.stringify(result.problem))
  return result.fit
}
const problemOf = (...args: Parameters<typeof fitLine>) => {
  const result = fitLine(...args)
  return 'problem' in result ? result.problem : null
}

const X = [0.5, 1, 1.5, 2, 2.5, 3]
const Y = [1.3, 2.1, 3.4, 3.9, 5.2, 5.8]
const E = [0.1, 0.1, 0.2, 0.1, 0.3, 0.2]

const PEARSON_X = [0, 0.9, 1.8, 2.6, 3.3, 4.4, 5.2, 6.1, 6.5, 7.4]
const PEARSON_Y = [5.9, 5.4, 4.4, 4.6, 3.5, 3.7, 2.8, 2.8, 2.4, 1.5]
const PEARSON_EX = [1000, 1000, 500, 800, 200, 80, 60, 20, 1.8, 1].map(
  w => 1 / Math.sqrt(w)
)
const PEARSON_EY = [1, 1.8, 4, 8, 20, 20, 70, 70, 100, 500].map(
  w => 1 / Math.sqrt(w)
)

describe('line fit: the mathematics', function () {
  it('has no R squared when all y are the same', function () {
    for (const n of [3, 6, 7, 10]) {
      const x = Array.from({ length: n }, (_, i) => i + 1)
      for (const y of [0.1, 1 / 3, 9.81]) {
        const fit = fitOf(
          readings(
            x,
            x.map(() => y)
          ),
          'line'
        )
        expect(fit.rSquared).to.equal(null)
        expect(fit.slope).to.equal(0)
      }
    }
  })

  it('finds the line when each reading has an error in x or in y only', function () {
    // plain steps of the method go to and fro between -0.035 and -5.36
    const fit = fitOf(
      readings(
        [14332.77109, 15513.74872, 16319.13987, 16352.14767, 16814.68607],
        [-145.3032253, -35.03893176, 153.0892597, -138.5971448, -95.60917508],
        [302, 60.8, null, null, 56.4],
        [null, null, 584, 411, null]
      ),
      'line'
    )
    // least chi squared, found by a search with 40 digits
    near(fit.slope, -0.16499968983758811, 1e-6)
    near(fit.chiSquared, 11.584442961971787, 1e-6)
  })

  describe('ordinary least squares', function () {
    it('fits a line', function () {
      const fit = fitOf(readings(X, Y), 'line')
      near(fit.slope, 1.8457142857142856)
      near(fit.slopeError, 0.09686234007688473)
      near(fit.intercept, 0.38666666666666666)
      near(fit.interceptError, 0.18861230918103722)
      near(fit.rSquared, 0.9891036073759224)
      near(fit.residuals[2], 0.24476190476190476)
      expect(fit.chiSquared).to.equal(null)
      expect(fit.freedom).to.equal(4)
      expect(fit.weights).to.equal('none')
      expect(fit.far).to.deep.equal([])
    })

    it('fits a line through the origin', function () {
      const fit = fitOf(readings(X, Y), 'origin')
      near(fit.slope, 2.024175824175824)
      near(fit.slopeError, 0.05440614838423139)
      near(fit.rSquared, 0.9964008199176558)
      near(fit.residuals[0], 0.2879120879120879)
      expect(fit.intercept).to.equal(0)
      expect(fit.interceptError).to.equal(null)
      expect(fit.freedom).to.equal(5)
    })

    it('works with huge and tiny numbers', function () {
      const fit = fitOf(
        readings(
          [1.1e-34, 2.3e-34, 3.0e-34, 4.2e-34],
          [1.0e200, 2.1e200, 2.9e200, 4.4e200]
        ),
        'line'
      )
      near(fit.slope, 1.099009900990099e234)
      near(fit.slopeError, 6.331990873393854e232)
      near(fit.intercept, -3.1237623762376236e199, 1e-9)
      near(fit.interceptError, 1.8225797328672793e199)
      near(fit.rSquared, 0.9934047150643404)
    })

    it('keeps its precision far from the origin', function () {
      const years = fitOf(
        readings([2001, 2002, 2003, 2004, 2005], [10.1, 12, 13.9, 16.2, 18]),
        'line'
      )
      near(years.slope, 2)
      near(years.intercept, -3991.96)
      near(years.interceptError, 83.39156072409246)
      near(years.residuals[2], -0.14, 1e-9)
      const far = fitOf(
        readings([1e9 + 1, 1e9 + 2, 1e9 + 3, 1e9 + 4], [5, 7.1, 8.9, 11]),
        'line'
      )
      near(far.slope, 1.98, 1e-6)
      near(far.slopeError, 0.042426406871192854, 1e-5)
      near(far.residuals[1], 0.09, 1e-5)
    })

    it('has no uncertainty for two readings', function () {
      const fit = fitOf(readings([1, 3], [2, 7]), 'line')
      near(fit.slope, 2.5)
      near(fit.intercept, -0.5)
      expect(fit.slopeError).to.equal(null)
      expect(fit.interceptError).to.equal(null)
      expect(fit.freedom).to.equal(0)
      expect(fit.isExact).to.equal(true)
    })

    it('finds a line that all readings are on', function () {
      const fit = fitOf(
        readings([0.1, 0.2, 0.3, 0.7], [0.3, 0.6, 0.9, 2.1]),
        'line'
      )
      near(fit.slope, 3)
      // not 5.5e-17
      expect(fit.intercept).to.equal(0)
      expect(fit.slopeError).to.equal(0)
      expect(fit.rSquared).to.equal(1)
      expect(fit.isExact).to.equal(true)
      expect(fit.far).to.deep.equal([])
    })

    it('has no R squared when all y are the same', function () {
      const fit = fitOf(readings([1, 2, 3], [5, 5, 5]), 'line')
      expect(fit.slope).to.equal(0)
      near(fit.intercept, 5)
      expect(fit.rSquared).to.equal(null)
      const zero = fitOf(readings([1, 2, 3], [0, 0, 0]), 'line')
      expect([zero.slope, zero.intercept]).to.deep.equal([0, 0])
    })
  })

  describe('with errors', function () {
    it('weighs by the errors in y', function () {
      const fit = fitOf(readings(X, Y, E), 'line')
      near(fit.slope, 1.8096589608606088)
      near(fit.slopeError, 0.06899865818817989)
      near(fit.intercept, 0.3615014877546349)
      near(fit.interceptError, 0.10744754984196016)
      near(fit.chiSquared, 4.9977111467154955)
      near(fit.rSquared, 0.9927870145760929)
      expect(fit.weights).to.equal('y')
    })

    it('weighs a line through the origin', function () {
      const fit = fitOf(readings(X, Y, E), 'origin')
      near(fit.slope, 2.0120539254559873)
      near(fit.slopeError, 0.033792763022169145)
      near(fit.chiSquared, 16.317208564631244)
      near(fit.rSquared, 0.9954183734102368)
    })

    it('knows the uncertainty of two readings from their errors', function () {
      const fit = fitOf(readings([1, 3], [2, 7], [0.1, 0.2]), 'line')
      near(fit.slopeError, 0.11180339887498948)
      near(fit.interceptError, 0.18027756377319948)
      expect(fit.freedom).to.equal(0)
      expect(judge(fit.chiSquared!, fit.freedom)).to.equal(null)
    })

    it('takes errors in x and y together', function () {
      const fit = fitOf(
        readings(PEARSON_X, PEARSON_Y, PEARSON_EY, PEARSON_EX),
        'line'
      )
      expect(fit.weights).to.equal('both')
      near(fit.slope, -0.48053340741125383, 1e-8)
      near(fit.intercept, 5.479910223862055, 1e-8)
      near(fit.chiSquared, 11.866353194061444)
      // York and others 2004, table II
      near(fit.slopeError, 0.057985009, 1e-7)
      near(fit.interceptError, 0.294970735, 1e-7)
    })

    it('takes errors in x alone', function () {
      const fit = fitOf(
        readings(PEARSON_X, PEARSON_Y, undefined, PEARSON_EX),
        'line'
      )
      expect(fit.weights).to.equal('x')
      near(fit.slope, -0.6304292906947657, 1e-8)
      near(fit.intercept, 5.945049580018727, 1e-8)
      near(fit.chiSquared, 544.2712932769113)
    })

    it('takes both errors for a line through the origin', function () {
      const fit = fitOf(
        readings(
          PEARSON_X.map(x => x + 1),
          PEARSON_Y.map(y => 7 - y),
          PEARSON_EY,
          PEARSON_EX
        ),
        'origin'
      )
      near(fit.slope, 0.6533533314022422, 1e-8)
      near(fit.chiSquared, 19.713713764600893)
    })

    it('gives the same as without, when errors in x are tiny', function () {
      const tiny = X.map(() => 1e-12)
      const fit = fitOf(readings(X, Y, E, tiny), 'line')
      near(fit.slope, 1.8096589608606088)
      near(fit.slopeError, 0.06899865818817989)
      near(fit.interceptError, 0.10744754984196016)
    })

    it('uses no errors when one of them is 0 or missing', function () {
      for (const nothing of [0, null]) {
        const errors = [0.1, nothing, 0.2, 0.1, 0.3, nothing]
        const fit = fitOf(readings(X, Y, errors), 'line')
        expect(fit.weights).to.equal('none')
        expect(fit.withoutError).to.deep.equal([1, 5])
        near(fit.slope, 1.8457142857142856)
        expect(fit.chiSquared).to.equal(null)
      }
      // only zeros are the same as no errors
      const zeros = fitOf(
        readings(
          X,
          Y,
          X.map(() => 0)
        ),
        'line'
      )
      expect(zeros.withoutError).to.deep.equal([])
      expect(zeros.weights).to.equal('none')
      // an error in the other direction is enough
      const other = fitOf(
        readings(
          X,
          Y,
          [0.1, 0, 0.1, 0.1, 0.1, 0.1],
          X.map(() => 0.01)
        ),
        'line'
      )
      expect(other.weights).to.equal('both')
    })
  })

  describe('through logarithms', function () {
    const PX = [1, 2, 3, 5, 8]
    const PY = [2.1, 5.5, 10.9, 22.8, 46]
    const PE = [0.1, 0.2, 0.5, 1, 1.5]

    it('fits a power law', function () {
      const fit = fitOf(readings(PX, PY), 'power')
      near(fit.slope, 1.4938390069217664)
      near(fit.slopeError, 0.02216421005313288)
      near(fit.intercept, 2.0559367642292417)
      near(fit.interceptError, 0.0597683006527482)
      near(fit.rSquared, 0.9993400189623215)
      near(fit.residuals[3], 22.8 - valueAt(fit, 5), 1e-8)
    })

    it('weighs a power law by relative errors', function () {
      const fit = fitOf(readings(PX, PY, PE), 'power')
      near(fit.slope, 1.499444730361617)
      near(fit.slopeError, 0.024642921083797016)
      near(fit.intercept, 2.0325162023862218)
      near(fit.interceptError, 0.07130981639663211)
      near(fit.chiSquared, 2.4285757538855446)
      expect(fit.hasLargeErrors).to.equal(false)
      expect(
        fitOf(readings(PX, PY, [1, 1, 1, 1, 1]), 'power').hasLargeErrors
      ).to.equal(true)
    })

    it('fits an exponential law', function () {
      const fit = fitOf(
        readings([0, 1, 2, 3, 4, 5], [10.2, 7.1, 5.3, 3.7, 2.6, 1.9]),
        'exponential'
      )
      near(fit.slope, -0.3364512339587586)
      near(fit.slopeError, 0.00431230765060794)
      near(fit.intercept, 10.146302271192177)
      near(fit.interceptError, 0.13247174368304782)
      near(fit.residuals[0], 0.05369772880782325, 1e-8)
    })

    it('names the readings that have no logarithm', function () {
      const list = readings([0, 1, 2, 3], [1, -2, 3, 0])
      expect(problemOf(list, 'power')).to.deep.equal({
        kind: 'not_positive',
        at: [0, 1, 3],
      })
      expect(problemOf(list, 'exponential')).to.deep.equal({
        kind: 'not_positive',
        at: [1, 3],
      })
    })
  })

  it('says why there is no line', function () {
    expect(problemOf([], 'line')).to.deep.equal({ kind: 'few', needed: 2 })
    expect(problemOf(readings([1], [1]), 'origin')).to.deep.equal({
      kind: 'few',
      needed: 2,
    })
    for (const model of ['line', 'exponential', 'power'] as Model[]) {
      expect(
        problemOf(readings([0.1, 0.1, 0.1], [1, 2, 3]), model)
      ).to.deep.equal({ kind: 'same_x' })
    }
    // through the origin there is one
    near(fitOf(readings([2, 2], [3, 5]), 'origin').slope, 2)
    expect(problemOf(readings([0, 0], [3, 5]), 'origin')).to.deep.equal({
      kind: 'zero_x',
    })
    expect(
      problemOf(
        readings([1, 2, 3], [5, 5, 5], undefined, [0.1, 0.1, 0.1]),
        'line'
      )
    ).to.deep.equal({ kind: 'flat' })
    expect(
      problemOf(readings([1e-300, 2e-300], [1e300, 3e300]), 'line')
    ).to.deep.equal({ kind: 'range' })
    expect(
      problemOf(readings([5000, 5001, 5002], [1, 3, 9]), 'exponential')
    ).to.deep.equal({ kind: 'range' })
  })

  it('keeps exact lines on large offsets, with or without errors', function () {
    const x = Array.from({ length: 12 }, (_, i) => i)
    const y = x.map(value => 1572864 + 2 * value)
    const exact = fitOf(readings(x, y), 'line')
    expect(exact.isExact).to.equal(true)
    expect(exact.slope).to.be.closeTo(2, 1e-12)
    expect(exact.slopeError).to.equal(0)
    const wx = x.slice(0, 6)
    const weighted = fitOf(
      readings(
        wx,
        wx.map(value => 12288 + 2 * value),
        wx.map(() => 0.01)
      ),
      'line'
    )
    expect(weighted.isExact).to.equal(true)
    expect(weighted.chiSquared).to.equal(0)
    const preciseX = x.slice(0, 7)
    const precise = fitOf(
      readings(
        preciseX,
        preciseX.map(value => 704 + value),
        preciseX.map(() => 0.0001)
      ),
      'line'
    )
    expect(precise.isExact).to.equal(true)
    expect(precise.chiSquared).to.equal(0)
  })

  it('does not treat real scatter on a large offset or tiny errors as exact', function () {
    const bigY = fitOf(
      readings([0, 1, 2, 3], [1e13, 1e13 + 1, 1e13 + 3, 1e13 + 2]),
      'line'
    )
    expect(bigY.isExact).to.equal(false)
    near(bigY.slope, 0.8, 1e-3)
    expect(bigY.rSquared).to.be.below(0.9)
    expect(bigY.slopeError).to.be.above(0)

    const tinyEy = fitOf(
      readings(
        [0, 1, 2, 3],
        [1, 2 + 5e-13, 3 - 4e-13, 4 + 3e-13],
        [1e-13, 1e-13, 1e-13, 1e-13]
      ),
      'line'
    )
    expect(tinyEy.isExact).to.equal(false)
    expect(tinyEy.chiSquared).to.be.above(40)
    expect(tinyEy.far).to.deep.equal([2])

    const smallSlope = fitOf(
      readings([0, 1, 2, 3], [1e12, 1e12 + 0.01, 1e12 + 0.02, 1e12 + 0.03]),
      'line'
    )
    expect(smallSlope.slope).to.be.closeTo(0.01, 1e-4)
  })

  it('keeps observed scatter above the reported uncertainty', function () {
    const fit = fitOf(
      readings(
        [0, 1, 2, 3],
        [0, 1, 2 + 4 * Number.EPSILON, 3],
        [1e-18, 1e-18, 1e-18, 1e-18]
      ),
      'line'
    )
    expect(fit.isExact).to.equal(false)
    expect(fit.chiSquared).to.be.above(1000)
  })

  describe('readings far from the line', function () {
    it('finds a wrong digit without errors', function () {
      const x = [1, 2, 3, 4, 5, 6, 7, 8]
      const y = [2.1, 3.9, 6.2, 7.8, 19.1, 12.1, 13.9, 16.2]
      expect(fitOf(readings(x, y), 'line').far).to.deep.equal([4])
      // the rest on one line exactly
      expect(
        fitOf(readings([1, 2, 3, 4], [1, 2, 7, 4]), 'line').far
      ).to.deep.equal([2])
    })

    it('leaves ordinary scatter alone', function () {
      expect(fitOf(readings(X, Y), 'line').far).to.deep.equal([])
      expect(
        fitOf(readings([1, 2, 3], [1, 2.5, 2.7]), 'line').far
      ).to.deep.equal([])
    })

    it('counts in errors when there are some', function () {
      const y = [1, 2, 3, 4.5, 5, 6]
      const x = [1, 2, 3, 4, 5, 6]
      expect(
        fitOf(
          readings(
            x,
            y,
            x.map(() => 0.1)
          ),
          'line'
        ).far
      ).to.deep.equal([3])
      expect(
        fitOf(
          readings(
            x,
            y,
            x.map(() => 0.5)
          ),
          'line'
        ).far
      ).to.deep.equal([])
    })

    it('does not blame the good readings that a wrong one pulls off', function () {
      const x = [0.02, 0.041, 0.059, 0.082, 0.099, 0.121, 0.14]
      const errors = [0.05, 0.05, 0.05, 0.05, 0.08, 0.08, 0.08]
      const good = [0.52, 0.98, 1.55, 2.01, 2.53, 2.96, 3.55]
      expect(fitOf(readings(x, good, errors), 'line').far).to.deep.equal([])
      const wrong = good.map((y, i) => (i === 3 ? 3.1 : y))
      expect(fitOf(readings(x, wrong, errors), 'line').far).to.deep.equal([3])
      // two of them
      const two = wrong.map((y, i) => (i === 1 ? 1.9 : y))
      expect(fitOf(readings(x, two, errors), 'line').far).to.deep.equal([1, 3])
    })

    it('blames nobody when the law is wrong', function () {
      const x = [0, 1, 2, 3, 4, 5, 6, 7, 8]
      const fit = fitOf(
        readings(
          x,
          x.map(value => value * value),
          x.map(() => 0.1)
        ),
        'line'
      )
      expect(fit.far).to.deep.equal([])
      expect(judge(fit.chiSquared!, fit.freedom)).to.equal('high')
    })

    it('never leaves one out of the fit', function () {
      const x = [1, 2, 3, 4, 5]
      const fit = fitOf(readings(x, [1, 2, 3, 4, 50]), 'line')
      expect(fit.residuals).to.have.length(5)
      near(fit.slope, 10)
    })
  })

  it('has the table of Student', function () {
    for (const [t, freedom] of [
      [12.7062047364, 1],
      [4.30265272991, 2],
      [3.18244630528, 3],
      [2.7764451052, 4],
      [2.22813885196, 10],
      [2.0422724563, 30],
      [1.976013178, 149],
    ]) {
      near(studentTail(t, freedom), 0.05, 1e-5)
    }
    expect(studentTail(0, 5)).to.equal(1)
    expect(studentTail(Infinity, 3)).to.be.below(1e-12)
  })

  it('judges chi squared', function () {
    // chance of 1 in 100 each side: 23.21 and 2.56 for 10
    expect(judge(23.6, 10)).to.equal('high')
    expect(judge(22.6, 10)).to.equal('good')
    expect(judge(2.4, 10)).to.equal('low')
    expect(judge(2.8, 10)).to.equal('good')
    expect(judge(3, 0)).to.equal(null)
  })
})
