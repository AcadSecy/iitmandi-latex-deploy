import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import express from 'express'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'

const WEB = '../../../../../app/src'

describe('ConversionPilotRouter', function () {
  let server, base, uploads, calls, limiters

  beforeEach(async function () {
    uploads = fs.mkdtempSync(Path.join(os.tmpdir(), 'conversion-router-'))
    calls = []
    limiters = []
    vi.resetModules()
    vi.doMock('@overleaf/settings', () => ({
      default: { path: { uploadFolder: uploads }, multerOptions: {} },
    }))
    vi.doMock('@overleaf/logger', () => ({
      default: { debug: vi.fn(), warn: vi.fn(), info: vi.fn(), error: vi.fn() },
    }))
    vi.doMock(`${WEB}/Features/Authentication/AuthenticationController.mjs`, () => ({
      default: {
        requireLogin: () => (req, res, next) => {
          if (req.get('X-Test-User')) return next()
          res.status(401).end()
        },
      },
    }))
    vi.doMock(`${WEB}/Features/Security/RateLimiterMiddleware.mjs`, () => ({
      default: { rateLimit: limiter => (req, res, next) => next() },
    }))
    vi.doMock(`${WEB}/infrastructure/RateLimiter.mjs`, () => ({
      RateLimiter: class {
        constructor(name, options) {
          limiters.push({ name, options })
        }
      },
    }))
    const { createRouter } = await import('../../../app/src/ConversionPilotRouter.mjs')
    const handler = name => (req, res) => {
      calls.push({
        name,
        params: req.params,
        file: req.file && {
          name: req.file.originalname,
          content: fs.readFileSync(req.file.path, 'utf8'),
        },
      })
      res.status(200).json({ handled: name })
    }
    const controller = {
      startJob: handler('startJob'),
      getJob: handler('getJob'),
      getPreview: handler('getPreview'),
      getOriginal: handler('getOriginal'),
      deleteJob: handler('deleteJob'),
    }
    const webRouter = express.Router()
    const router = createRouter(controller, { maxBytes: 1024 })
    router.apply(webRouter)
    router.apply(webRouter) // the app applies module routers more than once
    const app = express()
    app.use(webRouter)
    server = app.listen(0)
    base = `http://127.0.0.1:${server.address().port}`
  })

  afterEach(function () {
    server.close()
    fs.rmSync(uploads, { recursive: true, force: true })
  })

  function send(path, { method = 'GET', body, user = true, headers = {} } = {}) {
    return fetch(base + path, {
      method,
      body,
      headers: { ...(user ? { 'X-Test-User': 'user-a' } : {}), ...headers },
    })
  }

  function upload(content, name = 'notes.pdf', headers = {}) {
    const body = new FormData()
    body.append('qqfile', new Blob([content]), name)
    return send('/conversion-pilot/jobs', { method: 'POST', body, headers })
  }

  it('takes one uploaded file and passes it to the controller', async function () {
    const response = await upload('%PDF-1.4 small')
    expect(response.status).to.equal(200)
    expect(calls).to.deep.equal([
      { name: 'startJob', params: {}, file: { name: 'notes.pdf', content: '%PDF-1.4 small' } },
    ])
  })

  it('decodes a base64-encoded upload before passing it to the controller', async function () {
    const raw = '%PDF-1.4 ${1:x}\n--' + 'a'.repeat(30)
    const encoded = Buffer.from(raw).toString('base64')
    const response = await upload(encoded, 'risky.pdf', {
      'X-Overleaf-Upload-Encoding': 'base64',
    })
    expect(response.status).to.equal(200)
    expect(calls).to.deep.equal([
      { name: 'startJob', params: {}, file: { name: 'risky.pdf', content: raw } },
    ])
    expect(fs.readdirSync(uploads)).to.have.lengthOf(1)
  })

  it('rejects an invalid base64 upload with 400 and leaves no temp file', async function () {
    const response = await upload('not!valid!base64', 'bad.pdf', {
      'X-Overleaf-Upload-Encoding': 'base64',
    })
    expect(response.status).to.equal(400)
    expect(await response.json()).to.deep.equal({
      success: false,
      error: 'invalid_upload_encoding',
    })
    expect(calls).to.deep.equal([])
    expect(fs.readdirSync(uploads)).to.deep.equal([])
  })

  it('refuses a file over the limit before the controller sees it, and keeps nothing', async function () {
    const response = await upload('x'.repeat(2048))
    expect(response.status).to.equal(422)
    expect(await response.json()).to.deep.equal({ error: 'too-large' })
    expect(calls).to.deep.equal([])
    expect(fs.readdirSync(uploads)).to.deep.equal([])
  })

  it('routes reading, previews, the original and discarding, once each', async function () {
    await send('/conversion-pilot/jobs/job-1')
    await send('/conversion-pilot/jobs/job-1/pages/2')
    await send('/conversion-pilot/jobs/job-1/original')
    await send('/conversion-pilot/jobs/job-1', { method: 'DELETE' })
    expect(calls.map(call => [call.name, call.params])).to.deep.equal([
      ['getJob', { jobId: 'job-1' }],
      ['getPreview', { jobId: 'job-1', page: '2' }],
      ['getOriginal', { jobId: 'job-1' }],
      ['deleteJob', { jobId: 'job-1' }],
    ])
  })

  it('needs a login for every route', async function () {
    for (const [path, method] of [
      ['/conversion-pilot/jobs', 'POST'],
      ['/conversion-pilot/jobs/job-1', 'GET'],
      ['/conversion-pilot/jobs/job-1/pages/1', 'GET'],
      ['/conversion-pilot/jobs/job-1/original', 'GET'],
      ['/conversion-pilot/jobs/job-1', 'DELETE'],
    ]) {
      expect((await send(path, { method, user: false })).status, path).to.equal(401)
    }
    expect(calls).to.deep.equal([])
  })

  it('limits uploads to 30 an hour', function () {
    expect(limiters).to.deep.equal([
      { name: 'conversion-pilot-upload', options: { points: 30, duration: 3600 } },
    ])
  })
})
