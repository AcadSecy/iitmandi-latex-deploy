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
          ctx.versions[ctx.version] ??= ctx.snapshot()
          return { version: ctx.version }
        }
        return ctx.versions[url.split('/').pop()]
      },
      fetchString: async url =>
        ctx.texts[decodeURIComponent(url).split('/').pop()],
      fetchStream: async url => {
        if (ctx.downloads[url] == null) throw new Error('download failed')
        ctx.meanwhile()
        return Readable.from([ctx.downloads[url]])
      },
    }))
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
})
