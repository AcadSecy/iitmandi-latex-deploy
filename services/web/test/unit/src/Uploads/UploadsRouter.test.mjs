import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import express from 'express'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import {
  UPLOAD_CHUNK_ENDPOINT,
  UPLOAD_CHUNK_FINALIZE_HEADER,
  UPLOAD_CHUNK_ID_HEADER,
  UPLOAD_CHUNK_INDEX_HEADER,
  UPLOAD_CHUNK_TOTAL_HEADER,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
  UPLOAD_METADATA_ENCODING_HEADER,
} from '../../../../shared/upload-bypass.mjs'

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
        maxUploadSize: 12 * 1024 * 1024,
        enablePandocImports: true,
        allowAnonymousReadAndWriteSharing: false,
      },
    }))
    vi.doMock('@overleaf/logger', () => ({
      default: { debug: vi.fn(), warn: vi.fn(), info: vi.fn(), error: vi.fn() },
    }))
    vi.doMock(`${SRC}/Features/Authentication/AuthenticationController.mjs`, () => ({
      default: {
        requireLogin: () => (req, res, next) => {
          const userId = req.get('X-Test-User') ?? 'user-a'
          if (userId === 'none') {
            return res.status(401).json({ success: false, error: 'unauthorized' })
          }
          req.session = { userId }
          next()
        },
      },
    }))
    vi.doMock(`${SRC}/Features/Authentication/SessionManager.mjs`, () => ({
      default: {
        getLoggedInUserId: session => session?.userId ?? null,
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
        bodyName: req.body.name,
        relativePath: req.body.relativePath,
        originalname: req.file.originalname,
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

  const b64 = text => Buffer.from(text, 'utf8').toString('base64')

  async function postFile(path, content, encoded, { fileName = 'test.bin', relativePath, encodeMetadata = false, headers = {} } = {}) {
    const body = new FormData()
    body.append(
      'qqfile',
      new Blob([encoded ? Buffer.from(content).toString('base64') : content]),
      encodeMetadata ? b64(fileName) : fileName
    )
    body.append('name', encodeMetadata ? b64(fileName) : fileName)
    if (relativePath !== undefined) {
      body.append('relativePath', encodeMetadata ? b64(relativePath) : relativePath)
    }
    return fetch(base + path, {
      method: 'POST',
      body,
      headers: {
        ...(encoded ? { [UPLOAD_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64 } : {}),
        ...(encodeMetadata ? { [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64 } : {}),
        ...headers,
      },
    })
  }

  it('decodes base64 uploads and metadata on every upload route before the controller', async function () {
    const payload = 'content ${1:x}\n--' + '-'.repeat(30)
    const riskyName = 'zip foo; ls ${1:x}.zip'
    const riskyRelativePath = 'a; ls/zip foo; ls ${1:x}.zip'
    const routes = [
      ['/project/new/upload', 'uploadProject', {}],
      ['/project/new/import-document?type=markdown', 'importDocument', { type: 'markdown' }],
      ['/project/new/import-docx', 'importDocument', { type: 'docx' }],
      ['/Project/0123456789abcdef01234567/upload', 'uploadFile', {}],
    ]

    for (const [path, handlerName, expectedQuery] of routes) {
      const res = await postFile(path, payload, true, {
        fileName: riskyName,
        relativePath: riskyRelativePath,
        encodeMetadata: true,
      })
      expect(res.status, path).toBe(200)
      const call = calls.at(-1)
      expect(call.name, path).toBe(handlerName)
      expect(call.query, path).toEqual(expectedQuery)
      expect(call.bodyName, path).toBe(riskyName)
      expect(call.relativePath, path).toBe(riskyRelativePath)
      expect(call.originalname, path).toBe(riskyName)
      expect(call.content, path).toBe(payload)
      expect(call.size, path).toBe(Buffer.byteLength(payload))
    }
    expect(fs.readdirSync(uploads)).toEqual([])
  })

  it('rejects invalid encoded metadata on upload routes and cleans up temp file', async function () {
    const body = new FormData()
    body.append('qqfile', new Blob(['hello']), 'not!b64')
    body.append('name', b64('ok.tex'))
    const res = await fetch(base + '/Project/0123456789abcdef01234567/upload', {
      method: 'POST',
      body,
      headers: {
        [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
      },
    })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      success: false,
      error: 'invalid_upload_metadata',
    })
    expect(calls).toEqual([])
    expect(fs.readdirSync(uploads)).toEqual([])
  })

  it('supports chunked upload + finalize end-to-end across upload routes', async function () {
    const routes = [
      ['/project/new/upload', 'uploadProject'],
      ['/project/new/import-document?type=docx', 'importDocument'],
      ['/project/new/import-docx', 'importDocument'],
      ['/Project/0123456789abcdef01234567/upload', 'uploadFile'],
    ]

    for (const [path, handlerName] of routes) {
      const uploadId = crypto.randomUUID()
      const part0 = 'chunk-zero-${1:x}-'
      const part1 = 'chunk-one-' + '-'.repeat(30)
      const fileName = 'tar xvf archive.zip'
      const relPath = 'dir; ls/tar xvf archive.zip'

      for (const [idx, chunk] of [part0, part1].entries()) {
        const chunkBody = new FormData()
        chunkBody.append(
          'qqfile',
          new Blob([Buffer.from(chunk).toString('base64')]),
          'chunk.bin'
        )
        const chunkRes = await fetch(base + UPLOAD_CHUNK_ENDPOINT, {
          method: 'POST',
          body: chunkBody,
          headers: {
            [UPLOAD_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
            [UPLOAD_CHUNK_ID_HEADER]: uploadId,
            [UPLOAD_CHUNK_INDEX_HEADER]: String(idx),
            [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
          },
        })
        expect(chunkRes.status, `${path} chunk ${idx}`).toBe(200)
      }

      const finBody = new FormData()
      finBody.append('qqfile', new Blob([new Uint8Array([0])]), b64(fileName))
      finBody.append('name', b64(fileName))
      finBody.append('relativePath', b64(relPath))
      const finRes = await fetch(base + path, {
        method: 'POST',
        body: finBody,
        headers: {
          [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
          [UPLOAD_CHUNK_FINALIZE_HEADER]: uploadId,
          [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
        },
      })
      expect(finRes.status, path).toBe(200)
      const call = calls.at(-1)
      expect(call.name).toBe(handlerName)
      expect(call.bodyName).toBe(fileName)
      expect(call.relativePath).toBe(relPath)
      expect(call.originalname).toBe(fileName)
      expect(call.content).toBe(part0 + part1)
      expect(call.size).toBe(Buffer.byteLength(part0 + part1))
    }
    expect(fs.readdirSync(Path.join(uploads, 'chunks'))).toEqual([])
  })

  it('requires authentication on /upload-chunk', async function () {
    const chunkBody = new FormData()
    chunkBody.append('qqfile', new Blob([b64('data')]), 'chunk.bin')
    const res = await fetch(base + UPLOAD_CHUNK_ENDPOINT, {
      method: 'POST',
      body: chunkBody,
      headers: {
        'X-Test-User': 'none',
        [UPLOAD_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
        [UPLOAD_CHUNK_ID_HEADER]: crypto.randomUUID(),
        [UPLOAD_CHUNK_INDEX_HEADER]: '0',
        [UPLOAD_CHUNK_TOTAL_HEADER]: '1',
      },
    })
    expect(res.status).toBe(401)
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
