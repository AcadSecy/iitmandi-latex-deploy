import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'
import fs from 'node:fs'
import { Readable, Writable } from 'node:stream'
import yauzl from 'yauzl'
import MockRequest from '../helpers/MockRequest.mjs'
import MockResponse from '../helpers/MockResponse.mjs'

const zipManagerPath =
  '../../../../app/src/Features/Downloads/ProjectZipStreamManager.mjs'
const controllerPath =
  '../../../../app/src/Features/Downloads/ProjectDownloadsController.mjs'

vi.mock('../../../../app/src/Features/Errors/Errors.js', () =>
  vi.importActual('../../../../app/src/Features/Errors/Errors.js')
)

// read the names and contents of every entry in a ZIP
const readZip = buffer =>
  new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error) return reject(error)
      const entries = {}
      zip.on('error', reject)
      zip.on('end', () => resolve(entries))
      zip.on('entry', entry => {
        zip.openReadStream(entry, (error, stream) => {
          if (error) return reject(error)
          const chunks = []
          stream.on('data', chunk => chunks.push(chunk))
          stream.on('end', () => {
            entries[entry.fileName] = Buffer.concat(chunks).toString()
            zip.readEntry()
          })
        })
      })
      zip.readEntry()
    })
  })

const collect = stream =>
  new Promise((resolve, reject) => {
    const chunks = []
    stream.on('error', reject)
    stream.pipe(
      new Writable({
        write(chunk, encoding, callback) {
          chunks.push(chunk)
          callback()
        },
        final(callback) {
          resolve(Buffer.concat(chunks))
          callback()
        },
      })
    )
  })

describe('ProjectZipStreamManager folder ZIP', function () {
  beforeEach(async function (ctx) {
    ctx.projectId = '507f191e810c19729de860ea'
    ctx.docs = {
      '/main.tex': { lines: ['\\documentclass{article}'] },
      '/chapters/one.tex': { lines: ['Chapter one'] },
      '/chapters/figs/caption.tex': { lines: ['A caption'] },
      '/fig/notes.tex': { lines: ['Notes'] },
    }
    ctx.files = {
      '/figures/a.png': { _id: 'file-a', hash: 'hash-a' },
      '/figures/b.png': { _id: 'file-b', hash: 'hash-b' },
      '/figures/old/c.png': { _id: 'file-c', hash: 'hash-c' },
      '/fig/x.png': { _id: 'file-x', hash: 'hash-x' },
      '/chapters/figs/d.png': { _id: 'file-d', hash: 'hash-d' },
    }

    vi.doMock('@overleaf/logger', () => ({
      default: {
        debug: sinon.stub(),
        warn: sinon.stub(),
        err: sinon.stub(),
        error: sinon.stub(),
      },
    }))
    vi.doMock(
      '../../../../app/src/Features/Project/ProjectEntityHandler.mjs',
      () => ({
        default: {
          getAllDocs: (projectId, callback) => callback(null, ctx.docs),
          getAllFiles: (projectId, callback) => callback(null, ctx.files),
        },
      })
    )
    vi.doMock(
      '../../../../app/src/Features/History/HistoryManager.mjs',
      () => ({
        default: (ctx.HistoryManager = {
          requestBlobWithProjectId: sinon
            .stub()
            .callsFake((projectId, hash, callback) =>
              callback(null, { stream: Readable.from([`bytes of ${hash}`]) })
            ),
        }),
      })
    )
    vi.doMock('../../../../app/src/Features/Project/ProjectGetter.mjs', () => ({
      default: {},
    }))

    ctx.ProjectZipStreamManager = (await import(zipManagerPath)).default
  })

  describe('archivePathInFolder', function () {
    it('names files from the folder down', function (ctx) {
      const { archivePathInFolder } = ctx.ProjectZipStreamManager
      expect(archivePathInFolder('/figures/a.png', '/figures')).to.equal(
        'figures/a.png'
      )
      expect(archivePathInFolder('/figures/old/c.png', '/figures')).to.equal(
        'figures/old/c.png'
      )
      expect(
        archivePathInFolder('/chapters/figs/d.png', '/chapters/figs')
      ).to.equal('figs/d.png')
    })

    it('leaves out files outside the folder, including a longer name that starts the same', function (ctx) {
      const { archivePathInFolder } = ctx.ProjectZipStreamManager
      expect(archivePathInFolder('/figures/a.png', '/fig')).to.equal(null)
      expect(archivePathInFolder('/fig.png', '/fig')).to.equal(null)
      expect(archivePathInFolder('/main.tex', '/figures')).to.equal(null)
      expect(archivePathInFolder('/figures', '/figures')).to.equal(null)
      expect(archivePathInFolder('/main.tex', '')).to.equal(null)
    })
  })

  describe('createZipStreamForFolder', function () {
    const zipOf = async (ctx, folderPath) => {
      const stream = await new Promise((resolve, reject) =>
        ctx.ProjectZipStreamManager.createZipStreamForFolder(
          ctx.projectId,
          folderPath,
          (error, stream) => (error ? reject(error) : resolve(stream))
        )
      )
      return await readZip(await collect(stream))
    }

    it('holds exactly the files of the folder, under its name', async function (ctx) {
      const entries = await zipOf(ctx, '/figures')
      expect(Object.keys(entries).sort()).to.deep.equal([
        'figures/a.png',
        'figures/b.png',
        'figures/old/c.png',
      ])
      expect(entries['figures/a.png']).to.equal('bytes of hash-a')
      // only the files in the folder are fetched
      expect(ctx.HistoryManager.requestBlobWithProjectId.callCount).to.equal(3)
    })

    it('does not take figures/ into a folder named fig', async function (ctx) {
      const entries = await zipOf(ctx, '/fig')
      expect(Object.keys(entries).sort()).to.deep.equal([
        'fig/notes.tex',
        'fig/x.png',
      ])
      expect(entries['fig/notes.tex']).to.equal('Notes')
    })

    it('names the files of a nested folder from that folder down', async function (ctx) {
      const entries = await zipOf(ctx, '/chapters/figs')
      expect(Object.keys(entries).sort()).to.deep.equal([
        'figs/caption.tex',
        'figs/d.png',
      ])
    })

    it('still makes the whole project ZIP with every file', async function (ctx) {
      const stream = await new Promise(resolve =>
        ctx.ProjectZipStreamManager.createZipStreamForProject(
          ctx.projectId,
          false,
          null,
          (error, stream) => resolve(stream)
        )
      )
      const entries = await readZip(await collect(stream))
      expect(Object.keys(entries)).to.have.length(9)
      expect(entries['main.tex']).to.equal('\\documentclass{article}')
    })
  })
})

