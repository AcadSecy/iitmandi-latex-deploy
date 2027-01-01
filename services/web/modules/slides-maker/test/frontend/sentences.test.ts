import { expect } from 'chai'
import {
  FORMULA,
  FORMULA_END,
  splitSentences,
  wrap,
} from '../../frontend/js/sentences'

describe('slides: sentences', function () {
  it('splits at the end of sentences only', function () {
    expect(
      splitSentences(
        'Dr. Rao measured 3.5 V, e.g. with A. B. Sen et al. in Mandi. It works! Does it? Yes (it does.) See Fig. 2 and Eq. (3). \\emph{Last.} One'
      )
    ).to.deep.equal([
      'Dr. Rao measured 3.5 V, e.g. with A. B. Sen et al. in Mandi.',
      'It works!',
      'Does it?',
      'Yes (it does.)',
      'See Fig. 2 and Eq. (3).',
      '\\emph{Last.} One',
    ])
  })

  it('leaves formulas and arguments whole', function () {
    expect(
      splitSentences('Let $f(x) = 1. A$ be. We cite \\cite[p. 3. See]{a}. End.')
    ).to.deep.equal([
      'Let $f(x) = 1. A$ be.',
      'We cite \\cite[p. 3. See]{a}.',
      'End.',
    ])
  })

  it('ends a sentence after a displayed formula that ends it', function () {
    expect(
      splitSentences(`So ${FORMULA_END} Then ${FORMULA} where it is.`)
    ).to.deep.equal([`So ${FORMULA_END}`, `Then ${FORMULA} where it is.`])
    expect(splitSentences(`It is ${FORMULA} Next one.`)).to.deep.equal([
      `It is ${FORMULA}`,
      'Next one.',
    ])
  })

  it('knows the full stop of Hindi', function () {
    expect(splitSentences('यह एक है। यह दो है।')).to.deep.equal([
      'यह एक है।',
      'यह दो है।',
    ])
  })

  it('breaks lines at spaces', function () {
    expect(wrap('aa bb cc dd', '  ', 9)).to.equal('aa bb\n  cc dd')
    expect(wrap('', '')).to.equal('')
  })
})
