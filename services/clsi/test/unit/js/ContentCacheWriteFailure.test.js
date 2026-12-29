import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = '../../../app/js/ContentCacheManager'

describe('ContentCacheManager write failure', function () {
  let ContentCacheManager

  beforeAll(async function () {
    ContentCacheManager = (await import(MODULE_PATH)).default
  })

  it('propagates write/rename errors even when removing the temp file succeeds', async function () {
    const tmpRoot = await fs.promises.mkdtemp(
      Path.join(os.tmpdir(), 'content-cache-test-')
    )
    const contentDir = Path.join(tmpRoot, 'content')
    const pdfPath = Path.join(tmpRoot, 'output.pdf')
    await fs.promises.mkdir(contentDir, { recursive: true })
    await fs.promises.copyFile('test/acceptance/fixtures/minimal.pdf', pdfPath)
    await fs.promises.copyFile(
      'test/acceptance/fixtures/minimal.pdfxref',
      pdfPath + 'xref'
    )
    const renameSpy = vi
      .spyOn(fs.promises, 'rename')
      .mockRejectedValueOnce(
        Object.assign(new Error('disk full'), { code: 'ENOSPC' })
      )
    try {
      let caught
      try {
        await ContentCacheManager.promises.update({
          contentDir,
          filePath: pdfPath,
          pdfSize: (await fs.promises.stat(pdfPath)).size,
          pdfCachingMinChunkSize: 500,
          compileTime: 1337,
        })
      } catch (err) {
        caught = err
      }
      expect(caught).to.be.instanceOf(Error)
      expect(caught.message).to.equal('disk full')
    } finally {
      renameSpy.mockRestore()
      await fs.promises.rm(tmpRoot, { recursive: true, force: true })
    }
  })
})
