import { expect } from 'chai'
import i18n from 'i18next'

describe('counts in the project inspection', function () {
  for (const [key, one, more] of [
    ['inspection_files', 'file', 'files'],
    ['inspection_figures', 'figure', 'figures'],
    ['inspection_tables', 'table', 'tables'],
    ['inspection_citations', 'citation', 'citations'],
  ]) {
    it(`says 1 ${one} and 0 or 2 ${more}`, function () {
      expect([0, 1, 2].map(count => i18n.t(key, { count }))).to.deep.equal([
        more,
        one,
        more,
      ])
    })
  }
})
