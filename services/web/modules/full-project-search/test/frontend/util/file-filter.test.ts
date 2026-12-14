import { expect } from 'chai'
import { createFileFilter } from '../../../frontend/js/util/file-filter'

const paths = [
  'main.tex',
  'refs.bib',
  'chapters/a.tex',
  'chapters/b.tex',
  'chapters/old/c.tex',
  'chapters/extra.bib',
  'appendix/chapters/d.tex',
  'thesis.cls',
]

const kept = (filter: string) => {
  const fileFilter = createFileFilter(filter)
  return fileFilter ? paths.filter(fileFilter) : paths
}

describe('createFileFilter', function () {
  it('keeps every file when the box is empty', function () {
    expect(createFileFilter('')).to.equal(null)
    expect(createFileFilter('   ')).to.equal(null)
    expect(createFileFilter(' , ,')).to.equal(null)
    expect(createFileFilter(null)).to.equal(null)
    expect(createFileFilter('!')).to.equal(null)
  })

  it('keeps everything in a folder', function () {
    const inChapters = [
      'chapters/a.tex',
      'chapters/b.tex',
      'chapters/old/c.tex',
      'chapters/extra.bib',
    ]
    expect(kept('chapters/**')).to.deep.equal(inChapters)
    expect(kept('/chapters')).to.deep.equal(inChapters)
    expect(kept('./chapters/')).to.deep.equal(inChapters)
  })

  it('matches a name without a slash in any folder', function () {
    expect(kept('chapters')).to.deep.equal([
      'chapters/a.tex',
      'chapters/b.tex',
      'chapters/old/c.tex',
      'chapters/extra.bib',
      'appendix/chapters/d.tex',
    ])
    expect(kept('*.bib')).to.deep.equal(['refs.bib', 'chapters/extra.bib'])
  })

  it('reads a pattern with a slash from the project root', function () {
    expect(kept('chapters/*.tex')).to.deep.equal([
      'chapters/a.tex',
      'chapters/b.tex',
    ])
    expect(kept('/main.tex')).to.deep.equal(['main.tex'])
    expect(kept('**/chapters/*.tex')).to.deep.equal([
      'chapters/a.tex',
      'chapters/b.tex',
      'appendix/chapters/d.tex',
    ])
  })

  it('leaves out the files a pattern starting with ! matches', function () {
    expect(kept('!**/*.bib')).to.deep.equal([
      'main.tex',
      'chapters/a.tex',
      'chapters/b.tex',
      'chapters/old/c.tex',
      'appendix/chapters/d.tex',
      'thesis.cls',
    ])
    expect(kept('chapters/**, !*.bib, ! chapters/old')).to.deep.equal([
      'chapters/a.tex',
      'chapters/b.tex',
    ])
  })

  it('keeps a file that any of several patterns matches', function () {
    expect(kept('main.tex, *.cls')).to.deep.equal(['main.tex', 'thesis.cls'])
    expect(kept('*.{bib,cls}')).to.deep.equal([
      'refs.bib',
      'chapters/extra.bib',
      'thesis.cls',
    ])
  })

  it('matches one character with ?', function () {
    expect(kept('chapters/?.tex')).to.deep.equal([
      'chapters/a.tex',
      'chapters/b.tex',
    ])
  })

  it('treats other characters literally and compares case', function () {
    const fileFilter = createFileFilter('fig (1).png, a+b{.tex')
    expect(fileFilter?.('fig (1).png')).to.equal(true)
    expect(fileFilter?.('fig 1.png')).to.equal(false)
    expect(fileFilter?.('a+b{.tex')).to.equal(true)
    expect(createFileFilter('Chapters/**')?.('chapters/a.tex')).to.equal(false)
  })
})
