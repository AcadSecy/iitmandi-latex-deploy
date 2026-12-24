import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import Path from 'node:path'
import express from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = Path.join(
  import.meta.dirname,
  '../../../app/js/WordImportController'
)
const RESULT = {
  ok: true,
  engine: 'lualatex',
  files: [],
  counts: {},
  items: [],
}

describe('WordImportController', function () {
  beforeEach(async function (ctx) {
    ctx.root = await fs.mkdtemp(Path.join(os.tmpdir(), 'word-import-'))
    ctx.directory = Path.join(ctx.root, 'conversion')
    ctx.projectPath = Path.join(ctx.directory, 'output.zip')
    await fs.mkdir(ctx.directory)
    await fs.writeFile(ctx.projectPath, Buffer.from([0x50, 0x4b, 0, 10, 13]))
    ctx.upload = Path.join(ctx.root, 'upload')
    await fs.writeFile(ctx.upload, 'x')
    ctx.Manager = {
      isEnabled: vi.fn(() => true),
      promises: {
        convert: vi.fn(async () => ({
          result: RESULT,
          directory: ctx.directory,
          projectPath: ctx.projectPath,
        })),
        cleanup: vi.fn(async () => {}),
      },
    }
    vi.doMock('../../../app/js/WordImportManager', () => ({
      default: ctx.Manager,
    }))
    const Controller = (await import(MODULE_PATH)).default
    const app = express()
    app.post(
      '/convert',
      (req, res, next) => {
        req.file = {
          fieldname: 'qqfile',
          originalname: 'upload',
          mimetype: 'application/octet-stream',
          size: 1,
          destination: ctx.root,
          filename: 'upload',
          path: ctx.upload,
        }
        next()
      },
      Controller.convertWordToProject
    )
    app.use((err, req, res, next) => res.status(500).send(err.name))
    ctx.server = http.createServer(app)
    await new Promise(resolve => ctx.server.listen(0, '127.0.0.1', resolve))
    ctx.post = (query = '?name=My%20file.docx') =>
      fetch(`http://127.0.0.1:${ctx.server.address().port}/convert${query}`, {
        method: 'POST',
      })
    ctx.uploadIsGone = async () =>
      await fs.access(ctx.upload).then(
        () => false,
        () => true
      )
  })

  afterEach(async function (ctx) {
    await new Promise(resolve => ctx.server.close(resolve))
    await fs.rm(ctx.root, { recursive: true, force: true })
  })

  it('sends the report and then the project', async function (ctx) {
    const response = await ctx.post()
    expect(response.status).to.equal(200)
    const body = Buffer.from(await response.arrayBuffer())
    const at = parseInt(response.headers.get('X-Report-Length'), 10)
    expect(JSON.parse(body.subarray(0, at).toString())).to.deep.equal(RESULT)
    expect([...body.subarray(at)]).to.deep.equal([0x50, 0x4b, 0, 10, 13])
    expect(ctx.Manager.promises.convert.mock.calls).to.deep.equal([
      [ctx.upload, 'My file.docx'],
    ])
    // the answer is complete before the files are gone
    await vi.waitFor(() =>
      expect(ctx.Manager.promises.cleanup.mock.calls).to.deep.equal([
        [ctx.directory],
      ])
    )
    expect(await ctx.uploadIsGone()).to.equal(true)
  })

  for (const [code, status] of [
    ['protected', 422],
    ['busy', 503],
  ]) {
    it(`answers ${status} with the reason for ${code}`, async function (ctx) {
      const result = { ok: false, code, message: 'Why' }
      ctx.Manager.promises.convert.mockResolvedValue({
        result,
        directory: null,
      })
      const response = await ctx.post()
      expect(response.status).to.equal(status)
      expect(await response.json()).to.deep.equal(result)
      await vi.waitFor(async () =>
        expect(await ctx.uploadIsGone()).to.equal(true)
      )
    })
  }

  it('answers 404 and opens nothing when it is off', async function (ctx) {
    ctx.Manager.isEnabled.mockReturnValue(false)
    const response = await ctx.post()
    expect(response.status).to.equal(404)
    expect(ctx.Manager.promises.convert.mock.calls).to.deep.equal([])
    expect(await ctx.uploadIsGone()).to.equal(true)
  })

  it('refuses before reading the upload when it is off', async function (ctx) {
    const Controller = (await import(MODULE_PATH)).default
    const next = vi.fn()
    const sendStatus = vi.fn()
    ctx.Manager.isEnabled.mockReturnValue(false)
    Controller.requireEnabled({}, { sendStatus }, next)
    expect(sendStatus.mock.calls).to.deep.equal([[404]])
    expect(next.mock.calls).to.deep.equal([])

    ctx.Manager.isEnabled.mockReturnValue(true)
    Controller.requireEnabled({}, { sendStatus }, next)
    expect(next).toHaveBeenCalledOnce()
  })

  it('removes the upload when the conversion throws', async function (ctx) {
    ctx.Manager.promises.convert.mockRejectedValue(new Error('no docker'))
    const response = await ctx.post()
    expect(response.status).to.equal(500)
    expect(await ctx.uploadIsGone()).to.equal(true)
  })

  it('rejects a request without an uploaded file as a validation error', async function (ctx) {
    const Controller = (await import(MODULE_PATH)).default
    const app = express()
    app.post('/missing', Controller.convertWordToProject)
    app.use((err, req, res, next) => res.status(500).send(err.name))
    const server = http.createServer(app)
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    try {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/missing`,
        { method: 'POST' }
      )
      expect(await response.text()).to.equal('InvalidRequestError')
      expect(ctx.Manager.promises.convert.mock.calls).to.deep.equal([])
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  })
})
