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
  UPLOAD_CHUNK_RAW_BYTES,
  UPLOAD_CHUNK_TOTAL_HEADER,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
  UPLOAD_METADATA_ENCODING_HEADER,
} from '../../../../shared/upload-bypass.mjs'

const SRC = '../../../../app/src'
const UPLOAD_BYPASS_PATH = `${SRC}/infrastructure/UploadBypass.mjs`
const MULTER_PATH = `${SRC}/infrastructure/Multer.mjs`

function b64(text) {
  return Buffer.from(text, 'utf8').toString('base64')
}

describe('UploadBypass', function () {
  let uploadDir
  let UploadBypass
  let Multer
  let mockSettings
  let currentUserId

  beforeEach(async function () {
    uploadDir = fs.mkdtempSync(Path.join(os.tmpdir(), 'upload-bypass-'))
    currentUserId = 'user-1'
    vi.resetModules()

    mockSettings = {
      path: { uploadFolder: uploadDir },
      multerOptions: {},
      maxUploadSize: 50 * 1024 * 1024,
    }

    vi.doMock('@overleaf/settings', () => ({
      default: mockSettings,
    }))
    vi.doMock('@overleaf/logger', () => ({
      default: { debug: vi.fn(), warn: vi.fn(), info: vi.fn(), error: vi.fn() },
    }))
    vi.doMock(`${SRC}/Features/Authentication/SessionManager.mjs`, () => ({
      default: {
        getLoggedInUserId: session => session?.userId ?? null,
      },
    }))

    Multer = await import(MULTER_PATH)
    UploadBypass = await import(UPLOAD_BYPASS_PATH)
    UploadBypass.resetChunkCleanupThrottleForTests(0)
  })

  afterEach(function () {
    vi.restoreAllMocks()
    vi.resetModules()
    fs.rmSync(uploadDir, { recursive: true, force: true })
  })

  function makeTempFile(content = 'temp', originalname = 'temp.txt') {
    const filename = crypto.randomUUID()
    const filePath = Path.join(uploadDir, filename)
    fs.writeFileSync(filePath, content)
    return {
      fieldname: 'qqfile',
      originalname,
      encoding: '7bit',
      mimetype: 'application/octet-stream',
      destination: uploadDir,
      filename,
      path: filePath,
      size: Buffer.byteLength(content),
    }
  }

  function makeReq({
    headers = {},
    body = Object.create(null),
    file,
    userId = currentUserId,
  } = {}) {
    const normalized = {}
    for (const [k, v] of Object.entries(headers)) {
      normalized[k.toLowerCase()] = v
    }
    return {
      headers: normalized,
      get: name => normalized[name.toLowerCase()],
      body,
      file,
      session: userId ? { userId } : {},
    }
  }

  function makeRes() {
    const res = {
      statusCode: 200,
      body: undefined,
      status: vi.fn(code => {
        res.statusCode = code
        return res
      }),
      json: vi.fn(payload => {
        res.body = payload
        return res
      }),
    }
    return res
  }

  describe('decodeStrictBase64Utf8', function () {
    it('decodes ASCII, empty strings, and multi-byte UTF-8', function () {
      expect(UploadBypass.decodeStrictBase64Utf8('')).toBe('')
      expect(UploadBypass.decodeStrictBase64Utf8(b64('zip foo.zip'))).toBe(
        'zip foo.zip'
      )
      expect(
        UploadBypass.decodeStrictBase64Utf8(b64('नमस्ते/a; ls/${1:x}.tex'))
      ).toBe('नमस्ते/a; ls/${1:x}.tex')
    })

    it('decodes unpadded base64url, as browsers send it', function () {
      expect(UploadBypass.decodeStrictBase64Utf8('dGVzdC56aXA')).toBe(
        'test.zip'
      )
      expect(UploadBypass.decodeStrictBase64Utf8('dGhlc2lzLnppcA')).toBe(
        'thesis.zip'
      )
      // '>>>?' is '+/' territory in standard base64: Pj4-Pw here
      expect(UploadBypass.decodeStrictBase64Utf8('Pj4-Pw')).toBe('>>>?')
      expect(UploadBypass.decodeStrictBase64Utf8('_w')).toBeNull() // 0xff
      for (const text of [
        'a',
        'ab',
        'abc',
        'project final (2).zip',
        'नमस्ते/a; ls/${1:x}.tex',
      ]) {
        const encoded = Buffer.from(text, 'utf8').toString('base64url')
        expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
        expect(UploadBypass.decodeStrictBase64Utf8(encoded)).toBe(text)
      }
    })

    it.each([
      'not!base64',
      'A',
      'AA=',
      'A===',
      'AB==',
      'YWJ', // non-canonical trailing bits ('ab' is YWI)
      'YW-/',
      'Pj4+Pw',
      '====',
      'YWI= ',
      'null',
      Buffer.from([0xff, 0xfe]).toString('base64'),
      Buffer.from([0xff, 0xfe]).toString('base64url'),
      null,
      123,
    ])('rejects invalid input %j', function (bad) {
      expect(UploadBypass.decodeStrictBase64Utf8(bad)).toBeNull()
    })
  })

  describe('decodeEncodedUploadMetadata', function () {
    it('decodes name, relativePath, and file.originalname when header is base64', async function () {
      const file = makeTempFile('hello', b64('zip timing 109.tex'))
      const body = Object.assign(Object.create(null), {
        name: b64('zip timing 109.tex'),
        relativePath: b64('a; ls/zip timing 109.tex'),
        type: 'text/plain',
      })
      const req = makeReq({
        headers: { [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64 },
        body,
        file,
      })
      const res = makeRes()
      const next = vi.fn()

      await UploadBypass.decodeEncodedUploadMetadata(req, res, next)

      expect(next).toHaveBeenCalledOnce()
      expect(req.file.originalname).toBe('zip timing 109.tex')
      expect(req.body.name).toBe('zip timing 109.tex')
      expect(req.body.relativePath).toBe('a; ls/zip timing 109.tex')
      expect(req.body.type).toBe('text/plain')
    })

    it('decodes unpadded base64url metadata, as browsers send it', async function () {
      const b64url = text => Buffer.from(text, 'utf8').toString('base64url')
      const file = makeTempFile('PK', b64url('test.zip'))
      const body = Object.assign(Object.create(null), {
        name: b64url('test.zip'),
        relativePath: b64url('a; ls/zip timing 109.tex'),
      })
      const req = makeReq({
        headers: { [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64 },
        body,
        file,
      })
      const next = vi.fn()

      await UploadBypass.decodeEncodedUploadMetadata(req, makeRes(), next)

      expect(next).toHaveBeenCalledOnce()
      expect(req.file.originalname).toBe('test.zip')
      expect(req.body.name).toBe('test.zip')
      expect(req.body.relativePath).toBe('a; ls/zip timing 109.tex')
    })

    it('passes through requests without the metadata encoding header', async function () {
      const file = makeTempFile('hello', 'plain.tex')
      const body = Object.assign(Object.create(null), {
        name: 'plain.tex',
        relativePath: 'chapters/plain.tex',
      })
      const req = makeReq({ body, file })
      const next = vi.fn()

      await UploadBypass.decodeEncodedUploadMetadata(req, makeRes(), next)

      expect(next).toHaveBeenCalledOnce()
      expect(req.file.originalname).toBe('plain.tex')
      expect(req.body.name).toBe('plain.tex')
      expect(req.body.relativePath).toBe('chapters/plain.tex')
    })

    it.each([
      ['bad originalname', { originalname: 'not!b64' }],
      ['bad UTF-8 originalname', { originalname: 'null' }],
      ['bad body.name', { name: 'not!b64' }],
      ['array body.name', { name: [b64('a'), b64('b')] }],
      ['bad body.relativePath', { relativePath: 'AB==' }],
    ])(
      'rejects %s with 400 and unlinks temp file',
      async function (_label, bad) {
        const file = makeTempFile('hello', bad.originalname ?? b64('ok.tex'))
        const body = Object.assign(Object.create(null), {
          name: bad.name ?? b64('ok.tex'),
          ...(bad.relativePath !== undefined
            ? { relativePath: bad.relativePath }
            : {}),
        })
        const req = makeReq({
          headers: {
            [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
          },
          body,
          file,
        })
        const res = makeRes()
        const next = vi.fn()

        await UploadBypass.decodeEncodedUploadMetadata(req, res, next)

        expect(next).not.toHaveBeenCalled()
        expect(res.statusCode).toBe(400)
        expect(res.body).toEqual({
          success: false,
          error: 'invalid_upload_metadata',
        })
        expect(fs.existsSync(file.path)).toBe(false)
      }
    )
  })

  describe('receiveUploadChunk & cleanupStaleUploadChunks', function () {
    it('stores chunks under chunks/<uploadId>/<index> and overwrites on retry', async function () {
      const uploadId = crypto.randomUUID().toUpperCase()
      const file0 = makeTempFile('chunk-0-v1')
      const res0 = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: uploadId,
            [UPLOAD_CHUNK_INDEX_HEADER]: '0',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
          },
          file: file0,
        }),
        res0,
        vi.fn()
      )
      expect(res0.statusCode).toBe(200)
      expect(res0.body).toEqual({
        success: true,
        uploadId: uploadId.toLowerCase(),
        index: 0,
        total: 2,
      })

      const file0Retry = makeTempFile('chunk-0-v2')
      const res0Retry = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: uploadId.toLowerCase(),
            [UPLOAD_CHUNK_INDEX_HEADER]: '0',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
          },
          file: file0Retry,
        }),
        res0Retry,
        vi.fn()
      )
      expect(res0Retry.statusCode).toBe(200)
      const chunkPath = Path.join(
        uploadDir,
        'chunks',
        uploadId.toLowerCase(),
        '0'
      )
      expect(fs.readFileSync(chunkPath, 'utf8')).toBe('chunk-0-v2')
      expect(fs.existsSync(file0.path)).toBe(false)
      expect(fs.existsSync(file0Retry.path)).toBe(false)
    })

    it('handles concurrent chunk uploads for the same uploadId', async function () {
      const uploadId = crypto.randomUUID()
      const files = [0, 1, 2, 3].map(i => makeTempFile(`part-${i}`))
      const responses = await Promise.all(
        files.map((file, i) => {
          const res = makeRes()
          return UploadBypass.receiveUploadChunk(
            makeReq({
              headers: {
                [UPLOAD_CHUNK_ID_HEADER]: uploadId,
                [UPLOAD_CHUNK_INDEX_HEADER]: String(i),
                [UPLOAD_CHUNK_TOTAL_HEADER]: '4',
              },
              file,
            }),
            res,
            vi.fn()
          ).then(() => res)
        })
      )
      for (const res of responses) {
        expect(res.statusCode).toBe(200)
      }
      for (let i = 0; i < 4; i++) {
        expect(
          fs.readFileSync(
            Path.join(uploadDir, 'chunks', uploadId, String(i)),
            'utf8'
          )
        ).toBe(`part-${i}`)
      }
    })

    it('enforces user ownership and total match, unlinking temp on failure', async function () {
      const uploadId = crypto.randomUUID()
      const res0 = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          userId: 'owner-user',
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: uploadId,
            [UPLOAD_CHUNK_INDEX_HEADER]: '0',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
          },
          file: makeTempFile('chunk-0'),
        }),
        res0,
        vi.fn()
      )
      expect(res0.statusCode).toBe(200)

      const otherUserFile = makeTempFile('hijack')
      const resWrongUser = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          userId: 'other-user',
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: uploadId,
            [UPLOAD_CHUNK_INDEX_HEADER]: '1',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
          },
          file: otherUserFile,
        }),
        resWrongUser,
        vi.fn()
      )
      expect(resWrongUser.statusCode).toBe(403)
      expect(resWrongUser.body.error).toBe('upload_chunk_forbidden')
      expect(fs.existsSync(otherUserFile.path)).toBe(false)

      const mismatchFile = makeTempFile('wrong-total')
      const resWrongTotal = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          userId: 'owner-user',
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: uploadId,
            [UPLOAD_CHUNK_INDEX_HEADER]: '1',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '3',
          },
          file: mismatchFile,
        }),
        resWrongTotal,
        vi.fn()
      )
      expect(resWrongTotal.statusCode).toBe(400)
      expect(resWrongTotal.body.error).toBe('upload_chunk_total_mismatch')
      expect(fs.existsSync(mismatchFile.path)).toBe(false)
    })

    it.each([
      ['missing uploadId', {}, 400],
      [
        'path traversal uploadId',
        { [UPLOAD_CHUNK_ID_HEADER]: '../escape' },
        400,
      ],
      ['non-uuid uploadId', { [UPLOAD_CHUNK_ID_HEADER]: 'not-a-uuid' }, 400],
      [
        'negative index',
        {
          [UPLOAD_CHUNK_ID_HEADER]: crypto.randomUUID(),
          [UPLOAD_CHUNK_INDEX_HEADER]: '-1',
          [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
        },
        400,
      ],
      [
        'index >= total',
        {
          [UPLOAD_CHUNK_ID_HEADER]: crypto.randomUUID(),
          [UPLOAD_CHUNK_INDEX_HEADER]: '2',
          [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
        },
        400,
      ],
      [
        'total > 1000',
        {
          [UPLOAD_CHUNK_ID_HEADER]: crypto.randomUUID(),
          [UPLOAD_CHUNK_INDEX_HEADER]: '0',
          [UPLOAD_CHUNK_TOTAL_HEADER]: '1001',
        },
        400,
      ],
      [
        'trailing garbage in index',
        {
          [UPLOAD_CHUNK_ID_HEADER]: crypto.randomUUID(),
          [UPLOAD_CHUNK_INDEX_HEADER]: '0abc',
          [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
        },
        400,
      ],
    ])(
      'rejects %s and cleans up temp file',
      async function (_label, headers, status) {
        const file = makeTempFile('chunk')
        const res = makeRes()
        await UploadBypass.receiveUploadChunk(
          makeReq({ headers, file }),
          res,
          vi.fn()
        )
        expect(res.statusCode).toBe(status)
        expect(res.body.success).toBe(false)
        expect(fs.existsSync(file.path)).toBe(false)
      }
    )

    it('rejects a chunk total above maxUploadSize and deletes its temp file', async function () {
      const uploadId = crypto.randomUUID()
      const file = makeTempFile('chunk')
      const res = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: uploadId,
            [UPLOAD_CHUNK_INDEX_HEADER]: '0',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '10',
          },
          file,
        }),
        res,
        vi.fn()
      )
      expect(res.statusCode).toBe(413)
      expect(res.body).toEqual({ success: false, error: 'file_too_large' })
      expect(fs.existsSync(file.path)).toBe(false)
      expect(fs.existsSync(Path.join(uploadDir, 'chunks', uploadId))).toBe(
        false
      )
    })

    // folders of uploads whose other parts are still to come
    function makeUnfinishedUploads(count, total) {
      for (let i = 0; i < count; i++) {
        const dir = Path.join(uploadDir, 'chunks', crypto.randomUUID())
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(
          Path.join(dir, 'meta.json'),
          JSON.stringify({ userId: 'user-1', total })
        )
      }
    }

    it('takes the parts of all the files that the upload dialog allows at once', async function () {
      // the dialog sends the parts of every file before it finishes the first
      makeUnfinishedUploads(179, 2)
      const uploadId = crypto.randomUUID()
      for (const index of ['0', '1']) {
        const res = makeRes()
        await UploadBypass.receiveUploadChunk(
          makeReq({
            headers: {
              [UPLOAD_CHUNK_ID_HEADER]: uploadId,
              [UPLOAD_CHUNK_INDEX_HEADER]: index,
              [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
            },
            file: makeTempFile(`photo-180-${index}`),
          }),
          res,
          vi.fn()
        )
        expect(res.statusCode, `part ${index}`).toBe(200)
      }
    })

    it('limits the parts of unfinished uploads per user without blocking uploads already under way', async function () {
      const uploadIds = []
      const partsPerUpload = 100
      mockSettings.maxUploadSize = partsPerUpload * UPLOAD_CHUNK_RAW_BYTES
      const allowed =
        UploadBypass.MAX_UNFINISHED_PARTS_PER_USER / partsPerUpload
      for (let i = 0; i < allowed; i++) {
        const uploadId = crypto.randomUUID()
        uploadIds.push(uploadId)
        const res = makeRes()
        await UploadBypass.receiveUploadChunk(
          makeReq({
            headers: {
              [UPLOAD_CHUNK_ID_HEADER]: uploadId,
              [UPLOAD_CHUNK_INDEX_HEADER]: '0',
              [UPLOAD_CHUNK_TOTAL_HEADER]: String(partsPerUpload),
            },
            file: makeTempFile(`part-${i}`),
          }),
          res,
          vi.fn()
        )
        expect(res.statusCode).toBe(200)
      }

      const refusedId = crypto.randomUUID()
      const refusedFile = makeTempFile('refused')
      const refusedRes = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: refusedId,
            [UPLOAD_CHUNK_INDEX_HEADER]: '0',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '1',
          },
          file: refusedFile,
        }),
        refusedRes,
        vi.fn()
      )
      expect(refusedRes.statusCode).toBe(429)
      expect(refusedRes.body).toEqual({
        success: false,
        error: 'too_many_unfinished_uploads',
      })
      expect(fs.existsSync(refusedFile.path)).toBe(false)
      expect(fs.existsSync(Path.join(uploadDir, 'chunks', refusedId))).toBe(
        false
      )

      const otherUserRes = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          userId: 'user-2',
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: crypto.randomUUID(),
            [UPLOAD_CHUNK_INDEX_HEADER]: '0',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '1',
          },
          file: makeTempFile('other-user'),
        }),
        otherUserRes,
        vi.fn()
      )
      expect(otherUserRes.statusCode).toBe(200)

      const continuingRes = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: uploadIds[0],
            [UPLOAD_CHUNK_INDEX_HEADER]: '1',
            [UPLOAD_CHUNK_TOTAL_HEADER]: String(partsPerUpload),
          },
          file: makeTempFile('part-1'),
        }),
        continuingRes,
        vi.fn()
      )
      expect(continuingRes.statusCode).toBe(200)
    })

    it('keeps to the limit when uploads start at the same moment', async function () {
      const partsPerUpload = 100
      mockSettings.maxUploadSize = partsPerUpload * UPLOAD_CHUNK_RAW_BYTES
      const allowed =
        UploadBypass.MAX_UNFINISHED_PARTS_PER_USER / partsPerUpload
      const responses = await Promise.all(
        Array.from({ length: allowed * 3 }, async (_, i) => {
          const res = makeRes()
          await UploadBypass.receiveUploadChunk(
            makeReq({
              headers: {
                [UPLOAD_CHUNK_ID_HEADER]: crypto.randomUUID(),
                [UPLOAD_CHUNK_INDEX_HEADER]: '0',
                [UPLOAD_CHUNK_TOTAL_HEADER]: String(partsPerUpload),
              },
              file: makeTempFile(`parallel-${i}`),
            }),
            res,
            vi.fn()
          )
          return res
        })
      )
      const accepted = responses.filter(res => res.statusCode === 200)
      expect(accepted.length).toBeLessThanOrEqual(allowed)
      expect(fs.readdirSync(Path.join(uploadDir, 'chunks')).length).toBe(
        accepted.length
      )
    })

    it('does not get round the limit with two first parts at once or a folder left behind', async function () {
      const chunksRoot = Path.join(uploadDir, 'chunks')
      const allowed = UploadBypass.MAX_UNFINISHED_PARTS_PER_USER / 8
      makeUnfinishedUploads(allowed, 8)
      const send = async (uploadId, index) => {
        const res = makeRes()
        const next = vi.fn()
        await UploadBypass.receiveUploadChunk(
          makeReq({
            headers: {
              [UPLOAD_CHUNK_ID_HEADER]: uploadId,
              [UPLOAD_CHUNK_INDEX_HEADER]: index,
              [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
            },
            file: makeTempFile('part'),
          }),
          res,
          next
        )
        return next.mock.calls.length > 0 || res.statusCode === 429
      }
      const twice = crypto.randomUUID()
      expect(await Promise.all([send(twice, '0'), send(twice, '1')])).toContain(
        true
      )
      expect(fs.existsSync(Path.join(chunksRoot, twice))).toBe(false)
      const leftBehind = crypto.randomUUID()
      fs.mkdirSync(Path.join(chunksRoot, leftBehind))
      expect(await send(leftBehind, '0')).toBe(true)
      expect(fs.readdirSync(chunksRoot).length).toBe(allowed)
    })

    it('rejects empty or oversized chunk files and unauthenticated requests', async function () {
      const emptyFile = makeTempFile('')
      const emptyRes = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: crypto.randomUUID(),
            [UPLOAD_CHUNK_INDEX_HEADER]: '0',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '1',
          },
          file: emptyFile,
        }),
        emptyRes,
        vi.fn()
      )
      expect(emptyRes.statusCode).toBe(400)
      expect(emptyRes.body.error).toBe('invalid_chunk_size')
      expect(fs.existsSync(emptyFile.path)).toBe(false)

      const unauthFile = makeTempFile('hello')
      const unauthRes = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          userId: null,
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: crypto.randomUUID(),
            [UPLOAD_CHUNK_INDEX_HEADER]: '0',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '1',
          },
          file: unauthFile,
        }),
        unauthRes,
        vi.fn()
      )
      expect(unauthRes.statusCode).toBe(401)
      expect(fs.existsSync(unauthFile.path)).toBe(false)
    })

    it('expires only stale chunk directories and leaves non-chunks files untouched', async function () {
      const chunksRoot = Path.join(uploadDir, 'chunks')
      const staleDir = Path.join(chunksRoot, crypto.randomUUID())
      const freshDir = Path.join(chunksRoot, crypto.randomUUID())
      const regularUpload = Path.join(uploadDir, 'regular-upload-file')
      fs.mkdirSync(staleDir, { recursive: true })
      fs.mkdirSync(freshDir, { recursive: true })
      fs.writeFileSync(Path.join(staleDir, '0'), 'old')
      fs.writeFileSync(Path.join(freshDir, '0'), 'new')
      fs.writeFileSync(regularUpload, 'keep-me')

      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000)
      fs.utimesSync(staleDir, twoHoursAgo, twoHoursAgo)
      fs.utimesSync(regularUpload, twoHoursAgo, twoHoursAgo)

      const result = await UploadBypass.cleanupStaleUploadChunks({
        uploadFolder: uploadDir,
      })
      expect(result.removed).toBe(1)
      expect(fs.existsSync(staleDir)).toBe(false)
      expect(fs.existsSync(freshDir)).toBe(true)
      expect(fs.existsSync(regularUpload)).toBe(true)
    })
  })

  describe('finalizeChunkedUpload end-to-end', function () {
    function buildApp() {
      const app = express()
      const received = []
      const chunkMulter = UploadBypass.createChunkMulterMiddleware()
      const singleMulter = Multer.multerUploadHandler({
        dest: uploadDir,
      }).single('qqfile')

      app.use((req, _res, next) => {
        const uid = req.get('x-test-user')
        req.session = uid ? { userId: uid } : {}
        next()
      })
      app.post(
        UPLOAD_CHUNK_ENDPOINT,
        chunkMulter,
        Multer.decodeEncodedUpload,
        UploadBypass.receiveUploadChunk,
        Multer.multerErrorHandler
      )
      app.post(
        '/upload',
        singleMulter,
        Multer.decodeEncodedUpload,
        UploadBypass.decodeEncodedUploadMetadata,
        UploadBypass.finalizeChunkedUpload,
        (req, res) => {
          received.push({
            originalname: req.file.originalname,
            name: req.body.name,
            relativePath: req.body.relativePath,
            size: req.file.size,
            content: fs.readFileSync(req.file.path),
            mode: fs.statSync(req.file.path).mode & 0o777,
          })
          fs.unlinkSync(req.file.path)
          res.status(200).json({ success: true })
        },
        Multer.multerErrorHandler
      )
      const server = app.listen(0)
      return {
        received,
        base: `http://127.0.0.1:${server.address().port}`,
        close: () => server.close(),
      }
    }

    it('assembles multi-chunk base64 uploads, preserves decoded metadata, and cleans temps', async function () {
      const { base, received, close } = buildApp()
      try {
        const uploadId = crypto.randomUUID()
        const part0 = Buffer.concat([
          Buffer.from('first ${1:x} '),
          Buffer.alloc(1024, 0x41),
        ])
        const part1 = Buffer.from('\n--' + '-'.repeat(30) + '\nfinal')
        const full = Buffer.concat([part0, part1])

        for (const [idx, buf] of [part0, part1].entries()) {
          const form = new FormData()
          form.append('qqfile', new Blob([buf.toString('base64')]), 'chunk.bin')
          const resp = await fetch(base + UPLOAD_CHUNK_ENDPOINT, {
            method: 'POST',
            body: form,
            headers: {
              'x-test-user': 'alice',
              [UPLOAD_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
              [UPLOAD_CHUNK_ID_HEADER]: uploadId,
              [UPLOAD_CHUNK_INDEX_HEADER]: String(idx),
              [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
            },
          })
          expect(resp.status).toBe(200)
        }

        const finalizeForm = new FormData()
        finalizeForm.append(
          'qqfile',
          new Blob([new Uint8Array([0])]),
          b64('zip foo.tex')
        )
        finalizeForm.append('name', b64('zip foo.tex'))
        finalizeForm.append('relativePath', b64('a; ls/zip foo.tex'))

        const finResp = await fetch(base + '/upload', {
          method: 'POST',
          body: finalizeForm,
          headers: {
            'x-test-user': 'alice',
            [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
            [UPLOAD_CHUNK_FINALIZE_HEADER]: uploadId,
            [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
          },
        })
        expect(finResp.status).toBe(200)
        expect(received).toHaveLength(1)
        expect(received[0].originalname).toBe('zip foo.tex')
        expect(received[0].name).toBe('zip foo.tex')
        expect(received[0].relativePath).toBe('a; ls/zip foo.tex')
        expect(received[0].size).toBe(full.length)
        expect(Buffer.compare(received[0].content, full)).toBe(0)
        expect(received[0].mode).toBe(0o600)
        expect(fs.readdirSync(Path.join(uploadDir, 'chunks'))).toEqual([])
        expect(fs.readdirSync(uploadDir)).toEqual(['chunks'])
      } finally {
        close()
      }
    })

    it('rejects finalize on missing chunk, wrong owner, or too-large upload without leaking files', async function () {
      const uploadId = crypto.randomUUID()
      const chunkRes = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          userId: 'alice',
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: uploadId,
            [UPLOAD_CHUNK_INDEX_HEADER]: '0',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
          },
          file: makeTempFile('part0-bytes'),
        }),
        chunkRes,
        vi.fn()
      )
      expect(chunkRes.statusCode).toBe(200)

      // Wrong owner -> 403, placeholder removed, chunk dir preserved
      const p1 = makeTempFile('x')
      const wrongOwnerRes = makeRes()
      await UploadBypass.finalizeChunkedUpload(
        makeReq({
          userId: 'bob',
          headers: {
            [UPLOAD_CHUNK_FINALIZE_HEADER]: uploadId,
            [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
          },
          file: p1,
        }),
        wrongOwnerRes,
        vi.fn()
      )
      expect(wrongOwnerRes.statusCode).toBe(403)
      expect(fs.existsSync(p1.path)).toBe(false)
      expect(fs.existsSync(Path.join(uploadDir, 'chunks', uploadId))).toBe(true)

      // Missing chunk 1 -> 400, placeholder removed
      const p2 = makeTempFile('x')
      const missingRes = makeRes()
      await UploadBypass.finalizeChunkedUpload(
        makeReq({
          userId: 'alice',
          headers: {
            [UPLOAD_CHUNK_FINALIZE_HEADER]: uploadId,
            [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
          },
          file: p2,
        }),
        missingRes,
        vi.fn()
      )
      expect(missingRes.statusCode).toBe(400)
      expect(missingRes.body.error).toBe('missing_upload_chunk')
      expect(fs.existsSync(p2.path)).toBe(false)

      // Add chunk 1 and test maxUploadSize exceeded -> 413, removes placeholder + chunkDir
      await UploadBypass.receiveUploadChunk(
        makeReq({
          userId: 'alice',
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: uploadId,
            [UPLOAD_CHUNK_INDEX_HEADER]: '1',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
          },
          file: makeTempFile('part1-bytes'),
        }),
        makeRes(),
        vi.fn()
      )
      mockSettings.maxUploadSize = 10
      const p3 = makeTempFile('x')
      const largeRes = makeRes()
      await UploadBypass.finalizeChunkedUpload(
        makeReq({
          userId: 'alice',
          headers: {
            [UPLOAD_CHUNK_FINALIZE_HEADER]: uploadId,
            [UPLOAD_CHUNK_TOTAL_HEADER]: '2',
          },
          file: p3,
        }),
        largeRes,
        vi.fn()
      )
      expect(largeRes.statusCode).toBe(413)
      expect(largeRes.body).toEqual({ success: false, error: 'too_large' })
      expect(fs.existsSync(p3.path)).toBe(false)
      expect(fs.existsSync(Path.join(uploadDir, 'chunks', uploadId))).toBe(
        false
      )
    })

    it('refuses an upload that does not fit in the storage, by its whole size', async function () {
      const uploadId = crypto.randomUUID()
      const parts = [Buffer.alloc(3000, 0x61), Buffer.alloc(500, 0x62)]
      for (const [index, part] of parts.entries()) {
        await UploadBypass.receiveUploadChunk(
          makeReq({
            headers: {
              [UPLOAD_CHUNK_ID_HEADER]: uploadId,
              [UPLOAD_CHUNK_INDEX_HEADER]: String(index),
              [UPLOAD_CHUNK_TOTAL_HEADER]: String(parts.length),
            },
            file: makeTempFile(part),
          }),
          makeRes(),
          vi.fn()
        )
      }
      const placeholder = makeTempFile('x')
      const refusal = { success: false, error: 'storage-quota-exceeded' }
      const refuseUploadOf = vi.fn().mockResolvedValue(refusal)
      const req = makeReq({
        headers: {
          [UPLOAD_CHUNK_FINALIZE_HEADER]: uploadId,
          [UPLOAD_CHUNK_TOTAL_HEADER]: String(parts.length),
        },
        file: placeholder,
      })
      req.refuseUploadOf = refuseUploadOf
      const res = makeRes()
      const next = vi.fn()
      await UploadBypass.finalizeChunkedUpload(req, res, next)

      expect(refuseUploadOf).toHaveBeenCalledExactlyOnceWith(3500)
      expect(res.statusCode).toBe(422)
      expect(res.body).toEqual(refusal)
      expect(next).not.toHaveBeenCalled()
      expect(fs.existsSync(placeholder.path)).toBe(false)
      expect(fs.existsSync(Path.join(uploadDir, 'chunks', uploadId))).toBe(
        false
      )
    })

    it('rejects oversized chunk above UPLOAD_CHUNK_RAW_BYTES if placed on disk', async function () {
      const uploadId = crypto.randomUUID()
      const huge = makeTempFile(Buffer.alloc(UPLOAD_CHUNK_RAW_BYTES + 1, 0x61))
      const res = makeRes()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: uploadId,
            [UPLOAD_CHUNK_INDEX_HEADER]: '0',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '1',
          },
          file: huge,
        }),
        res,
        vi.fn()
      )
      expect(res.statusCode).toBe(400)
      expect(res.body.error).toBe('invalid_chunk_size')
      expect(fs.existsSync(huge.path)).toBe(false)
    })

    it('releases charged quota when chunk assembly fails after refuseUploadOf accepted the size', async function () {
      const uploadId = crypto.randomUUID()
      await UploadBypass.receiveUploadChunk(
        makeReq({
          headers: {
            [UPLOAD_CHUNK_ID_HEADER]: uploadId,
            [UPLOAD_CHUNK_INDEX_HEADER]: '0',
            [UPLOAD_CHUNK_TOTAL_HEADER]: '1',
          },
          file: makeTempFile(Buffer.alloc(100, 0x61)),
        }),
        makeRes(),
        vi.fn()
      )
      const placeholder = makeTempFile('x')
      const req = makeReq({
        headers: {
          [UPLOAD_CHUNK_FINALIZE_HEADER]: uploadId,
          [UPLOAD_CHUNK_TOTAL_HEADER]: '1',
        },
        file: placeholder,
      })
      req.refuseUploadOf = vi.fn().mockResolvedValue(null)
      req.releaseQuota = vi.fn().mockResolvedValue(undefined)
      const fsPromises = await import('node:fs/promises')
      vi.spyOn(fsPromises.default, 'stat').mockResolvedValueOnce({ size: 50 })
      const res = makeRes()
      const next = vi.fn()
      await UploadBypass.finalizeChunkedUpload(req, res, next)

      expect(req.refuseUploadOf).toHaveBeenCalledExactlyOnceWith(100)
      expect(req.releaseQuota).toHaveBeenCalledOnce()
      expect(res.statusCode).toBe(500)
      expect(res.body.error).toBe('upload_assembly_failed')
      expect(next).not.toHaveBeenCalled()
    })
  })
})
