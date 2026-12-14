import { expect } from 'chai'
import {
  buildBookmarks,
  cleanBookmarkTitle,
  PdfOutlineItem,
} from '@/features/pdf-preview/util/pdf-outline'

const item = (
  title: string,
  items: PdfOutlineItem[] = [],
  dest: PdfOutlineItem['dest'] = title
): PdfOutlineItem => ({ title, dest, items })

describe('buildBookmarks', function () {
  it('returns no bookmarks for a PDF without an outline', function () {
    expect(buildBookmarks(null)).to.deep.equal([])
    expect(buildBookmarks(undefined)).to.deep.equal([])
    expect(buildBookmarks([])).to.deep.equal([])
  })

  it('keeps the order and nesting of chapters and sections', function () {
    const bookmarks = buildBookmarks([
      item('Introduction', [item('Motivation'), item('Outline')]),
      item('Method'),
      item('Conclusion'),
    ])

    expect(bookmarks.map(bookmark => bookmark.title)).to.deep.equal([
      'Introduction',
      'Method',
      'Conclusion',
    ])
    expect(bookmarks[0].children.map(bookmark => bookmark.title)).to.deep.equal(
      ['Motivation', 'Outline']
    )
    expect(bookmarks[1].children).to.deep.equal([])
  })

  it('gives every entry an id that is unique in the tree', function () {
    const bookmarks = buildBookmarks([
      item('Chapter', [item('Section', [item('Subsection')])]),
      item('Chapter'),
    ])

    expect(bookmarks[0].id).to.equal('0')
    expect(bookmarks[0].children[0].id).to.equal('0.0')
    expect(bookmarks[0].children[0].children[0].id).to.equal('0.0.0')
    expect(bookmarks[1].id).to.equal('1')
  })

  it('keeps named and explicit destinations as they are', function () {
    const explicit = [{ num: 12, gen: 0 }, { name: 'XYZ' }, 72, 720, null]
    const bookmarks = buildBookmarks([
      item('Named', [], 'chapter.1'),
      item('Explicit', [], explicit),
    ])

    expect(bookmarks[0].dest).to.equal('chapter.1')
    expect(bookmarks[1].dest).to.equal(explicit)
  })

  it('keeps an entry with no destination, without one', function () {
    const [bookmark] = buildBookmarks([item('Website', [], null)])

    expect(bookmark.title).to.equal('Website')
    expect(bookmark.dest).to.equal(null)
  })

  it('shows the children of an entry that has no title', function () {
    const bookmarks = buildBookmarks([
      item('  ', [item('Appendix A'), item('Appendix B')]),
      item('Bibliography'),
    ])

    expect(bookmarks.map(bookmark => bookmark.title)).to.deep.equal([
      'Appendix A',
      'Appendix B',
      'Bibliography',
    ])
  })

  it('stops at a very deep outline', function () {
    let deep = item('Level 40')
    for (let level = 39; level > 0; level--) {
      deep = item(`Level ${level}`, [deep])
    }

    let depth = 0
    let bookmarks = buildBookmarks([deep])
    while (bookmarks.length > 0) {
      depth++
      bookmarks = bookmarks[0].children
    }

    expect(depth).to.equal(16)
  })
})

describe('cleanBookmarkTitle', function () {
  it('removes null characters and extra white space', function () {
    expect(
      cleanBookmarkTitle('  1\u0000 Intro\u0000duction \n here ')
    ).to.equal('1 Introduction here')
  })

  it('returns an empty title for a missing one', function () {
    expect(cleanBookmarkTitle(undefined)).to.equal('')
    expect(cleanBookmarkTitle(null)).to.equal('')
  })
})
