import { Text } from '@codemirror/state'
import { expect } from 'chai'
import { findClickedText } from '@/features/source-editor/utils/find-clicked-text'

const find = (
  source: string[],
  line: number,
  text: string,
  before = '',
  after = ''
) => {
  const doc = Text.of(source)
  const found = findClickedText(doc, line, { text, before, after })
  if (!found) {
    return null
  }
  const { number, from } = doc.lineAt(found.from)
  return [number, found.from - from, doc.sliceString(found.from, found.to)]
}

describe('findClickedText', function () {
  it('finds a word that is on the line once', function () {
    expect(find(['one two three'], 1, 'two')).to.deep.equal([1, 4, 'two'])
  })

  it('takes a word as a whole', function () {
    expect(find(['another other the'], 1, 'the')).to.deep.equal([1, 14, 'the'])
  })

  it('tells words that are there twice apart by the text around them', function () {
    const source = ['The river is wide and the river is cold in winter.']
    expect(
      find(source, 1, 'river', 'The ', ' is wide and the river is cold')
    ).to.deep.equal([1, 4, 'river'])
    expect(
      find(source, 1, 'river', 'The river is wide and the ', ' is cold in')
    ).to.deep.equal([1, 26, 'river'])
  })

  it('does so with commands in the source and line breaks in the PDF', function () {
    const source = [
      'We \\emph{measure} the \\textbf{flow} at noon, then the',
      'flow \\cite{rao2020} at night.',
    ]
    expect(
      find(source, 1, 'flow', 'We measure the ', ' at noon, then\nthe flow')
    ).to.deep.equal([1, 30, 'flow'])
    expect(
      find(source, 1, 'flow', 'flow at noon, then\nthe ', ' [1] at night.')
    ).to.deep.equal([2, 0, 'flow'])
  })

  it('finds a word on another line of the paragraph', function () {
    const source = [
      'glacier first',
      '',
      'Snow falls',
      'on the glacier',
      'all year.',
      '',
    ]
    expect(
      find(source, 5, 'glacier', 'Snow falls on the ', ' all year.')
    ).to.deep.equal([4, 7, 'glacier'])
  })

  it('stays in the paragraph', function () {
    expect(find(['glacier', '', 'Snow falls'], 3, 'glacier')).to.equal(null)
  })

  it('reads ligatures, and words in Hindi', function () {
    expect(find(['the first office'], 1, 'oﬃce')).to.deep.equal([
      1,
      10,
      'office',
    ])
    expect(find(['यह हिन्दी में है'], 1, 'हिन्दी')).to.deep.equal([
      1,
      3,
      'हिन्दी',
    ])
  })

  it('finds nothing where it can only guess', function () {
    expect(find(['a word and a word'], 1, 'word')).to.equal(null)
    expect(find(['one two'], 1, 'three')).to.equal(null)
    expect(find(['one two'], 1, '∑')).to.equal(null)
    // on another line, with nothing around it that fits
    expect(find(['one two', 'three'], 2, 'two', 'x ', ' y')).to.equal(null)
  })

  it('ignores a word broken across a line ending with a hyphen', function () {
    expect(
      find(
        ['The view is clear and the review is short.'],
        1,
        'view',
        'The view is clear and the re-\n',
        ' is short.'
      )
    ).to.equal(null)
    expect(
      find(
        ['The re is clear and the review is short.'],
        1,
        're',
        'The re is clear and the ',
        '-\nview is short.'
      )
    ).to.equal(null)
    expect(
      find(
        ['The re is clear and the review is short.'],
        1,
        're-',
        'The re is clear and the ',
        '\nview is short.'
      )
    ).to.equal(null)
    expect(
      find(['a well-known fact'], 1, 'well', 'a ', '-known fact')
    ).to.deep.equal([1, 2, 'well'])
  })
})
