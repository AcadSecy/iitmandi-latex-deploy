import { expect } from 'chai'
import { LETTER_GROUPS, plainNukta } from '../../frontend/js/letters'
import {
  byRules,
  choicesFor,
  MAX_CHOICES,
  soundsOf,
} from '../../frontend/js/transliterate'
import { hindiWords } from '../../frontend/js/words'
import { COMMON_WORDS, OTHER_WORDS, readList } from './typed-words'

describe('Hindi by its sound', function () {
  for (const [name, list] of [
    ['common words', readList(COMMON_WORDS)],
    ['words that only the rules know', readList(OTHER_WORDS)],
  ] as const) {
    it(`writes ${list.length} ${name}`, function () {
      this.timeout(20000)
      const wrong = list
        .map(([typed, word]) => [typed, plainNukta(word), choicesFor(typed)[0]])
        .filter(([, word, found]) => word !== found)
        .map(([typed, word, found]) => `${typed}: ${found}, not ${word}`)
      expect(wrong).to.deep.equal([])
    })
  }

  it('offers up to five spellings, each once', function () {
    for (const typed of ['kam', 'namaste', 'x', 'kshatriya', 'a', 'zzz']) {
      const choices = choicesFor(typed)
      expect(choices.length).to.be.within(1, MAX_CHOICES)
      expect(new Set(choices).size).to.equal(choices.length)
    }
    expect(choicesFor('kam').slice(0, 2)).to.deep.equal(['कम', 'काम'])
  })

  it('puts what was chosen before first', function () {
    expect(choicesFor('kam', 'काम')[0]).to.equal('काम')
    expect(choicesFor('kam', 'काम')).to.include('कम')
  })

  it('types every letter of the picture with its keys', function () {
    for (const { id, letters } of LETTER_GROUPS) {
      if (id === 'signs') continue
      for (const { letter, keys } of letters) {
        for (const key of keys) {
          // with a vowel behind a consonant, as in a word
          const typed = id === 'vowels' ? key : key + 'o'
          const expected = id === 'vowels' ? letter : letter + 'ो'
          const inWord = byRules(id === 'vowels' ? key : 'a' + typed)[0][0]
          expect(inWord, key).to.equal(
            plainNukta(id === 'vowels' ? expected : 'अ' + expected)
          )
        }
      }
    }
  })

  it('types the signs', function () {
    expect(byRules('haMs')[0][0]).to.equal('हंस')
    expect(byRules('haa~')[0][0]).to.equal('हाँ')
    expect(byRules('praataH')[0][0]).to.equal('प्रातः')
    expect(byRules('jagat^')[0][0]).to.equal('जगत्')
  })

  it('never fails on odd letters', function () {
    const keys = 'aeiouAIUkKhgcCjTDNtdnpbmyrlvwsSHM~^RqxzfE'
    let seed = 7
    for (let i = 0; i < 400; i++) {
      let typed = 'k'
      const length = (seed = (seed * 48271) % 2147483647) % 24
      for (let j = 0; j < length; j++) {
        seed = (seed * 48271) % 2147483647
        typed += keys[seed % keys.length]
      }
      const choices = choicesFor(typed)
      expect(choices.length, typed).to.be.greaterThan(0)
      for (const word of choices) {
        expect(word, typed).to.match(/^[\u0900-\u097f]+$/)
      }
    }
  })

  it('leaves out the short a that is not said', function () {
    const said = (word: string) =>
      soundsOf(word).filter(sound => sound === 'ə').length
    // namaste, namak, samajhna: the a of samajh, and not the one before na
    expect(said('नमस्ते')).to.equal(2)
    expect(said('समझना')).to.equal(2)
    expect(said('करना')).to.equal(1)
    expect(said('घर')).to.equal(1)
  })

  it('has a list of clean Hindi words', function () {
    const words = [...hindiWords().keys()]
    expect(words.length).to.be.greaterThan(2000)
    for (const word of words) {
      expect(word).to.match(
        /^(?:[\u0904-\u0939\u0958-\u095f]|\u0950)[\u0900-\u0963\u0970-\u097f]*$/
      )
      // two vowel signs never stand side by side
      expect(word).not.to.match(/[\u093e-\u094d][\u093e-\u094c]/)
    }
  })

  it('is quick enough for every key', function () {
    choicesFor('a')
    const start = performance.now()
    for (let i = 0; i < 50; i++)
      choicesFor('vishwavidyalaya'.slice(0, 5 + (i % 11)))
    expect((performance.now() - start) / 50).to.be.lessThan(25)
  })
})
