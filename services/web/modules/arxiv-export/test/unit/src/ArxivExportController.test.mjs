import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'
import Errors from '../../../../../app/src/Features/Errors/Errors.js'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import { doc, readZip, streamOf, zipResponse } from './helpers.mjs'

// the test and the module must share the error classes for instanceof
vi.mock('../../../../../app/src/Features/Errors/Errors.js', () =>
  vi.importActual('../../../../../app/src/Features/Errors/Errors.js')
)

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/ArxivExportController.mjs'
)

const PROJECT_ID = '507f191e810c19729de860ea'
const SUPP_ID = '507f191e810c19729de860eb'
const BUILD_ID = '18f2a3b4c5d-1a2b3c4d5e6f7a8b'

describe('ArxivExportController', function () {
  beforeEach(async function (ctx) {
    ctx.docs = {
      '/main.tex': doc('root', '\\documentclass{article}'),
      '/paper/supp.tex': doc(SUPP_ID, '\\documentclass{article}', 'supp'),
      '/main.aux': doc('aux', '\\relax'),
    }
    ctx.files = {
      '/refs.bib': { hash: 'bib' },
      '/main.bbl': { hash: 'uploaded-bbl' },
    }
    ctx.DocumentUpdaterHandler = {
      promises: { flushProjectToMongo: sinon.stub().resolves() },
    }
    ctx.ProjectGetter = {
      promises: {
        getProject: sinon.stub().resolves({
          name: 'My Paper',
          rootDoc_id: { toString: () => 'root' },
        }),
      },
    }
    ctx.ProjectEntityHandler = {
      promises: {
        getAllDocs: sinon.stub().resolves(ctx.docs),
        getAllFiles: sinon.stub().resolves(ctx.files),
      },
    }
    ctx.ProjectAuditLogHandler = { addEntryInBackground: sinon.stub() }
    ctx.SessionManager = {
      getLoggedInUserId: sinon.stub().returns('user-1'),
    }
    ctx.CompileController = {
      _getUserIdForCompile: sinon.stub().returns('compile-user'),
      _getSafeProjectName: project => project.name.replace(/\W/g, '_'),
    }
    ctx.ClsiManager = {
      promises: {
        getOutputFileStream: sinon
          .stub()
          .callsFake(async (projectId, userId, clsiServerId, buildId, path) =>
            streamOf(
              path === 'output.fls'
                ? 'PWD /compile\nINPUT /compile/output.bbl\n'
                : 'compiled bibliography'
            )
          ),
      },
    }
    ctx.ProjectZipStreamManager = {
      getFileStream: sinon.stub().callsFake((projectId, file, callback) => {
        callback(null, streamOf(`blob ${file.hash}`))
      }),
    }

    const app = '../../../../../app/src'
    vi.doMock(`${app}/Features/Authentication/SessionManager.mjs`, () => ({
      default: ctx.SessionManager,
    }))
    vi.doMock(`${app}/Features/Compile/CompileController.mjs`, () => ({
      default: ctx.CompileController,
    }))
    vi.doMock(`${app}/Features/Compile/ClsiManager.mjs`, () => ({
      default: ctx.ClsiManager,
    }))
    vi.doMock(
      `${app}/Features/DocumentUpdater/DocumentUpdaterHandler.mjs`,
      () => ({ default: ctx.DocumentUpdaterHandler })
    )
    vi.doMock(`${app}/Features/Downloads/ProjectZipStreamManager.mjs`, () => ({
      default: ctx.ProjectZipStreamManager,
    }))
    vi.doMock(`${app}/Features/Project/ProjectAuditLogHandler.mjs`, () => ({
      default: ctx.ProjectAuditLogHandler,
    }))
    vi.doMock(`${app}/Features/Project/ProjectEntityHandler.mjs`, () => ({
      default: ctx.ProjectEntityHandler,
    }))
    vi.doMock(`${app}/Features/Project/ProjectGetter.mjs`, () => ({
      default: ctx.ProjectGetter,
    }))
    ctx.Controller = (await import(modulePath)).default

    ctx.req = new MockRequest(vi)
    ctx.req.params = { Project_id: PROJECT_ID }
    ctx.res = zipResponse()
    ctx.next = sinon.stub()
  })

  async function download(ctx, query = {}) {
    ctx.req.query = query
    await ctx.Controller.download(ctx.req, ctx.res, ctx.next)
    expect(ctx.next).not.to.have.been.called
  }

  it('zips the sources with the compiled .bbl named after the main file', async function (ctx) {
    await download(ctx, { buildId: BUILD_ID, clsiserverid: 'clsi-1' })

    expect(await readZip(ctx.res.output())).toEqual({
      'main.tex': '\\documentclass{article}',
      'paper/supp.tex': '\\documentclass{article}\nsupp',
      'refs.bib': 'blob bib',
      // the compiled one, not the uploaded one
      'main.bbl': 'compiled bibliography',
    })
    expect(
      ctx.ClsiManager.promises.getOutputFileStream
    ).to.have.been.calledWith(
      PROJECT_ID,
      'compile-user',
      'clsi-1',
      BUILD_ID,
      'output.bbl'
    )
    expect(ctx.CompileController._getUserIdForCompile).to.have.been.calledWith(
      ctx.req
    )
    expect(ctx.res.headers['content-disposition']).toBe(
      'attachment; filename="My_Paper-arxiv.zip"'
    )
    expect(
      ctx.ProjectAuditLogHandler.addEntryInBackground
    ).to.have.been.calledWith(
      PROJECT_ID,
      'project-downloaded',
      'user-1',
      ctx.req.ip
    )
  })

  it('reads the documents only after flushing open edits', async function (ctx) {
    await download(ctx)
    expect(
      ctx.DocumentUpdaterHandler.promises.flushProjectToMongo.calledBefore(
        ctx.ProjectEntityHandler.promises.getAllDocs
      )
    ).toBe(true)
  })

  it('names the .bbl after the main document of the compile', async function (ctx) {
    await download(ctx, { buildId: BUILD_ID, rootDocId: SUPP_ID })

    const zip = await readZip(ctx.res.output())
    expect(zip['paper/supp.bbl']).toBe('compiled bibliography')
    // nothing replaces the uploaded main.bbl then
    expect(zip['main.bbl']).toBe('blob uploaded-bbl')
  })

  it('zips the sources alone when asked without a compile', async function (ctx) {
    await download(ctx)

    expect(await readZip(ctx.res.output())).toEqual({
      'main.bbl': 'blob uploaded-bbl',
      'main.tex': '\\documentclass{article}',
      'paper/supp.tex': '\\documentclass{article}\nsupp',
      'refs.bib': 'blob bib',
    })
    expect(ctx.ClsiManager.promises.getOutputFileStream).not.to.have.been.called
  })

  it('answers 409 when the compile server no longer has the build', async function (ctx) {
    ctx.ClsiManager.promises.getOutputFileStream.rejects(
      new Errors.OutputFileFetchFailedError('failed', { status: 404 })
    )
    await download(ctx, { buildId: BUILD_ID })

    expect(ctx.res.statusCode).toBe(409)
    expect(ctx.res.body).toBe(ctx.Controller.BUILD_GONE)
    expect(ctx.res.headers['content-type']).toMatch(/^text\/plain/)
    expect(ctx.res.headers['content-disposition']).toBe(undefined)
    expect(ctx.ProjectAuditLogHandler.addEntryInBackground).not.to.have.been
      .called
  })

  it('answers 500 with a message when the first file cannot be read', async function (ctx) {
    for (const name of Object.keys(ctx.docs)) delete ctx.docs[name]
    ctx.ProjectZipStreamManager.getFileStream.callsFake(
      (projectId, file, callback) => callback(new Error('filestore is down'))
    )
    await download(ctx)

    expect(ctx.res.statusCode).toBe(500)
    expect(ctx.res.body).toBe(ctx.Controller.ZIP_FAILED)
    expect(ctx.res.headers['content-type']).toMatch(/^text\/plain/)
    expect(ctx.res.headers['content-disposition']).toBe(undefined)
    expect(ctx.ProjectAuditLogHandler.addEntryInBackground).not.to.have.been
      .called
  })

  it('answers 409 when the main document of the compile is gone', async function (ctx) {
    await download(ctx, {
      buildId: BUILD_ID,
      rootDocId: '507f191e810c19729de860ff',
    })

    expect(ctx.res.statusCode).toBe(409)
    expect(ctx.res.body).toBe(ctx.Controller.NO_MAIN_DOCUMENT)
    expect(ctx.ClsiManager.promises.getOutputFileStream).not.to.have.been.called
  })

  it('refuses a build id that is not one', async function (ctx) {
    ctx.req.query = { buildId: '../../etc/passwd' }
    await ctx.Controller.download(ctx.req, ctx.res, ctx.next)

    expect(ctx.next).to.have.been.calledOnce
    expect(ctx.next.firstCall.args[0]).to.be.an('error')
    expect(ctx.ClsiManager.promises.getOutputFileStream).not.to.have.been.called
    expect(ctx.DocumentUpdaterHandler.promises.flushProjectToMongo).not.to.have
      .been.called
  })
})
