import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import express from 'express'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import {
  UPLOAD_CHUNK_FINALIZE_HEADER,
  UPLOAD_CHUNK_TOTAL_HEADER,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
  UPLOAD_METADATA_ENCODING_HEADER,
} from '../../../../../shared/upload-bypass.mjs'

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
    vi.doMock(
      `${WEB}/Features/Authentication/AuthenticationController.mjs`,
      () => ({
        default: {
          requireLogin: () => (req, res, next) => {
            const user = req.get('X-Test-User')
            if (user) {
              req.session = { userId: user }
              return next()
            }
            res.status(401).end()
          },
        },
      })
    )
    vi.doMock(`${WEB}/Features/Authentication/SessionManager.mjs`, () => ({
      default: {
        getLoggedInUserId: session => session?.userId ?? null,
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
    const { createRouter } =
      await import('../../../app/src/ConversionPilotRouter.mjs')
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
      getWord: handler('getWord'),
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

  function send(
    path,
    { method = 'GET', body, user = true, headers = {} } = {}
  ) {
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
      {
        name: 'startJob',
        params: {},
        file: { name: 'notes.pdf', content: '%PDF-1.4 small' },
      },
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
      {
        name: 'startJob',
        params: {},
        file: { name: 'risky.pdf', content: raw },
      },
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

  it('decodes base64-encoded metadata filename before passing it to the controller', async function () {
    const fileName = 'zip timing 109 ${1:x}.pdf'
    const encodedName = Buffer.from(fileName, 'utf8').toString('base64')
    const response = await upload('%PDF-1.4 content', encodedName, {
      [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
    })
    expect(response.status).to.equal(200)
    expect(calls).to.deep.equal([
      {
        name: 'startJob',
        params: {},
        file: { name: fileName, content: '%PDF-1.4 content' },
      },
    ])
    expect(fs.readdirSync(uploads)).to.have.lengthOf(1)
  })

  it('rejects invalid base64 metadata with 400 and leaves no temp file', async function () {
    const response = await upload('%PDF-1.4 content', 'not!valid!b64', {
      [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
    })
    expect(response.status).to.equal(400)
    expect(await response.json()).to.deep.equal({
      success: false,
      error: 'invalid_upload_metadata',
    })
    expect(calls).to.deep.equal([])
    expect(fs.readdirSync(uploads)).to.deep.equal([])
  })

  it('assembles chunked uploads and enforces conversion maxBytes on finalize', async function () {
    const uploadId = crypto.randomUUID()
    const chunkDir = Path.join(uploads, 'chunks', uploadId)
    fs.mkdirSync(chunkDir, { recursive: true })
    fs.writeFileSync(
      Path.join(chunkDir, 'meta.json'),
      JSON.stringify({ userId: 'user-a', total: 2 })
    )
    fs.writeFileSync(Path.join(chunkDir, '0'), '%PDF-1.4 ')
    fs.writeFileSync(Path.join(chunkDir, '1'), 'body')

    const encodedName = Buffer.from('zip notes.pdf', 'utf8').toString('base64')
    const response = await upload('x', encodedName, {
      [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
      [UPLOAD_CHUNK_FINALIZE_HEADER]: uploadId,
      [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
    })
    expect(response.status).to.equal(200)
    expect(calls).to.deep.equal([
      {
        name: 'startJob',
        params: {},
        file: { name: 'zip notes.pdf', content: '%PDF-1.4 body' },
      },
    ])
    expect(fs.existsSync(chunkDir)).to.equal(false)

    // Chunks exceeding maxBytes (1024) are rejected with 422 { error: 'too-large' }
    const bigId = crypto.randomUUID()
    const bigDir = Path.join(uploads, 'chunks', bigId)
    fs.mkdirSync(bigDir, { recursive: true })
    fs.writeFileSync(
      Path.join(bigDir, 'meta.json'),
      JSON.stringify({ userId: 'user-a', total: 1 })
    )
    fs.writeFileSync(Path.join(bigDir, '0'), 'x'.repeat(2048))
    const tooLargeRes = await upload('x', encodedName, {
      [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
      [UPLOAD_CHUNK_FINALIZE_HEADER]: bigId,
      [UPLOAD_CHUNK_TOTAL_HEADER]: '1',
    })
    expect(tooLargeRes.status).to.equal(422)
    expect(await tooLargeRes.json()).to.deep.equal({ error: 'too-large' })
    expect(fs.existsSync(bigDir)).to.equal(false)
  })

  it('refuses a file over the limit before the controller sees it, and keeps nothing', async function () {
    const response = await upload('x'.repeat(2048))
    expect(response.status).to.equal(422)
    expect(await response.json()).to.deep.equal({ error: 'too-large' })
    expect(calls).to.deep.equal([])
    expect(fs.readdirSync(uploads)).to.deep.equal([])
  })

  it('routes reading, previews, the original, the Word file and discarding, once each', async function () {
    await send('/conversion-pilot/jobs/job-1')
    await send('/conversion-pilot/jobs/job-1/pages/2')
    await send('/conversion-pilot/jobs/job-1/original')
    await send('/conversion-pilot/jobs/job-1/word')
    await send('/conversion-pilot/jobs/job-1', { method: 'DELETE' })
    expect(calls.map(call => [call.name, call.params])).to.deep.equal([
      ['getJob', { jobId: 'job-1' }],
      ['getPreview', { jobId: 'job-1', page: '2' }],
      ['getOriginal', { jobId: 'job-1' }],
      ['getWord', { jobId: 'job-1' }],
      ['deleteJob', { jobId: 'job-1' }],
    ])
  })

  it('needs a login for every route', async function () {
    for (const [path, method] of [
      ['/conversion-pilot/jobs', 'POST'],
      ['/conversion-pilot/jobs/job-1', 'GET'],
      ['/conversion-pilot/jobs/job-1/pages/1', 'GET'],
      ['/conversion-pilot/jobs/job-1/original', 'GET'],
      ['/conversion-pilot/jobs/job-1/word', 'GET'],
      ['/conversion-pilot/jobs/job-1', 'DELETE'],
    ]) {
      expect((await send(path, { method, user: false })).status, path).to.equal(
        401
      )
    }
    expect(calls).to.deep.equal([])
  })

  it('limits uploads to 30 an hour', function () {
    expect(limiters).to.deep.equal([
      {
        name: 'conversion-pilot-upload',
        options: { points: 30, duration: 3600 },
      },
    ])
  })
})
