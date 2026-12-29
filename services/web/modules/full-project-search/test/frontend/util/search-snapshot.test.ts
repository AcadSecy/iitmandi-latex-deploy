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

  it('finds Unicode-equivalent literal matches across composed, decomposed, ligature, and Greek final sigma forms', async function () {
    const unicodeContents: Record<string, string> = {
      'nfd.tex': 'cafe\u0301 and \u0915\u093c\u0932\u092e and \ufb01gure',
      'nfc.tex': 'caf\u00e9 and \u0958\u0932\u092e and figure',
      'greek.tex': '\u0398\u0395\u03a3\u0399\u03a3',
    }
    const unicodeSnapshot = {
      getDocPaths: () => Object.keys(unicodeContents),
      getDocContents: (path: string) => unicodeContents[path] ?? null,
    } as unknown as ProjectSnapshot

    const pathsFor = async (search: string, caseSensitive = false) =>
      (
        await searchSnapshot(
          unicodeSnapshot,
          new SearchQuery({ search, literal: true, caseSensitive })
        )
      )?.map(file => file.path)

    expect(await pathsFor('caf\u00e9')).to.deep.equal(['nfc.tex', 'nfd.tex'])
    expect(await pathsFor('cafe\u0301', true)).to.deep.equal([
      'nfc.tex',
      'nfd.tex',
    ])
    expect(await pathsFor('\u0958\u0932\u092e')).to.deep.equal([
      'nfc.tex',
      'nfd.tex',
    ])
    expect(await pathsFor('\u0915\u093c\u0932\u092e', true)).to.deep.equal([
      'nfc.tex',
      'nfd.tex',
    ])
    expect(await pathsFor('figure')).to.deep.equal(['nfc.tex', 'nfd.tex'])
    expect(await pathsFor('\u03b8\u03b5\u03c3\u03b9\u03c3')).to.deep.equal([
      'greek.tex',
    ])
  })

  it('shows what Replace all would change, and finds marks in any order', async function () {
    const contents: Record<string, string> = {
      'ligature.tex': 'o\ufb03le',
      'marks.tex': 'a\u0301\u0323',
    }
    const snapshot = {
      getDocPaths: () => Object.keys(contents),
      getDocContents: (path: string) => contents[path] ?? null,
    } as unknown as ProjectSnapshot
    const pathsFor = async (search: string) =>
      (
        await searchSnapshot(
          snapshot,
          new SearchQuery({ search, literal: true })
        )
      )?.map(file => file.path)
    expect(await pathsFor('file')).to.deep.equal([])
    expect(await pathsFor('a\u0301')).to.deep.equal(['marks.tex'])
  })

  it('keeps later whole-word matches for multiline regular expressions after a partial match', async function () {
    const mlContents: Record<string, string> = {
      'newline.tex': 'concat\ncat\n',
      'space.tex': 'afoo bar foo bar',
      'nonword.tex': 'concat! cat!',
      'hindi.tex': 'कमला\nकमल\n',
    }
    const mlSnapshot = {
      getDocPaths: () => Object.keys(mlContents),
      getDocContents: (path: string) => mlContents[path] ?? null,
    } as unknown as ProjectSnapshot

    const hitsIn = async (file: string, search: string) =>
      (
        await searchSnapshot(
          mlSnapshot,
          new SearchQuery({
            search,
            regexp: true,
            literal: false,
            wholeWord: true,
          }),
          path => path === file
        )
      )?.[0]?.hits

    expect(await hitsIn('newline.tex', 'cat\\n')).to.deep.equal([
      { lineIndex: 1, matchIndex: 0, length: 4 },
    ])
    expect(await hitsIn('space.tex', 'foo\\s+bar')).to.deep.equal([
      { lineIndex: 0, matchIndex: 9, length: 7 },
    ])
    expect(await hitsIn('nonword.tex', 'cat\\W')).to.deep.equal([
      { lineIndex: 0, matchIndex: 8, length: 4 },
    ])
    expect(await hitsIn('hindi.tex', 'कमल\\n')).to.deep.equal([
      { lineIndex: 1, matchIndex: 0, length: 4 },
    ])
  })
})
