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

  it('keeps Arabic words joined by a hyphen or underscore in one run', function () {
    expect(splitRtlRuns('ملف-جديد_نهائي.tex')).to.deep.equal([
      '',
      'ملف-جديد_نهائي',
      '.tex',
    ])
  })

  it('puts a name that is all right-to-left at an odd index', function () {
    expect(splitRtlRuns('ملاحظات')).to.deep.equal(['', 'ملاحظات', ''])
  })

  it('keeps zero-width joiners and non-joiners inside an RTL run', function () {
    expect(splitRtlRuns('کتاب\u200cخانه.tex')).to.deep.equal([
      '',
      'کتاب\u200cخانه',
      '.tex',
    ])
    expect(splitRtlRuns('بے\u200cشک-2.tex')).to.deep.equal([
      '',
      'بے\u200cشک',
      '-2.tex',
    ])
    expect(splitRtlRuns('شخص\u200dمهم-2.tex')).to.deep.equal([
      '',
      'شخص\u200dمهم',
      '-2.tex',
    ])
  })

  it('keeps right-to-left marks inside the RTL run instead of leaking to digits', function () {
    expect(splitRtlRuns('مقالة\u200f-2.tex')).to.deep.equal([
      '',
      'مقالة\u200f',
      '-2.tex',
    ])
    expect(splitRtlRuns('a-\u200fمقالة\u200f-2.tex')).to.deep.equal([
      'a-',
      '\u200fمقالة\u200f',
      '-2.tex',
    ])
  })

  it('leaves left-to-right names with joiners unsplit', function () {
    expect(splitRtlRuns('हिंदी\u200cभाषा-2.tex')).to.deep.equal([
      'हिंदी\u200cभाषा-2.tex',
    ])
    expect(splitRtlRuns('a\u200cb.tex')).to.deep.equal(['a\u200cb.tex'])
  })
})
