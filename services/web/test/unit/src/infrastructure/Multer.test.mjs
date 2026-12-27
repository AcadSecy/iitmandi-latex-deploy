import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'

const modulePath = '../../../../app/src/infrastructure/Multer.mjs'
const MB = 1024 * 1024

describe('Multer', function () {
  let Multer
  let mockFs
  let mockMulter
  let mockMulterInstance
  let mockSettings
  let mockRandomUUID
  let mockLogger

  beforeEach(async function () {
    mockRandomUUID = vi.fn()

    mockFs = {
      unlink: vi.fn(),
    }

    mockLogger = {
      warn: vi.fn(),
    }

    const mockStorageInstance = { _handleFile: vi.fn() }
    mockMulterInstance = { single: vi.fn() }

    // Create a stub function for multer with diskStorage as a property
    mockMulter = vi.fn().mockReturnValue(mockMulterInstance)
    mockMulter.diskStorage = vi.fn().mockReturnValue(mockStorageInstance)

    mockSettings = {
      multerOptions: {
        limits: {
          fileSize: 100 * MB,
        },
      },
    }

    vi.doMock('node:fs', () => ({
      default: mockFs,
    }))

    vi.doMock('multer', () => ({
      default: mockMulter,
    }))

    vi.doMock('node:crypto', () => ({
      default: {
        randomUUID: mockRandomUUID,
      },
    }))

    vi.doMock('@overleaf/settings', () => ({
      default: mockSettings,
    }))

    vi.doMock('@overleaf/logger', () => ({
      default: mockLogger,
    }))

    Multer = await import(modulePath)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.resetModules()
  })

  describe('multerUploadHandler options merging', function () {
    it('returns the full multer handler object', function () {
      const handler = Multer.multerUploadHandler()

      expect(mockMulter).toHaveBeenCalledOnce()
      expect(handler).toBe(mockMulterInstance)
    })

    it('uses Settings defaults when options are omitted', function () {
      Multer.multerUploadHandler()

      expect(mockMulter).toHaveBeenCalledOnce()
      const config = mockMulter.mock.calls[0][0]
      expect(config.limits.fileSize).toBe(
        mockSettings.multerOptions.limits.fileSize
      )
    })

    it('uses Settings defaults when options are empty', function () {
      Multer.multerUploadHandler({})

      expect(mockMulter).toHaveBeenCalledOnce()
      const config = mockMulter.mock.calls[0][0]
      expect(config.limits.fileSize).toBe(
        mockSettings.multerOptions.limits.fileSize
      )
    })

    it('preserves provided fileSize from options', function () {
      const customLimit = 25 * MB

      Multer.multerUploadHandler({
        limits: { fileSize: customLimit },
      })

      expect(mockMulter).toHaveBeenCalledOnce()
      const config = mockMulter.mock.calls[0][0]
      expect(config.limits.fileSize).toBe(customLimit)
    })
  })

  describe('diskStorage configuration', function () {
    it('unlinks a partial file when disk storage runs out of space', async function () {
      const directory = fs.mkdtempSync(Path.join(os.tmpdir(), 'upload-'))
      const path = Path.join(directory, 'partial')
      try {
        fs.writeFileSync(path, 'partial')
        const storage = mockMulter.diskStorage()
        const error = Object.assign(new Error('disk full'), { code: 'ENOSPC' })
        storage._handleFile.mockImplementation((_req, file, callback) => {
          file.path = path
          callback(error)
        })

        Multer.multerUploadHandler({ dest: directory })
        const result = await new Promise(resolve =>
          storage._handleFile({}, {}, resolve)
        )

        expect(result).to.equal(error)
        expect(fs.existsSync(path)).to.equal(false)
      } finally {
        fs.rmSync(directory, { recursive: true, force: true })
      }
    })

    it('creates diskStorage when dest option provided', function () {
      Multer.multerUploadHandler({
        dest: '/tmp/uploads',
      })

      expect(mockMulter.diskStorage).toHaveBeenCalledOnce()
    })

    it('diskStorage receives destination and filename callback', function () {
      Multer.multerUploadHandler({
        dest: '/tmp/uploads',
      })

      const config = mockMulter.diskStorage.mock.calls[0][0]
      expect(config.destination).toBeDefined()
      expect(config.filename).toBeDefined()
    })

    it('passes storage to multer instead of dest', function () {
      Multer.multerUploadHandler({
        dest: '/tmp/uploads',
      })

      expect(mockMulter).toHaveBeenCalledOnce()
      const config = mockMulter.mock.calls[0][0]
      expect(config.storage).toBeDefined()
      expect(config.dest).toBeUndefined()
    })
  })

  describe('filenameWithCleanup callback', function () {
    let filenameCallback
    let req
    let file

    beforeEach(function () {
      Multer.multerUploadHandler({
        dest: '/tmp/uploads',
      })

      const storageConfig = mockMulter.diskStorage.mock.calls[0][0]
      filenameCallback = storageConfig.filename

      req = {
        once: vi.fn(),
        complete: true,
      }
      file = {
        fieldname: 'qqfile',
        originalname: 'document.pdf',
      }

      mockRandomUUID.mockReturnValue('test-uuid-1234')
    })

    it('calls callback with null error and filename', function () {
      const cb = vi.fn()
      filenameCallback(req, file, cb)
      expect(cb).toHaveBeenCalledOnce()
      const [err, filename] = cb.mock.calls[0]
      expect(err).toBe(null)
      expect(filename).toBe('test-uuid-1234')
    })

    it('sets up request close listener for cleanup', function () {
      filenameCallback(req, file, vi.fn())
      expect(req.once).toHaveBeenCalledOnce()
      const [event] = req.once.mock.calls[0]
      expect(event).toBe('close')
    })

    describe('cleanup on request abort', function () {
      it('does not unlink if request completed successfully', function () {
        req.complete = true
        const cb = vi.fn()
        filenameCallback(req, file, cb)

        const closeHandler = req.once.mock.calls[0][1]
        closeHandler()

        expect(mockFs.unlink).not.toHaveBeenCalled()
      })

      it('unlinks file if request was aborted', function () {
        req.complete = false
        const cb = vi.fn()
        mockRandomUUID.mockReturnValue('aborted-file-uuid')

        filenameCallback(req, file, cb)

        const closeHandler = req.once.mock.calls[0][1]
        closeHandler()

        expect(mockFs.unlink).toHaveBeenCalledOnce()
        const [path] = mockFs.unlink.mock.calls[0]
        expect(path).toBe('/tmp/uploads/aborted-file-uuid')
        expect(mockRandomUUID).toHaveBeenCalledOnce()
      })
    })
  })

  describe('multerErrorHandler', function () {
    let req, res, next, err

    beforeEach(function () {
      req = {}
      res = {}
      next = vi.fn()
      err = new Error('some error')
    })

    it('calls next with the error when req.file is not set', function () {
      Multer.multerErrorHandler(err, req, res, next)

      expect(mockFs.unlink).not.toHaveBeenCalled()
      expect(next).toHaveBeenCalledWith(err)
    })

    it('calls next with the error when req.file has no path', function () {
      req.file = {}
      Multer.multerErrorHandler(err, req, res, next)

      expect(mockFs.unlink).not.toHaveBeenCalled()
      expect(next).toHaveBeenCalledWith(err)
    })

    it('calls next with the error when req.file.path is empty', function () {
      req.file = { path: '' }
      Multer.multerErrorHandler(err, req, res, next)

      expect(mockFs.unlink).not.toHaveBeenCalled()
      expect(next).toHaveBeenCalledWith(err)
    })

    it('unlinks req.file.path and calls next with the error', function () {
      req.file = { path: '/tmp/uploads/some-file' }
      mockFs.unlink.mockImplementation((path, cb) => cb(null))

      Multer.multerErrorHandler(err, req, res, next)

      expect(mockFs.unlink).toHaveBeenCalledOnce()
      expect(mockFs.unlink.mock.calls[0][0]).toBe('/tmp/uploads/some-file')
      expect(next).toHaveBeenCalledWith(err)
      expect(mockLogger.warn).not.toHaveBeenCalled()
    })

    it('swallows ENOENT errors from unlink without logging', function () {
      req.file = { path: '/tmp/uploads/missing-file' }
      const enoentErr = Object.assign(new Error('not found'), {
        code: 'ENOENT',
      })
      mockFs.unlink.mockImplementation((path, cb) => cb(enoentErr))

      Multer.multerErrorHandler(err, req, res, next)

      expect(mockLogger.warn).not.toHaveBeenCalled()
      expect(next).toHaveBeenCalledWith(err)
    })

    it('logs a warning when unlink fails for a reason other than ENOENT', function () {
      req.file = { path: '/tmp/uploads/locked-file' }
      const unlinkErr = new Error('permission denied')
      mockFs.unlink.mockImplementation((path, cb) => cb(unlinkErr))

      Multer.multerErrorHandler(err, req, res, next)

      expect(mockLogger.warn).toHaveBeenCalledOnce()
      const [fields] = mockLogger.warn.mock.calls[0]
      expect(fields.err).toBe(unlinkErr)
      expect(fields.uploadPath).toBe('/tmp/uploads/locked-file')
      expect(next).toHaveBeenCalledWith(err)
    })

    it('returns 507 JSON on ENOSPC (direct or nested) for project and non-project routes', function () {
      const makeRes = () => {
        const res = {
          headersSent: false,
          statusCode: 200,
          body: undefined,
          status: vi.fn(code => {
            res.statusCode = code
            return res
          }),
          json: vi.fn(data => {
            res.body = data
            return res
          }),
        }
        return res
      }
      const enospc = Object.assign(new Error('no space left'), {
        code: 'ENOSPC',
      })
      const wrapped = Object.assign(new Error('wrap'), { cause: enospc })
      mockLogger.error = vi.fn()

      const resProject = makeRes()
      Multer.multerErrorHandler(
        wrapped,
        {
          params: {},
          i18n: { translate: key => `translated:${key}` },
        },
        resProject,
        next
      )
      expect(resProject.statusCode).toBe(507)
      expect(resProject.body).toEqual({
        success: false,
        error: 'translated:upload_disk_full',
      })
      expect(next).not.toHaveBeenCalled()

      const resFile = makeRes()
      Multer.multerErrorHandler(
        enospc,
        {
          [Symbol.for('overleaf.lockdown.installed')]: true,
          [Symbol.for('overleaf.lockdown.rawParams')]: {
            Project_id: '507f191e810c19729de860ea',
          },
          get params() {
            throw new Error('request input is locked down')
          },
        },
        resFile,
        next
      )
      expect(resFile.statusCode).toBe(507)
      expect(resFile.body).toEqual({
        success: false,
        error: 'upload_disk_full',
      })

      const resNoI18n = makeRes()
      Multer.multerErrorHandler(enospc, { params: {} }, resNoI18n, next)
      expect(resNoI18n.statusCode).toBe(507)
      expect(resNoI18n.body.error).toContain('enough space')

      const resSent = makeRes()
      resSent.headersSent = true
      Multer.multerErrorHandler(enospc, { params: {} }, resSent, next)
      expect(next).toHaveBeenCalledWith(enospc)
    })

    it('isDiskFullError stops on circular causes without looping', function () {
      const a = new Error('a')
      const b = new Error('b')
      a.cause = b
      b.cause = a
      expect(Multer.isDiskFullError(a)).toBe(false)
      expect(Multer.isDiskFullError(null)).toBe(false)
      expect(Multer.isDiskFullError('ENOSPC')).toBe(false)
    })

    it('forwards a failed 507 response after releasing quota', async function () {
      const diskFull = Object.assign(new Error('no space'), { code: 'ENOSPC' })
      const responseError = new Error('response failed')
      req.releaseQuota = vi.fn().mockResolvedValue(undefined)
      mockLogger.error = vi.fn()
      res.status = vi.fn().mockReturnValue(res)
      res.json = vi.fn(() => {
        throw responseError
      })

      await Multer.multerErrorHandler(diskFull, req, res, next)

      expect(req.releaseQuota).toHaveBeenCalledOnce()
      expect(res.json).toHaveBeenCalledOnce()
      expect(next).toHaveBeenCalledExactlyOnceWith(responseError)
    })
  })
})

