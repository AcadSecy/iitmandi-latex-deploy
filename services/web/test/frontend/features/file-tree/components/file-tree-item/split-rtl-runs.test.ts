import { expect } from 'chai'
import { splitRtlRuns } from '@/features/file-tree/components/file-tree-item/file-tree-item-name'

describe('splitRtlRuns', function () {
  it('leaves a left-to-right name whole', function () {
    expect(splitRtlRuns('main.tex')).to.deep.equal(['main.tex'])
  })

  it('separates an Arabic run from the digits after it', function () {
    expect(splitRtlRuns('notes-ملاحظات-2.tex')).to.deep.equal([
      'notes-',
      'ملاحظات',
      '-2.tex',
    ])
  })

  it('keeps Hebrew words with a space between them in one run', function () {
    expect(splitRtlRuns('a-שלום עולם-3.bib')).to.deep.equal([
      'a-',
      'שלום עולם',
      '-3.bib',
    ])
  })

  it('puts a name that is all right-to-left at an odd index', function () {
    expect(splitRtlRuns('ملاحظات')).to.deep.equal(['', 'ملاحظات', ''])
  })
})
