import { beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'

const modulePath =
  '../../../../app/src/Features/LinkedFiles/LinkedFilesHandler.mjs'

// The module under test is imported dynamically in each test, so it resolves
// its own copy of the error classes. Assert on the stable `name` property
// rather than `instanceof`, which would compare against a different class
// instance.
async function getRejection(promise) {
  try {
    await promise
    return null
  } catch (error) {
    return error
  }
}

describe('LinkedFilesHandler', function () {
  beforeEach(async function (ctx) {
    ctx.projectId = '507f1f77bcf86cd799439011'
    ctx.project = { _id: ctx.projectId, name: 'source project' }

    ctx.Project = {
      findOne: sinon.stub().returns({ exec: sinon.stub().resolves(null) }),
    }
    ctx.ProjectGetter = {
      promises: {
        getProject: sinon.stub().resolves(ctx.project),
      },
    }

    vi.doMock('../../../../app/src/models/Project', () => ({
      Project: ctx.Project,
    }))
    vi.doMock('../../../../app/src/Features/Project/ProjectGetter', () => ({
      default: ctx.ProjectGetter,
    }))
    vi.doMock('../../../../app/src/infrastructure/FileWriter', () => ({
      default: {},
    }))
    vi.doMock('../../../../app/src/Features/Editor/EditorController', () => ({
      default: {},
    }))
    vi.doMock('../../../../app/src/Features/Project/ProjectLocator', () => ({
      default: {},
    }))

    ctx.LinkedFilesHandler = (await import(modulePath)).default
  })

  describe('getSourceProject', function () {
    describe('with a source_project_id', function () {
      it('rejects a source_project_id that is not a string', async function (ctx) {
        const error = await getRejection(
          ctx.LinkedFilesHandler.promises.getSourceProject({
            source_project_id: { _id: ctx.projectId, other: { $regex: '^6' } },
            source_entity_path: 'main.tex',
          })
        )
        expect(error?.name).to.equal('BadDataError')
        expect(ctx.ProjectGetter.promises.getProject).to.not.have.been.called
      })

      it('rejects a non-ObjectId string', async function (ctx) {
        const error = await getRejection(
          ctx.LinkedFilesHandler.promises.getSourceProject({
            source_project_id: 'not-an-object-id',
            source_entity_path: 'main.tex',
          })
        )
        expect(error?.name).to.equal('BadDataError')
        expect(ctx.ProjectGetter.promises.getProject).to.not.have.been.called
      })

      it('passes a valid ObjectId string through to getProject', async function (ctx) {
        const project = await ctx.LinkedFilesHandler.promises.getSourceProject({
          source_project_id: ctx.projectId,
          source_entity_path: 'main.tex',
        })
        expect(project).to.equal(ctx.project)
        expect(ctx.ProjectGetter.promises.getProject).to.have.been.calledWith(
          ctx.projectId
        )
      })

      it('rejects with ProjectNotFoundError when no project matches', async function (ctx) {
        ctx.ProjectGetter.promises.getProject.resolves(null)
        const error = await getRejection(
          ctx.LinkedFilesHandler.promises.getSourceProject({
            source_project_id: ctx.projectId,
            source_entity_path: 'main.tex',
          })
        )
        expect(error?.name).to.equal('ProjectNotFoundError')
      })
    })

    describe('with a v1_source_doc_id', function () {
      it('rejects a v1_source_doc_id that is not a string or number', async function (ctx) {
        const error = await getRejection(
          ctx.LinkedFilesHandler.promises.getSourceProject({
            v1_source_doc_id: { other: '1' },
            source_entity_path: 'main.tex',
          })
        )
        expect(error?.name).to.equal('BadDataError')
        expect(ctx.Project.findOne).to.not.have.been.called
      })

      it('passes a numeric id through to Project.findOne', async function (ctx) {
        ctx.Project.findOne.returns({
          exec: sinon.stub().resolves(ctx.project),
        })
        const project = await ctx.LinkedFilesHandler.promises.getSourceProject({
          v1_source_doc_id: 1234,
          source_entity_path: 'main.tex',
        })
        expect(project).to.equal(ctx.project)
        expect(ctx.Project.findOne).to.have.been.calledWith({
          'overleaf.id': 1234,
        })
      })
    })
  })

  describe('storage quota on import', function () {
    async function loadHandlerWithMocks({
      incomingBytes,
      existingBytes = 0,
      sharedHash = false,
      exceeds = false,
      upsertError = null,
    }) {
      const fsPromises = await import('node:fs/promises')
      const os = await import('node:os')
      const path = await import('node:path')
      const dir = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'lf-quota-'))
      const fsPath = path.join(dir, 'file.bin')
      await fsPromises.writeFile(fsPath, Buffer.alloc(incomingBytes))
      const StorageQuotaController = {
        isEnabled: sinon.stub().returns(true),
        reserveProjectUsage: sinon.stub().callsFake(async () => ({
          exceeded: exceeds,
          release: StorageQuotaController.releaseProjectUsage,
        })),
        releaseProjectUsage: sinon.stub().resolves(),
      }
      const upsertFile = upsertError
        ? sinon.stub().rejects(upsertError)
        : sinon.stub().resolves({ _id: 'new-file-id' })
      const FileWriter = {
        promises: {
          writeStreamToDisk: sinon.stub().resolves(fsPath),
          writeContentToDisk: sinon.stub().resolves(fsPath),
        },
      }
      const ProjectLocator = {
        promises: {
          findElement: sinon.stub().resolves({
            element: {
              fileRefs: existingBytes
                ? [{ name: 'figure.pdf', hash: 'a'.repeat(40) }]
                : [],
              docs: [],
            },
          }),
        },
      }
      const HistoryManager = {
        promises: {
          getBlobStats: sinon.stub().resolves({ totalBytes: existingBytes }),
        },
      }
      vi.resetModules()
      vi.doMock('../../../../app/src/infrastructure/FileWriter', () => ({
        default: FileWriter,
      }))
      vi.doMock('../../../../app/src/Features/Editor/EditorController', () => ({
        default: { promises: { upsertFile } },
      }))
      vi.doMock('../../../../app/src/Features/Project/ProjectLocator', () => ({
        default: ProjectLocator,
      }))
      vi.doMock('../../../../app/src/Features/Project/ProjectGetter', () => ({
        default: {
          promises: {
            getProject: sinon.stub().resolves({
              overleaf: { history: { id: 99 } },
              rootFolder: [
                {
                  fileRefs: sharedHash
                    ? [
                        { name: 'figure.pdf', hash: 'a'.repeat(40) },
                        { name: 'copy.pdf', hash: 'a'.repeat(40) },
                      ]
                    : existingBytes
                      ? [{ name: 'figure.pdf', hash: 'a'.repeat(40) }]
                      : [],
                  folders: [],
                },
              ],
            }),
          },
        },
      }))
      vi.doMock(
        '../../../../modules/storage-quota/app/src/StorageQuota.mjs',
        () => ({
          default: {
            collectFileHashes: folder =>
              (folder?.fileRefs || []).map(f => f.hash).filter(Boolean),
          },
        })
      )
      vi.doMock(
        '../../../../app/src/Features/History/HistoryManager.mjs',
        () => ({
          default: HistoryManager,
        })
      )
      vi.doMock(
        '../../../../modules/storage-quota/app/src/StorageQuotaController.mjs',
        () => ({ default: StorageQuotaController })
      )
      const handler = (await import(modulePath)).default
      return {
        handler,
        dir,
        fsPath,
        StorageQuotaController,
        FileWriter,
        upsertFile,
        cleanup: () => fsPromises.rm(dir, { recursive: true, force: true }),
      }
    }

    it('passes write options to writeStreamToDisk', async function () {
      const m = await loadHandlerWithMocks({ incomingBytes: 16 })
      const writeOptions = { maxSizeBytes: 1234 }
      try {
        await m.handler.promises.importFromStream(
          '507f1f77bcf86cd799439011',
          null,
          { provider: 'url' },
          'figure.pdf',
          '507f191e810c19729de860eb',
          'u1',
          writeOptions
        )
        sinon.assert.calledOnceWithExactly(
          m.FileWriter.promises.writeStreamToDisk,
          '507f1f77bcf86cd799439011_linked-files-handler-stream',
          null,
          writeOptions
        )
      } finally {
        await m.cleanup()
      }
    })

    it('refuses importFromStream when fetched bytes exceed quota and cleans up temp file', async function () {
      const m = await loadHandlerWithMocks({
        incomingBytes: 4096,
        exceeds: true,
      })
      try {
        const err = await getRejection(
          m.handler.promises.importFromStream(
            '507f1f77bcf86cd799439011',
            null,
            { provider: 'url' },
            'figure.pdf',
            '507f191e810c19729de860eb',
            'u1'
          )
        )
        expect(err?.name).to.equal('StorageQuotaExceededError')
        expect(
          m.StorageQuotaController.reserveProjectUsage.calledOnceWithExactly(
            '507f1f77bcf86cd799439011',
            4096
          )
        ).to.equal(true)
        expect(m.upsertFile.called).to.equal(false)
      } finally {
        await m.cleanup()
      }
    })

    it('checks only the delta when refreshing an existing linked file and allows shrinking', async function () {
      const m = await loadHandlerWithMocks({
        incomingBytes: 1000,
        existingBytes: 4000,
        exceeds: true,
      })
      try {
        const file = await m.handler.promises.importContent(
          '507f1f77bcf86cd799439011',
          'x',
          { provider: 'project_file' },
          'figure.pdf',
          '507f191e810c19729de860eb',
          'u1'
        )
        expect(file._id).to.equal('new-file-id')
        expect(m.StorageQuotaController.reserveProjectUsage.called).to.equal(
          false
        )
        expect(m.upsertFile.calledOnce).to.equal(true)
      } finally {
        await m.cleanup()
      }
    })

    it('recounts storage if upsertFile throws', async function () {
      const m = await loadHandlerWithMocks({
        incomingBytes: 2048,
        existingBytes: 512,
        upsertError: new Error('db fail'),
      })
      try {
        const err = await getRejection(
          m.handler.promises.importFromStream(
            '507f1f77bcf86cd799439011',
            null,
            { provider: 'url' },
            'figure.pdf',
            '507f191e810c19729de860eb',
            'u1'
          )
        )
        expect(err?.message).to.equal('db fail')
        expect(
          m.StorageQuotaController.releaseProjectUsage.calledOnceWithExactly(
            null
          )
        ).to.equal(true)
      } finally {
        await m.cleanup()
      }
    })

    it('recounts storage when sending a saved linked file to history fails', async function () {
      const error = new Error('document updater unavailable')
      const m = await loadHandlerWithMocks({
        incomingBytes: 2048,
        upsertError: error,
      })
      try {
        await expect(
          m.handler.promises.importContent(
            '507f1f77bcf86cd799439011',
            'file content',
            { provider: 'url' },
            'figure.pdf',
            '507f191e810c19729de860eb',
            'u1'
          )
        ).to.be.rejectedWith(error)
        sinon.assert.calledOnceWithExactly(
          m.StorageQuotaController.releaseProjectUsage,
          null
        )
      } finally {
        await m.cleanup()
      }
    })

    it('does not credit an existing linked file hash shared with another file', async function () {
      const m = await loadHandlerWithMocks({
        incomingBytes: 1000,
        existingBytes: 4000,
        sharedHash: true,
        exceeds: true,
      })
      try {
        const err = await getRejection(
          m.handler.promises.importFromStream(
            '507f1f77bcf86cd799439011',
            null,
            { provider: 'url' },
            'figure.pdf',
            '507f191e810c19729de860eb',
            'u1'
          )
        )
        expect(err?.name).to.equal('StorageQuotaExceededError')
        expect(
          m.StorageQuotaController.reserveProjectUsage.calledOnceWithExactly(
            '507f1f77bcf86cd799439011',
            1000
          )
        ).to.equal(true)
      } finally {
        await m.cleanup()
      }
    })
  })
})
