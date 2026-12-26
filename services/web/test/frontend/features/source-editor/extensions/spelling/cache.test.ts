import { WordCache } from '@/features/source-editor/extensions/spelling/cache'
import { expect } from 'chai'
import { Word } from '@/features/source-editor/extensions/spelling/spellchecker'

describe('WordCache', function () {
  describe('basic operations', function () {
    let cache: WordCache, lang: string
    beforeEach(function () {
      cache = new WordCache()
      lang = 'xx'
    })

    it('should store values in cache', function () {
      let word = 'foo'
      expect(cache.get(lang, word)).to.not.exist
      cache.set(lang, word, true)
      expect(cache.get(lang, word)).to.equal(true)

      word = 'bar'
      expect(cache.get(lang, word)).to.not.exist
      cache.set(lang, word, false)
      expect(cache.get(lang, word)).to.equal(false)
    })

    it('should store words in separate languages', function () {
      const word = 'foo'
      const otherLang = 'zz'

      cache.set(lang, word, true)
      expect(cache.get(lang, word)).to.equal(true)
      expect(cache.get(otherLang, word)).to.not.exist

      cache.set(otherLang, word, false)
      expect(cache.get(lang, word)).to.equal(true)
      expect(cache.get(otherLang, word)).to.equal(false)
    })

    it('should check words against cache', function () {
      cache.set(lang, 'foo', false)
      cache.set(lang, 'bar', true)
      cache.set(lang, 'baz', true)
      const wordsToCheck = [
        { text: 'foo', from: 0 },
        { text: 'baz', from: 1 },
        { text: 'quux', from: 2 },
        { text: 'foo', from: 3 },
        { text: 'zaz', from: 4 },
      ] as Word[]
      const result = cache.checkWords(lang, wordsToCheck)
      expect(result).to.have.keys('knownMisspelledWords', 'unknownWords')
      expect(result.knownMisspelledWords).to.deep.equal([
        { text: 'foo', from: 0 },
        { text: 'foo', from: 3 },
      ])
      expect(result.unknownWords).to.deep.equal([
        { text: 'quux', from: 2 },
        { text: 'zaz', from: 4 },
      ])
    })

    it('treats Object prototype property names as unknown words and handles Hindi and empty strings', function () {
      const wordsToCheck = [
        { text: 'constructor', from: 0 },
        { text: 'toString', from: 12 },
        { text: 'hasOwnProperty', from: 21 },
        { text: '__proto__', from: 36 },
        { text: 'valueOf', from: 46 },
        { text: 'हिन्दी', from: 54 },
        { text: '', from: 61 },
      ] as Word[]
      const result = cache.checkWords(lang, wordsToCheck)
      expect(result.knownMisspelledWords).to.deep.equal([])
      expect(result.unknownWords).to.deep.equal(wordsToCheck)
      cache.set(lang, '__proto__', false)
      const second = cache.checkWords(lang, [
        { text: '__proto__', from: 0 },
      ] as Word[])
      expect(second.knownMisspelledWords).to.deep.equal([
        { text: '__proto__', from: 0 },
      ])
    })
  })
})