describe('ProjectDownloadsController.downloadFolder', function () {
  beforeEach(async function (ctx) {
    ctx.projectId = '507f191e810c19729de860ea'
    ctx.folderId = '507f191e810c19729de860eb'
    ctx.req = new MockRequest(vi)
    ctx.res = new MockResponse(vi)
    ctx.req.params = { Project_id: ctx.projectId, Folder_id: ctx.folderId }
    ctx.req.ip = '192.168.1.1'
    ctx.req.session = { user: { _id: 'user-id-123' } }
    ctx.stream = { pipe: sinon.stub() }
    ctx.project = { name: 'My thesis (final)', rootFolder: [{}] }

    vi.doMock(
      '../../../../app/src/Features/Downloads/ProjectZipStreamManager.mjs',
      () => ({
        default: (ctx.ProjectZipStreamManager = {
          createZipStreamForFolder: sinon.stub().yields(null, ctx.stream),
        }),
      })
    )
    vi.doMock('../../../../app/src/Features/Project/ProjectGetter.mjs', () => ({
      default: (ctx.ProjectGetter = {
        promises: { getProject: sinon.stub().resolves(ctx.project) },
      }),
    }))
    vi.doMock(
      '../../../../app/src/Features/Project/ProjectLocator.mjs',
      () => ({
        default: (ctx.ProjectLocator = {
          promises: {
            findElement: sinon.stub().resolves({
              element: { _id: ctx.folderId, name: 'figures' },
              path: { fileSystem: '/figures' },
            }),
          },
        }),
      })
    )
    vi.doMock(
      '../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler.mjs',
      () => ({
        default: (ctx.DocumentUpdaterHandler = {
          promises: { flushProjectToMongo: sinon.stub().resolves() },
        }),
      })
    )
    vi.doMock(
      '../../../../app/src/Features/Project/ProjectAuditLogHandler.mjs',
      () => ({
        default: (ctx.ProjectAuditLogHandler = {
          addEntryInBackground: sinon.stub(),
        }),
      })
    )
    vi.doMock(
      '../../../../app/src/Features/Authentication/SessionManager.mjs',
      () => ({
        default: {
          getLoggedInUserId: session => session?.user?._id,
        },
      })
    )
    vi.doMock(
      '../../../../app/src/Features/Uploads/DocumentConversionManager.mjs',
      () => ({ default: {} })
    )
    vi.doMock(
      '../../../../app/src/Features/SplitTests/SplitTestHandler.mjs',
      () => ({ default: {} })
    )
    vi.doMock(
      '../../../../app/src/Features/Analytics/AnalyticsManager.mjs',
      () => ({ default: {} })
    )
    vi.doMock('@overleaf/settings', () => ({
      default: { appName: 'IIT Mandi LaTeX', siteUrl: 'https://example.com' },
    }))

    ctx.ProjectDownloadsController = (await import(controllerPath)).default
    ctx.download = () =>
      new Promise(resolve => {
        ctx.next = sinon.stub().callsFake(resolve)
        ctx.stream.pipe.callsFake(resolve)
        ctx.res.sendStatus = vi.fn(status => {
          ctx.res.statusCode = status
          resolve()
        })
        ctx.ProjectDownloadsController.downloadFolder(
          ctx.req,
          ctx.res,
          ctx.next
        )
      })
  })

  it('streams a ZIP of the folder named after the project and the folder', async function (ctx) {
    await ctx.download()

    sinon.assert.calledWith(
      ctx.ProjectLocator.promises.findElement,
      sinon.match({
        project_id: ctx.projectId,
        element_id: ctx.folderId,
        type: 'folder',
      })
    )
    sinon.assert.calledWith(
      ctx.DocumentUpdaterHandler.promises.flushProjectToMongo,
      ctx.projectId
    )
    sinon.assert.calledWith(
      ctx.ProjectZipStreamManager.createZipStreamForFolder,
      ctx.projectId,
      '/figures'
    )
    sinon.assert.calledWith(ctx.stream.pipe, ctx.res)
    expect(ctx.res.headers['Content-Disposition']).to.equal(
      'attachment; filename="My_thesis__final_-figures.zip"'
    )
    expect(ctx.res.headers['Content-Type']).to.equal('application/zip')
    sinon.assert.calledWith(
      ctx.ProjectAuditLogHandler.addEntryInBackground,
      ctx.projectId,
      'project-downloaded',
      'user-id-123',
      '192.168.1.1',
      { folder: '/figures' }
    )
  })

  it('answers 404 for a folder that is not in the project', async function (ctx) {
    const { NotFoundError } =
      await import('../../../../app/src/Features/Errors/Errors.js')
    ctx.ProjectLocator.promises.findElement.rejects(
      new NotFoundError('entity not found')
    )

    await ctx.download()

    expect(ctx.res.statusCode).to.equal(404)
    sinon.assert.notCalled(ctx.ProjectZipStreamManager.createZipStreamForFolder)
  })

  it("answers 404 for the project's top folder", async function (ctx) {
    ctx.ProjectLocator.promises.findElement.resolves({
      element: { _id: ctx.folderId, name: 'rootFolder' },
      path: { fileSystem: '' },
    })

    await ctx.download()

    expect(ctx.res.statusCode).to.equal(404)
    sinon.assert.notCalled(ctx.ProjectZipStreamManager.createZipStreamForFolder)
  })
})

