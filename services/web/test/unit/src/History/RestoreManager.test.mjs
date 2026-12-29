import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'
import OError from '@overleaf/o-error'
import Errors from '../../../../app/src/Features/Errors/Errors.js'
import tk from 'timekeeper'
import moment from 'moment'

const modulePath = '../../../../app/src/Features/History/RestoreManager'

function nestedMapWithSetToObject(m) {
  return Object.fromEntries(
    Array.from(m.entries()).map(([key, set]) => [key, Array.from(set)])
  )
}

describe('RestoreManager', function () {
  beforeEach(async function (ctx) {
    tk.freeze(Date.now()) // freeze the time for these tests

    ctx.fsPath = '/tmp/path/on/disk'
    ctx.blobStream = 'blob-stream'

    vi.doMock('../../../../app/src/Features/Errors/Errors.js', () => ({
      default: Errors,
    }))

    vi.doMock(
      '../../../../app/src/Features/History/HistoryManager.mjs',
      () => ({
        default: (ctx.HistoryManager = {
          promises: {
            getContentAtVersion: sinon.stub().resolves({
              // Raw snapshot data that will be passed to Snapshot.fromRaw
              files: {
                'main.tex': {
                  hash: 'abcdef1234567890abcdef1234567890abcdef12',
                  stringLength: 100,
                  metadata: {
                    editorId: 'test-editor',
                  },
                },
                'foo.tex': {
                  hash: 'abcdef1234567890abcdef1234567890abcdef12',
                  stringLength: 100,
                  metadata: {
                    editorId: 'test-editor',
                  },
                },
                'folder/file.tex': {
                  hash: 'abcdef1234567890abcdef1234567890abcdef12',
                  stringLength: 100,
                  metadata: {
                    editorId: 'test-editor',
                  },
                },
                'foo.png': {
                  hash: 'abcdef1234567890abcdef1234567890abcdef12',
                  stringLength: 100,
                  metadata: {
                    provider: 'bar',
                  },
                },
                'linkedFile.bib': {
                  hash: 'abcdef1234567890abcdef1234567890abcdef12',
                  stringLength: 100,
                  metadata: {
                    provider: 'mendeley',
                  },
                },
                'withMainTrue.tex': {
                  hash: 'abcdef1234567890abcdef1234567890abcdef12',
                  stringLength: 100,
                  metadata: {
                    main: true,
                  },
                },
              },
              timestamp: new Date().toISOString(),
            }),
            requestBlob: sinon.stub().resolves({ stream: ctx.blobStream }),
          },
        }),
      })
    )

    vi.doMock('../../../../app/src/infrastructure/Metrics.mjs', () => ({
      default: {
        revertFileDurationSeconds: {
          startTimer: sinon.stub().returns(sinon.stub()),
        },
        revertProjectDurationSeconds: {
          startTimer: sinon.stub().returns(sinon.stub()),
        },
      },
    }))

    vi.doMock('@overleaf/settings', () => ({
      default: {
        apis: { project_history: { url: 'http://history.example.com' } },
        fileIgnorePattern:
          '**/{{__MACOSX,.git,.texpadtmp,.R,.venv,venv}{,/**},.!(latexmkrc),*.{dvi,aux,log,toc,out,pdfsync,synctex,synctex(busy),fdb_latexmk,fls,nlo,ind,glo,gls,glg,bbl,blg,doc,docx,gz,swp}}',
        textExtensions: [
          'tex',
          'latex',
          'sty',
          'cls',
          'bst',
          'bib',
          'bibtex',
          'txt',
          'tikz',
          'mtx',
          'rtex',
          'md',
          'asy',
          'lbx',
          'bbx',
          'cbx',
          'm',
          'lco',
          'dtx',
          'ins',
          'ist',
          'def',
          'clo',
          'ldf',
          'rmd',
          'lua',
          'gv',
          'mf',
          'yml',
          'yaml',
          'lhs',
          'lean',
          'lean4',
          'hs',
          'mk',
          'xmpdata',
          'cfg',
          'rnw',
          'ltx',
          'inc',
        ],
      },
    }))

    vi.doMock('../../../../app/src/infrastructure/FileWriter', () => ({
      default: (ctx.FileWriter = {
        promises: {
          writeStreamToDisk: sinon.stub().resolves(ctx.fsPath),
          writeContentToDisk: sinon.stub().resolves(ctx.fsPath),
        },
      }),
    }))

    vi.doMock(
      '../../../../app/src/Features/Uploads/FileSystemImportManager',
      () => ({
        default: (ctx.FileSystemImportManager = {
          promises: {},
        }),
      })
    )

    vi.doMock('../../../../app/src/Features/Editor/EditorController', () => ({
      default: (ctx.EditorController = {
        promises: {},
      }),
    }))

    vi.doMock('../../../../app/src/Features/Project/ProjectLocator', () => ({
      default: (ctx.ProjectLocator = { promises: {} }),
    }))

    vi.doMock(
      '../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler',
      () => ({
        default: (ctx.DocumentUpdaterHandler = {
          promises: { flushProjectToMongo: sinon.stub().resolves() },
        }),
      })
    )

    vi.doMock('../../../../app/src/Features/Docstore/DocstoreManager', () => ({
      default: (ctx.DocstoreManager = {
        promises: { getCommentThreadIds: sinon.stub().resolves({}) },
      }),
    }))

    vi.doMock('../../../../app/src/Features/Chat/ChatApiHandler', () => ({
      default: (ctx.ChatApiHandler = { promises: {} }),
    }))

    vi.doMock('../../../../app/src/Features/Chat/ChatManager', () => ({
      default: (ctx.ChatManager = { promises: {} }),
    }))

    ctx.EditorRealTimeController = { emitToRoom: sinon.stub() }
    vi.doMock(
      '../../../../app/src/Features/Editor/EditorRealTimeController',
      () => ({
        default: ctx.EditorRealTimeController,
      })
    )

    vi.doMock('../../../../app/src/Features/Project/ProjectGetter', () => ({
      default: (ctx.ProjectGetter = { promises: {} }),
    }))

    vi.doMock(
      '../../../../app/src/Features/Project/ProjectEntityHandler',
      () => ({
        default: (ctx.ProjectEntityHandler = {
          promises: {},
        }),
      })
    )

    const lockQueues = new Map()
    const runWithLock = async (namespace, id, runner) => {
      const key = `${namespace}:${id}`
      const prev = lockQueues.get(key) || Promise.resolve()
      let release
      const next = new Promise(resolve => {
        release = resolve
      })
      lockQueues.set(key, next)
      await prev
      try {
        return await runner()
      } finally {
        release()
        if (lockQueues.get(key) === next) {
          lockQueues.delete(key)
        }
      }
    }
    vi.doMock('../../../../app/src/infrastructure/LockManager.mjs', () => ({
      default: (ctx.LockManager = {
        promises: { runWithLock },
        withTimeout: sinon.stub().returns({ promises: { runWithLock } }),
      }),
    }))

    vi.doMock(
      '../../../../modules/storage-quota/app/src/StorageQuota.mjs',
      () => ({
        default: (ctx.StorageQuota = {
          getProjectBytes: sinon.stub().resolves(0),
          collectFileHashes: folder => {
            const hashes = []
            const walk = node => {
              for (const f of node?.fileRefs || []) {
                if (f.hash) hashes.push(f.hash)
              }
              for (const child of node?.folders || []) walk(child)
            }
            walk(folder)
            return hashes
          },
        }),
      })
    )

    vi.doMock(
      '../../../../modules/storage-quota/app/src/StorageQuotaController.mjs',
      () => ({
        default: (ctx.StorageQuotaController = {
          isEnabled: sinon.stub().returns(false),
          reserveProjectUsage: sinon
            .stub()
            .callsFake(async (projectId, bytes) => ({
              exceeded: false,
              release:
                bytes > 0
                  ? () =>
                      ctx.StorageQuotaController.releaseProjectUsage(
                        projectId,
                        bytes
                      )
                  : undefined,
            })),
          releaseProjectUsage: sinon.stub().resolves(),
        }),
      })
    )

    vi.doMock('overleaf-editor-core', () => ({
      Snapshot: {
        fromRaw: sinon.stub().callsFake(snapshotData => ({
          getFile: pathname => ({
            getStringLength: sinon.stub().returns(100),
            getByteLength: sinon.stub().returns(100),
            getContent: sinon.stub().returns('foo\nbar\nbaz'),
            isEditable: sinon.stub().returns(true),
            getMetadata: sinon
              .stub()
              .returns(snapshotData?.files?.[pathname]?.metadata),
            getHash: sinon.stub().returns((ctx.hash = 'somehash')),
          }),
          getFilePathnames: sinon
            .stub()
            .returns(Object.keys(snapshotData.files || {})),
          getTimestamp: sinon
            .stub()
            .returns(
              snapshotData?.timestamp
                ? new Date(snapshotData.timestamp)
                : new Date()
            ),
        })),
      },
      getDocUpdaterCompatibleRanges: (ctx.getDocUpdaterCompatibleRanges = sinon
        .stub()
        .returns({
          changes: ctx.tracked_changes || [],
          comments: ctx.comments || [],
        })),
    }))

    ctx.RestoreManager = (await import(modulePath)).default
    ctx.user_id = 'mock-user-id'
    ctx.project_id = 'mock-project-id'
    ctx.version = 42

    // Add missing method mocks to RestoreManager
    ctx.RestoreManager.promises._getUpdatesFromHistory = sinon.stub().resolves([
      {
        toV: ctx.version,
        meta: { end_ts: new Date('2024-01-01T00:00:00.000Z') },
      },
    ])

    ctx._writeFileVersionToDisk =
      ctx.RestoreManager.promises._writeFileVersionToDisk
    ctx.RestoreManager.promises._writeFileVersionToDisk = sinon
      .stub()
      .resolves('/tmp/mock-file-path')
  })

  afterEach(function () {
    tk.reset()
    vi.resetModules()
  })

  describe('_writeFileVersionToDisk', function () {
    it('should say so when the file or the version is not in the history', async function (ctx) {
      ctx.FileWriter.promises.writeUrlToDisk = sinon
        .stub()
        .rejects(new OError('bad response from url', { statusCode: 404 }))
      await expect(
        ctx._writeFileVersionToDisk(ctx.project_id, ctx.version, 'nope.tex')
      ).to.be.rejectedWith(Errors.NotFoundError)
    })

    it('should pass on any other error', async function (ctx) {
      const err = new OError('bad response from url', { statusCode: 500 })
      ctx.FileWriter.promises.writeUrlToDisk = sinon.stub().rejects(err)
      await expect(
        ctx._writeFileVersionToDisk(ctx.project_id, ctx.version, 'foo.tex')
      ).to.be.rejectedWith(err)
    })
  })

  describe('restoreFileFromV2', function () {
    beforeEach(function (ctx) {
      ctx.RestoreManager.promises._writeFileVersionToDisk = sinon
        .stub()
        .resolves((ctx.fsPath = '/tmp/path/on/disk'))
      ctx.RestoreManager.promises._findOrCreateFolder = sinon
        .stub()
        .resolves((ctx.folder_id = 'mock-folder-id'))
      ctx.FileSystemImportManager.promises.addEntity = sinon
        .stub()
        .resolves((ctx.entity = 'mock-entity'))
    })

    describe('with a file not in a folder', function () {
      beforeEach(async function (ctx) {
        ctx.pathname = 'foo.tex'
        ctx.result = await ctx.RestoreManager.promises.restoreFileFromV2(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          ctx.pathname
        )
      })

      it('should write the file version to disk', function (ctx) {
        ctx.RestoreManager.promises._writeFileVersionToDisk
          .calledWith(ctx.project_id, ctx.version, ctx.pathname)
          .should.equal(true)
      })

      it('should find the root folder', function (ctx) {
        ctx.RestoreManager.promises._findOrCreateFolder
          .calledWith(ctx.project_id, '', ctx.user_id)
          .should.equal(true)
      })

      it('should add the entity', function (ctx) {
        ctx.FileSystemImportManager.promises.addEntity
          .calledWith(
            ctx.user_id,
            ctx.project_id,
            ctx.folder_id,
            'foo.tex',
            ctx.fsPath,
            false
          )
          .should.equal(true)
      })

      it('should return the entity', function (ctx) {
        expect(ctx.result).to.equal(ctx.entity)
      })
    })

    describe('with a file in a folder', function () {
      beforeEach(async function (ctx) {
        ctx.pathname = 'foo/bar.tex'
        await ctx.RestoreManager.promises.restoreFileFromV2(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          ctx.pathname
        )
      })

      it('should find the folder', function (ctx) {
        ctx.RestoreManager.promises._findOrCreateFolder
          .calledWith(ctx.project_id, 'foo', ctx.user_id)
          .should.equal(true)
      })

      it('should add the entity by its basename', function (ctx) {
        ctx.FileSystemImportManager.promises.addEntity
          .calledWith(
            ctx.user_id,
            ctx.project_id,
            ctx.folder_id,
            'bar.tex',
            ctx.fsPath,
            false
          )
          .should.equal(true)
      })
    })

    describe('when addEntity throws an error', function () {
      beforeEach(function (ctx) {
        ctx.pathname = 'foo.tex'
        ctx.FileSystemImportManager.promises.addEntity = sinon
          .stub()
          .rejects(new Error('Failed to add entity'))
        ctx.fsUnlink = sinon.stub().resolves()
        vi.doMock('node:fs', () => ({
          default: { promises: { unlink: ctx.fsUnlink } },
        }))
      })

      it('should clean up the temporary file and propagate the error', async function (ctx) {
        let error
        try {
          await ctx.RestoreManager.promises.restoreFileFromV2(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            ctx.pathname
          )
        } catch (err) {
          error = err
        }
        expect(error).to.exist
        expect(error.message).to.equal('Failed to add entity')
      })
    })
  })

  describe('_findOrCreateFolder', function () {
    beforeEach(async function (ctx) {
      ctx.EditorController.promises.mkdirp = sinon.stub().resolves({
        newFolders: [],
        lastFolder: { _id: (ctx.folder_id = 'mock-folder-id') },
      })
      ctx.result = await ctx.RestoreManager.promises._findOrCreateFolder(
        ctx.project_id,
        'folder/name',
        ctx.user_id
      )
    })

    it('should look up or create the folder', function (ctx) {
      ctx.EditorController.promises.mkdirp
        .calledWith(ctx.project_id, 'folder/name', ctx.user_id)
        .should.equal(true)
    })

    it('should return the folder_id', function (ctx) {
      expect(ctx.result).to.equal(ctx.folder_id)
    })
  })

  describe('_addEntityWithUniqueName', function () {
    beforeEach(function (ctx) {
      ctx.addEntityWithName = sinon.stub()
      ctx.filename = 'foo.tex'
    })

    describe('with a valid name', function () {
      beforeEach(async function (ctx) {
        ctx.addEntityWithName.resolves((ctx.entity = 'mock-entity'))
        ctx.result = await ctx.RestoreManager.promises._addEntityWithUniqueName(
          ctx.addEntityWithName,
          ctx.filename
        )
      })

      it('should add the entity', function (ctx) {
        ctx.addEntityWithName.calledWith(ctx.filename).should.equal(true)
      })

      it('should return the entity', function (ctx) {
        expect(ctx.result).to.equal(ctx.entity)
      })
    })

    describe('with a duplicate name', function () {
      beforeEach(async function (ctx) {
        ctx.addEntityWithName.rejects(new Errors.DuplicateNameError())
        ctx.addEntityWithName
          .onSecondCall()
          .resolves((ctx.entity = 'mock-entity'))
        ctx.result = await ctx.RestoreManager.promises._addEntityWithUniqueName(
          ctx.addEntityWithName,
          ctx.filename
        )
      })

      it('should try to add the entity with its original name', function (ctx) {
        ctx.addEntityWithName.calledWith('foo.tex').should.equal(true)
      })

      it('should try to add the entity with a unique name', function (ctx) {
        const date = moment(new Date()).format('Do MMM YY H:mm:ss')
        ctx.addEntityWithName
          .calledWith(`foo (Restored on ${date}).tex`)
          .should.equal(true)
      })

      it('should return the entity', function (ctx) {
        expect(ctx.result).to.equal(ctx.entity)
      })
    })
  })

  describe('revertFile', function () {
    beforeEach(function (ctx) {
      ctx.ProjectGetter.promises.getProject = sinon.stub()
      ctx.ProjectGetter.promises.getProject.withArgs(ctx.project_id).resolves({
        overleaf: { history: { rangesSupportEnabled: true } },
        rootDoc_id: 'root-doc-id',
      })
      ctx.RestoreManager.promises._findOrCreateFolder = sinon
        .stub()
        .resolves((ctx.folder_id = 'mock-folder-id'))
      ctx.FileSystemImportManager.promises.addEntity = sinon
        .stub()
        .resolves((ctx.entity = 'mock-entity'))
    })

    describe('reverting a project without ranges support', function () {
      beforeEach(function (ctx) {
        ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
          overleaf: { history: { rangesSupportEnabled: false } },
        })
      })

      it('should throw an error', async function (ctx) {
        await expect(
          ctx.RestoreManager.promises.revertFile(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            ctx.pathname
          )
        ).to.eventually.be.rejectedWith('project does not have ranges support')
      })
    })

    describe('reverting a document with ranges', function () {
      beforeEach(function (ctx) {
        ctx.pathname = 'foo.tex'
        ctx.comments = [
          {
            id: 'comment-in-other-doc',
            op: { t: 'comment-in-other-doc', p: 0, c: 'foo' },
          },
          {
            id: 'single-comment',
            op: { t: 'single-comment', p: 10, c: 'bar' },
          },
          {
            id: 'deleted-comment',
            op: { t: 'deleted-comment', p: 20, c: 'baz' },
          },
        ]
        ctx.remappedComments = [
          {
            id: 'duplicate-comment',
            op: { t: 'duplicate-comment', p: 0, c: 'foo' },
          },
          {
            id: 'single-comment',
            op: { t: 'single-comment', p: 10, c: 'bar' },
          },
        ]
        ctx.ProjectLocator.promises.findElementByPath = sinon
          .stub()
          .rejects(new Errors.NotFoundError())
        ctx.DocstoreManager.promises.getCommentThreadIds = sinon
          .stub()
          .resolves({ 'other-doc': [ctx.comments[0].op.t] })
        ctx.ChatApiHandler.promises.duplicateCommentThreads = sinon
          .stub()
          .resolves({
            newThreads: {
              'comment-in-other-doc': {
                duplicateId: 'duplicate-comment',
              },
            },
          })
        ctx.ChatApiHandler.promises.generateThreadData = sinon.stub().resolves(
          (ctx.threadData = {
            'single-comment': {
              messages: [
                {
                  content: 'message-content',
                  timestamp: '2024-01-01T00:00:00.000Z',
                  user_id: 'user-1',
                },
              ],
            },
            'duplicate-comment': {
              messages: [
                {
                  content: 'another message',
                  timestamp: '2024-01-01T00:00:00.000Z',
                  user_id: 'user-1',
                },
              ],
            },
          })
        )
        ctx.ChatManager.promises.injectUserInfoIntoThreads = sinon
          .stub()
          .resolves(ctx.threadData)

        ctx.tracked_changes = [
          {
            op: { pos: 4, i: 'bar' },
            metadata: { ts: '2024-01-01T00:00:00.000Z', user_id: 'user-1' },
          },
          {
            op: { pos: 8, d: 'qux' },
            metadata: { ts: '2024-01-01T00:00:00.000Z', user_id: 'user-2' },
          },
        ]
        ctx.getDocUpdaterCompatibleRanges.returns({
          changes: ctx.tracked_changes,
          comments: ctx.comments,
        })
        ctx.RestoreManager.promises._getUpdatesFromHistory = sinon
          .stub()
          .resolves([
            { toV: ctx.version, meta: { end_ts: (ctx.endTs = new Date()) } },
          ])
        ctx.EditorController.promises.addDocWithRanges = sinon
          .stub()
          .resolves((ctx.addedFile = { _id: 'mock-doc', type: 'doc' }))
      })

      describe('when the file did not exist in that version', function () {
        it('should say so and leave the project as it is', async function (ctx) {
          await expect(
            ctx.RestoreManager.promises._revertSingleFile(
              ctx.user_id,
              ctx.project_id,
              ctx.version,
              'folder/nope.tex',
              new Map(),
              { getFile: sinon.stub().returns(undefined) }
            )
          ).to.be.rejectedWith(Errors.NotFoundError)
          expect(ctx.RestoreManager.promises._findOrCreateFolder).not.to.have
            .been.called
        })
      })

      describe('when preparing the restored file fails', function () {
        it('keeps the live document if saving the restored document fails', async function (ctx) {
          ctx.ProjectLocator.promises.findElementByPath.resolves({
            type: 'doc',
            element: { _id: 'live-doc', name: ctx.pathname },
          })
          ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
          ctx.EditorController.promises.addDocWithRanges.rejects(
            new Error('could not save restored document')
          )

          await expect(
            ctx.RestoreManager.promises.revertFile(
              ctx.user_id,
              ctx.project_id,
              ctx.version,
              ctx.pathname
            )
          ).to.be.rejectedWith('could not save restored document')

          sinon.assert.notCalled(ctx.EditorController.promises.deleteEntity)
        })

        it('does not announce restored comments if the document could not be saved', async function (ctx) {
          ctx.EditorController.promises.addDocWithRanges.rejects(
            new Error('could not save restored document')
          )

          await expect(
            ctx.RestoreManager.promises.revertFile(
              ctx.user_id,
              ctx.project_id,
              ctx.version,
              ctx.pathname
            )
          ).to.be.rejectedWith('could not save restored document')

          sinon.assert.neverCalledWith(
            ctx.EditorRealTimeController.emitToRoom,
            ctx.project_id,
            'new-comment-threads'
          )
        })

        it('stops before changing the project if the live file lookup fails', async function (ctx) {
          const error = new Error('could not read the project')
          ctx.ProjectLocator.promises.findElementByPath.rejects(error)

          await expect(
            ctx.RestoreManager.promises.revertFile(
              ctx.user_id,
              ctx.project_id,
              ctx.version,
              ctx.pathname
            )
          ).to.be.rejectedWith(error)
          sinon.assert.notCalled(
            ctx.RestoreManager.promises._findOrCreateFolder
          )
          sinon.assert.notCalled(ctx.EditorController.promises.addDocWithRanges)
        })

        it('keeps the existing binary file if downloading the snapshot fails', async function (ctx) {
          ctx.ProjectLocator.promises.findElementByPath = sinon
            .stub()
            .resolves({ type: 'file', element: { _id: 'existing-file-id' } })
          ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
          ctx.RestoreManager.promises._writeSnapshotFileToDisk = sinon
            .stub()
            .rejects(new Error('history unavailable'))

          await expect(
            ctx.RestoreManager.promises.revertFile(
              ctx.user_id,
              ctx.project_id,
              ctx.version,
              'foo.png'
            )
          ).to.be.rejectedWith('history unavailable')
          expect(ctx.EditorController.promises.deleteEntity).not.to.have.been
            .called
        })

        it('keeps the existing doc if loading comment thread data fails', async function (ctx) {
          ctx.ProjectLocator.promises.findElementByPath = sinon
            .stub()
            .resolves({ type: 'doc', element: { _id: 'existing-doc-id' } })
          ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
          ctx.ChatApiHandler.promises.generateThreadData = sinon
            .stub()
            .rejects(new Error('chat unavailable'))

          await expect(
            ctx.RestoreManager.promises.revertFile(
              ctx.user_id,
              ctx.project_id,
              ctx.version,
              ctx.pathname
            )
          ).to.be.rejectedWith('chat unavailable')
          expect(ctx.EditorController.promises.deleteEntity).not.to.have.been
            .called
        })

        it('keeps the existing doc if duplicating comment threads fails', async function (ctx) {
          ctx.ProjectLocator.promises.findElementByPath = sinon
            .stub()
            .resolves({ type: 'doc', element: { _id: 'existing-doc-id' } })
          ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
          ctx.DocstoreManager.promises.getCommentThreadIds = sinon
            .stub()
            .resolves({ 'other-doc': [ctx.comments[0].op.t] })
          ctx.ChatApiHandler.promises.duplicateCommentThreads = sinon
            .stub()
            .rejects(new Error('chat duplicate failed'))

          await expect(
            ctx.RestoreManager.promises.revertFile(
              ctx.user_id,
              ctx.project_id,
              ctx.version,
              ctx.pathname
            )
          ).to.be.rejectedWith('chat duplicate failed')
          expect(ctx.EditorController.promises.deleteEntity).not.to.have.been
            .called
        })

        it('keeps the existing doc if resolving a comment thread fails', async function (ctx) {
          ctx.ProjectLocator.promises.findElementByPath = sinon
            .stub()
            .resolves({ type: 'doc', element: { _id: 'existing-doc-id' } })
          ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
          ctx.DocstoreManager.promises.getCommentThreadIds = sinon
            .stub()
            .resolves({})
          const comment = {
            ...ctx.comments[0],
            op: { ...ctx.comments[0].op, resolved: true },
          }
          ctx.getDocUpdaterCompatibleRanges.returns({
            changes: ctx.tracked_changes,
            comments: [comment],
          })
          ctx.ChatApiHandler.promises.generateThreadData = sinon
            .stub()
            .resolves({ [comment.op.t]: { messages: [] } })
          ctx.ChatApiHandler.promises.resolveThread = sinon
            .stub()
            .rejects(new Error('resolve failed'))

          await expect(
            ctx.RestoreManager.promises.revertFile(
              ctx.user_id,
              ctx.project_id,
              ctx.version,
              ctx.pathname
            )
          ).to.be.rejectedWith('resolve failed')
          expect(ctx.EditorController.promises.deleteEntity).not.to.have.been
            .called
        })

        it('reverts a Hindi file inside a Hindi folder', async function (ctx) {
          const hindiPath = 'अध्याय/मुख्य.tex'
          ctx.HistoryManager.promises.getContentAtVersion = sinon
            .stub()
            .resolves({
              files: {
                [hindiPath]: {
                  hash: 'abcdef1234567890abcdef1234567890abcdef12',
                  stringLength: 10,
                },
              },
              timestamp: new Date().toISOString(),
            })
          ctx.ProjectLocator.promises.findElementByPath = sinon
            .stub()
            .resolves(null)
          ctx.ChatApiHandler.promises.generateThreadData = sinon
            .stub()
            .resolves({})

          await ctx.RestoreManager.promises.revertFile(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            hindiPath
          )
          expect(
            ctx.RestoreManager.promises._findOrCreateFolder
          ).to.have.been.calledWith(ctx.project_id, 'अध्याय', ctx.user_id)
          expect(
            ctx.EditorController.promises.addDocWithRanges
          ).to.have.been.calledWith(
            ctx.project_id,
            ctx.folder_id,
            'मुख्य.tex',
            ['foo', 'bar', 'baz']
          )
        })
      })

      describe("when reverting a file that doesn't current exist", function () {
        beforeEach(async function (ctx) {
          ctx.data = await ctx.RestoreManager.promises.revertFile(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            ctx.pathname
          )
        })

        it('should flush the document before fetching ranges', function (ctx) {
          expect(
            ctx.DocumentUpdaterHandler.promises.flushProjectToMongo
          ).to.have.been.calledBefore(
            ctx.DocstoreManager.promises.getCommentThreadIds
          )
        })

        it('should import the file', function (ctx) {
          expect(
            ctx.EditorController.promises.addDocWithRanges
          ).to.have.been.calledWith(
            ctx.project_id,
            ctx.folder_id,
            'foo.tex',
            ['foo', 'bar', 'baz'],
            { changes: ctx.tracked_changes, comments: ctx.remappedComments }
          )
        })

        it('should return the created entity', function (ctx) {
          expect(ctx.data).to.deep.equal(ctx.addedFile)
        })
      })

      describe('with an existing file in the current project', function () {
        beforeEach(async function (ctx) {
          ctx.ProjectGetter.promises.getProject = sinon.stub()
          ctx.ProjectGetter.promises.getProject
            .withArgs(ctx.project_id)
            .resolves({
              overleaf: { history: { rangesSupportEnabled: true } },
              rootDoc_id: 'root-doc-id',
            })
          ctx.ProjectLocator.promises.findElementByPath = sinon
            .stub()
            .resolves({ type: 'file', element: { _id: 'mock-file-id' } })
          ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()

          ctx.data = await ctx.RestoreManager.promises.revertFile(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            ctx.pathname
          )
        })

        it('replaces the existing file as part of saving the restore', function (ctx) {
          sinon.assert.notCalled(ctx.EditorController.promises.deleteEntity)
          expect(
            ctx.EditorController.promises.addDocWithRanges.firstCall.args[7]
          ).to.deep.equal({
            replacement: { type: 'file', element: { _id: 'mock-file-id' } },
            commentThreads: ctx.threadData,
          })
        })
      })

      describe('with an existing document in the current project', function () {
        beforeEach(async function (ctx) {
          ctx.ProjectGetter.promises.getProject = sinon.stub()
          ctx.ProjectGetter.promises.getProject
            .withArgs(ctx.project_id)
            .resolves({
              overleaf: { history: { rangesSupportEnabled: true } },
              rootDoc_id: 'root-doc-id',
            })
          ctx.ProjectLocator.promises.findElementByPath = sinon
            .stub()
            .resolves({ type: 'doc', element: { _id: 'mock-file-id' } })
          ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()

          ctx.data = await ctx.RestoreManager.promises.revertFile(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            ctx.pathname
          )
        })

        it('replaces the existing document as part of saving the restore', function (ctx) {
          sinon.assert.notCalled(ctx.EditorController.promises.deleteEntity)
          expect(
            ctx.EditorController.promises.addDocWithRanges.firstCall.args[7]
          ).to.deep.equal({
            replacement: { type: 'doc', element: { _id: 'mock-file-id' } },
            commentThreads: ctx.threadData,
          })
        })

        it('should flush the document before fetching ranges', function (ctx) {
          expect(
            ctx.DocumentUpdaterHandler.promises.flushProjectToMongo
          ).to.have.been.calledBefore(
            ctx.DocstoreManager.promises.getCommentThreadIds
          )
        })

        it('should import the file', function (ctx) {
          expect(
            ctx.EditorController.promises.addDocWithRanges
          ).to.have.been.calledWith(
            ctx.project_id,
            ctx.folder_id,
            'foo.tex',
            ['foo', 'bar', 'baz'],
            { changes: ctx.tracked_changes, comments: ctx.remappedComments },
            {
              kind: 'file-restore',
              path: ctx.pathname,
              version: ctx.version,
              timestamp: new Date(ctx.endTs).toISOString(),
            }
          )
        })

        it('should return the created entity', function (ctx) {
          expect(ctx.data).to.deep.equal(ctx.addedFile)
        })
      })

      describe('with comments in same doc', function () {
        // copy of the above, addition: inject and later inspect threadIds set
        beforeEach(async function (ctx) {
          ctx.ProjectGetter.promises.getProject = sinon.stub()
          ctx.ProjectGetter.promises.getProject
            .withArgs(ctx.project_id)
            .resolves({
              overleaf: { history: { rangesSupportEnabled: true } },
              rootDoc_id: 'root-doc-id',
            })
          ctx.ProjectLocator.promises.findElementByPath = sinon
            .stub()
            .resolves({ type: 'doc', element: { _id: 'mock-file-id' } })
          ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
          ctx.ChatApiHandler.promises.generateThreadData = sinon
            .stub()
            .resolves(
              (ctx.threadData = {
                [ctx.comments[0].op.t]: {
                  messages: [
                    {
                      content: 'message',
                      timestamp: '2024-01-01T00:00:00.000Z',
                      user_id: 'user-1',
                    },
                  ],
                },
                [ctx.comments[1].op.t]: {
                  messages: [
                    {
                      content: 'other message',
                      timestamp: '2024-01-01T00:00:00.000Z',
                      user_id: 'user-1',
                    },
                  ],
                },
              })
            )

          ctx.threadIds = new Map([
            [
              'mock-file-id',
              new Set([ctx.comments[0].op.t, ctx.comments[1].op.t]),
            ],
          ])
          // Comments are updated in-place. Look up threads before reverting.
          ctx.afterThreadIds = {
            // mock-file-id removed
            [ctx.addedFile._id]: [ctx.comments[0].op.t, ctx.comments[1].op.t],
          }
          ctx.data = await ctx.RestoreManager.promises._revertSingleFile(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            ctx.pathname,
            ctx.threadIds,
            {
              getFile: sinon.stub().returns({
                getMetadata: sinon.stub().returns(undefined),
                getContent: sinon.stub().returns('foo\nbar\nbaz'),
                isEditable: sinon.stub().returns(true),
              }),
            },
            {
              origin: {
                kind: 'file-restore',
                path: 'foo.tex',
                timestamp: new Date(ctx.endTs).toISOString(),
                version: 42,
              },
            }
          )
        })

        it('should import the file with original comments minus the deleted one', function (ctx) {
          expect(
            ctx.EditorController.promises.addDocWithRanges
          ).to.have.been.calledWith(
            ctx.project_id,
            ctx.folder_id,
            'foo.tex',
            ['foo', 'bar', 'baz'],
            {
              changes: ctx.tracked_changes,
              comments: ctx.comments.slice(0, 2),
            },
            {
              kind: 'file-restore',
              path: ctx.pathname,
              version: ctx.version,
              timestamp: new Date(ctx.endTs).toISOString(),
            }
          )
        })

        it('should add the seen thread ids to the map', function (ctx) {
          expect(nestedMapWithSetToObject(ctx.threadIds)).to.deep.equal(
            ctx.afterThreadIds
          )
        })
      })

      describe('with remapped comments during revertProject', function () {
        // copy of the above, addition: inject and later inspect threadIds set
        beforeEach(async function (ctx) {
          ctx.ProjectGetter.promises.getProject = sinon.stub()
          ctx.ProjectGetter.promises.getProject
            .withArgs(ctx.project_id)
            .resolves({
              overleaf: { history: { rangesSupportEnabled: true } },
              rootDoc_id: 'root-doc-id',
            })
          ctx.ProjectLocator.promises.findElementByPath = sinon
            .stub()
            .resolves({ type: 'doc', element: { _id: 'mock-file-id' } })
          ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()

          ctx.threadIds = new Map([
            ['other-doc', new Set([ctx.comments[0].op.t])],
          ])
          // Comments are updated in-place. Look up threads before reverting.
          ctx.afterThreadIds = {
            // mock-file-id removed
            'other-doc': [ctx.comments[0].op.t],
            [ctx.addedFile._id]: [
              ctx.remappedComments[0].op.t,
              ctx.remappedComments[1].op.t,
            ],
          }
          ctx.data = await ctx.RestoreManager.promises._revertSingleFile(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            ctx.pathname,
            ctx.threadIds,
            {
              getFile: sinon.stub().returns({
                getMetadata: sinon.stub().returns(undefined),
                getContent: sinon.stub().returns('foo\nbar\nbaz'),
                isEditable: sinon.stub().returns(true),
              }),
            },
            {
              origin: {
                kind: 'file-restore',
                path: 'foo.tex',
                timestamp: new Date(ctx.endTs).toISOString(),
                version: 42,
              },
            }
          )
        })

        it('should import the file', function (ctx) {
          expect(
            ctx.EditorController.promises.addDocWithRanges
          ).to.have.been.calledWith(
            ctx.project_id,
            ctx.folder_id,
            'foo.tex',
            ['foo', 'bar', 'baz'],
            { changes: ctx.tracked_changes, comments: ctx.remappedComments },
            {
              kind: 'file-restore',
              path: ctx.pathname,
              version: ctx.version,
              timestamp: new Date(ctx.endTs).toISOString(),
            }
          )
        })

        it('should add the seen thread ids to the map', function (ctx) {
          expect(nestedMapWithSetToObject(ctx.threadIds)).to.deep.equal(
            ctx.afterThreadIds
          )
        })
      })

      describe('when restored file has the same id as root doc', function () {
        beforeEach(async function (ctx) {
          ctx.ProjectGetter.promises.getProject = sinon.stub()
          ctx.ProjectGetter.promises.getProject
            .withArgs(ctx.project_id)
            .resolves({
              overleaf: { history: { rangesSupportEnabled: true } },
              rootDoc_id: 'root-doc-id',
            })
          ctx.ProjectLocator.promises.findElementByPath = sinon
            .stub()
            .resolves({ type: 'doc', element: { _id: 'root-doc-id' } })
          ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
          ctx.EditorController.promises.addDocWithRanges = sinon
            .stub()
            .resolves((ctx.addedFile = { _id: 'new-doc-id', type: 'doc' }))

          ctx.data = await ctx.RestoreManager.promises.revertFile(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            ctx.pathname
          )
        })

        it('passes the old root to the operation that replaces it', function (ctx) {
          sinon.assert.notCalled(ctx.EditorController.promises.deleteEntity)
          expect(
            ctx.EditorController.promises.addDocWithRanges.firstCall.args[7]
          ).to.deep.equal({
            replacement: { type: 'doc', element: { _id: 'root-doc-id' } },
            commentThreads: ctx.threadData,
          })
        })

        it('should import the file', function (ctx) {
          expect(
            ctx.EditorController.promises.addDocWithRanges
          ).to.have.been.calledWith(
            ctx.project_id,
            ctx.folder_id,
            'foo.tex',
            ['foo', 'bar', 'baz'],
            { changes: ctx.tracked_changes, comments: ctx.remappedComments },
            {
              kind: 'file-restore',
              path: ctx.pathname,
              version: ctx.version,
              timestamp: new Date(ctx.endTs).toISOString(),
            }
          )
        })

        it('should return the created entity with root doc id', function (ctx) {
          expect(ctx.data).to.deep.equal(ctx.addedFile)
          expect(ctx.data._id).to.equal('new-doc-id')
        })
      })
    })

    describe('reverting a file or document with metadata', function () {
      beforeEach(function (ctx) {
        ctx.ProjectLocator.promises.findElementByPath = sinon
          .stub()
          .rejects(new Errors.NotFoundError())
        ctx.EditorController.promises.addDocWithRanges = sinon.stub()
        ctx.RestoreManager.promises._getUpdatesFromHistory = sinon
          .stub()
          .resolves([
            { toV: ctx.version, meta: { end_ts: (ctx.endTs = new Date()) } },
          ])

        ctx.EditorController.promises.upsertFile = sinon
          .stub()
          .resolves({ _id: 'mock-file-id', type: 'file' })
        ctx.EditorController.promises.addDocWithRanges = sinon
          .stub()
          .resolves((ctx.addedFile = { _id: 'mock-doc-id', type: 'doc' }))

        ctx.DocstoreManager.promises.getCommentThreadIds = sinon
          .stub()
          .resolves({})
        ctx.ChatApiHandler.promises.generateThreadData = sinon
          .stub()
          .resolves({})
        ctx.ChatManager.promises.injectUserInfoIntoThreads = sinon
          .stub()
          .resolves({})
      })

      describe('when reverting a linked file', function () {
        beforeEach(async function (ctx) {
          ctx.pathname = 'foo.png'
          ctx.result = await ctx.RestoreManager.promises.revertFile(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            ctx.pathname
          )
        })

        it('should revert it as a file', function (ctx) {
          expect(ctx.result).to.deep.equal({
            _id: 'mock-file-id',
            type: 'file',
          })
        })

        it('should upload to the project as a file', function (ctx) {
          expect(
            ctx.EditorController.promises.upsertFile
          ).to.have.been.calledWith(
            ctx.project_id,
            'mock-folder-id',
            'foo.png',
            ctx.fsPath,
            { provider: 'bar' },
            {
              kind: 'file-restore',
              path: ctx.pathname,
              version: ctx.version,
              timestamp: new Date(ctx.endTs).toISOString(),
            },
            ctx.user_id
          )
        })

        it('should not try to add a document', function (ctx) {
          expect(ctx.EditorController.promises.addDocWithRanges).to.not.have
            .been.called
        })
      })

      describe('when reverting a linked document with provider', function () {
        beforeEach(async function (ctx) {
          ctx.pathname = 'linkedFile.bib'
          ctx.result = await ctx.RestoreManager.promises.revertFile(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            ctx.pathname
          )
        })

        it('should revert it as a file', function (ctx) {
          expect(ctx.result).to.deep.equal({
            _id: 'mock-file-id',
            type: 'file',
          })
        })

        it('should upload to the project as a file', function (ctx) {
          expect(
            ctx.EditorController.promises.upsertFile
          ).to.have.been.calledWith(
            ctx.project_id,
            'mock-folder-id',
            'linkedFile.bib',
            ctx.fsPath,
            { provider: 'mendeley' },
            {
              kind: 'file-restore',
              path: ctx.pathname,
              version: ctx.version,
              timestamp: new Date(ctx.endTs).toISOString(),
            },
            ctx.user_id
          )
        })

        it('should not try to add a document', function (ctx) {
          expect(ctx.EditorController.promises.addDocWithRanges).to.not.have
            .been.called
        })
      })

      describe('when reverting a linked document with { main: true }', function () {
        beforeEach(async function (ctx) {
          ctx.pathname = 'withMainTrue.tex'
          ctx.result = await ctx.RestoreManager.promises.revertFile(
            ctx.user_id,
            ctx.project_id,
            ctx.version,
            ctx.pathname
          )
        })

        it('should revert it as a document', function (ctx) {
          expect(ctx.result).to.deep.equal({
            _id: 'mock-doc-id',
            type: 'doc',
          })
        })

        it('should not upload to the project as a file', function (ctx) {
          expect(ctx.EditorController.promises.upsertFile).to.not.have.been
            .called
        })

        it('should add the document', function (ctx) {
          expect(
            ctx.EditorController.promises.addDocWithRanges
          ).to.have.been.calledWith(
            ctx.project_id,
            ctx.folder_id,
            'withMainTrue.tex',
            ['foo', 'bar', 'baz'],
            { changes: [], comments: [] }
          )
        })
      })
    })

    describe('when reverting a binary file', function () {
      beforeEach(async function (ctx) {
        ctx.pathname = 'foo.png'
        ctx.EditorController.promises.upsertFile = sinon
          .stub()
          .resolves({ _id: 'mock-file-id', type: 'file' })
        ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
        ctx.RestoreManager.promises._getUpdatesFromHistory = sinon
          .stub()
          .resolves([{ toV: ctx.version, meta: { end_ts: Date.now() } }])
      })

      for (const type of ['file', 'doc']) {
        it(`keeps the existing ${type} when the replacement cannot be uploaded`, async function (ctx) {
          ctx.ProjectLocator.promises.findElementByPath = sinon
            .stub()
            .resolves({
              type,
              element: { _id: 'existing-file-id', name: ctx.pathname },
            })
          const error = new Error('could not upload replacement')
          ctx.EditorController.promises.upsertFile.rejects(error)

          await expect(
            ctx.RestoreManager.promises.revertFile(
              ctx.user_id,
              ctx.project_id,
              ctx.version,
              ctx.pathname
            )
          ).to.be.rejectedWith(error)
          sinon.assert.notCalled(ctx.EditorController.promises.deleteEntity)
        })
      }

      it('should return the created entity if file exists', async function (ctx) {
        ctx.ProjectLocator.promises.findElementByPath = sinon
          .stub()
          .resolves({ type: 'file', element: { _id: 'existing-file-id' } })

        const revertRes = await ctx.RestoreManager.promises.revertFile(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          ctx.pathname
        )

        expect(revertRes).to.deep.equal({ _id: 'mock-file-id', type: 'file' })
      })

      it('should return the created entity if file does not exists', async function (ctx) {
        ctx.ProjectLocator.promises.findElementByPath = sinon
          .stub()
          .rejects(new Errors.NotFoundError())

        const revertRes = await ctx.RestoreManager.promises.revertFile(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          ctx.pathname
        )

        expect(revertRes).to.deep.equal({
          _id: 'mock-file-id',
          type: 'file',
        })
      })

      it('looks up the exact path used by file replacement', async function (ctx) {
        ctx.ProjectLocator.promises.findElementByPath = sinon
          .stub()
          .rejects(new Errors.NotFoundError())

        await ctx.RestoreManager.promises.revertFile(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          ctx.pathname
        )

        sinon.assert.calledWithExactly(
          ctx.ProjectLocator.promises.findElementByPath,
          {
            project_id: ctx.project_id,
            path: 'foo.png',
            exactCaseMatch: true,
          }
        )
      })
    })
  })

  describe('revertProject', function () {
    beforeEach(function (ctx) {
      ctx.ProjectGetter.promises.getProject = sinon.stub()
      ctx.ProjectGetter.promises.getProject
        .withArgs(ctx.project_id)
        .resolves({ overleaf: { history: { rangesSupportEnabled: true } } })
      ctx.RestoreManager.promises._revertSingleFile = sinon.stub().resolves({
        _id: 'mock-doc-id',
        type: 'doc',
      })
      ctx.RestoreManager.promises._getProjectPathsAtVersion = sinon
        .stub()
        .resolves([])
      ctx.ProjectEntityHandler.promises.getAllEntities = sinon
        .stub()
        .resolves({ docs: [], files: [] })
      ctx.EditorController.promises.deleteEntityWithPath = sinon
        .stub()
        .resolves()
      ctx.RestoreManager.promises._getUpdatesFromHistory = sinon
        .stub()
        .resolves([
          { toV: ctx.version, meta: { end_ts: (ctx.end_ts = Date.now()) } },
        ])
    })

    describe('reverting a project without ranges support', function () {
      beforeEach(function (ctx) {
        ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
          overleaf: { history: { rangesSupportEnabled: false } },
        })
      })

      it('should throw an error', async function (ctx) {
        await expect(
          ctx.RestoreManager.promises.revertProject(
            ctx.user_id,
            ctx.project_id,
            ctx.version
          )
        ).to.eventually.be.rejectedWith('project does not have ranges support')
      })
    })

    describe('for a project with overlap in current files and old files', function () {
      beforeEach(async function (ctx) {
        ctx.HistoryManager.promises.getContentAtVersion = sinon
          .stub()
          .resolves({
            files: {
              'main.tex': {
                hash: 'abcdef1234567890abcdef1234567890abcdef12',
                stringLength: 100,
                metadata: {
                  editorId: 'test-editor',
                },
              },
              'figures/image.png': {
                hash: 'abcdef1234567890abcdef1234567890abcdef12',
                stringLength: 100,
                metadata: {
                  provider: 'bar',
                },
              },
              'since-deleted.tex': {
                hash: 'abcdef1234567890abcdef1234567890abcdef12',
                stringLength: 100,
                metadata: {
                  editorId: 'test-editor',
                },
              },
            },
            timestamp: new Date().toISOString(),
          })

        ctx.ProjectEntityHandler.promises.getAllEntities = sinon
          .stub()
          .resolves({
            docs: [{ path: '/main.tex' }, { path: '/new-file.tex' }],
            files: [{ path: '/figures/image.png' }],
          })

        await ctx.RestoreManager.promises.revertProject(
          ctx.user_id,
          ctx.project_id,
          ctx.version
        )
        ctx.origin = {
          kind: 'project-restore',
          version: ctx.version,
          timestamp: new Date(ctx.end_ts).toISOString(),
        }
      })

      it('should delete the old files', function (ctx) {
        expect(
          ctx.EditorController.promises.deleteEntityWithPath
        ).to.have.been.calledWith(
          ctx.project_id,
          'new-file.tex',
          ctx.origin,
          ctx.user_id
        )
      })

      it('should not delete the current files', function (ctx) {
        expect(
          ctx.EditorController.promises.deleteEntityWithPath
        ).to.not.have.been.calledWith(
          ctx.project_id,
          'main.tex',
          ctx.origin,
          ctx.user_id
        )

        expect(
          ctx.EditorController.promises.deleteEntityWithPath
        ).to.not.have.been.calledWith(
          ctx.project_id,
          'figures/image.png',
          ctx.origin,
          ctx.user_id
        )
      })

      it('should revert the old files', function (ctx) {
        expect(
          ctx.RestoreManager.promises._revertSingleFile
        ).to.have.been.calledWith(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'main.tex'
        )

        expect(
          ctx.RestoreManager.promises._revertSingleFile
        ).to.have.been.calledWith(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'figures/image.png'
        )

        expect(
          ctx.RestoreManager.promises._revertSingleFile
        ).to.have.been.calledWith(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'since-deleted.tex'
        )
      })

      it('should not revert the current files', function (ctx) {
        expect(
          ctx.RestoreManager.promises._revertSingleFile
        ).to.not.have.been.calledWith(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'new-file.tex'
        )
      })
    })
  })

  describe('storage quota checks', function () {
    it('invalidates the quota count when a later file fails', async function (ctx) {
      ctx.StorageQuotaController.isEnabled.returns(true)
      const release = sinon.stub().resolves()
      ctx.StorageQuotaController.reserveProjectUsage.resolves({
        exceeded: false,
        release,
      })
      ctx.StorageQuota.getProjectBytes.onFirstCall().resolves(10)
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
      })
      ctx.ProjectEntityHandler.promises.getAllEntities = sinon
        .stub()
        .resolves({ docs: [], files: [], folders: [] })
      const revert = sinon.stub()
      revert.onFirstCall().resolves({ _id: 'doc-1', type: 'doc' })
      revert
        .onSecondCall()
        .rejects(new Error('failed to restore the next file'))
      ctx.RestoreManager.promises._revertSingleFile = revert

      await expect(
        ctx.RestoreManager.promises.revertProject(
          ctx.user_id,
          ctx.project_id,
          ctx.version
        )
      ).to.be.rejectedWith('failed to restore the next file')

      sinon.assert.calledOnceWithExactly(release, null)
    })

    it('refuses restoreFileFromV2 when restored file exceeds project quota', async function (ctx) {
      const fsMock = {
        promises: {
          lstat: sinon.stub().resolves({ size: 2048 }),
          unlink: sinon.stub().resolves(),
        },
      }
      vi.resetModules()
      vi.doMock('node:fs', () => ({ default: fsMock }))
      const RestoreManager = (await import(modulePath)).default
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.reserveProjectUsage.resolves({
        exceeded: true,
      })
      RestoreManager.promises._writeFileVersionToDisk = sinon
        .stub()
        .resolves('/tmp/big.bin')
      RestoreManager.promises._findOrCreateFolder = sinon
        .stub()
        .resolves('folder-1')
      ctx.FileSystemImportManager.promises.addEntity = sinon.stub()

      await expect(
        RestoreManager.promises.restoreFileFromV2(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'big.bin'
        )
      ).to.be.rejectedWith(Errors.StorageQuotaExceededError)
      expect(
        ctx.StorageQuotaController.reserveProjectUsage.calledOnceWithExactly(
          ctx.project_id,
          2048
        )
      ).to.equal(true)
      expect(ctx.FileSystemImportManager.promises.addEntity.called).to.equal(
        false
      )
      expect(
        fsMock.promises.unlink.calledOnceWithExactly('/tmp/big.bin')
      ).to.equal(true)
      vi.doUnmock('node:fs')
    })

    it('refuses revertFile before deleting the existing file when growth exceeds quota', async function (ctx) {
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.reserveProjectUsage.resolves({
        exceeded: true,
      })
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
      })
      ctx.ProjectLocator.promises.findElementByPath = sinon.stub().resolves({
        type: 'doc',
        element: { _id: 'doc-1' },
      })
      ctx.DocstoreManager.promises.getDoc = sinon
        .stub()
        .resolves({ lines: ['a'] })
      ctx.EditorController.promises.mkdirp = sinon
        .stub()
        .resolves({ lastFolder: { _id: 'folder-1' } })
      ctx.EditorController.promises.deleteEntity = sinon.stub()

      await expect(
        ctx.RestoreManager.promises.revertFile(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'main.tex'
        )
      ).to.be.rejectedWith(Errors.StorageQuotaExceededError)
      // Existing content is 'a\n' (2 bytes); restored content is 'foo\nbar\nbaz' (12 bytes with newline each)
      expect(
        ctx.StorageQuotaController.reserveProjectUsage.calledOnceWithExactly(
          ctx.project_id,
          10
        )
      ).to.equal(true)
      expect(ctx.EditorController.promises.deleteEntity.called).to.equal(false)
    })

    it('refuses revertProject before modifying any file when snapshot exceeds current size plus quota', async function (ctx) {
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.reserveProjectUsage.resolves({
        exceeded: true,
      })
      ctx.StorageQuota.getProjectBytes.resolves(10)
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
      })
      ctx.RestoreManager.promises._revertSingleFile = sinon.stub()

      await expect(
        ctx.RestoreManager.promises.revertProject(
          ctx.user_id,
          ctx.project_id,
          ctx.version
        )
      ).to.be.rejectedWith(Errors.StorageQuotaExceededError)
      // 4 editable docs (12 bytes each with line endings) + 2 linked files (11 raw bytes each) = 70; delta = 70 - 10 = 60
      expect(
        ctx.StorageQuotaController.reserveProjectUsage.calledOnceWithExactly(
          ctx.project_id,
          60
        )
      ).to.equal(true)
      expect(ctx.RestoreManager.promises._revertSingleFile.called).to.equal(
        false
      )
    })

    it('does not credit an existing file blob hash that is shared with another file', async function (ctx) {
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.reserveProjectUsage.resolves({
        exceeded: true,
      })
      ctx.HistoryManager.promises.getBlobStats = sinon
        .stub()
        .resolves({ totalBytes: 500 })
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
        rootFolder: [
          {
            fileRefs: [
              { _id: 'f1', name: 'a.bin', hash: 'h1' },
              { _id: 'f2', name: 'b.bin', hash: 'h1' },
            ],
            folders: [],
          },
        ],
      })
      ctx.ProjectLocator.promises.findElementByPath = sinon.stub().resolves({
        type: 'file',
        element: { _id: 'f1', hash: 'h1' },
      })
      ctx.EditorController.promises.mkdirp = sinon
        .stub()
        .resolves({ lastFolder: { _id: 'folder-1' } })
      ctx.EditorController.promises.deleteEntity = sinon.stub()

      await expect(
        ctx.RestoreManager.promises.revertFile(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'main.tex'
        )
      ).to.be.rejectedWith(Errors.StorageQuotaExceededError)
      // Existing hash h1 is shared, so existingBytes is 0; incoming is 'foo\nbar\nbaz' (12 bytes)
      expect(
        ctx.StorageQuotaController.reserveProjectUsage.calledOnceWithExactly(
          ctx.project_id,
          12
        )
      ).to.equal(true)
      expect(ctx.EditorController.promises.deleteEntity.called).to.equal(false)
    })

    it('allows reverting a binary file to a hash already stored in the project', async function (ctx) {
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.reserveProjectUsage.resolves({
        exceeded: true,
      })
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
        rootFolder: [
          {
            fileRefs: [
              { _id: 'f1', name: 'a.bin', hash: 'h1' },
              { _id: 'f2', name: 'b.bin', hash: 'h1' },
            ],
            folders: [],
          },
        ],
      })
      ctx.ProjectLocator.promises.findElementByPath = sinon.stub().resolves({
        type: 'file',
        element: { _id: 'f1', hash: 'h1' },
      })
      ctx.EditorController.promises.mkdirp = sinon
        .stub()
        .resolves({ lastFolder: { _id: 'folder-1' } })
      ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
      ctx.EditorController.promises.upsertFile = sinon
        .stub()
        .resolves({ _id: 'f1-new' })
      ctx.RestoreManager.promises._writeSnapshotFileToDisk = sinon
        .stub()
        .resolves('/tmp/a.bin')
      const snapshot = {
        getFile: () => ({
          isEditable: () => false,
          getHash: () => 'h1',
          getMetadata: () => undefined,
          getContent: () => null,
        }),
      }

      const result = await ctx.RestoreManager.promises._revertSingleFile(
        ctx.user_id,
        ctx.project_id,
        ctx.version,
        'a.bin',
        new Map(),
        snapshot,
        { origin: { kind: 'file-restore' } }
      )

      expect(result).to.deep.equal({ _id: 'f1-new', type: 'file' })
      expect(ctx.StorageQuotaController.reserveProjectUsage.called).to.equal(
        false
      )
    })

    it('handles deeply nested existing hash, switching hashes, and empty/missing hashes safely', async function (ctx) {
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.reserveProjectUsage.resolves({
        exceeded: true,
      })
      ctx.HistoryManager.promises.getBlobStats = sinon
        .stub()
        .resolves({ totalBytes: 512 })
      let nested = {
        fileRefs: [{ _id: 'deep', name: 'd.bin', hash: 'h1' }],
        folders: [],
      }
      for (let i = 0; i < 50; i++) {
        nested = { fileRefs: [], folders: [nested] }
      }
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
        rootFolder: [nested],
      })
      ctx.ProjectLocator.promises.findElementByPath = sinon.stub().resolves({
        type: 'file',
        element: { _id: 'f1', hash: 'h2' },
      })
      ctx.EditorController.promises.mkdirp = sinon
        .stub()
        .resolves({ lastFolder: { _id: 'folder-1' } })
      ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
      ctx.EditorController.promises.upsertFile = sinon
        .stub()
        .resolves({ _id: 'f1-new' })
      ctx.RestoreManager.promises._writeSnapshotFileToDisk = sinon
        .stub()
        .resolves('/tmp/a.bin')

      // Switching a.bin (h2) to h1 already stored 50 folders deep costs 0 extra bytes.
      const res = await ctx.RestoreManager.promises._revertSingleFile(
        ctx.user_id,
        ctx.project_id,
        ctx.version,
        'a.bin',
        new Map(),
        {
          getFile: () => ({
            isEditable: () => false,
            getHash: () => 'h1',
            getMetadata: () => undefined,
            getContent: () => null,
          }),
        },
        { origin: { kind: 'file-restore' } }
      )
      expect(res).to.deep.equal({ _id: 'f1-new', type: 'file' })
      expect(ctx.StorageQuotaController.reserveProjectUsage.called).to.equal(
        false
      )

      // Empty hash and missing rootFolder do not bypass quota checking.
      ctx.ProjectGetter.promises.getProject.resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
      })
      ctx.ProjectLocator.promises.findElementByPath.resolves(null)
      await expect(
        ctx.RestoreManager.promises._revertSingleFile(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'empty.bin',
          new Map(),
          {
            getFile: () => ({
              isEditable: () => false,
              getHash: () => '',
              getByteLength: () => 256,
              getMetadata: () => undefined,
              getContent: () => null,
            }),
          },
          { origin: { kind: 'file-restore' } }
        )
      ).to.be.rejectedWith(Errors.StorageQuotaExceededError)
      expect(
        ctx.StorageQuotaController.reserveProjectUsage.calledOnceWithExactly(
          ctx.project_id,
          256
        )
      ).to.equal(true)
    })

    it('checks quota inside the lock and releases reserved space without deleting when preparing fails', async function (ctx) {
      let lockHeld = false
      const wrapped = {
        promises: {
          runWithLock: async (_ns, _id, runner) => {
            lockHeld = true
            try {
              return await runner()
            } finally {
              lockHeld = false
            }
          },
        },
      }
      vi.resetModules()
      vi.doMock('../../../../app/src/infrastructure/LockManager.mjs', () => ({
        default: {
          promises: wrapped.promises,
          withTimeout: sinon.stub().returns(wrapped),
        },
      }))
      const RestoreManager = (await import(modulePath)).default

      let quotaCheckedWhileLocked = false
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.reserveProjectUsage.callsFake(async () => {
        quotaCheckedWhileLocked = lockHeld
        return {
          exceeded: false,
          release: ctx.StorageQuotaController.releaseProjectUsage,
        }
      })
      ctx.StorageQuotaController.releaseProjectUsage = sinon.stub().resolves()
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
      })
      ctx.ProjectLocator.promises.findElementByPath = sinon
        .stub()
        .resolves({ type: 'doc', element: { _id: 'doc-1' } })
      ctx.DocstoreManager.promises.getDoc = sinon
        .stub()
        .resolves({ lines: ['a'] })
      ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
      ctx.ChatApiHandler.promises.generateThreadData = sinon
        .stub()
        .rejects(new Error('chat unavailable'))

      await expect(
        RestoreManager.promises.revertFile(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'main.tex'
        )
      ).to.be.rejectedWith('chat unavailable')

      expect(quotaCheckedWhileLocked).to.equal(true)
      expect(ctx.EditorController.promises.deleteEntity.called).to.equal(false)
      expect(
        ctx.StorageQuotaController.releaseProjectUsage.calledOnceWithExactly(
          null
        )
      ).to.equal(true)
    })

    it('checks quota inside the lock for restoreFileFromV2 and releases space on failure', async function (ctx) {
      let lockHeld = false
      const wrapped = {
        promises: {
          runWithLock: async (_ns, _id, runner) => {
            lockHeld = true
            try {
              return await runner()
            } finally {
              lockHeld = false
            }
          },
        },
      }
      const fsMock = {
        promises: {
          lstat: sinon.stub().resolves({ size: 1024 }),
          unlink: sinon.stub().resolves(),
        },
      }
      vi.resetModules()
      vi.doMock('node:fs', () => ({ default: fsMock }))
      vi.doMock('../../../../app/src/infrastructure/LockManager.mjs', () => ({
        default: {
          promises: wrapped.promises,
          withTimeout: sinon.stub().returns(wrapped),
        },
      }))
      const RestoreManager = (await import(modulePath)).default

      let quotaCheckedWhileLocked = false
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.reserveProjectUsage.callsFake(async () => {
        quotaCheckedWhileLocked = lockHeld
        return {
          exceeded: false,
          release: ctx.StorageQuotaController.releaseProjectUsage,
        }
      })
      ctx.StorageQuotaController.releaseProjectUsage = sinon.stub().resolves()
      RestoreManager.promises._writeFileVersionToDisk = sinon
        .stub()
        .resolves('/tmp/file.bin')
      RestoreManager.promises._findOrCreateFolder = sinon
        .stub()
        .rejects(new Error('folder failed'))

      await expect(
        RestoreManager.promises.restoreFileFromV2(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'file.bin'
        )
      ).to.be.rejectedWith('folder failed')

      expect(quotaCheckedWhileLocked).to.equal(true)
      expect(
        ctx.StorageQuotaController.releaseProjectUsage.calledOnceWithExactly(
          null
        )
      ).to.equal(true)
      expect(
        fsMock.promises.unlink.calledOnceWithExactly('/tmp/file.bin')
      ).to.equal(true)
      vi.doUnmock('node:fs')
    })

    it('checks quota inside the lock for revertProject and releases space on failure', async function (ctx) {
      let lockHeld = false
      const wrapped = {
        promises: {
          runWithLock: async (_ns, _id, runner) => {
            lockHeld = true
            try {
              return await runner()
            } finally {
              lockHeld = false
            }
          },
        },
      }
      vi.resetModules()
      vi.doMock('../../../../app/src/infrastructure/LockManager.mjs', () => ({
        default: {
          promises: wrapped.promises,
          withTimeout: sinon.stub().returns(wrapped),
        },
      }))
      const RestoreManager = (await import(modulePath)).default

      let quotaCheckedWhileLocked = false
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.reserveProjectUsage.callsFake(async () => {
        quotaCheckedWhileLocked = lockHeld
        return {
          exceeded: false,
          release: ctx.StorageQuotaController.releaseProjectUsage,
        }
      })
      ctx.StorageQuotaController.releaseProjectUsage = sinon.stub().resolves()
      ctx.StorageQuota.getProjectBytes.resolves(10)
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
      })
      ctx.ProjectEntityHandler.promises.getAllEntities = sinon
        .stub()
        .resolves({ docs: [], files: [], folders: [] })
      RestoreManager.promises._revertSingleFile = sinon
        .stub()
        .rejects(new Error('revert failed'))

      await expect(
        RestoreManager.promises.revertProject(
          ctx.user_id,
          ctx.project_id,
          ctx.version
        )
      ).to.be.rejectedWith('revert failed')

      expect(quotaCheckedWhileLocked).to.equal(true)
      expect(
        ctx.StorageQuotaController.releaseProjectUsage.calledOnceWithExactly(
          null
        )
      ).to.equal(true)
    })

    it('does not release space when revertFile is refused for exceeding quota', async function (ctx) {
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.reserveProjectUsage.resolves({
        exceeded: true,
      })
      ctx.StorageQuotaController.releaseProjectUsage = sinon.stub().resolves()
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
      })
      ctx.ProjectLocator.promises.findElementByPath = sinon
        .stub()
        .resolves({ type: 'doc', element: { _id: 'doc-1' } })
      ctx.DocstoreManager.promises.getDoc = sinon
        .stub()
        .resolves({ lines: ['a'] })
      ctx.EditorController.promises.deleteEntity = sinon.stub()

      await expect(
        ctx.RestoreManager.promises.revertFile(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'main.tex'
        )
      ).to.be.rejectedWith(Errors.StorageQuotaExceededError)
      expect(ctx.EditorController.promises.deleteEntity.called).to.equal(false)
      expect(ctx.StorageQuotaController.releaseProjectUsage.called).to.equal(
        false
      )
    })
  })

  describe('when two restores run at once on the same project', function () {
    it('serializes concurrent revertProject calls', async function (ctx) {
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { rangesSupportEnabled: true } },
      })
      ctx.ProjectEntityHandler.promises.getAllEntities = sinon
        .stub()
        .resolves({ docs: [], files: [] })
      ctx.HistoryManager.promises.getContentAtVersion = sinon.stub().resolves({
        files: {
          'main.tex': {
            hash: 'abcdef1234567890abcdef1234567890abcdef12',
            stringLength: 10,
          },
        },
        timestamp: new Date().toISOString(),
      })
      let active = 0
      let maxActive = 0
      ctx.RestoreManager.promises._revertSingleFile = sinon
        .stub()
        .callsFake(async () => {
          active += 1
          maxActive = Math.max(maxActive, active)
          await new Promise(resolve => setTimeout(resolve, 20))
          active -= 1
          return { _id: 'mock-doc-id', type: 'doc' }
        })

      await Promise.all([
        ctx.RestoreManager.promises.revertProject(
          ctx.user_id,
          ctx.project_id,
          1
        ),
        ctx.RestoreManager.promises.revertProject(
          ctx.user_id,
          ctx.project_id,
          2
        ),
      ])

      expect(maxActive).to.equal(1)
    })

    it('serializes revertFile with revertProject and releases the lock on error', async function (ctx) {
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { rangesSupportEnabled: true } },
      })
      ctx.ProjectEntityHandler.promises.getAllEntities = sinon
        .stub()
        .resolves({ docs: [], files: [] })
      ctx.HistoryManager.promises.getContentAtVersion = sinon.stub().resolves({
        files: {
          'main.tex': {
            hash: 'abcdef1234567890abcdef1234567890abcdef12',
            stringLength: 10,
          },
        },
        timestamp: new Date().toISOString(),
      })
      let active = 0
      let maxActive = 0
      ctx.RestoreManager.promises._revertSingleFile = sinon
        .stub()
        .callsFake(async (_u, _p, version) => {
          active += 1
          maxActive = Math.max(maxActive, active)
          await new Promise(resolve => setTimeout(resolve, 20))
          active -= 1
          if (version === 1) {
            throw new Error('boom')
          }
          return { _id: 'mock-doc-id', type: 'doc' }
        })

      const [first, second] = await Promise.allSettled([
        ctx.RestoreManager.promises.revertProject(
          ctx.user_id,
          ctx.project_id,
          1
        ),
        ctx.RestoreManager.promises.revertFile(
          ctx.user_id,
          ctx.project_id,
          2,
          'main.tex'
        ),
      ])

      expect(maxActive).to.equal(1)
      expect(first.status).to.equal('rejected')
      expect(second.status).to.equal('fulfilled')
    })

    it('does not block restores on different projects', async function (ctx) {
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { rangesSupportEnabled: true } },
      })
      ctx.ProjectEntityHandler.promises.getAllEntities = sinon
        .stub()
        .resolves({ docs: [], files: [] })
      ctx.HistoryManager.promises.getContentAtVersion = sinon.stub().resolves({
        files: {
          'main.tex': {
            hash: 'abcdef1234567890abcdef1234567890abcdef12',
            stringLength: 10,
          },
        },
        timestamp: new Date().toISOString(),
      })
      let active = 0
      let maxActive = 0
      ctx.RestoreManager.promises._revertSingleFile = sinon
        .stub()
        .callsFake(async () => {
          active += 1
          maxActive = Math.max(maxActive, active)
          await new Promise(resolve => setTimeout(resolve, 30))
          active -= 1
          return { _id: 'mock-doc-id', type: 'doc' }
        })

      await Promise.all([
        ctx.RestoreManager.promises.revertProject(ctx.user_id, 'proj-a', 1),
        ctx.RestoreManager.promises.revertProject(ctx.user_id, 'proj-b', 1),
      ])

      expect(maxActive).to.equal(2)
    })

    it('serializes restoreFileFromV2 with revertProject on the same project', async function (ctx) {
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { rangesSupportEnabled: true } },
      })
      ctx.ProjectEntityHandler.promises.getAllEntities = sinon
        .stub()
        .resolves({ docs: [], files: [] })
      ctx.HistoryManager.promises.getContentAtVersion = sinon.stub().resolves({
        files: {
          'main.tex': {
            hash: 'abcdef1234567890abcdef1234567890abcdef12',
            stringLength: 10,
          },
        },
        timestamp: new Date().toISOString(),
      })
      ctx.RestoreManager.promises._writeFileVersionToDisk = sinon
        .stub()
        .resolves('/tmp/mock-file')
      let active = 0
      let maxActive = 0
      ctx.RestoreManager.promises._revertSingleFile = sinon
        .stub()
        .callsFake(async () => {
          active += 1
          maxActive = Math.max(maxActive, active)
          await new Promise(resolve => setTimeout(resolve, 20))
          active -= 1
          return { _id: 'mock-doc-id', type: 'doc' }
        })
      ctx.RestoreManager.promises._findOrCreateFolder = sinon
        .stub()
        .callsFake(async () => {
          active += 1
          maxActive = Math.max(maxActive, active)
          await new Promise(resolve => setTimeout(resolve, 20))
          active -= 1
          return ctx.folder_id
        })
      ctx.RestoreManager.promises._addEntityWithUniqueName = sinon
        .stub()
        .resolves({ _id: 'mock-restored-id', type: 'doc' })

      await Promise.all([
        ctx.RestoreManager.promises.revertProject(
          ctx.user_id,
          ctx.project_id,
          1
        ),
        ctx.RestoreManager.promises.restoreFileFromV2(
          ctx.user_id,
          ctx.project_id,
          1,
          'main.tex'
        ),
      ])

      expect(maxActive).to.equal(1)
    })

    it('keeps a 300-file revertProject serialized with a concurrent revertFile', async function (ctx) {
      const files = {}
      for (let i = 0; i < 300; i++) {
        files[`dir/file-${i}.tex`] = {
          hash: 'abcdef1234567890abcdef1234567890abcdef12',
          stringLength: 10,
        }
      }
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { rangesSupportEnabled: true } },
      })
      ctx.ProjectEntityHandler.promises.getAllEntities = sinon
        .stub()
        .resolves({ docs: [], files: [] })
      ctx.HistoryManager.promises.getContentAtVersion = sinon.stub().resolves({
        files,
        timestamp: new Date().toISOString(),
      })
      let active = 0
      let maxActive = 0
      let projectCount = 0
      ctx.RestoreManager.promises._revertSingleFile = sinon
        .stub()
        .callsFake(async (_u, _p, version) => {
          active += 1
          maxActive = Math.max(maxActive, active)
          if (version === 1) projectCount += 1
          await Promise.resolve()
          active -= 1
          return { _id: `doc-${projectCount}`, type: 'doc' }
        })

      await Promise.all([
        ctx.RestoreManager.promises.revertProject(
          ctx.user_id,
          ctx.project_id,
          1
        ),
        ctx.RestoreManager.promises.revertFile(
          ctx.user_id,
          ctx.project_id,
          2,
          'dir/file-0.tex'
        ),
      ])

      expect(projectCount).to.equal(300)
      expect(maxActive).to.equal(1)
    })

    it('does not duplicate a doc own comments while duplicating comments shared with another doc', async function (ctx) {
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
      })
      ctx.ProjectLocator.promises.findElementByPath = sinon
        .stub()
        .resolves({ type: 'doc', element: { _id: 'existing-doc-id' } })
      ctx.DocstoreManager.promises.getCommentThreadIds = sinon.stub().resolves({
        'existing-doc-id': ['own-thread'],
        'other-doc-id': ['shared-thread'],
      })
      ctx.getDocUpdaterCompatibleRanges.returns({
        changes: [],
        comments: [
          { id: 'own-thread', op: { t: 'own-thread', c: '' } },
          { id: 'shared-thread', op: { t: 'shared-thread', c: '' } },
        ],
      })
      ctx.ChatApiHandler.promises.duplicateCommentThreads = sinon
        .stub()
        .resolves({
          newThreads: { 'shared-thread': { duplicateId: 'dup-thread' } },
        })
      ctx.ChatApiHandler.promises.generateThreadData = sinon
        .stub()
        .resolves({ 'own-thread': {}, 'dup-thread': {} })
      ctx.ChatManager.promises.injectUserInfoIntoThreads = sinon
        .stub()
        .resolves()
      ctx.EditorController.promises.deleteEntity = sinon.stub().resolves()
      ctx.RestoreManager.promises._findOrCreateFolder = sinon
        .stub()
        .resolves('folder-1')
      ctx.EditorController.promises.addDocWithRanges = sinon
        .stub()
        .resolves({ _id: 'new-doc-id' })

      await ctx.RestoreManager.promises.revertFile(
        ctx.user_id,
        ctx.project_id,
        ctx.version,
        'main.tex'
      )

      expect(
        ctx.ChatApiHandler.promises.duplicateCommentThreads
      ).to.have.been.calledOnceWithExactly(ctx.project_id, ['shared-thread'])
    })

    it('rejects a folder path before quota checks or deletion', async function (ctx) {
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.reserveProjectUsage = sinon.stub()
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
      })
      ctx.ProjectLocator.promises.findElementByPath = sinon
        .stub()
        .resolves({ type: 'folder', element: { _id: 'folder-1' } })
      ctx.RestoreManager.promises._findOrCreateFolder = sinon.stub()
      ctx.EditorController.promises.deleteEntity = sinon.stub()

      await expect(
        ctx.RestoreManager.promises.revertFile(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'some-folder'
        )
      ).to.be.rejectedWith('unexpected file type')
      expect(ctx.RestoreManager.promises._findOrCreateFolder.called).to.equal(
        false
      )
      expect(ctx.StorageQuotaController.reserveProjectUsage.called).to.equal(
        false
      )
      expect(ctx.EditorController.promises.deleteEntity.called).to.equal(false)
    })

    it('unlinks temp file and skips release when restoreFileFromV2 times out waiting for lock', async function (ctx) {
      const fsMock = {
        promises: {
          lstat: sinon.stub().resolves({ size: 512 }),
          unlink: sinon.stub().resolves(),
        },
      }
      const timeoutLock = {
        promises: {
          runWithLock: sinon.stub().rejects(new Error('Timeout')),
        },
      }
      vi.resetModules()
      vi.doMock('node:fs', () => ({ default: fsMock }))
      vi.doMock('../../../../app/src/infrastructure/LockManager.mjs', () => ({
        default: {
          promises: timeoutLock.promises,
          withTimeout: sinon.stub().returns(timeoutLock),
        },
      }))
      const RestoreManager = (await import(modulePath)).default
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.releaseProjectUsage = sinon.stub().resolves()
      RestoreManager.promises._writeFileVersionToDisk = sinon
        .stub()
        .resolves('/tmp/timed-out.bin')

      await expect(
        RestoreManager.promises.restoreFileFromV2(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'अध्याय/चित्र.png'
        )
      ).to.be.rejectedWith('Timeout')
      expect(
        fsMock.promises.unlink.calledOnceWithExactly('/tmp/timed-out.bin')
      ).to.equal(true)
      expect(ctx.StorageQuotaController.releaseProjectUsage.called).to.equal(
        false
      )
      vi.doUnmock('node:fs')
    })

    it('handles an empty 0-byte restoreFileFromV2 and releases nothing on failure', async function (ctx) {
      const fsMock = {
        promises: {
          lstat: sinon.stub().resolves({ size: 0 }),
          unlink: sinon.stub().resolves(),
        },
      }
      vi.resetModules()
      vi.doMock('node:fs', () => ({ default: fsMock }))
      const RestoreManager = (await import(modulePath)).default
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.releaseProjectUsage = sinon.stub().resolves()
      RestoreManager.promises._writeFileVersionToDisk = sinon
        .stub()
        .resolves('/tmp/empty.tex')
      RestoreManager.promises._findOrCreateFolder = sinon
        .stub()
        .rejects(new Error('boom'))

      await expect(
        RestoreManager.promises.restoreFileFromV2(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          'empty.tex'
        )
      ).to.be.rejectedWith('boom')
      expect(
        ctx.StorageQuotaController.reserveProjectUsage.calledOnceWithExactly(
          ctx.project_id,
          0
        )
      ).to.equal(true)
      expect(ctx.StorageQuotaController.releaseProjectUsage.called).to.equal(
        false
      )
      expect(
        fsMock.promises.unlink.calledOnceWithExactly('/tmp/empty.tex')
      ).to.equal(true)
      vi.doUnmock('node:fs')
    })

    it('removes a live folder before reverting a file at the same path', async function (ctx) {
      const timestamp = new Date().toISOString()
      const origin = {
        kind: 'project-restore',
        version: ctx.version,
        timestamp,
      }
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { rangesSupportEnabled: true } },
      })
      ctx.HistoryManager.promises.getContentAtVersion = sinon.stub().resolves({
        files: {
          notes: {
            hash: 'abcdef1234567890abcdef1234567890abcdef12',
            stringLength: 10,
            metadata: { editorId: 'test-editor' },
          },
        },
        timestamp,
      })
      const liveFolders = new Set(['notes'])
      ctx.ProjectEntityHandler.promises.getAllEntities = sinon
        .stub()
        .callsFake(async () => ({
          docs: liveFolders.has('notes') ? [{ path: '/notes/a.tex' }] : [],
          files: [],
          folders: liveFolders.has('notes')
            ? [{ path: '/' }, { path: '/notes' }]
            : [{ path: '/' }],
        }))
      ctx.EditorController.promises.deleteEntityWithPath = sinon
        .stub()
        .callsFake(async (_pid, path) => {
          liveFolders.delete(path)
        })
      ctx.RestoreManager.promises._revertSingleFile = sinon
        .stub()
        .callsFake(async (_u, _p, _v, pathname) => {
          if (liveFolders.has(pathname)) {
            throw new OError('unexpected file type', { type: 'folder' })
          }
          return { _id: 'notes-doc', type: 'doc' }
        })

      await ctx.RestoreManager.promises.revertProject(
        ctx.user_id,
        ctx.project_id,
        ctx.version
      )

      sinon.assert.calledOnceWithExactly(
        ctx.EditorController.promises.deleteEntityWithPath,
        ctx.project_id,
        'notes',
        origin,
        ctx.user_id
      )
      sinon.assert.callOrder(
        ctx.EditorController.promises.deleteEntityWithPath,
        ctx.RestoreManager.promises._revertSingleFile
      )
    })

    it('removes a live file before reverting a nested file beneath the same path', async function (ctx) {
      const timestamp = new Date().toISOString()
      const origin = {
        kind: 'project-restore',
        version: ctx.version,
        timestamp,
      }
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { rangesSupportEnabled: true } },
      })
      ctx.HistoryManager.promises.getContentAtVersion = sinon.stub().resolves({
        files: {
          'notes/a.tex': {
            hash: 'abcdef1234567890abcdef1234567890abcdef12',
            stringLength: 10,
            metadata: { editorId: 'test-editor' },
          },
        },
        timestamp,
      })
      let hasLiveNotesFile = true
      ctx.ProjectEntityHandler.promises.getAllEntities = sinon
        .stub()
        .callsFake(async () => ({
          docs: hasLiveNotesFile ? [{ path: '/notes' }] : [],
          files: [],
          folders: [{ path: '/' }],
        }))
      ctx.EditorController.promises.deleteEntityWithPath = sinon
        .stub()
        .callsFake(async (_pid, path) => {
          if (path === 'notes') hasLiveNotesFile = false
        })
      ctx.RestoreManager.promises._revertSingleFile = sinon
        .stub()
        .callsFake(async (_u, _p, _v, pathname) => {
          if (pathname === 'notes/a.tex' && hasLiveNotesFile) {
            throw new Errors.NotFoundError('entity not found')
          }
          return { _id: 'a-doc', type: 'doc' }
        })

      await ctx.RestoreManager.promises.revertProject(
        ctx.user_id,
        ctx.project_id,
        ctx.version
      )

      sinon.assert.calledOnceWithExactly(
        ctx.EditorController.promises.deleteEntityWithPath,
        ctx.project_id,
        'notes',
        origin,
        ctx.user_id
      )
      sinon.assert.callOrder(
        ctx.EditorController.promises.deleteEntityWithPath,
        ctx.RestoreManager.promises._revertSingleFile
      )
    })

    it('passes exactCaseMatch when restoring a file into a folder', async function (ctx) {
      ctx.RestoreManager.promises._writeFileVersionToDisk = sinon
        .stub()
        .resolves('/tmp/plot.png')
      ctx.RestoreManager.promises._findOrCreateFolder = sinon
        .stub()
        .resolves('figs-lower-id')
      ctx.FileSystemImportManager.promises.addEntity = sinon
        .stub()
        .resolves({ _id: 'restored-plot', type: 'file' })

      await ctx.RestoreManager.promises.restoreFileFromV2(
        ctx.user_id,
        ctx.project_id,
        ctx.version,
        'figs/plot.png'
      )

      sinon.assert.calledOnceWithExactly(
        ctx.RestoreManager.promises._findOrCreateFolder,
        ctx.project_id,
        'figs',
        ctx.user_id,
        { exactCaseMatch: true }
      )
    })

    it('reverts a deeply nested Hindi path and releases binary delta without deleting on download failure', async function (ctx) {
      const longHindiPath = 'अध्याय/'.repeat(10) + 'चित्र.png'
      ctx.StorageQuotaController.isEnabled.returns(true)
      ctx.StorageQuotaController.releaseProjectUsage = sinon.stub().resolves()
      ctx.HistoryManager.promises.getBlobStats = sinon
        .stub()
        .callsFake(async (_id, hashes) => ({
          totalBytes: hashes[0] === 'new-hash' ? 900 : 300,
        }))
      ctx.HistoryManager.promises.getContentAtVersion = sinon.stub().resolves({
        files: { [longHindiPath]: { hash: 'new-hash', stringLength: 0 } },
        timestamp: new Date().toISOString(),
      })
      ctx.ProjectGetter.promises.getProject = sinon.stub().resolves({
        overleaf: { history: { id: 7, rangesSupportEnabled: true } },
        rootFolder: [
          {
            fileRefs: [{ _id: 'f1', name: 'चित्र.png', hash: 'old-hash' }],
            folders: [],
          },
        ],
      })
      ctx.ProjectLocator.promises.findElementByPath = sinon.stub().resolves({
        type: 'file',
        element: { _id: 'f1', hash: 'old-hash' },
      })
      ctx.EditorController.promises.deleteEntity = sinon.stub()
      ctx.RestoreManager.promises._writeSnapshotFileToDisk = sinon
        .stub()
        .rejects(new Error('blob gone'))
      const Snapshot = (await import('overleaf-editor-core')).Snapshot
      Snapshot.fromRaw.callsFake(() => ({
        getFile: () => ({
          isEditable: () => false,
          getHash: () => 'new-hash',
          getMetadata: () => undefined,
          getContent: () => null,
        }),
        getFilePathnames: () => [longHindiPath],
        getTimestamp: () => new Date(),
      }))

      await expect(
        ctx.RestoreManager.promises.revertFile(
          ctx.user_id,
          ctx.project_id,
          ctx.version,
          longHindiPath
        )
      ).to.be.rejectedWith('blob gone')
      expect(
        ctx.StorageQuotaController.reserveProjectUsage.calledOnceWithExactly(
          ctx.project_id,
          600
        )
      ).to.equal(true)
      expect(ctx.EditorController.promises.deleteEntity.called).to.equal(false)
      expect(
        ctx.StorageQuotaController.releaseProjectUsage.calledOnceWithExactly(
          ctx.project_id,
          600
        )
      ).to.equal(true)
    })
  })
})
