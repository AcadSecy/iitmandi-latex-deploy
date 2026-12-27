import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import crypto from 'node:crypto'
import fsPromises from 'node:fs/promises'
import os from 'node:os'
import * as path from 'node:path'
import { Readable } from 'node:stream'
import { text } from 'node:stream/consumers'

const APP = path.join(import.meta.dirname, '../../../../../app/src')
const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/GitBridgeHandler.mjs'
)
const HISTORY = 'http://project-history'
const POSTBACK = 'http://git-bridge/postback'

const hash = content =>
  crypto
    .createHash('sha1')
    .update(`blob ${Buffer.byteLength(content)}\0${content}`)
    .digest('hex')

describe('GitBridgeHandler.pushUpdate', function () {
  beforeEach(async function (ctx) {
    ctx.dumpFolder = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'push-'))
    // the project: what is in it, and what the history says about it
    ctx.project = { 'main.tex': 'Main', 'notes.tex': 'Notes' }
    ctx.folders = ['/']
    ctx.versions = {}
    ctx.version = 5
    ctx.snapshot = () => ({
      files: Object.fromEntries(
        Object.entries(ctx.project).map(([name, content]) => [
          name,
          // the history gives the text only of files that have changed
          { data: content.length > 5 ? { content } : { hash: hash(content) } },
        ])
      ),
    })
    ctx.texts = { ...ctx.project }
    ctx.versions[5] = ctx.snapshot()
    ctx.downloads = {}
    // what somebody else does while the files are downloaded
    ctx.meanwhile = () => {}
    ctx.postbacks = []
    ctx.versionCalls = 0
    ctx.snapshotCalls = 0

    vi.doMock('@overleaf/settings', () => ({
      default: {
        apis: { project_history: { url: HISTORY } },
        path: { dumpFolder: ctx.dumpFolder },
      },
    }))
    vi.doMock('@overleaf/fetch-utils', () => ({
      fetchJson: async (url, options) => {
        if (url === POSTBACK) {
          ctx.postbacks.push(JSON.parse(options.body))
          return {}
        }
        if (url === `${HISTORY}/project/p1/version`) {
          if (ctx.versionError) throw ctx.versionError
          ctx.versionCalls++
          ctx.versions[ctx.version] ??= ctx.snapshot()
          return { version: ctx.version }
        }
        ctx.snapshotCalls++
        return ctx.versions[url.split('/').pop()]
      },
      fetchStream: async url => {
        if (url.startsWith(`${HISTORY}/`)) {
          const value = ctx.texts[decodeURIComponent(url).split('/').pop()]
          return Readable.from([Buffer.from(value)])
        }
        if (ctx.downloads[url] == null) throw new Error('download failed')
        ctx.meanwhile()
        return Readable.from([ctx.downloads[url]])
      },
    }))
    ctx.flushProjectToMongo = vi.fn(async () => {})
    vi.doMock(
      path.join(APP, 'Features/DocumentUpdater/DocumentUpdaterHandler.mjs'),
      () => ({
        default: {
          promises: { flushProjectToMongo: ctx.flushProjectToMongo },
        },
      })
    )
    ctx.getAllEntities = vi.fn(async () => ({
      docs: Object.keys(ctx.project).map(name => ({ path: '/' + name })),
      files: [],
      folders: ctx.folders.map(path => ({ path })),
    }))
    vi.doMock(
      path.join(APP, 'Features/Project/ProjectEntityHandler.mjs'),
      () => ({ default: { promises: { getAllEntities: ctx.getAllEntities } } })
    )
    ctx.updates = []
    ctx.UpdateMerger = {
      deleteUpdate: vi.fn(async (userId, projectId, name) => {
        delete ctx.project[name.slice(1)]
        ctx.version++
      }),
      mergeUpdate: vi.fn(
        async (userId, projectId, name, stream, source, baseText) => {
          ctx.updates.push({ name, baseText })
          ctx.project[name.slice(1)] = await text(stream)
          ctx.version++
        }
      ),
    }
    vi.doMock(
      path.join(APP, 'Features/ThirdPartyDataStore/UpdateMerger.mjs'),
      () => ({ default: { promises: ctx.UpdateMerger } })
    )
    ctx.releaseQuota = vi.fn(async () => {})
    ctx.reserveProjectUsage = vi.fn(async () => ({
      exceeded: false,
      release: ctx.releaseQuota,
    }))
    vi.doMock(
      path.join(
        import.meta.dirname,
        '../../../../storage-quota/app/src/StorageQuotaController.mjs'
      ),
      () => ({
        default: {
          reserveProjectUsage: ctx.reserveProjectUsage,
        },
      })
    )
    ctx.handler = (await import(modulePath)).default
    ctx.push = files =>
      ctx.handler.pushUpdate(
        'p1',
        Object.entries(files).map(([name, content]) => {
          if (content === undefined) return { name }
          const url = `http://git-bridge/${name}`
          ctx.downloads[url] = content
          return { name, url }
        }),
        POSTBACK,
        'u1',
        5
      )
  })

  afterEach(async function (ctx) {
    expect(await fsPromises.readdir(ctx.dumpFolder)).to.deep.equal([])
    await fsPromises.rm(ctx.dumpFolder, { recursive: true })
  })

  it('updates, adds and deletes files', async function (ctx) {
    await ctx.push({ 'main.tex': 'Main two', 'new.tex': 'New' })
    expect(ctx.project).to.deep.equal({
      'main.tex': 'Main two',
      'new.tex': 'New',
    })
    expect(ctx.postbacks).to.deep.equal([{ code: 'upToDate', latestVerId: 8 }])
  })

  it('gives the text that the push was made from, so typed text can be kept', async function (ctx) {
    await ctx.push({
      'main.tex': 'Main two',
      'notes.tex': undefined,
      'new.tex': 'New',
    })
    expect(ctx.updates).to.deep.equal([
      { name: '/main.tex', baseText: 'Main' },
      { name: '/new.tex', baseText: undefined },
    ])
  })

  it('refuses a name that the project can not hold before it changes anything', async function (ctx) {
    await ctx.push({ 'main.tex': 'Main two', 'a*b.tex': 'x', 'f/ c.tex': 'y' })
    expect(ctx.project).to.deep.equal({
      'main.tex': 'Main',
      'notes.tex': 'Notes',
    })
    expect(ctx.postbacks).to.deep.equal([
      {
        code: 'invalidFiles',
        errors: [
          { file: 'a*b.tex', cleanFile: 'a_b.tex' },
          { file: 'f/ c.tex', cleanFile: 'f/_c.tex' },
        ],
      },
    ])
  })

  it('changes nothing when a file can not be downloaded', async function (ctx) {
    const pushed = ctx.push({ 'main.tex': 'Main two', 'new.tex': null })
    await expect(pushed).to.be.rejectedWith('download failed')
    expect(ctx.project).to.deep.equal({
      'main.tex': 'Main',
      'notes.tex': 'Notes',
    })
    expect(ctx.postbacks).to.deep.equal([{ code: 'error' }])
  })

  it('removes the empty folder in the place of a new file', async function (ctx) {
    ctx.folders.push('/part')
    await ctx.push({ 'main.tex': undefined, 'notes.tex': undefined, part: 'x' })
    expect(
      ctx.UpdateMerger.deleteUpdate.mock.calls.map(c => c[2])
    ).to.deep.equal(['/part'])
    expect(ctx.project.part).to.equal('x')
  })

  it('keeps a folder and its new file when a co-author added one meanwhile', async function (ctx) {
    ctx.folders.push('/part')
    ctx.project['part/old.tex'] = 'Old'
    ctx.versions[5] = ctx.snapshot()
    ctx.texts['part/old.tex'] = 'Old'
    ctx.meanwhile = () => {
      ctx.project['part/added.tex'] = 'Added'
      ctx.version++
    }
    await ctx.push({
      'main.tex': undefined,
      'notes.tex': undefined,
      part: 'x',
    })
    expect(
      ctx.UpdateMerger.deleteUpdate.mock.calls.map(c => c[2])
    ).to.deep.equal(['/part/old.tex'])
    expect(ctx.UpdateMerger.mergeUpdate).not.toHaveBeenCalled()
    expect(ctx.project['part/added.tex']).to.equal('Added')
    expect(ctx.project.part).to.equal(undefined)
    expect(ctx.postbacks).to.deep.equal([{ code: 'upToDate', latestVerId: 6 }])
  })

  it('cleans unsafe characters after normalizing a path', async function (ctx) {
    await ctx.push({ 'a/../a*b.tex': 'x' })
    expect(ctx.postbacks).to.deep.equal([
      {
        code: 'invalidFiles',
        errors: [{ file: 'a/../a*b.tex', cleanFile: 'a_b.tex' }],
      },
    ])
  })

  it('does not pass binary content as baseText when a file became a doc', async function (ctx) {
    ctx.texts['main.tex'] = 'PNG\0binary'
    await ctx.push({ 'main.tex': 'Main two', 'notes.tex': undefined })
    expect(ctx.updates).to.deep.equal([{ name: '/main.tex', baseText: '' }])
  })

  it('keeps a file that somebody added meanwhile, and leaves it for the next pull', async function (ctx) {
    ctx.meanwhile = () => {
      ctx.project['added.tex'] = 'Added'
      ctx.version++
    }
    await ctx.push({ 'main.tex': 'Main two', 'notes.tex': undefined })
    expect(ctx.project['added.tex']).to.equal('Added')
    expect(ctx.version).to.equal(7)
    expect(ctx.postbacks).to.deep.equal([{ code: 'upToDate', latestVerId: 6 }])
  })

  it('leaves what somebody typed in another file for the next pull', async function (ctx) {
    ctx.meanwhile = () => {
      ctx.project['notes.tex'] = 'Notes and more'
      ctx.version++
    }
    await ctx.push({ 'main.tex': 'Main two', 'notes.tex': undefined })
    expect(ctx.postbacks).to.deep.equal([{ code: 'upToDate', latestVerId: 6 }])
  })

  it('does not take other line ends for a change by somebody else', async function (ctx) {
    ctx.UpdateMerger.mergeUpdate.mockImplementation(async () => {
      ctx.project['main.tex'] = 'Main\ntwo\n'
      ctx.version++
    })
    await ctx.push({ 'main.tex': 'Main\r\ntwo\r\n', 'notes.tex': undefined })
    expect(ctx.postbacks).to.deep.equal([{ code: 'upToDate', latestVerId: 6 }])
  })

  it('keeps a file deleted by the push when somebody edited it since baseVersion (even unflushed)', async function (ctx) {
    ctx.flushProjectToMongo.mockImplementation(async () => {
      ctx.project['notes.tex'] = 'Notes edited'
      ctx.version++
    })
    await ctx.push({ 'main.tex': 'Main two' })
    expect(ctx.flushProjectToMongo).toHaveBeenCalledExactlyOnceWith('p1')
    expect(ctx.UpdateMerger.deleteUpdate).not.toHaveBeenCalled()
    expect(ctx.project['notes.tex']).to.equal('Notes edited')
    expect(ctx.project['main.tex']).to.equal('Main two')
    expect(ctx.postbacks).to.deep.equal([{ code: 'upToDate', latestVerId: 6 }])
  })

  it('keeps a file deleted by the push when that deletion is the only change', async function (ctx) {
    ctx.project['notes.tex'] = 'Notes edited'
    ctx.version++
    await ctx.push({ 'main.tex': undefined })
    expect(ctx.UpdateMerger.deleteUpdate).not.toHaveBeenCalled()
    expect(ctx.UpdateMerger.mergeUpdate).not.toHaveBeenCalled()
    expect(ctx.project['notes.tex']).to.equal('Notes edited')
    expect(ctx.postbacks).to.deep.equal([{ code: 'upToDate', latestVerId: 5 }])
  })

  it('keeps a folder when replacing it with a file and a file inside was edited since baseVersion', async function (ctx) {
    ctx.folders.push('/part')
    ctx.project['part/old.tex'] = 'Old'
    ctx.versions[5] = ctx.snapshot()
    ctx.texts['part/old.tex'] = 'Old'
    ctx.meanwhile = () => {
      ctx.project['part/old.tex'] = 'Old edited'
      ctx.version++
    }
    await ctx.push({
      'main.tex': undefined,
      'notes.tex': undefined,
      part: 'x',
    })
    expect(ctx.UpdateMerger.deleteUpdate).not.toHaveBeenCalled()
    expect(ctx.UpdateMerger.mergeUpdate).not.toHaveBeenCalled()
    expect(ctx.project['part/old.tex']).to.equal('Old edited')
    expect(ctx.project.part).to.equal(undefined)
    expect(ctx.postbacks).to.deep.equal([{ code: 'upToDate', latestVerId: 5 }])
  })

  it('skips deleting a file already deleted elsewhere and removes the now-empty folder', async function (ctx) {
    ctx.folders.push('/part')
    ctx.project['part/old.tex'] = 'Old'
    ctx.versions[5] = ctx.snapshot()
    ctx.texts['part/old.tex'] = 'Old'
    ctx.flushProjectToMongo.mockImplementation(async () => {
      delete ctx.project['part/old.tex']
      ctx.version++
    })
    await ctx.push({
      'main.tex': undefined,
      'notes.tex': undefined,
      part: 'x',
    })
    expect(
      ctx.UpdateMerger.deleteUpdate.mock.calls.map(c => c[2])
    ).to.deep.equal(['/part'])
    expect(ctx.project.part).to.equal('x')
  })

  it('does not flush or read an extra snapshot when the push deletes nothing', async function (ctx) {
    await ctx.push({
      'main.tex': 'Main two',
      'notes.tex': undefined,
      'new.tex': 'New',
    })
    expect(ctx.flushProjectToMongo).not.toHaveBeenCalled()
    expect(ctx.versionCalls).to.equal(1)
    expect(ctx.snapshotCalls).to.equal(2)
  })

  it('does not pass invalid UTF-8 bytes as baseText when a file became a doc', async function (ctx) {
    ctx.texts['main.tex'] = Buffer.from([0xff, 0xfe, 0x41])
    await ctx.push({ 'main.tex': 'Main two', 'notes.tex': undefined })
    expect(ctx.updates).to.deep.equal([{ name: '/main.tex', baseText: '' }])
  })

  it('preserves a leading UTF-8 BOM and Hindi text in baseText', async function (ctx) {
    ctx.texts['main.tex'] = Buffer.from('\uFEFFनमस्ते\n', 'utf8')
    await ctx.push({ 'main.tex': 'नमस्ते दुनिया', 'notes.tex': undefined })
    expect(ctx.updates).to.deep.equal([
      { name: '/main.tex', baseText: '\uFEFFनमस्ते\n' },
    ])
  })

  it('reuses the base snapshot when version did not advance during deletion check', async function (ctx) {
    await ctx.push({ 'main.tex': 'Main two' })
    expect(ctx.flushProjectToMongo).toHaveBeenCalledExactlyOnceWith('p1')
    expect(
      ctx.UpdateMerger.deleteUpdate.mock.calls.map(c => c[2])
    ).to.deep.equal(['/notes.tex'])
    expect(ctx.versionCalls).to.equal(2)
    expect(ctx.snapshotCalls).to.equal(2)
  })

  it('refuses a push that would exceed the owner storage quota before changing anything', async function (ctx) {
    ctx.reserveProjectUsage.mockResolvedValueOnce({ exceeded: true })
    await ctx.push({ 'main.tex': 'Main two', 'new.tex': 'New file' })
    expect(ctx.reserveProjectUsage).toHaveBeenCalledExactlyOnceWith(
      'p1',
      Buffer.byteLength('Main two') + Buffer.byteLength('New file')
    )
    expect(ctx.UpdateMerger.deleteUpdate).not.toHaveBeenCalled()
    expect(ctx.UpdateMerger.mergeUpdate).not.toHaveBeenCalled()
    expect(ctx.project).to.deep.equal({
      'main.tex': 'Main',
      'notes.tex': 'Notes',
    })
    expect(ctx.postbacks).to.deep.equal([
      {
        code: 'invalidProject',
        errors: [
          'There is not enough storage space left for this push.',
          'The project owner can free some by deleting files or projects,',
          'or ask an administrator for more.',
        ],
      },
    ])
  })

  it('counts only bytes added above the base document text when the snapshot gives it', async function (ctx) {
    ctx.project['long.tex'] = 'abcdef'
    ctx.versions[5] = ctx.snapshot()
    await ctx.push({
      'main.tex': undefined,
      'notes.tex': undefined,
      'long.tex': 'abcdefghij',
    })
    expect(ctx.reserveProjectUsage).toHaveBeenCalledExactlyOnceWith('p1', 4)
  })

  it('skips the quota check when a push shrinks a document whose base text is known', async function (ctx) {
    ctx.project['long.tex'] = 'abcdefghij'
    ctx.versions[5] = ctx.snapshot()
    await ctx.push({
      'main.tex': undefined,
      'notes.tex': undefined,
      'long.tex': 'abc',
    })
    expect(ctx.reserveProjectUsage).not.toHaveBeenCalled()
    expect(ctx.project['long.tex']).to.equal('abc')
  })

  it('charges the full size when a document from the base was deleted meanwhile', async function (ctx) {
    ctx.project['long.tex'] = 'abcdefghij'
    ctx.versions[5] = ctx.snapshot()
    ctx.meanwhile = () => {
      delete ctx.project['long.tex']
    }
    ctx.reserveProjectUsage.mockResolvedValueOnce({ exceeded: true })

    await ctx.push({
      'main.tex': undefined,
      'notes.tex': undefined,
      'long.tex': 'abc',
    })

    expect(ctx.reserveProjectUsage).toHaveBeenCalledExactlyOnceWith('p1', 3)
    expect(ctx.UpdateMerger.mergeUpdate).not.toHaveBeenCalled()
    expect(ctx.postbacks[0].code).to.equal('invalidProject')
  })

  it('counts the full pushed file when the base snapshot has no files map', async function (ctx) {
    ctx.versions[5] = {}
    await ctx.push({ 'main.tex': 'Hello', 'notes.tex': undefined })
    expect(ctx.reserveProjectUsage).toHaveBeenCalledExactlyOnceWith('p1', 5)
  })

  it('releases reserved quota when applying the update fails', async function (ctx) {
    ctx.UpdateMerger.mergeUpdate.mockRejectedValueOnce(new Error('merge boom'))
    await expect(
      ctx.push({ 'main.tex': 'Main two', 'new.tex': 'New file' })
    ).to.be.rejectedWith('merge boom')
    expect(ctx.releaseQuota).toHaveBeenCalledExactlyOnceWith(null)
    expect(ctx.postbacks).to.deep.equal([{ code: 'error' }])
  })

  it('keeps the quota charge if history fails after the push is applied', async function (ctx) {
    ctx.versionError = new Error('history unavailable')

    await expect(
      ctx.push({ 'main.tex': 'Main two', 'notes.tex': undefined })
    ).to.be.rejectedWith('history unavailable')

    expect(ctx.project['main.tex']).to.equal('Main two')
    expect(ctx.releaseQuota).toHaveBeenCalledExactlyOnceWith(Infinity)
    expect(ctx.postbacks).to.deep.equal([{ code: 'error' }])
  })

  it('recounts if a later file in a push fails', async function (ctx) {
    ctx.versions[5] = {}
    const merge = ctx.UpdateMerger.mergeUpdate.getMockImplementation()
    ctx.UpdateMerger.mergeUpdate
      .mockImplementationOnce(merge)
      .mockRejectedValueOnce(new Error('merge boom'))

    await expect(
      ctx.push({ 'one.tex': 'one', 'two.tex': 'four' })
    ).to.be.rejectedWith('merge boom')

    expect(ctx.project['one.tex']).to.equal('one')
    expect(ctx.project['two.tex']).to.equal(undefined)
    expect(ctx.releaseQuota).toHaveBeenCalledExactlyOnceWith(null)
  })

  it('refuses a pushed file larger than maxUploadSize before changing the project', async function (ctx) {
    vi.resetModules()
    vi.doMock('@overleaf/settings', () => ({
      default: {
        apis: { project_history: { url: HISTORY } },
        path: { dumpFolder: ctx.dumpFolder },
        maxUploadSize: 5,
      },
    }))
    const handler = (await import(modulePath)).default
    const url = 'http://git-bridge/huge.bin'
    ctx.downloads[url] = '0123456789'
    await handler.pushUpdate(
      'p1',
      [{ name: 'huge.bin', url }],
      POSTBACK,
      'u1',
      5
    )
    expect(ctx.reserveProjectUsage).not.toHaveBeenCalled()
    expect(ctx.UpdateMerger.mergeUpdate).not.toHaveBeenCalled()
    expect(ctx.postbacks).to.deep.equal([
      {
        code: 'invalidProject',
        errors: ['One or more files exceed the maximum allowed file size.'],
      },
    ])
  })

  it('allows a pushed file exactly equal to maxUploadSize and counts Hindi UTF-8 bytes', async function (ctx) {
    vi.resetModules()
    vi.doMock('@overleaf/settings', () => ({
      default: {
        apis: { project_history: { url: HISTORY } },
        path: { dumpFolder: ctx.dumpFolder },
        maxUploadSize: 18,
      },
    }))
    const handler = (await import(modulePath)).default
    const hindi = 'नमस्ते' // 6 chars, 18 UTF-8 bytes
    const url = 'http://git-bridge/hindi.tex'
    ctx.downloads[url] = hindi
    await handler.pushUpdate(
      'p1',
      [{ name: 'शोध पत्र.tex', url }],
      POSTBACK,
      'u1',
      5
    )
    expect(ctx.reserveProjectUsage).toHaveBeenCalledExactlyOnceWith('p1', 18)
    expect(ctx.postbacks[0].code).to.equal('upToDate')
  })
})
