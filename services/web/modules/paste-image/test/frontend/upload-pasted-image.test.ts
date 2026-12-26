import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import type { Folder } from '@ol-types/folder'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import {
  checkUploadSize,
  ensureFiguresFolder,
  figuresFolderIn,
  FiguresFolderCache,
  namesIn,
  PasteImageError,
  uploadPastedImage,
} from '../../frontend/js/utils/upload-pasted-image'

const PROJECT_ID = '0123456789abcdef01234567'
const ROOT_ID = 'root-id'
const FOLDER_URL = `/project/${PROJECT_ID}/folder`
const UPLOAD_URL = `/project/${PROJECT_ID}/upload?folder_id=fig-id`

const makeFolder = (overrides: Partial<Folder> = {}): Folder => ({
  _id: ROOT_ID,
  name: 'rootFolder',
  docs: [],
  fileRefs: [],
  folders: [],
  ...overrides,
})

describe('upload-pasted-image', function () {
  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-csrfToken', 'csrf-123')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      maxUploadSize: 100,
    } as any)
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('finds the figures folder and collects all sibling names', function () {
    const figures = makeFolder({
      _id: 'fig-id',
      name: 'figures',
      docs: [{ _id: 'd1', name: 'notes.tex' }],
      fileRefs: [{ _id: 'f1', name: 'a.png', hash: '' }],
      folders: [makeFolder({ _id: 's1', name: 'sub' })],
    })
    const root = makeFolder({ folders: [figures] })
    expect(figuresFolderIn(root)).to.equal(figures)
    expect(namesIn(figures)).to.deep.equal(['notes.tex', 'a.png', 'sub'])
    expect(namesIn(undefined)).to.deep.equal([])
  })

  it('refuses to create figures when a file or doc already has that name', async function () {
    const rootWithDoc = makeFolder({ docs: [{ _id: 'd1', name: 'figures' }] })
    try {
      await ensureFiguresFolder(PROJECT_ID, rootWithDoc, { pending: null })
      expect.fail('expected PasteImageError')
    } catch (err) {
      expect(err).to.be.instanceOf(PasteImageError)
      expect((err as PasteImageError).code).to.equal('figures-is-a-file')
    }
  })

  it('shares a pending folder creation and clears the cache after failure so a retry works', async function () {
    const cache: FiguresFolderCache = { pending: null }
    let calls = 0
    fetchMock.post(FOLDER_URL, () => {
      calls++
      if (calls === 1) return { status: 429, body: 'slow down' }
      return { status: 200, body: { _id: 'created-id', name: 'figures' } }
    })

    const root = makeFolder()
    const [first, second] = await Promise.allSettled([
      ensureFiguresFolder(PROJECT_ID, root, cache),
      ensureFiguresFolder(PROJECT_ID, root, cache),
    ])
    expect(calls).to.equal(1)
    expect(first.status).to.equal('rejected')
    expect(second.status).to.equal('rejected')
    expect((first as PromiseRejectedResult).reason.code).to.equal(
      'rate-limit-hit'
    )
    expect(cache.pending).to.equal(null)

    const id = await ensureFiguresFolder(PROJECT_ID, root, cache)
    expect(id).to.equal('created-id')
    expect(calls).to.equal(2)
  })

  it('maps 401/403 and translated folder error strings', async function () {
    fetchMock.post(FOLDER_URL, { status: 401, body: 'no' })
    try {
      await ensureFiguresFolder(PROJECT_ID, makeFolder(), { pending: null })
      expect.fail('expected error')
    } catch (err) {
      expect((err as PasteImageError).code).to.equal('not-logged-in')
    }

    fetchMock.removeRoutes()
    fetchMock.post(FOLDER_URL, { status: 400, body: 'nope' })
    try {
      await ensureFiguresFolder(PROJECT_ID, makeFolder(), { pending: null })
      expect.fail('expected error')
    } catch (err) {
      expect((err as PasteImageError).code).to.equal('folder-not-created')
    }

    fetchMock.removeRoutes()
    fetchMock.post(FOLDER_URL, {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify('Folder name rejected'),
    })
    try {
      await ensureFiguresFolder(PROJECT_ID, makeFolder(), { pending: null })
      expect.fail('expected error')
    } catch (err) {
      expect((err as PasteImageError).code).to.equal('folder-not-created')
      expect((err as PasteImageError).serverMessage).to.equal(
        'Folder name rejected'
      )
    }
  })

  it('enforces maxUploadSize in checkUploadSize', function () {
    expect(() =>
      checkUploadSize(new Blob([new Uint8Array(100)]))
    ).to.not.throw()
    expect(() => checkUploadSize(new Blob([new Uint8Array(101)]))).to.throw(
      PasteImageError,
      'upload-too-large'
    )
  })

  it('maps HTML 403, 413, network failures, non-JSON 200, and success=false responses', async function () {
    const file = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })

    fetchMock.post(UPLOAD_URL, {
      status: 403,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
      body: '<html>blocked</html>',
    })
    await expectErrorCode(
      uploadPastedImage(PROJECT_ID, 'fig-id', file, 'a.png'),
      'upload-blocked-by-network'
    )

    fetchMock.removeRoutes()
    fetchMock.post(UPLOAD_URL, { status: 413, body: 'too big' })
    await expectErrorCode(
      uploadPastedImage(PROJECT_ID, 'fig-id', file, 'a.png'),
      'upload-too-large'
    )

    fetchMock.removeRoutes()
    fetchMock.post(UPLOAD_URL, { status: 200, body: '<html>login</html>' })
    await expectErrorCode(
      uploadPastedImage(PROJECT_ID, 'fig-id', file, 'a.png'),
      'generic'
    )

    fetchMock.removeRoutes()
    fetchMock.post(UPLOAD_URL, {
      status: 422,
      body: { success: false, error: 'invalid_upload_request' },
    })
    await expectErrorCode(
      uploadPastedImage(PROJECT_ID, 'fig-id', file, 'a.png'),
      'invalid_upload_request'
    )

    fetchMock.removeRoutes()
    fetchMock.post(UPLOAD_URL, { throws: new TypeError('offline') })
    await expectErrorCode(
      uploadPastedImage(PROJECT_ID, 'fig-id', file, 'a.png'),
      'generic'
    )
  })
})

async function expectErrorCode(promise: Promise<unknown>, code: string) {
  try {
    await promise
    expect.fail(`expected PasteImageError(${code})`)
  } catch (err) {
    expect(err).to.be.instanceOf(PasteImageError)
    expect((err as PasteImageError).code).to.equal(code)
  }
}
