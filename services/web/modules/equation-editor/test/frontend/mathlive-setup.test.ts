import { expect } from 'chai'
import { convertLatexToSpeakableText } from 'mathlive'
import '../../frontend/js/mathlive-setup'

describe('the spoken text of an equation', function () {
  for (const [latex, words] of [
    ['\\frac{a}{b}', 'a over b'],
    ['x^2+\\sqrt{y}', 'x squared plus the square root of y'],
  ]) {
    it(`is plain words for ${latex}`, function () {
      expect(convertLatexToSpeakableText(latex)).to.contain(words)
    })
  }
})
