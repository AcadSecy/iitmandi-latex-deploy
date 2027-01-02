import { expect } from 'chai'
import { plainNukta } from '../../frontend/js/letters'
import {
  applyEdit,
  choose,
  emptyField,
  Field,
  FieldOptions,
  finishedText,
  keepTyped,
  switchDigits,
  wordAt,
} from '../../frontend/js/typing-field'

const OPTIONS: FieldOptions = { chosen: {}, digits: false, danda: true }

/** Types keys one by one; < is Backspace */
function type(keys: string, field = emptyField, options = OPTIONS): Field {
  for (const key of keys) {
    const { text, at } = field
    field =
      key === '<'
        ? applyEdit(
            field,
            text.slice(0, at - 1) + text.slice(at),
            at - 1,
            options
          )
        : applyEdit(
            field,
            text.slice(0, at) + key + text.slice(at),
            at + 1,
            options
          )
  }
  return field
}

describe('Hindi typing field', function () {
  it('takes words that every object knows', function () {
    for (const word of ['constructor', 'valueOf', 'toString']) {
      expect(type(word).words[0].typed).to.equal(word)
      expect(finishedText(type(word))).to.match(/^[\u0900-\u097f]+$/)
    }
  })

  it('shows Hindi with every key', function () {
    expect(type('n').text).to.equal('न')
    expect(type('namaste').text).to.equal('नमस्ते')
    expect(type('namaste duniya').text).to.equal('नमस्ते दुनिया')
  })

  it('takes back one key at a time, also in an earlier word', function () {
    expect(type('kaam<').text).to.equal(type('kaa').text)
    expect(type('kh<').text).to.equal('क')
    expect(type('k<').text).to.equal('')
    expect(type('kitaab <').text).to.equal('किताब')
    expect(type('kitaab <en').text).to.equal(type('kitaaben').text)
    expect(type('ghar<<<<<').text).to.equal('')
  })

  it('removes a whole word or a selection at once', function () {
    const field = type('mera naam')
    expect(applyEdit(field, 'मेरा ', 5, OPTIONS)).to.deep.equal({
      text: 'मेरा ',
      at: 5,
      words: [{ from: 0, to: 4, typed: 'mera' }],
    })
    expect(applyEdit(field, '', 0, OPTIONS).words).to.deep.equal([])
  })

  it('keeps English between two marks', function () {
    const field = type('main *IIT Mandi* mein hoon.')
    expect(field.text).to.equal('मैं *IIT Mandi* में हूँ।')
    expect(finishedText(field)).to.equal('मैं IIT Mandi में हूँ।')
    expect(finishedText(type('a ** b'))).to.contain('*')
  })

  it('gives the word at the cursor another spelling', function () {
    const field = type('kam hai')
    const first = { ...field, at: 1 }
    const word = wordAt(first)!
    expect(word.typed).to.equal('kam')
    const changed = choose(first, word, 'काम')
    expect(changed.text).to.equal('काम है')
    // the words behind it move along
    expect(wordAt({ ...changed, at: changed.text.length })?.typed).to.equal(
      'hai'
    )
    const kept = keepTyped(first, word)
    expect(kept.text).to.equal('*kam* है')
    expect(type(' x', kept).text).to.contain('*kam* ')
  })

  it('uses what was chosen before', function () {
    const options = { ...OPTIONS, chosen: { kam: 'काम' } }
    expect(type('kam', emptyField, options).text).to.equal('काम')
  })

  it('writes digits and the full stop of Hindi', function () {
    const digits = { ...OPTIONS, digits: true }
    expect(type('saal 2027', emptyField, digits).text).to.equal('साल २०२७')
    expect(type('3.5 din.').text).to.equal('3.5 दिन।')
    expect(type('din...').text).to.equal('दिन...')
    expect(type('din||').text).to.equal('दिन॥')
    expect(
      type('din.', emptyField, { ...OPTIONS, danda: false }).text
    ).to.equal('दिन.')
    const field = type('din 12 *x 12*')
    expect(switchDigits(field, true).text).to.equal('दिन १२ *x 12*')
    expect(switchDigits(switchDigits(field, true), false)).to.deep.equal(field)
  })

  it('takes text that comes in at once', function () {
    const pasted = applyEdit(emptyField, 'mera desh\nbharat', 16, OPTIONS)
    expect(pasted.text).to.equal('मेरा देश\nभारत')
    expect(pasted.words.map(word => word.typed)).to.deep.equal([
      'mera',
      'desh',
      'bharat',
    ])
    // Hindi that is pasted, or typed with a Hindi keyboard, stays
    expect(type('पढ़ाई').text).to.equal('पढ़ाई')
  })

  it('forgets how a word was typed when its middle changes', function () {
    const field = { ...type('namaste'), at: 2 }
    const changed = applyEdit(field, 'नस्ते', 1, OPTIONS)
    expect(changed.text).to.equal('नस्ते')
    expect(changed.words).to.deep.equal([])
  })

  it('writes letters with a dot in the way fonts expect', function () {
    expect(finishedText(type('padhai'))).to.equal(plainNukta('पढ़ाई'))
  })

  it('keeps very long pasted ASCII tokens intact and fast', function () {
    const long = 'a'.repeat(50_000)
    const start = performance.now()
    expect(applyEdit(emptyField, long, long.length, OPTIONS).text).to.equal(
      long
    )
    expect(performance.now() - start).to.be.below(1000)
  })
})
