import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const modulePath = '../../../../app/src/infrastructure/FileWriter.mjs'

describe('FileWriter.writeContentToDisk', function () {
  let dumpDir
  let mockLogger
  let FileWriter

  beforeEach(async function () {
    dumpDir = fs.mkdtempSync(Path.join(os.tmpdir(), 'filewriter-test-'))
    mockLogger = {
      debug: vi.fn(),
      warn: vi.fn(),
    }
    vi.doMock('@overleaf/settings', () => ({
      default: { path: { dumpFolder: dumpDir } },
    }))
    vi.doMock('@overleaf/logger', () => ({
      default: mockLogger,
    }))
    FileWriter = (await import(modulePath)).default
  })

  afterEach(function () {
    vi.restoreAllMocks()
    vi.resetModules()
    fs.rmSync(dumpDir, { recursive: true, force: true })
  })

  it('deletes the partial file when fs.writeFile fails with ENOSPC', async function () {
    const enospc = Object.assign(new Error('ENOSPC: no space left on device'), {
      code: 'ENOSPC',
    })
    let writtenPath
    vi.spyOn(fs, 'writeFile').mockImplementation((fsPath, _content, cb) => {
      writtenPath = fsPath
      fs.writeFileSync(fsPath, 'partial')
      cb(enospc)
    })

    let caught
    try {
      await FileWriter.promises.writeContentToDisk('proj1', 'hello world')
    } catch (err) {
      caught = err
    }

    expect(caught).toBe(enospc)
    expect(writtenPath).toBeTruthy()
    expect(fs.existsSync(writtenPath)).toBe(false)
  })

  it('leaves the file in place when fs.writeFile succeeds', async function () {
    const fsPath = await FileWriter.promises.writeLinesToDisk('proj1', [
      'line 1',
      'line 2',
    ])

    expect(fs.readFileSync(fsPath, 'utf8')).toBe('line 1\nline 2')
  })
})

describe('FileWriter.writeStreamToDisk', function () {
  let dumpDir
  let FileWriter

  beforeEach(async function () {
    dumpDir = fs.mkdtempSync(Path.join(os.tmpdir(), 'filewriter-test-'))
    vi.doMock('@overleaf/settings', () => ({
      default: { path: { dumpFolder: dumpDir }, maxUploadSize: 100 },
    }))
    vi.doMock('@overleaf/logger', () => ({
      default: { debug: vi.fn(), warn: vi.fn() },
    }))
    FileWriter = (await import(modulePath)).default
  })

  afterEach(function () {
    vi.resetModules()
    fs.rmSync(dumpDir, { recursive: true, force: true })
  })

  it('takes a file of exactly the upload limit when no limit is given', async function () {
    const parts = [Buffer.alloc(60), Buffer.alloc(40)]
    const fsPath = await FileWriter.promises.writeStreamToDisk(
      'proj1',
      Readable.from(parts)
    )
    expect(fs.statSync(fsPath).size).toBe(100)
  })

  it('stops at the upload limit when no limit is given and keeps no partial file', async function () {
    const parts = [Buffer.alloc(60), Buffer.alloc(41), Buffer.alloc(60)]
    const error = await FileWriter.promises
      .writeStreamToDisk('proj1', Readable.from(parts))
      .catch(err => err)
    expect(error.name).toBe('FileTooLargeError')
    await vi.waitFor(() => {
      expect(fs.readdirSync(dumpDir)).toEqual([])
    })
  })
})

describe('FileWriter.writeUrlToDisk', function () {
  afterEach(function () {
    vi.restoreAllMocks()
    vi.resetModules()
  })

  it('gives up when the server accepts the request but never answers', async function () {
    const fetchStream = vi.fn(
      (_url, { signal } = {}) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason))
        })
    )
    vi.doMock('@overleaf/settings', () => ({
      default: { path: { dumpFolder: '/tmp' } },
    }))
    vi.doMock('@overleaf/logger', () => ({
      default: { debug: vi.fn(), warn: vi.fn() },
    }))
    vi.doMock('@overleaf/fetch-utils', async importOriginal => ({
      ...(await importOriginal()),
      fetchStream,
    }))
    const { default: FileWriter } = await import(modulePath)
    const deadline = new AbortController()
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(deadline.signal)
    try {
      const result = FileWriter.promises
        .writeUrlToDisk('proj1', 'http://history.example/file')
        .catch(err => err)
      await vi.waitFor(() => {
        expect(fetchStream).toHaveBeenCalledTimes(1)
      })
      deadline.abort(new Error('request timed out'))
      const stopped = await Promise.race([
        result,
        new Promise(resolve => setImmediate(resolve, 'still waiting')),
      ])
      expect(stopped).toBeInstanceOf(Error)
      expect(stopped.message).toBe('bad response from url')
      expect(timeout).toHaveBeenCalledExactlyOnceWith(10 * 60_000)
    } finally {
      timeout.mockRestore()
    }
  })
})
