import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { FetchError } from '@/infrastructure/fetch-json'
import type { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import type { Folder } from '@ol-types/folder'
import { readLatexFiles } from '../../frontend/js/use-notes'

const folder = (more: Partial<Folder>): Folder => ({
  _id: 'root',
  name: 'rootFolder',
  docs: [],
  folders: [],
  fileRefs: [],
  ...more,
})

const ROOT = folder({
  docs: [
    { _id: 'm', name: 'main.tex' },
    { _id: 'b', name: 'refs.bib' },
  ],
  folders: [folder({ name: 'parts', docs: [{ _id: 'o', name: 'one.tex' }] })],
})

const refused = (status: number) =>
  ({
    refresh: sinon
      .stub()
      .rejects(new FetchError('no', '/', {}, new Response('', { status }))),
  }) as unknown as ProjectSnapshot

describe('revision cards: files of the project', function () {
  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('takes the LaTeX files from the snapshot', async function () {
    const snapshot = {
      refresh: sinon.stub().resolves(),
      getDocPaths: () => ['main.tex', 'refs.bib', 'my.sty'],
      getDocContents: (path: string) => `text of ${path}`,
    } as unknown as ProjectSnapshot
    expect([...(await readLatexFiles(snapshot, 'p', ROOT))]).to.deep.equal([
      ['main.tex', 'text of main.tex'],
      ['my.sty', 'text of my.sty'],
    ])
  })

  it('reads file by file for readers without the history', async function () {
    fetchMock.get('path:/Project/p/doc/m/download', 'main')
    fetchMock.get('path:/Project/p/doc/o/download', 'one')
    expect([...(await readLatexFiles(refused(403), 'p', ROOT))]).to.deep.equal([
      ['main.tex', 'main'],
      ['parts/one.tex', 'one'],
    ])
  })

  it('says so when the project cannot be read', async function () {
    let failed = false
    await readLatexFiles(refused(500), 'p', ROOT).catch(() => {
      failed = true
    })
    expect(failed).to.equal(true)
    expect(fetchMock.callHistory.calls()).to.have.length(0)
  })
})