describe('decodeEncodedUpload', function () {
  let decodeEncodedUpload
  let uploadDir
  let mockLogger

  beforeEach(async function () {
    vi.resetModules()
    vi.doUnmock('node:fs')
    vi.doUnmock('node:fs/promises')
    vi.doUnmock('node:crypto')
    vi.doUnmock('multer')
    mockLogger = { warn: vi.fn() }
    vi.doMock('@overleaf/settings', () => ({
      default: { multerOptions: {} },
    }))
    vi.doMock('@overleaf/logger', () => ({
      default: mockLogger,
    }))
    uploadDir = fs.mkdtempSync(Path.join(os.tmpdir(), 'multer-decode-'))
    ;({ decodeEncodedUpload } = await import(modulePath))
  })

  afterEach(function () {
    vi.restoreAllMocks()
    vi.resetModules()
    fs.rmSync(uploadDir, { recursive: true, force: true })
  })

  function makeReq(file, headerValue) {
    const headers = {}
    if (headerValue !== undefined) {
      headers['x-overleaf-upload-encoding'] = headerValue
    }
    return {
      headers,
      get: name => headers[name.toLowerCase()],
      file,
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
      json: vi.fn(data => {
        res.body = data
        return res
      }),
    }
    return res
  }

  it('decodes a base64 temp file, updates req.file, and removes the encoded temp file', async function () {
    const original = Buffer.concat([
      Buffer.from('${1:caption} --' + '-'.repeat(30) + '\n'),
      Buffer.from([0x00, 0x01, 0x7f, 0x80, 0xff]),
    ])
    const b64 = original.toString('base64')
    const wrapped = `${b64.slice(0, 12)}\r\n ${b64.slice(12)}\n`
    const encodedPath = Path.join(uploadDir, 'encoded-uuid')
    fs.writeFileSync(encodedPath, wrapped, 'utf8')

    const req = makeReq(
      {
        path: encodedPath,
        filename: 'encoded-uuid',
        destination: uploadDir,
        size: Buffer.byteLength(wrapped),
      },
      'base64'
    )
    const res = makeRes()
    const next = vi.fn()

    await decodeEncodedUpload(req, res, next)

    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith()
    expect(fs.existsSync(encodedPath)).toBe(false)
    expect(req.file.path).not.toBe(encodedPath)
    expect(Path.dirname(req.file.path)).toBe(uploadDir)
    expect(req.file.filename).toBe(Path.basename(req.file.path))
    expect(req.file.size).toBe(original.length)
    expect(Buffer.compare(fs.readFileSync(req.file.path), original)).toBe(0)
    expect(fs.readdirSync(uploadDir)).toEqual([Path.basename(req.file.path)])
  })

  it('decodes an empty base64 file to 0 bytes', async function () {
    const encodedPath = Path.join(uploadDir, 'empty-encoded')
    fs.writeFileSync(encodedPath, '', 'utf8')
    const req = makeReq({ path: encodedPath, size: 0 }, 'base64')
    const res = makeRes()
    const next = vi.fn()

    await decodeEncodedUpload(req, res, next)

    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith()
    expect(req.file.size).toBe(0)
    expect(fs.readFileSync(req.file.path)).toEqual(Buffer.alloc(0))
  })

  it('leaves non-encoded requests and missing req.file alone', async function () {
    const rawPath = Path.join(uploadDir, 'plain-file')
    fs.writeFileSync(rawPath, 'plain text')

    const reqNoHeader = makeReq({ path: rawPath, size: 10 }, undefined)
    const next1 = vi.fn()
    await decodeEncodedUpload(reqNoHeader, makeRes(), next1)
    expect(next1).toHaveBeenCalledWith()
    expect(reqNoHeader.file.path).toBe(rawPath)
    expect(fs.readFileSync(rawPath, 'utf8')).toBe('plain text')

    const reqOtherHeader = makeReq({ path: rawPath, size: 10 }, 'identity')
    const next2 = vi.fn()
    await decodeEncodedUpload(reqOtherHeader, makeRes(), next2)
    expect(next2).toHaveBeenCalledWith()
    expect(reqOtherHeader.file.path).toBe(rawPath)

    const reqNoFile = makeReq(undefined, 'base64')
    const next3 = vi.fn()
    await decodeEncodedUpload(reqNoFile, makeRes(), next3)
    expect(next3).toHaveBeenCalledWith()
  })

  it.each(['not!base64', 'AA', 'A===', 'AA=A', '===='])(
    'rejects invalid base64 %j with 400 and removes the temp file',
    async function (badInput) {
      const encodedPath = Path.join(uploadDir, 'bad-encoded')
      fs.writeFileSync(encodedPath, badInput, 'utf8')
      const req = makeReq(
        { path: encodedPath, size: badInput.length },
        'base64'
      )
      const res = makeRes()
      const next = vi.fn()

      await decodeEncodedUpload(req, res, next)

      expect(res.status).toHaveBeenCalledWith(400)
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        error: 'invalid_upload_encoding',
      })
      expect(next).not.toHaveBeenCalled()
      expect(fs.readdirSync(uploadDir)).toEqual([])
    }
  )

  it('cleans up temp files and passes error to next when writing decoded file fails', async function () {
    const encodedPath = Path.join(uploadDir, 'encoded-write-fail')
    fs.writeFileSync(encodedPath, Buffer.from('hello').toString('base64'))
    const writeErr = new Error('disk full')
    const fsPromises = await import('node:fs/promises')
    vi.spyOn(fsPromises.default, 'writeFile').mockRejectedValueOnce(writeErr)

    const req = makeReq({ path: encodedPath, size: 8 }, 'base64')
    const res = makeRes()
    const next = vi.fn()

    await decodeEncodedUpload(req, res, next)

    expect(next).toHaveBeenCalledOnce()
    expect(next).toHaveBeenCalledWith(writeErr)
    expect(fs.readdirSync(uploadDir)).toEqual([])
  })

  it('passes error to next when reading the encoded temp file fails', async function () {
    const missingPath = Path.join(uploadDir, 'does-not-exist')
    const req = makeReq({ path: missingPath, size: 4 }, 'base64')
    const res = makeRes()
    const next = vi.fn()

    await decodeEncodedUpload(req, res, next)

    expect(next).toHaveBeenCalledOnce()
    expect(next.mock.calls[0][0]).toBeInstanceOf(Error)
    expect(fs.readdirSync(uploadDir)).toEqual([])
  })

  it('releases charged quota before forwarding an error in multerErrorHandler', async function () {
    const { multerErrorHandler } = await import(modulePath)
    const err = new Error('validation failed')
    let released = false
    const req = {
      releaseQuota: vi.fn(async () => {
        await Promise.resolve()
        released = true
      }),
    }
    const res = makeRes()
    await new Promise(resolve => {
      multerErrorHandler(err, req, res, forwarded => {
        expect(released).toBe(true)
        expect(forwarded).toBe(err)
        resolve()
      })
    })
    expect(req.releaseQuota).toHaveBeenCalledOnce()
  })
})
