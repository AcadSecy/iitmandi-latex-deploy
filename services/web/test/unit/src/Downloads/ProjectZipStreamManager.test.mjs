import { beforeEach, describe, it, vi } from 'vitest'
// TODO: This file was created by bulk-decaffeinate.
// Fix any style issues and re-enable lint.
/*
 * decaffeinate suggestions:
 * DS101: Remove unnecessary use of Array.from
 * DS102: Remove unnecessary code created because of implicit returns
 * DS201: Simplify complex destructure assignments
 * DS205: Consider reworking code to avoid use of IIFEs
 * Full docs: https://github.com/decaffeinate/decaffeinate/blob/master/docs/suggestions.md
 */
import sinon from 'sinon'
import { PassThrough, Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { promisify } from 'node:util'
const modulePath =
  '../../../../app/src/Features/Downloads/ProjectZipStreamManager.mjs'

describe('ProjectZipStreamManager', function () {
  beforeEach(async function (ctx) {
    ctx.project_id = 'project-id-123'
    ctx.callback = sinon.stub()
    ctx.archive = {
      on() {},
      append: sinon.stub(),
    }
    ctx.logger = {
      error: sinon.stub(),
      info: sinon.stub(),
      warn: sinon.stub(),
      debug: sinon.stub(),
    }

    vi.doMock('archiver', () => ({
      default: (ctx.archiver = sinon.stub().returns(ctx.archive)),
    }))

    vi.doMock('@overleaf/logger', () => ({
      default: ctx.logger,
    }))

    vi.doMock(
      '../../../../app/src/Features/Project/ProjectEntityHandler',
      () => ({
        default: (ctx.ProjectEntityHandler = {}),
      })
    )

    vi.doMock(
      '../../../../app/src/Features/History/HistoryManager.mjs',
      () => ({
        default: (ctx.HistoryManager = {
          flushProject: sinon.stub().yields(null),
        }),
      })
    )

    vi.doMock('../../../../app/src/Features/Project/ProjectGetter', () => ({
      default: (ctx.ProjectGetter = {}),
    }))

    vi.doMock(
      '../../../../app/src/Features/FileStore/FileStoreHandler',
      () => ({
        default: (ctx.FileStoreHandler = {}),
      })
    )

    ctx.ProjectZipStreamManager = (await import(modulePath)).default
  })

  describe('createZipStreamForMultipleProjects', function () {
    it('closes the ZIP if finalization fails', async function (ctx) {
      const error = new Error('failed to finalize ZIP')
      const finalized = Promise.withResolvers()
      finalized.promise.catch(() => {})
      ctx.archive.finalize = sinon.stub().returns(finalized.promise)
      ctx.archive.destroy = sinon.stub()

      ctx.ProjectZipStreamManager.createZipStreamForMultipleProjects(
        [],
        false,
        ctx.callback
      )
      finalized.reject(error)
      await finalized.promise.catch(() => {})

      sinon.assert.calledOnceWithExactly(ctx.archive.destroy, error)
    })

    it('destroys an inner ZIP that closes early before going on to the next project', async function (ctx) {
      const stream = new PassThrough()
      ctx.archive.finalize = sinon.stub().resolves()
      ctx.ProjectGetter.getProject = sinon.stub().yields(null, { name: 'One' })
      ctx.ProjectZipStreamManager.createZipStreamForProject = sinon
        .stub()
        .onFirstCall()
        .yields(null, stream)
        .onSecondCall()
        .callsFake((_id, _fromHistory, _historyId, callback) => {
          stream.destroyed.should.equal(true)
          callback(null, Readable.from(['next project']))
        })

      ctx.ProjectZipStreamManager.createZipStreamForMultipleProjects(
        ['first', 'second'],
        true,
        ctx.callback
      )
      const closed = new Promise(resolve => stream.once('close', resolve))
      stream.destroy()
      await closed

      stream.destroyed.should.equal(true)
      sinon.assert.calledTwice(ctx.ProjectGetter.getProject)
      sinon.assert.calledWith(
        ctx.archive.append,
        sinon.match('This project could not be added'),
        { name: 'One - not downloaded.txt' }
      )
    })

    describe('successfully', function () {
      beforeEach(async function (ctx) {
        await new Promise(resolve => {
          ctx.project_ids = ['project-1', 'project-2']
          ctx.zip_streams = {
            'project-1': new PassThrough(),
            'project-2': new PassThrough(),
          }

          ctx.project_names = {
            'project-1': 'Project One Name',
            'project-2': 'Project Two Name',
          }

          ctx.ProjectZipStreamManager.createZipStreamForProject = (
            projectId,
            zipFromHistory,
            historyId,
            callback
          ) => {
            callback(null, ctx.zip_streams[projectId])
            setTimeout(() => {
              return ctx.zip_streams[projectId].emit('end')
            })
            return 0
          }
          sinon.spy(ctx.ProjectZipStreamManager, 'createZipStreamForProject')

          ctx.ProjectGetter.getProject = (projectId, fields, callback) => {
            return callback(null, {
              name: ctx.project_names[projectId],
              overleaf: { history: { id: 123 } },
            })
          }
          sinon.spy(ctx.ProjectGetter, 'getProject')

          ctx.ProjectZipStreamManager.createZipStreamForMultipleProjects(
            ctx.project_ids,
            false,
            (...args) => {
              return ctx.callback(...Array.from(args || []))
            }
          )

          return (ctx.archive.finalize = async () => resolve())
        })
      })

      it('should create a zip archive', function (ctx) {
        return ctx.archiver.calledWith('zip').should.equal(true)
      })

      it('should return a stream before any processing is done', function (ctx) {
        ctx.callback
          .calledWith(sinon.match.falsy, ctx.archive)
          .should.equal(true)
        return ctx.callback
          .calledBefore(ctx.ProjectZipStreamManager.createZipStreamForProject)
          .should.equal(true)
      })

      it('should get a zip stream for all of the projects', function (ctx) {
        return Array.from(ctx.project_ids).map(projectId =>
          ctx.ProjectZipStreamManager.createZipStreamForProject
            .calledWith(projectId)
            .should.equal(true)
        )
      })

      it('should get the names of each project', function (ctx) {
        return Array.from(ctx.project_ids).map(projectId =>
          ctx.ProjectGetter.getProject
            .calledWith(projectId, { name: true, 'overleaf.history.id': true })
            .should.equal(true)
        )
      })

      it('should add all of the projects to the zip', function (ctx) {
        return Array.from(ctx.project_ids).map(projectId =>
          ctx.archive.append
            .calledWith(sinon.match.instanceOf(PassThrough), {
              name: ctx.project_names[projectId] + '.zip',
            })
            .should.equal(true)
        )
      })
    })

    describe('with a project not existing', function () {
      beforeEach(async function (ctx) {
        await new Promise(resolve => {
          ctx.project_ids = ['project-1', 'wrong-id']
          ctx.project_names = {
            'project-1': 'Project One Name',
          }
          ctx.zip_streams = {
            'project-1': new PassThrough(),
          }

          ctx.ProjectZipStreamManager.createZipStreamForProject = (
            projectId,
            zipFromHistory,
            historyId,
            callback
          ) => {
            callback(null, ctx.zip_streams[projectId])
            setTimeout(() => {
              ctx.zip_streams[projectId].emit('end')
            })
          }
          sinon.spy(ctx.ProjectZipStreamManager, 'createZipStreamForProject')

          ctx.ProjectGetter.getProject = (projectId, fields, callback) => {
            const name = ctx.project_names[projectId]
            callback(
              null,
              name ? { name, overleaf: { history: { id: 123 } } } : undefined
            )
          }
          sinon.spy(ctx.ProjectGetter, 'getProject')

          ctx.ProjectZipStreamManager.createZipStreamForMultipleProjects(
            ctx.project_ids,
            false,
            ctx.callback
          )

          ctx.archive.finalize = async () => resolve()
        })
      })

      it('should create a zip archive', function (ctx) {
        ctx.archiver.calledWith('zip').should.equal(true)
      })

      it('should return a stream before any processing is done', function (ctx) {
        ctx.callback
          .calledWith(sinon.match.falsy, ctx.archive)
          .should.equal(true)
        ctx.callback
          .calledBefore(ctx.ProjectZipStreamManager.createZipStreamForProject)
          .should.equal(true)
      })

      it('should get the names of each project', function (ctx) {
        ctx.project_ids.map(projectId =>
          ctx.ProjectGetter.getProject
            .calledWith(projectId, { name: true, 'overleaf.history.id': true })
            .should.equal(true)
        )
      })

      it('should get a zip stream only for the existing project', function (ctx) {
        ctx.ProjectZipStreamManager.createZipStreamForProject
          .calledWith('project-1')
          .should.equal(true)
        ctx.ProjectZipStreamManager.createZipStreamForProject
          .calledWith('wrong-id')
          .should.equal(false)
      })

      it('should only add the existing project to the zip', function (ctx) {
        sinon.assert.calledOnce(ctx.archive.append)
        ctx.archive.append
          .calledWith(sinon.match.instanceOf(PassThrough), {
            name: ctx.project_names['project-1'] + '.zip',
          })
          .should.equal(true)
      })
    })
  })

  describe('createZipStreamForProject', function () {
    describe('successfully', function () {
      beforeEach(function (ctx) {
        ctx.ProjectZipStreamManager.addAllDocsToArchive = sinon
          .stub()
          .callsArg(3)
        ctx.ProjectZipStreamManager.addAllFilesToArchive = sinon
          .stub()
          .callsArg(3)
        ctx.archive.finalize = sinon.stub().resolves()
        return ctx.ProjectZipStreamManager.createZipStreamForProject(
          ctx.project_id,
          false,
          123,
          ctx.callback
        )
      })

      it('should create a zip archive', function (ctx) {
        return ctx.archiver.calledWith('zip').should.equal(true)
      })

      it('should return a stream before any processing is done', function (ctx) {
        ctx.callback
          .calledWith(sinon.match.falsy, ctx.archive)
          .should.equal(true)
        ctx.callback
          .calledBefore(ctx.ProjectZipStreamManager.addAllDocsToArchive)
          .should.equal(true)
        return ctx.callback
          .calledBefore(ctx.ProjectZipStreamManager.addAllFilesToArchive)
          .should.equal(true)
      })

      it('should add all of the project docs to the zip', function (ctx) {
        return ctx.ProjectZipStreamManager.addAllDocsToArchive
          .calledWith(ctx.project_id, ctx.archive)
          .should.equal(true)
      })

      it('should add all of the project files to the zip', function (ctx) {
        return ctx.ProjectZipStreamManager.addAllFilesToArchive
          .calledWith(ctx.project_id, ctx.archive)
          .should.equal(true)
      })

      it('should finalise the stream', function (ctx) {
        return ctx.archive.finalize.called.should.equal(true)
      })

      it('should add nothing else to the zip', function (ctx) {
        ctx.archive.append.should.not.have.been.called
      })
    })

    describe('with an error adding docs', function () {
      beforeEach(function (ctx) {
        ctx.ProjectZipStreamManager.addAllDocsToArchive = sinon
          .stub()
          .callsArgWith(3, new Error('something went wrong'))
        ctx.ProjectZipStreamManager.addAllFilesToArchive = sinon
          .stub()
          .callsArg(3)
        ctx.archive.finalize = sinon.stub().resolves()
        ctx.ProjectZipStreamManager.createZipStreamForProject(
          ctx.project_id,
          false,
          123,
          ctx.callback
        )
      })

      it('should log out an error', function (ctx) {
        return ctx.logger.error
          .calledWith(sinon.match.any, 'error adding docs to zip stream')
          .should.equal(true)
      })

      it('should continue with the process', function (ctx) {
        ctx.ProjectZipStreamManager.addAllDocsToArchive.called.should.equal(
          true
        )
        ctx.ProjectZipStreamManager.addAllFilesToArchive.called.should.equal(
          true
        )
        return ctx.archive.finalize.called.should.equal(true)
      })

      it('should say in the zip that the text files are missing', function (ctx) {
        ctx.archive.append.should.have.been.calledOnceWith(
          sinon.match('the text files'),
          { name: 'Some files - not downloaded.txt' }
        )
        ctx.archive.append.calledBefore(ctx.archive.finalize).should.equal(true)
      })
    })

    describe('with an error adding files', function () {
      beforeEach(function (ctx) {
        ctx.ProjectZipStreamManager.addAllDocsToArchive = sinon
          .stub()
          .callsArg(3)
        ctx.ProjectZipStreamManager.addAllFilesToArchive = sinon
          .stub()
          .callsArgWith(3, new Error('something went wrong'))
        ctx.archive.finalize = sinon.stub().resolves()
        return ctx.ProjectZipStreamManager.createZipStreamForProject(
          ctx.project_id,
          false,
          123,
          ctx.callback
        )
      })

      it('should log out an error', function (ctx) {
        return ctx.logger.error
          .calledWith(sinon.match.any, 'error adding files to zip stream')
          .should.equal(true)
      })

      it('should continue with the process', function (ctx) {
        ctx.ProjectZipStreamManager.addAllDocsToArchive.called.should.equal(
          true
        )
        ctx.ProjectZipStreamManager.addAllFilesToArchive.called.should.equal(
          true
        )
        return ctx.archive.finalize.called.should.equal(true)
      })
    })

    describe('with files that can not be read', function () {
      beforeEach(function (ctx) {
        ctx.ProjectZipStreamManager.addAllDocsToArchive = sinon
          .stub()
          .callsArg(3)
        ctx.ProjectZipStreamManager.addAllFilesToArchive = sinon
          .stub()
          .callsArgWith(3, null, ['figs/a.png', 'b.pdf'])
        ctx.archive.finalize = sinon.stub().resolves()
        ctx.ProjectZipStreamManager.createZipStreamForProject(
          ctx.project_id,
          false,
          123,
          ctx.callback
        )
      })

      it('should name them in the zip', function (ctx) {
        ctx.archive.append.should.have.been.calledOnceWith(
          sinon.match('figs/a.png\nb.pdf\n'),
          { name: 'Some files - not downloaded.txt' }
        )
        ctx.archive.finalize.should.have.been.calledOnce
      })
    })
  })

  describe('addAllDocsToArchive', function () {
    beforeEach(async function (ctx) {
      await new Promise(resolve => {
        ctx.docs = {
          '/main.tex': {
            lines: [
              '\\documentclass{article}',
              '\\begin{document}',
              'Hello world',
              '\\end{document}',
            ],
          },
          '/chapters/chapter1.tex': {
            lines: ['chapter1', 'content'],
          },
        }
        ctx.ProjectEntityHandler.getAllDocs = sinon
          .stub()
          .callsArgWith(1, null, ctx.docs)
        return ctx.ProjectZipStreamManager.addAllDocsToArchive(
          ctx.project_id,
          ctx.archive,
          error => {
            ctx.callback(error)
            return resolve()
          }
        )
      })
    })

    it('should get the docs for the project', function (ctx) {
      return ctx.ProjectEntityHandler.getAllDocs
        .calledWith(ctx.project_id)
        .should.equal(true)
    })

    it('should add each doc to the archive', function (ctx) {
      return (() => {
        const result = []
        for (let path in ctx.docs) {
          const doc = ctx.docs[path]
          path = path.slice(1) // remove "/"
          result.push(
            ctx.archive.append
              .calledWith(doc.lines.join('\n'), { name: path })
              .should.equal(true)
          )
        }
        return result
      })()
    })
  })

  describe('addAllFilesToArchive', function () {
    beforeEach(async function (ctx) {
      ctx.files = {
        '/image.png': {
          _id: 'file-id-1',
          hash: 'abc',
        },
        '/folder/picture.png': {
          _id: 'file-id-2',
          hash: 'def',
        },
      }
      ctx.streams = {
        abc: Readable.from(['picture 1']),
        def: Readable.from(['picture 2']),
      }
      ctx.ProjectEntityHandler.getAllFiles = sinon
        .stub()
        .callsArgWith(1, null, ctx.files)
      ctx.HistoryManager.requestBlobWithProjectId = (
        projectId,
        hash,
        callback
      ) => {
        return callback(null, { stream: ctx.streams[hash] })
      }
      sinon.spy(ctx.HistoryManager, 'requestBlobWithProjectId')
      ctx.archive.append = sinon.spy((stream, { name }) => {
        ctx.added[name] = text(stream)
      })
      ctx.added = {}
      ctx.addAllFiles = () =>
        promisify(ctx.ProjectZipStreamManager.addAllFilesToArchive)(
          ctx.project_id,
          ctx.archive
        )
      ctx.missing = await ctx.addAllFiles()
    })

    it('should get the files for the project', function (ctx) {
      return ctx.ProjectEntityHandler.getAllFiles
        .calledWith(ctx.project_id)
        .should.equal(true)
    })

    it('should get a stream for each file', function (ctx) {
      for (const path in ctx.files) {
        const file = ctx.files[path]

        ctx.HistoryManager.requestBlobWithProjectId
          .calledWith(ctx.project_id, file.hash)
          .should.equal(true)
      }
    })

    it('should add each file to the archive', async function (ctx) {
      Object.keys(ctx.added).should.have.members([
        'image.png',
        'folder/picture.png',
      ])
      ;(await ctx.added['image.png']).should.equal('picture 1')
      ;(await ctx.added['folder/picture.png']).should.equal('picture 2')
      ctx.missing.should.deep.equal([])
    })

    describe('when some files can not be read', function () {
      beforeEach(function (ctx) {
        ctx.added = {}
        for (let i = 1; i <= 8; i++) {
          ctx.files[`/ok-${i}.png`] = { _id: `ok-${i}`, hash: `ok-${i}` }
        }
      })

      it('should add the others when one is not there', async function (ctx) {
        ctx.HistoryManager.requestBlobWithProjectId = (_id, hash, callback) =>
          hash === 'abc'
            ? callback(new Error('not found'))
            : callback(null, { stream: Readable.from([hash]) })

        const missing = await ctx.addAllFiles()

        missing.should.deep.equal(['image.png'])
        Object.keys(ctx.added).should.have.length(9)
      })

      it('should add the others when one breaks off', async function (ctx) {
        ctx.HistoryManager.requestBlobWithProjectId = (_id, hash, callback) => {
          const stream = new PassThrough()
          callback(null, { stream })
          stream.write(hash)
          if (hash === 'abc') {
            setImmediate(() => stream.destroy(new Error('connection lost')))
          } else {
            stream.end()
          }
        }

        const missing = await ctx.addAllFiles()

        missing.should.deep.equal(['image.png'])
        Object.keys(ctx.added).should.have.length(10)
        ;(await ctx.added['ok-8.png']).should.equal('ok-8')
      })

      it('should add the others when one emits error and keeps writing', async function (ctx) {
        ctx.HistoryManager.requestBlobWithProjectId = (_id, hash, callback) => {
          const stream = new PassThrough()
          callback(null, { stream })
          stream.write(hash)
          if (hash === 'abc') {
            setImmediate(() => {
              stream.emit('error', new Error('connection reset'))
              stream.write('late chunk')
              stream.end()
            })
          } else {
            stream.end()
          }
        }

        const missing = await ctx.addAllFiles()

        missing.should.deep.equal(['image.png'])
        Object.keys(ctx.added).should.have.length(10)
        ;(await ctx.added['image.png']).should.equal('abc')
        ;(await ctx.added['ok-8.png']).should.equal('ok-8')
      })

      it('should add the others when a file stream is missing', async function (ctx) {
        ctx.HistoryManager.requestBlobWithProjectId = (_id, hash, callback) =>
          hash === 'abc'
            ? callback(null, {})
            : callback(null, { stream: Readable.from([hash]) })

        const missing = await ctx.addAllFiles()

        missing.should.deep.equal(['image.png'])
        Object.keys(ctx.added).should.have.length(9)
      })
    })
  })
})
