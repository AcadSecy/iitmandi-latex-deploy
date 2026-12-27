import { once } from 'node:events'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import Path from 'node:path'
import express from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WordImportStore } from '../../../app/src/WordImportStore.mjs'

const USER = '0123456789abcdef01234567'
const OTHER = '0123456789abcdef89abcdef'
const REPORT = {
  ok: true,
  engine: 'lualatex',
  files: ['main.tex'],
  counts: { tables: 1 },
  items: [{ kind: 'check', text: 'Look at this.', details: [] }],
}

describe('WordImportController', function () {
  beforeEach(async function (ctx) {
    ctx.root = await fs.mkdtemp(Path.join(os.tmpdir(), 'word-import-'))
    ctx.upload = Path.join(ctx.root, 'upload')
    await fs.writeFile(ctx.upload, 'x')
    ctx.userId = USER
    ctx.convertWordFile = vi.fn(async (path, name, archive) => {
      await fs.writeFile(archive, 'project')
      return REPORT
    })
    ctx.WordImportRefusedError = class extends Error {
      constructor(code, message) {
        super(message)
        this.code = code
      }
    }
    ctx.createProject = vi.fn(async (userId, name, archive, attributes) => {
      ctx.archived = await fs.readFile(archive, 'utf8')
      ctx.attributes = attributes
      return { project: { _id: 'project-id' } }
    })
    ctx.normalizeCompiler = vi.fn(compiler => compiler)
    ctx.refuseIfExceeds = vi.fn(async (req, _res, userId, bytes) => {
      req.quotaChargedBytes = bytes
      req.releaseQuota = () => ctx.releaseUsage(userId, bytes)
      return false
    })
    ctx.releaseUsage = vi.fn().mockResolvedValue(undefined)
    const features = '../../../../../app/src/Features'
    vi.doMock('../../../app/src/WordImportClient.mjs', () => ({
      convertWordFile: ctx.convertWordFile,
      WordImportRefusedError: ctx.WordImportRefusedError,
    }))
    vi.doMock(
      '../../../../storage-quota/app/src/StorageQuotaController.mjs',
      () => ({
        default: {
          refuseIfExceeds: ctx.refuseIfExceeds,
        },
      })
    )
    vi.doMock(`${features}/Authentication/SessionManager.mjs`, () => ({
      default: { getLoggedInUserId: () => ctx.userId },
    }))
    vi.doMock(`${features}/Analytics/AnalyticsManager.mjs`, () => ({
      default: { recordEventForSession: vi.fn() },
    }))
    vi.doMock(`${features}/Project/ProjectOptionsHandler.mjs`, () => ({
      default: { promises: { normalizeCompiler: ctx.normalizeCompiler } },
    }))
    vi.doMock(`${features}/Uploads/ProjectUploadManager.mjs`, () => ({
      default: {
        promises: { createProjectFromZipArchiveWithName: ctx.createProject },
      },
    }))
    const { createController, cleanFileName } =
      await import('../../../app/src/WordImportController.mjs')
    ctx.cleanFileName = cleanFileName
    ctx.store = new WordImportStore(Path.join(ctx.root, 'imports'))
    const controller = createController(ctx.store)
    ctx.controller = controller
    const app = express()
    app.use(express.json())
    app.use((req, res, next) => {
      req.i18n = { translate: key => key }
      next()
    })
    app.post(
      '/word-import',
      (req, res, next) => {
        req.file = { path: ctx.upload, originalname: 'upload' }
        next()
      },
      controller.convert
    )
    app.post('/word-import/:importId/project', controller.createProject)
    app.post('/word-import/:importId/discard', controller.discard)
    app.use((err, req, res, next) => res.status(500).json({ thrown: err.name }))
    ctx.server = http.createServer(app)
    ctx.post = async (path, body = {}) => {
      if (!ctx.server.listening) {
        ctx.server.listen(0, '127.0.0.1')
        await once(ctx.server, 'listening')
      }
      const response = await fetch(
        `http://127.0.0.1:${ctx.server.address().port}${path}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      )
      const text = await response.text()
      return {
        status: response.status,
        body: text.startsWith('{') ? JSON.parse(text) : text,
      }
    }
    ctx.convert = () => ctx.post('/word-import', { name: 'My thesis.docx' })
    // The answer is sent just before the upload is removed
    ctx.uploadIsRemoved = () =>
      vi.waitFor(() =>
        expect(fs.access(ctx.upload)).to.be.rejectedWith('ENOENT')
      )
    ctx.waiting = async () =>
      (
        await fs
          .readdir(Path.join(ctx.root, 'imports'), { recursive: true })
          .catch(() => [])
      ).filter(name => name.includes('.'))
  })

  afterEach(async function (ctx) {
    if (ctx.server.listening) {
      await new Promise(resolve => ctx.server.close(resolve))
    }
    await fs.rm(ctx.root, { recursive: true, force: true })
  })

  it('removes the upload when reserving a place for it fails', async function (ctx) {
    const error = Object.assign(new Error('disk full'), { code: 'ENOSPC' })
    vi.spyOn(ctx.store, 'reserve').mockRejectedValueOnce(error)

    const req = {
      session: {},
      file: { path: ctx.upload, originalname: 'upload' },
    }
    const caught = await new Promise(resolve =>
      ctx.controller.convert(req, null, resolve)
    )
    expect(caught).to.equal(error)
    expect(ctx.convertWordFile).not.toHaveBeenCalled()
    await expect(fs.access(ctx.upload)).to.be.rejectedWith('ENOENT')
  })

  it('shows the report and makes no project', async function (ctx) {
    const { status, body } = await ctx.convert()
    expect(status).to.equal(200)
    const { id, ...shown } = body.import
    expect(shown).to.deep.equal({
      fileName: 'My thesis.docx',
      engine: 'lualatex',
      counts: REPORT.counts,
      items: REPORT.items,
    })
    expect(ctx.createProject.mock.calls).to.deep.equal([])
    expect((await ctx.waiting()).length).to.equal(2)
    await ctx.uploadIsRemoved()
  })

  it('passes no archive credit to project creation if quota was not charged', async function (ctx) {
    const { id, archive } = await ctx.store.reserve(USER)
    await fs.writeFile(archive, 'project')
    await ctx.store.save(USER, id, {
      engine: 'lualatex',
      fileName: 'paper.docx',
    })
    const error = new Error('could not create project')
    ctx.refuseIfExceeds.mockResolvedValueOnce(false)
    ctx.createProject.mockRejectedValue(error)
    const next = vi.fn()

    await ctx.controller.createProject(
      { params: { importId: id }, body: { name: 'Paper' } },
      {},
      next
    )

    expect(ctx.createProject.mock.calls[0][4]).to.deep.equal({
      alreadyChargedBytes: 0,
      commitQuota: undefined,
    })
    expect(ctx.releaseUsage).not.toHaveBeenCalled()
    expect(next).toHaveBeenCalledExactlyOnceWith(error)
  })

  it('makes the project once the user agrees', async function (ctx) {
    const { body } = await ctx.convert()
    const url = `/word-import/${body.import.id}/project`
    const made = await ctx.post(url, { name: ' Thesis ' })
    expect(made).to.deep.equal({
      status: 200,
      body: { project_id: 'project-id' },
    })
    expect(ctx.createProject.mock.calls[0].slice(0, 2)).to.deep.equal([
      USER,
      'Thesis',
    ])
    expect(ctx.archived).to.equal('project')
    expect(ctx.attributes).to.deep.equal({ compiler: 'lualatex' })
    expect(ctx.normalizeCompiler.mock.calls).to.deep.equal([['lualatex']])
    expect(ctx.refuseIfExceeds).toHaveBeenCalledOnce()
    expect(ctx.refuseIfExceeds.mock.calls[0].slice(2, 4)).to.deep.equal([
      USER,
      Buffer.byteLength('project'),
    ])
    expect(await ctx.waiting()).to.deep.equal([])
    // a second click finds nothing
    expect((await ctx.post(url, { name: 'Thesis' })).status).to.equal(404)
    expect(ctx.createProject.mock.calls.length).to.equal(1)
  })

  it('makes no project when the user says no', async function (ctx) {
    const { body } = await ctx.convert()
    const url = `/word-import/${body.import.id}`
    expect((await ctx.post(`${url}/discard`)).status).to.equal(204)
    expect(await ctx.waiting()).to.deep.equal([])
    expect((await ctx.post(`${url}/project`, { name: 'x' })).status).to.equal(
      404
    )
    expect(ctx.createProject.mock.calls).to.deep.equal([])
  })

  it("does not touch another user's import", async function (ctx) {
    const { body } = await ctx.convert()
    const url = `/word-import/${body.import.id}`
    ctx.userId = OTHER
    expect((await ctx.post(`${url}/project`, { name: 'x' })).status).to.equal(
      404
    )
    await ctx.post(`${url}/discard`)
    ctx.userId = USER
    expect((await ctx.post(`${url}/project`, { name: 'x' })).status).to.equal(
      200
    )
  })

  it('keeps the import when the project could not be made', async function (ctx) {
    const { body } = await ctx.convert()
    const url = `/word-import/${body.import.id}/project`
    ctx.createProject.mockRejectedValueOnce(new Error('no database'))
    expect((await ctx.post(url, { name: 'x' })).status).to.equal(500)
    expect(ctx.releaseUsage).toHaveBeenCalledWith(
      USER,
      Buffer.byteLength('project')
    )
    expect((await ctx.post(url, { name: 'x' })).status).to.equal(200)
  })

  it('releases the import and refunds usage when the extracted project exceeds quota', async function (ctx) {
    const { StorageQuotaExceededError } =
      await import('../../../../../app/src/Features/Errors/Errors.js')
    const { body } = await ctx.convert()
    const url = `/word-import/${body.import.id}/project`
    ctx.createProject.mockRejectedValueOnce(new StorageQuotaExceededError())
    const result = await ctx.post(url, { name: 'x' })
    expect(result).to.deep.equal({
      status: 422,
      body: { success: false, error: 'storage_quota_exceeded' },
    })
    expect(ctx.createProject.mock.calls[0][4]).to.deep.equal({
      alreadyChargedBytes: Buffer.byteLength('project'),
      commitQuota: undefined,
    })
    expect(ctx.releaseUsage).toHaveBeenCalledWith(
      USER,
      Buffer.byteLength('project')
    )
    expect((await ctx.post(url, { name: 'x' })).status).to.equal(200)
  })

  it('releases the import when the compiler is invalid', async function (ctx) {
    const { body } = await ctx.convert()
    const url = `/word-import/${body.import.id}/project`
    ctx.normalizeCompiler.mockImplementationOnce(() => {
      throw new Error('invalid compiler')
    })
    expect((await ctx.post(url, { name: 'x' })).status).to.equal(500)
    expect(ctx.createProject.mock.calls).to.deep.equal([])
    expect((await ctx.post(url, { name: 'x' })).status).to.equal(200)
  })

  it('releases the import when quota refuses the archive', async function (ctx) {
    const { body } = await ctx.convert()
    const url = `/word-import/${body.import.id}/project`
    ctx.refuseIfExceeds.mockImplementationOnce(
      async (_req, res, _userId, _bytes, beforeRefusal) => {
        await beforeRefusal()
        res.status(422).json({ success: false, error: 'quota' })
        return true
      }
    )
    expect(await ctx.post(url, { name: 'x' })).to.deep.equal({
      status: 422,
      body: { success: false, error: 'quota' },
    })
    expect(ctx.createProject.mock.calls).to.deep.equal([])
    expect((await ctx.post(url, { name: 'x' })).status).to.equal(200)
  })

  it('makes the import available again before sending a quota refusal', async function (ctx) {
    const { id, archive } = await ctx.store.reserve(USER)
    await fs.writeFile(archive, 'project')
    await ctx.store.save(USER, id, {
      engine: 'lualatex',
      fileName: 'paper.docx',
    })
    const releasing = Promise.withResolvers()
    const released = Promise.withResolvers()
    const release = ctx.store.release.bind(ctx.store)
    vi.spyOn(ctx.store, 'release').mockImplementationOnce(
      async (userId, id) => {
        releasing.resolve()
        await released.promise
        await release(userId, id)
      }
    )
    ctx.refuseIfExceeds.mockImplementationOnce(
      async (_req, res, _userId, _bytes, beforeRefusal) => {
        await beforeRefusal?.()
        res
          .status(422)
          .json({ success: false, error: 'storage_quota_exceeded' })
        return true
      }
    )
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() }
    const next = vi.fn()
    const result = ctx.controller.createProject(
      { params: { importId: id }, body: { name: 'Paper' } },
      res,
      next
    )
    await releasing.promise
    try {
      expect(res.status).not.toHaveBeenCalled()
    } finally {
      released.resolve()
      await result
    }
    expect(res.status).toHaveBeenCalledExactlyOnceWith(422)
    const retry = await ctx.store.claim(USER, id)
    expect(retry).not.toBeNull()
    expect(await fs.readFile(retry.archive, 'utf8')).to.equal('project')
    expect(next).not.toHaveBeenCalled()
  })

  it('still returns the project if removing the waiting import fails', async function (ctx) {
    const { body } = await ctx.convert()
    const url = `/word-import/${body.import.id}/project`
    vi.spyOn(ctx.store, 'remove').mockRejectedValueOnce(new Error('busy'))
    expect(await ctx.post(url, { name: 'x' })).to.deep.equal({
      status: 200,
      body: { project_id: 'project-id' },
    })
  })

  it('does not delete a claimed archive when discard arrives during creation', async function (ctx) {
    const { body } = await ctx.convert()
    const id = body.import.id
    const taken = await ctx.store.claim(USER, id)
    expect(taken).to.not.equal(null)
    const { status } = await ctx.post(`/word-import/${id}/discard`)
    expect(status).to.equal(204)
    expect(await fs.readFile(taken.archive, 'utf8')).to.equal('project')
  })

  for (const [code, status] of [
    ['protected', 422],
    ['busy', 503],
  ]) {
    it(`gives the reason of ${code} and keeps nothing`, async function (ctx) {
      ctx.convertWordFile.mockRejectedValue(
        new ctx.WordImportRefusedError(code, 'Why.')
      )
      expect(await ctx.convert()).to.deep.equal({
        status,
        body: { error: code, message: 'Why.' },
      })
      expect(await ctx.waiting()).to.deep.equal([])
      expect(ctx.createProject.mock.calls).to.deep.equal([])
      await ctx.uploadIsRemoved()
    })
  }

  it('keeps nothing when the conversion breaks', async function (ctx) {
    ctx.convertWordFile.mockImplementation(async (path, name, archive) => {
      await fs.writeFile(archive, 'half')
      throw new Error('connection lost')
    })
    expect((await ctx.convert()).status).to.equal(500)
    expect(await ctx.waiting()).to.deep.equal([])
  })

  it('refuses ids that are paths', async function (ctx) {
    const { status } = await ctx.post('/word-import/..%2F..%2Fx/project', {
      name: 'x',
    })
    expect(status).to.not.equal(200)
    expect(ctx.createProject.mock.calls).to.deep.equal([])
  })

  it('cleans file names', function (ctx) {
    expect(ctx.cleanFileName('C:\\My files\\शोध पत्र.docx')).to.equal(
      'शोध पत्र.docx'
    )
    expect(ctx.cleanFileName('../../etc/a\u202e\n.docx')).to.equal('a.docx')
    expect(ctx.cleanFileName('')).to.equal('document.docx')
  })
})
