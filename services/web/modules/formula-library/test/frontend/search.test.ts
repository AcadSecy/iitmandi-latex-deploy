import { expect } from 'chai'
import { FORMULAS } from '../../frontend/js/content'
import { SUBJECTS } from '../../frontend/js/formula'
import { almost, bareMath, searchFormulas } from '../../frontend/js/search'

const find = (typed: string) =>
  searchFormulas(FORMULAS, typed).map(({ id }) => id)

describe('formula library: search', function () {
  it('has a whole library with one id for each formula', function () {
    expect(FORMULAS.length).to.be.greaterThan(300)
    expect(new Set(FORMULAS.map(({ id }) => id)).size).to.equal(FORMULAS.length)
    for (const { id } of SUBJECTS) {
      expect(
        FORMULAS.filter(({ subject }) => subject === id).length,
        id
      ).to.be.greaterThan(10)
    }
    for (const { id, tex, where, holds = '' } of FORMULAS) {
      expect(id).to.match(/^[a-z\d-]+$/)
      for (const text of [where, holds]) {
        expect(text.split('$').length % 2, id).to.equal(1)
        expect(text, id).to.not.match(/[.]$/)
      }
      expect(tex.split('{').length, id).to.equal(tex.split('}').length)
    }
  })

  const cases: [string, string][] = [
    ['gauss', 'gauss-law'],
    ['bayes', 'bayes'],
    ["bayes' theorem", 'bayes'],
    ['sin(a+b)', 'sine-of-sum'],
    ['sin(A + B)', 'sine-of-sum'],
    ['\\sin(A+B)', 'sine-of-sum'],
    ['cos(a-b)', 'cosine-of-sum'],
    ['tan(a+b)', 'tangent-of-sum'],
    ['E = mc^2', 'mass-energy'],
    ['e=mc^2', 'mass-energy'],
    ['F=ma', 'newton-second-law'],
    ['pv=nrt', 'ideal-gas'],
    ['schrodinger', 'schrodinger-time-dependent'],
    ['schrödinger', 'schrodinger-time-dependent'],
    ['quadratic formula', 'quadratic-formula'],
    ['euler formula', 'euler-formula'],
    ['ohm', 'ohm-law'],
    ['de moivire', 'de-moivre'],
    ['bernouli', 'bernoulli-fluid'],
    ["l'hopital", 'lhospital'],
    ['normal distribution', 'normal-distribution'],
    ['laplace transform', 'laplace-transform'],
    ['rc circuit', 'rc-circuit'],
    ['stokes', 'stokes-theorem'],
    ['maxwell', 'maxwell-differential'],
  ]
  for (const [typed, id] of cases) {
    it(`finds ${id} for ${typed}`, function () {
      expect(find(typed).slice(0, 4)).to.include(id)
    })
  }

  it('puts what is named first', function () {
    expect(find('sin(a+b)')[0]).to.equal('sine-of-sum')
    expect(find('bayes')[0]).to.equal('bayes')
    expect(find('gauss law')[0]).to.equal('gauss-law')
  })

  it('finds by symbol', function () {
    expect(find('λ').length).to.be.greaterThan(0)
    expect(find('\\hbar')).to.include('uncertainty-principle')
    expect(find('x^2 + a^2')).to.include('integral-arctangent')
  })

  it('finds a whole subject', function () {
    const all = find('thermodynamics')
    expect(all).to.include('otto-cycle')
  })

  it('finds nothing for nonsense and everything for nothing', function () {
    expect(find('qqqzzz')).to.deep.equal([])
    expect(find('  ').length).to.equal(FORMULAS.length)
    for (const odd of ['(', '[', '\\', '$', '*', '%', '^', 'हिन्दी']) {
      expect(() => find(odd)).to.not.throw()
    }
  })

  it('reads math without the signs of LaTeX', function () {
    expect(bareMath('\\frac{a}{b}')).to.equal('a/b')
    expect(bareMath('\\mathbf{F} = m\\mathbf{a}')).to.equal('f=ma')
  })

  it('knows words with one wrong letter', function () {
    expect(almost('bernouli', 'bernoulli')).to.equal(true)
    expect(almost('moirve', 'moivre')).to.equal(true)
    expect(almost('gauss', 'green')).to.equal(false)
  })
})
