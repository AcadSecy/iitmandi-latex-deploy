import { expect } from 'chai'
import sinon from 'sinon'
import { Text } from '@codemirror/state'
import { SearchQuery } from '@codemirror/search'
import type { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { searchSnapshot } from '../../../frontend/js/util/search-snapshot'
import { createFileFilter } from '../../../frontend/js/util/file-filter'

const contents: Record<string, string> = {
  'main.tex': 'The colour of the sky',
  'chapters/a.tex': 'A colour chart\nand another colour',
  'refs.bib': 'title = {Colour theory}',
}

// only the parts of a project snapshot that searching reads
const projectSnapshot = {
  getDocPaths: () => Object.keys(contents),
  getDocContents: (path: string) => contents[path] ?? null,
} as unknown as ProjectSnapshot

const query = new SearchQuery({ search: 'colour', literal: true })

const searchedPaths = async (filter: string) => {
  const results = await searchSnapshot(
    projectSnapshot,
    query,
    createFileFilter(filter)
  )
  return results?.map(file => file.path)
}

describe('searchSnapshot', function () {
  it('searches every file when no files are chosen', async function () {
    expect(await searchedPaths('')).to.deep.equal([
      'chapters/a.tex',
      'main.tex',
      'refs.bib',
    ])
  })

  it('searches only the files the filter keeps', async function () {
    expect(await searchedPaths('chapters/**')).to.deep.equal(['chapters/a.tex'])
    expect(await searchedPaths('!**/*.bib')).to.deep.equal([
      'chapters/a.tex',
      'main.tex',
    ])
  })

  it('finds every match in a kept file', async function () {
    const results = await searchSnapshot(
      projectSnapshot,
      query,
      createFileFilter('chapters')
    )
    expect(results).to.have.length(1)
    expect(results?.[0].hits).to.deep.equal([
      { lineIndex: 0, matchIndex: 2, length: 6 },
      { lineIndex: 1, matchIndex: 12, length: 6 },
    ])
  })

  it('builds a Text object only for files that contain a literal query', async function () {
    const spy = sinon.spy(Text, 'of')
    try {
      const results = await searchSnapshot(
        projectSnapshot,
        new SearchQuery({ search: 'sky', literal: true })
      )
      expect(results?.map(file => file.path)).to.deep.equal(['main.tex'])
      expect(spy.callCount).to.equal(1)
    } finally {
      spy.restore()
    }
  })

  it('handles empty, Hindi, case-folding, CRLF, whole-word, regexp, and very long lines', async function () {
    const edgeContents: Record<string, string> = {
      'empty.tex': '',
      'hindi.tex': 'यह हिंदी पाठ है।',
      'unicode.tex': 'İstanbul and straße',
      'crlf.tex': 'first\r\nsecond\r\nthird',
      'long.tex': 'a'.repeat(50000) + ' needleword ' + 'b'.repeat(1000),
    }
    const edgeSnapshot = {
      getDocPaths: () => Object.keys(edgeContents),
      getDocContents: (path: string) => edgeContents[path] ?? null,
    } as unknown as ProjectSnapshot

    expect(
      await searchSnapshot(
        edgeSnapshot,
        new SearchQuery({ search: '   ', literal: true })
      )
    ).to.equal(undefined)

    const hindi = await searchSnapshot(
      edgeSnapshot,
      new SearchQuery({ search: 'हिंदी', literal: true, wholeWord: true })
    )
    expect(hindi?.map(file => file.path)).to.deep.equal(['hindi.tex'])

    const turkish = await searchSnapshot(
      edgeSnapshot,
      new SearchQuery({ search: 'i\u0307stanbul', literal: true })
    )
    expect(turkish?.map(file => file.path)).to.deep.equal(['unicode.tex'])

    const sharpS = await searchSnapshot(
      edgeSnapshot,
      new SearchQuery({ search: 'STRASSE', literal: true })
    )
    expect(sharpS).to.deep.equal([])

    const crlf = await searchSnapshot(
      edgeSnapshot,
      new SearchQuery({ search: 'second', literal: true })
    )
    expect(crlf?.[0].hits).to.deep.equal([
      { lineIndex: 1, matchIndex: 0, length: 6 },
    ])

    const regex = await searchSnapshot(
      edgeSnapshot,
      new SearchQuery({ search: 'needle\\w+', regexp: true })
    )
    expect(regex?.[0].path).to.equal('long.tex')
    expect(regex?.[0].hits).to.deep.equal([
      { lineIndex: 0, matchIndex: 50001, length: 10 },
    ])
  })
})
