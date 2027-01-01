import { expect } from 'chai'
import { splitForSpeech, splitSentences } from '../../frontend/js/sentences'

const split = (text: string) => {
  const letters = [...text]
  return splitSentences(letters).map(([from, to]) =>
    letters.slice(from, to).join('')
  )
}

describe('read aloud: sentences', function () {
  it('splits at full stops, question and exclamation marks', function () {
    expect(split('One. Two? Three! Four')).to.deep.equal([
      'One.',
      'Two?',
      'Three!',
      'Four',
    ])
  })

  it('splits Hindi at the danda', function () {
    expect(split('यह एक है। यह दो है।')).to.deep.equal([
      'यह एक है।',
      'यह दो है।',
    ])
  })

  it('does not split after abbreviations, initials and in numbers', function () {
    for (const text of [
      'See Fig. 3 and Eq. 4 of Dr. Rao.',
      'C. V. Raman was born in 1888.',
      'The value is 3.14 or so.',
      'Use e.g. Python or C.',
      'Rao et al. Found it.',
      'It ends. but goes on.',
    ]) {
      expect(split(text)).to.deep.equal([text])
    }
  })

  it('keeps closing quotes and brackets with the sentence', function () {
    expect(split('He said “no.” She left. (So did I.) End.')).to.deep.equal([
      'He said “no.”',
      'She left.',
      '(So did I.)',
      'End.',
    ])
  })

  it('splits at each new line and leaves out lines without words', function () {
    expect(split('A title\n...\n , \nText')).to.deep.equal(['A title', 'Text'])
    expect(split('')).to.deep.equal([])
  })

  it('cuts long sentences at a comma, or else between words', function () {
    const text = `${'word '.repeat(20)}end, ${'more '.repeat(30)}end.`
    const parts = splitForSpeech(text, 120)
    expect(parts[0]).to.match(/end,$/)
    expect(parts.join(' ')).to.equal(text)
    for (const part of parts) expect(part.length).to.be.at.most(121)
  })

  it('cuts even a text without spaces, and never loses a letter', function () {
    const text = 'कि'.repeat(200)
    const parts = splitForSpeech(text, 101)
    expect(parts.join('')).to.equal(text)
    for (const part of parts) expect(part).to.match(/^क/)
    expect(splitForSpeech('Short.', 100)).to.deep.equal(['Short.'])
    expect(splitForSpeech('  ', 100)).to.deep.equal([])
  })
})
