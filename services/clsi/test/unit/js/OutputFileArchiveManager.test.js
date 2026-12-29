import { vi, assert, expect, describe, afterEach, beforeEach, it } from 'vitest'
import sinon from 'sinon'
import path from 'node:path'
import { PassThrough } from 'node:stream'

const MODULE_PATH = path.join(
  import.meta.dirname,
  '../../../app/js/OutputFileArchiveManager'
)

describe('OutputFileArchiveManager', () => {
  const userId = 'user-id-123'
  const projectId = 'project-id-123'
  const buildId = 'build-id-123'

  afterEach(() => {
    sinon.restore()
  })

  beforeEach(async ctx => {
    ctx.OutputFileFinder = {
      promises: {
        findOutputFiles: sinon.stub().resolves({ outputFiles: [] }),
      },
    }

    ctx.OutputCacheManger = {
      path: sinon.stub().callsFake((build, path) => {
        return `${build}/${path}`
      }),
    }

    ctx.archive = {
      append: sinon.stub(),
      destroy: sinon.stub(),
      finalize: sinon.stub().resolves(),
      on: sinon.stub(),
    }

    ctx.archiver = sinon.stub().returns(ctx.archive)

    ctx.outputDir = '/output/dir'
    ctx.fileStreams = new Map()

    ctx.fs = {
      open: sinon.stub().callsFake(file => ({
        createReadStream: sinon.stub().callsFake(() => {
          const stream = new PassThrough()
          ctx.fileStreams.set(file, stream)
          return stream
        }),
      })),
    }

    vi.doMock('../../../app/js/OutputFileFinder', () => ({
      default: ctx.OutputFileFinder,
    }))

    vi.doMock('../../../app/js/OutputCacheManager', () => ({
      default: ctx.OutputCacheManger,
    }))

    vi.doMock('archiver', () => ({
      default: ctx.archiver,
    }))

    vi.doMock('node:fs/promises', () => ctx.fs)

    vi.doMock('@overleaf/settings', () => ({
      default: {
        path: {
          outputDir: ctx.outputDir,
        },
      },
    }))

    ctx.OutputFileArchiveManager = (await import(MODULE_PATH)).default
  })

  describe('when the output cache directory contains only exportable files', () => {
    beforeEach(async ctx => {
      ctx.OutputFileFinder.promises.findOutputFiles.resolves({
        outputFiles: [
          { path: 'file_1' },
          { path: 'file_2' },
          { path: 'file_3' },
          { path: 'file_4' },
        ],
      })
      await ctx.OutputFileArchiveManager.archiveFilesForBuild(
        projectId,
        userId,
        buildId
      )
    })

    it('creates a zip archive', ctx => {
      sinon.assert.calledWith(ctx.archiver, 'zip')
    })

    it('listens to errors from the archive', ctx => {
      sinon.assert.calledWith(ctx.archive.on, 'error', sinon.match.func)
    })

    it('adds all the output files to the archive', ctx => {
      expect(ctx.archive.append.callCount).to.equal(4)
      for (const name of ['file_1', 'file_2', 'file_3', 'file_4']) {
        const filePath = `${ctx.outputDir}/${projectId}-${userId}/${buildId}/${name}`
        sinon.assert.calledWith(
          ctx.archive.append,
          ctx.fileStreams.get(filePath),
          sinon.match({ name })
        )
      }
    })

    it('finalizes the archive after all files are appended', ctx => {
      sinon.assert.called(ctx.archive.finalize)
      expect(ctx.archive.finalize.calledBefore(ctx.archive.append)).to.be.false
    })
  })

  describe('when the directory includes files ignored by web', () => {
    beforeEach(async ctx => {
      ctx.OutputFileFinder.promises.findOutputFiles.resolves({
        outputFiles: [
          { path: 'file_1' },
          { path: 'file_2' },
          { path: 'file_3' },
          { path: 'file_4' },
          { path: 'output.pdf' },
        ],
      })
      await ctx.OutputFileArchiveManager.archiveFilesForBuild(
        projectId,
        userId,
        buildId
      )
    })

    it('only includes the non-ignored files in the archive', ctx => {
      expect(ctx.archive.append.callCount).to.equal(4)
      for (const name of ['file_1', 'file_2', 'file_3', 'file_4']) {
        const filePath = `${ctx.outputDir}/${projectId}-${userId}/${buildId}/${name}`
        sinon.assert.calledWith(
          ctx.archive.append,
          ctx.fileStreams.get(filePath),
          sinon.match({ name })
        )
      }
    })
  })

  describe('when one of the files is called output.pdf', () => {
    beforeEach(async ctx => {
      ctx.OutputFileFinder.promises.findOutputFiles.resolves({
        outputFiles: [
          { path: 'file_1' },
          { path: 'file_2' },
          { path: 'file_3' },
          { path: 'file_4' },
          { path: 'output.pdf' },
        ],
      })
      await ctx.OutputFileArchiveManager.archiveFilesForBuild(
        projectId,
        userId,
        buildId
      )
    })

    it('does not include that file in the archive', ctx => {
      expect(ctx.archive.append.callCount).to.equal(4)
      for (const name of ['file_1', 'file_2', 'file_3', 'file_4']) {
        const filePath = `${ctx.outputDir}/${projectId}-${userId}/${buildId}/${name}`
        sinon.assert.calledWith(
          ctx.archive.append,
          ctx.fileStreams.get(filePath),
          sinon.match({ name })
        )
      }
    })
  })

  describe('when the output directory cannot be accessed', () => {
    beforeEach(async ctx => {
      ctx.OutputFileFinder.promises.findOutputFiles.rejects({
        code: 'ENOENT',
      })
    })

    it('rejects with a NotFoundError', async ctx => {
      try {
        await ctx.OutputFileArchiveManager.archiveFilesForBuild(
          projectId,
          userId,
          buildId
        )
        assert.fail('should have thrown a NotFoundError')
      } catch (err) {
        expect(err).to.haveOwnProperty('name', 'NotFoundError')
      }
    })

    it('does not create an archive', ctx => {
      expect(ctx.archiver.called).to.be.false
    })
  })

  describe('when reading an appended file fails', () => {
    it('destroys the archive instead of emitting an unhandled error', async ctx => {
      ctx.OutputFileFinder.promises.findOutputFiles.resolves({
        outputFiles: [{ path: 'file_1' }],
      })
      const archive = await ctx.OutputFileArchiveManager.archiveFilesForBuild(
        projectId,
        userId,
        buildId
      )
      const filePath = `${ctx.outputDir}/${projectId}-${userId}/${buildId}/file_1`
      const fileStream = ctx.fileStreams.get(filePath)
      const err = new Error('read failed')
      expect(() => fileStream.emit('error', err)).to.not.throw()
      sinon.assert.calledOnceWithExactly(archive.destroy, err)
    })

    it('rejects when it fails before the archive is handed over', async ctx => {
      ctx.OutputFileFinder.promises.findOutputFiles.resolves({
        outputFiles: [{ path: 'file_1' }, { path: 'file_2' }],
      })
      const err = new Error('read failed')
      const first = new PassThrough()
      const second = { createReadStream: sinon.stub(), close: sinon.stub() }
      ctx.fs.open.onFirstCall().resolves({ createReadStream: () => first })
      ctx.fs.open.onSecondCall().callsFake(async () => {
        first.emit('error', err)
        return second
      })
      const failure = await ctx.OutputFileArchiveManager.archiveFilesForBuild(
        projectId,
        userId,
        buildId
      ).catch(error => error)
      expect(failure).to.equal(err)
      sinon.assert.calledOnce(second.close)
      sinon.assert.notCalled(second.createReadStream)
    })
  })
})
