import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import express from 'express'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'

const SRC = '../../../../app/src'

describe('UploadsRouter', function () {
  let server
  let base
  let uploads
  let calls
  let failController

  beforeEach(async function () {
    uploads = fs.mkdtempSync(Path.join(os.tmpdir(), 'uploads-router-'))
    calls = []
    failController = false
    vi.resetModules()

    vi.doMock('@overleaf/settings', () => ({
      default: {
        path: { uploadFolder: uploads },
        multerOptions: {},
        maxUploadSize: 1024 * 1024,
        enablePandocConversions: true,
        allowAnonymousReadAndWriteSharing: false,
      },
    }))
    vi.doMock('@overleaf/logger', () => ({
      default: { debug: vi.fn(), warn: vi.fn(), info: vi.fn(), error: vi.fn() },
    }))
    vi.doMock(`${SRC}/Features/Authentication/AuthenticationController.mjs`, () => ({
      default: {
        requireLogin: () => (req, res, next) => next(),
      },
    }))
    vi.doMock(`${SRC}/Features/Authorization/AuthorizationMiddleware.mjs`, () => ({
      default: {
        ensureUserCanWriteProjectContent: (req, res, next) => next(),
      },
    }))
    vi.doMock(`${SRC}/Features/Security/RateLimiterMiddleware.mjs`, () => ({
      default: { rateLimit: () => (req, res, next) => next() },
    }))
    vi.doMock(`${SRC}/infrastructure/RateLimiter.mjs`, () => ({
      RateLimiter: class {},
    }))
    vi.doMock(`${SRC}/infrastructure/AsyncLocalStorage.mjs`, () => ({
      default: { middleware: (req, res, next) => next() },
    }))

    const { multer, multerUploadHandler, multerErrorHandler, decodeEncodedUpload } =
      await import(`${SRC}/infrastructure/Multer.mjs`)
    const upload = multerUploadHandler({ dest: uploads }).single('qqfile')

    const record = name => (req, res, next) => {
      if (failController) {
        return next(new Error('controller failure'))
      }
      calls.push({
        name,
        query: { ...req.query },
        params: { ...req.params },
        content: fs.readFileSync(req.file.path, 'utf8'),
        size: req.file.size,
      })
      fs.unlinkSync(req.file.path)
      res.status(200).json({ success: true })
    }

    vi.doMock(`${SRC}/Features/Uploads/ProjectUploadController.mjs`, () => ({
      default: {
        multerMiddleware: (req, res, next) => upload(req, res, next),
        uploadProject: record('uploadProject'),
        importDocument: record('importDocument'),
        uploadFile: record('uploadFile'),
      },
    }))
    // Re-import real Multer exports cleanly for UploadsRouter
    vi.doMock(`${SRC}/infrastructure/Multer.mjs`, () => ({
      multer,
      multerUploadHandler,
      multerErrorHandler,
      decodeEncodedUpload,
    }))

    const UploadsRouter = (await import(`${SRC}/Features/Uploads/UploadsRouter.mjs`)).default
    const webRouter = express.Router()
    UploadsRouter.apply(webRouter)
    const app = express()
    app.use(webRouter)
    // Error sink so Express doesn't print stack traces during expected error test
    app.use((err, req, res, next) => {
      res.status(500).json({ error: err.message })
    })
    server = app.listen(0)
    base = `http://127.0.0.1:${server.address().port}`
  })

  afterEach(function () {
    server.close()
    vi.restoreAllMocks()
    vi.resetModules()
    fs.rmSync(uploads, { recursive: true, force: true })
  })

  async function postFile(path, content, encoded) {
    const body = new FormData()
    body.append('qqfile', new Blob([encoded ? Buffer.from(content).toString('base64') : content]), 'test.bin')
    body.append('name', 'test.bin')
    return fetch(base + path, {
      method: 'POST',
      body,
      headers: encoded ? { 'X-Overleaf-Upload-Encoding': 'base64' } : {},
    })
  }

  it('decodes base64 uploads on every upload route before the controller', async function () {
    const payload = 'content ${1:x}\n--' + '-'.repeat(30)
    const routes = [
      ['/project/new/upload', 'uploadProject', {}],
      ['/project/new/import-document?type=markdown', 'importDocument', { type: 'markdown' }],
      ['/project/new/import-docx', 'importDocument', { type: 'docx' }],
      ['/Project/0123456789abcdef01234567/upload', 'uploadFile', {}],
    ]

    for (const [path, handlerName, expectedQuery] of routes) {
      const res = await postFile(path, payload, true)
      expect(res.status, path).toBe(200)
      const call = calls.at(-1)
      expect(call.name, path).toBe(handlerName)
      expect(call.query, path).toEqual(expectedQuery)
      expect(call.content, path).toBe(payload)
      expect(call.size, path).toBe(Buffer.byteLength(payload))
    }
    expect(fs.readdirSync(uploads)).toEqual([])
  })

  it('leaves plain uploads untouched on upload routes', async function () {
    const res = await postFile('/Project/0123456789abcdef01234567/upload', 'plain body', false)
    expect(res.status).toBe(200)
    expect(calls).toHaveLength(1)
    expect(calls[0].content).toBe('plain body')
    expect(fs.readdirSync(uploads)).toEqual([])
  })

  it('cleans up the decoded file via multerErrorHandler if the controller errors', async function () {
    failController = true
    const res = await postFile('/project/new/upload', 'payload ${1:x}', true)
    expect(res.status).toBe(500)
    // Allow async fs.unlink in multerErrorHandler to complete
    await new Promise(resolve => setTimeout(resolve, 25))
    expect(fs.readdirSync(uploads)).toEqual([])
  })
})
