import { expect } from 'chai'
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
})
