import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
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