describe('folder ZIP access', function () {
  // the arguments of a webRouter.get(...) call in router.mjs, without the
  // final handler
  const middlewareOf = (source, path) => {
    const start = source.indexOf(`webRouter.get(\n    '${path}',`)
    expect(start, `route ${path} in router.mjs`).to.not.equal(-1)
    const end = source.indexOf('\n  )', start)
    const args = source.slice(start, end).split('\n').slice(2).join('\n').trim()
    return args.slice(0, args.lastIndexOf('ProjectDownloadsController.'))
  }

  it('uses the same rate limit and read access check as the project ZIP', function () {
    const source = fs.readFileSync(
      new URL('../../../../app/src/router.mjs', import.meta.url),
      'utf8'
    )
    const projectZip = middlewareOf(source, '/Project/:Project_id/download/zip')
    const folderZip = middlewareOf(
      source,
      '/Project/:Project_id/folder/:Folder_id/download/zip'
    )
    expect(folderZip).to.contain(
      'AuthorizationMiddleware.ensureUserCanReadProject'
    )
    expect(folderZip).to.equal(projectZip)
  })

  describe('through the read access check', function () {
    beforeEach(async function (ctx) {
      ctx.projectId = '507f191e810c19729de860ea'
      ctx.folderId = '507f191e810c19729de860eb'
      ctx.canRead = { 'reader-id': true, 'outsider-id': false }

      vi.doMock(
        '../../../../app/src/Features/Authorization/AuthorizationManager.mjs',
        () => ({
          default: {
            promises: {
              canUserReadProject: sinon
                .stub()
                .callsFake(async userId => ctx.canRead[userId] === true),
            },
          },
        })
      )
      vi.doMock(
        '../../../../app/src/Features/Authentication/SessionManager.mjs',
        () => ({
          default: {
            getLoggedInUserId: session => session?.user?._id,
            getSessionUser: session => session?.user,
            isUserLoggedIn: session => Boolean(session?.user),
          },
        })
      )
      vi.doMock(
        '../../../../app/src/Features/TokenAccess/TokenAccessHandler.mjs',
        () => ({ default: { getRequestToken: () => null } })
      )
      vi.doMock(
        '../../../../app/src/Features/Authentication/AuthenticationController.mjs',
        () => ({ default: {} })
      )
      vi.doMock(
        '../../../../app/src/Features/Helpers/AdminAuthorizationHelper.mjs',
        () => ({ default: { canRedirectToAdminDomain: () => false } })
      )
      vi.doMock(
        '../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler.mjs',
        () => ({ default: { promises: {} } })
      )
      vi.doMock('../../../../app/src/Features/Chat/ChatApiHandler.mjs', () => ({
        default: {},
      }))

      const { default: AuthorizationMiddleware } =
        await import('../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs')
      const { default: express } = await import('express')
      const app = express()
      app.use((req, res, next) => {
        req.session = { user: { _id: req.get('x-test-user') } }
        // the restricted page, without the templates
        res.render = view => res.send(`page ${view}`)
        next()
      })
      app.get(
        '/Project/:Project_id/download/zip',
        AuthorizationMiddleware.ensureUserCanReadProject,
        (req, res) => res.send('project zip')
      )
      app.get(
        '/Project/:Project_id/folder/:Folder_id/download/zip',
        AuthorizationMiddleware.ensureUserCanReadProject,
        (req, res) => res.send('folder zip')
      )
      ctx.server = await new Promise(resolve => {
        const server = app.listen(0, '127.0.0.1', () => resolve(server))
      })
      const { port } = ctx.server.address()
      ctx.get = async (path, user, accept = 'text/html') => {
        const response = await fetch(`http://127.0.0.1:${port}${path}`, {
          headers: { 'x-test-user': user, accept },
        })
        return { status: response.status, body: await response.text() }
      }
      ctx.projectUrl = `/Project/${ctx.projectId}/download/zip`
      ctx.folderUrl = `/Project/${ctx.projectId}/folder/${ctx.folderId}/download/zip`
    })

    afterEach(async function (ctx) {
      await new Promise(resolve => ctx.server.close(resolve))
    })

    it('lets a read-only member download the folder', async function (ctx) {
      expect(await ctx.get(ctx.folderUrl, 'reader-id')).to.deep.equal({
        status: 200,
        body: 'folder zip',
      })
    })

    it('gives a signed-in non-member the same 403 as for the project ZIP', async function (ctx) {
      for (const accept of ['text/html', 'application/json']) {
        const project = await ctx.get(ctx.projectUrl, 'outsider-id', accept)
        const folder = await ctx.get(ctx.folderUrl, 'outsider-id', accept)
        expect(project.status).to.equal(403)
        expect(folder).to.deep.equal(project)
      }
    })
  })
})
