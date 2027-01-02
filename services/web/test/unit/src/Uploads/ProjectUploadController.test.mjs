// TODO: This file was created by bulk-decaffeinate.
// Fix any style issues and re-enable lint.
/*
 * decaffeinate suggestions:
 * DS206: Consider reworking classes to avoid initClass
 * Full docs: https://github.com/decaffeinate/decaffeinate/blob/master/docs/suggestions.md
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'
import Path from 'node:path'
import MockRequest from '../helpers/MockRequest.mjs'
import MockResponse from '../helpers/MockResponse.mjs'
import ArchiveErrors from '../../../../app/src/Features/Uploads/ArchiveErrors.mjs'
import {
  InvalidParamsError,
  InvalidRequestError,
  setReqValidationModeForTests,
} from '@overleaf/validation-tools'
import { asZodError } from '@overleaf/validation-tools/testUtils.js'
import {
  FileTooLargeError,
  DocumentConversionError,
  TooManyFilesError,
  DuplicateNameError,
} from '../../../../app/src/Features/Errors/Errors.js'

vi.mock('../../../../app/src/Features/Errors/Errors.js', () =>
  vi.importActual('../../../../app/src/Features/Errors/Errors.js')
)

const modulePath =
  '../../../../app/src/Features/Uploads/ProjectUploadController.mjs'

// A minimal but schema-valid multer file object (zz.uploadedFile()), keyed
// off the temp path used throughout these tests.
function uploadedFile(path) {
  return {
    fieldname: 'qqfile',
    originalname: Path.basename(path),
    encoding: '7bit',
    mimetype: 'application/octet-stream',
    size: 1234,
    destination: Path.dirname(path),
    filename: Path.basename(path),
    path,
  }
}

describe('ProjectUploadController', function () {
  beforeEach(async function (ctx) {
    let Timer
    ctx.req = new MockRequest(vi)
    ctx.res = new MockResponse(vi)
    ctx.user_id = 'user-id-123'
    ctx.metrics = {
      Timer: (Timer = (function () {
        Timer = class Timer {
          static initClass() {
            this.prototype.done = sinon.stub()
          }
        }
        Timer.initClass()
        return Timer
      })()),
    }
    ctx.SessionManager = {
      getLoggedInUserId: sinon.stub().returns(ctx.user_id),
    }
    ctx.ProjectLocator = {
      promises: {},
    }
    ctx.EditorController = {
      promises: {},
    }
    ctx.ProjectOptionsHandler = {
      promises: {
        setCompiler: sinon.stub().resolves(),
      },
    }
    ctx.DocumentConversionManager = {
      promises: {
        convertDocumentToLaTeXZipArchive: sinon.stub(),
      },
    }

    vi.doMock('../../../../app/src/infrastructure/Multer.mjs', async () => ({
      ...(await vi.importActual(
        '../../../../app/src/infrastructure/Multer.mjs'
      )),
      multer: { MulterError: class MulterError extends Error {} },
      multerUploadHandler: sinon.stub().returns({ single: sinon.stub() }),
    }))

    vi.doMock('@overleaf/settings', () => ({
      default: { path: {} },
    }))

    vi.doMock(
      '../../../../app/src/Features/Uploads/ProjectUploadManager',
      () => ({
        default: (ctx.ProjectUploadManager = { promises: {} }),
      })
    )

    vi.doMock(
      '../../../../app/src/Features/Uploads/FileSystemImportManager',
      () => ({
        default: (ctx.FileSystemImportManager = {}),
      })
    )

    ctx.ProjectImport = { importProject: sinon.stub() }
    vi.doMock(
      '../../../../modules/project-import/app/src/ProjectImport.mjs',
      () => ({ default: ctx.ProjectImport })
    )

    vi.doMock('@overleaf/metrics', () => ({
      default: ctx.metrics,
    }))

    vi.doMock(
      '../../../../app/src/Features/Authentication/SessionManager',
      () => ({
        default: ctx.SessionManager,
      })
    )

    vi.doMock(
      '../../../../app/src/Features/Uploads/ArchiveErrors',
      () => ArchiveErrors
    )

    vi.doMock('../../../../app/src/Features/Project/ProjectLocator', () => ({
      default: ctx.ProjectLocator,
    }))

    vi.doMock('../../../../app/src/Features/Editor/EditorController', () => ({
      default: ctx.EditorController,
    }))

    vi.doMock(
      '../../../../app/src/Features/Project/ProjectOptionsHandler',
      () => ({
        default: ctx.ProjectOptionsHandler,
      })
    )

    vi.doMock(
      '../../../../app/src/Features/Uploads/DocumentConversionManager.mjs',
      () => ({
        default: ctx.DocumentConversionManager,
      })
    )

    ctx.AnalyticsManager = {
      recordEventForSession: sinon.stub(),
      recordEventForUserInBackground: sinon.stub(),
    }
    vi.doMock(
      '../../../../app/src/Features/Analytics/AnalyticsManager.mjs',
      () => ({
        default: ctx.AnalyticsManager,
      })
    )

    vi.doMock('node:fs', () => ({
      default: (ctx.fs = {}),
    }))

    vi.doMock('node:fs/promises', () => ({
      default: (ctx.fsPromises = {}),
    }))

    ctx.ProjectUploadController = (await import(modulePath)).default
  })

  afterEach(function () {
    setReqValidationModeForTests(null)
  })

  describe('uploadProject', function () {
    beforeEach(function (ctx) {
      ctx.path = '/path/to/file/on/disk.zip'
      ctx.fileName = 'filename.zip'
      ctx.req.file = uploadedFile(ctx.path)
      ctx.req.body = {
        name: ctx.fileName,
      }
      ctx.req.session = {
        user: {
          _id: ctx.user_id,
        },
      }
      ctx.project = { _id: (ctx.project_id = '507f191e810c19729de860ea') }

      ctx.fs.unlink = sinon.stub()
      ctx.fsPromises.unlink = sinon.stub().resolves()
    })

    it('removes the archive if the connection closed before import', function (ctx) {
      ctx.req.startQuotaUsage = sinon.stub().returns(false)
      ctx.ProjectUploadManager.createProjectFromZipArchive = sinon.stub()

      ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)

      sinon.assert.calledOnceWithExactly(
        ctx.fs.unlink,
        ctx.path,
        sinon.match.func
      )
      sinon.assert.notCalled(
        ctx.ProjectUploadManager.createProjectFromZipArchive
      )
    })

    describe('from a download of several projects', function () {
      beforeEach(function (ctx) {
        ctx.req.body.importedProjectIds = ''
        ctx.req.body.keepName = 'true'
        ctx.req.startQuotaUsage = sinon.stub().returns(true)
        ctx.req.releaseQuota = sinon.stub().resolves()
        ctx.req.commitQuota = sinon.stub().resolves()
        ctx.req.quotaChargedBytes = 1234
      })

      it('reports an unchanged project and releases its upload reservation', async function (ctx) {
        ctx.ProjectImport.importProject.resolves({
          project: ctx.project,
          details: { unchanged: true },
        })
        await ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
        sinon.assert.callOrder(
          ctx.req.startQuotaUsage,
          ctx.ProjectImport.importProject,
          ctx.req.releaseQuota
        )
        sinon.assert.calledOnceWithExactly(
          ctx.ProjectImport.importProject,
          ctx.user_id,
          'filename',
          ctx.path,
          '',
          {
            keepName: true,
            importAsCopy: false,
            alreadyChargedBytes: 1234,
            commitQuota: ctx.req.commitQuota,
          }
        )
        sinon.assert.notCalled(ctx.req.commitQuota)
        expect(JSON.parse(ctx.res.body)).to.deep.equal({
          success: true,
          project_id: ctx.project_id,
          unchanged: true,
        })
        ctx.fs.unlink.calledWith(ctx.path).should.equal(true)
      })

      it('forwards an explicit copy request and reports the new project', async function (ctx) {
        ctx.req.body.importAsCopy = 'true'
        ctx.ProjectImport.importProject.resolves({
          project: ctx.project,
          details: { mainFile: 'main.tex', compiler: 'pdflatex' },
        })
        await ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
        expect(ctx.ProjectImport.importProject.firstCall.args[4]).to.include({
          importAsCopy: true,
          commitQuota: ctx.req.commitQuota,
        })
        expect(JSON.parse(ctx.res.body)).to.deep.equal({
          success: true,
          project_id: ctx.project_id,
          mainFile: 'main.tex',
          compiler: 'pdflatex',
        })
        expect(ctx.req.releaseQuota).to.equal(undefined)
      })

      it('releases the reservation and reports an error', async function (ctx) {
        ctx.ProjectImport.importProject.rejects(new Error('oops'))
        await ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
        expect(ctx.res.statusCode).to.equal(500)
        sinon.assert.calledOnce(ctx.req.releaseQuota)
      })

      it('does not start the import after the connection closes', function (ctx) {
        ctx.req.startQuotaUsage.returns(false)
        ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
        sinon.assert.notCalled(ctx.ProjectImport.importProject)
        sinon.assert.calledOnce(ctx.fs.unlink)
      })
    })

    describe('successfully', function () {
      beforeEach(function (ctx) {
        ctx.ProjectUploadManager.createProjectFromZipArchive = sinon
          .stub()
          .callsArgWith(4, null, ctx.project)
        ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
      })

      it('should create a project owned by the logged in user', function (ctx) {
        ctx.ProjectUploadManager.createProjectFromZipArchive
          .calledWith(ctx.user_id)
          .should.equal(true)
      })

      it('should not look for an earlier import', function (ctx) {
        sinon.assert.notCalled(ctx.ProjectImport.importProject)
      })

      it('should create a project with the same name as the zip archive', function (ctx) {
        ctx.ProjectUploadManager.createProjectFromZipArchive
          .calledWith(sinon.match.any, 'filename', sinon.match.any)
          .should.equal(true)
      })

      it('should leave out an ending in capitals too', function (ctx) {
        ctx.req.body.name = 'Lab report.ZIP'
        ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
        ctx.ProjectUploadManager.createProjectFromZipArchive
          .calledWith(sinon.match.any, 'Lab report', sinon.match.any)
          .should.equal(true)
      })

      it('should name the project after its title, unless asked to keep the name', function (ctx) {
        const { createProjectFromZipArchive } = ctx.ProjectUploadManager
        expect(createProjectFromZipArchive.lastCall.args[3]).to.deep.equal({
          keepName: false,
        })
        ctx.req.body.keepName = 'true'
        ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
        expect(createProjectFromZipArchive.lastCall.args[3]).to.deep.equal({
          keepName: true,
        })
      })

      it('should create a project from the zip archive', function (ctx) {
        ctx.ProjectUploadManager.createProjectFromZipArchive
          .calledWith(sinon.match.any, sinon.match.any, ctx.path)
          .should.equal(true)
      })

      it('should return a successful response to the FileUploader client', function (ctx) {
        expect(ctx.res.body).to.deep.equal(
          JSON.stringify({
            success: true,
            project_id: ctx.project_id,
          })
        )
      })

      it('should record the time taken to do the upload', function (ctx) {
        ctx.metrics.Timer.prototype.done.called.should.equal(true)
      })

      it('should remove the uploaded file', function (ctx) {
        ctx.fs.unlink.calledWith(ctx.path).should.equal(true)
      })
    })

    describe('when ProjectUploadManager.createProjectFromZipArchive fails', function () {
      beforeEach(function (ctx) {
        ctx.ProjectUploadManager.createProjectFromZipArchive = sinon
          .stub()
          .callsArgWith(4, new Error('Something went wrong'), ctx.project)
        ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
      })

      it('should return a failed response to the FileUploader client', function (ctx) {
        expect(ctx.res.body).to.deep.equal(
          JSON.stringify({ success: false, error: 'upload_failed' })
        )
      })

      it('should remove the uploaded file', function (ctx) {
        ctx.fs.unlink.calledWith(ctx.path).should.equal(true)
      })
    })

    describe('when ProjectUploadManager.createProjectFromZipArchive reports the file as invalid', function () {
      beforeEach(function (ctx) {
        ctx.ProjectUploadManager.createProjectFromZipArchive = sinon
          .stub()
          .callsArgWith(
            4,
            new ArchiveErrors.ZipContentsTooLargeError(),
            ctx.project
          )
        ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
      })

      it('should return the reported error to the FileUploader client', function (ctx) {
        expect(JSON.parse(ctx.res.body)).to.deep.equal({
          success: false,
          error: 'zip_contents_too_large',
        })
      })

      it("should return an 'unprocessable entity' status code", function (ctx) {
        expect(ctx.res.statusCode).to.equal(422)
      })

      it('should remove the uploaded file', function (ctx) {
        ctx.fs.unlink.calledWith(ctx.path).should.equal(true)
      })
    })

    describe('request validation', function () {
      beforeEach(function () {
        setReqValidationModeForTests('enforce')
      })

      it('rejects an unrecognized body field', function (ctx) {
        ctx.req.body.extraField = 'nope'
        expect(() =>
          ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
        ).to.throw(InvalidRequestError)
        expect(ctx.fs.unlink).not.to.have.been.called
      })

      it('accepts relativePath set to the literal "null" string', function (ctx) {
        ctx.req.body.relativePath = 'null'
        ctx.ProjectUploadManager.createProjectFromZipArchive = sinon
          .stub()
          .callsArgWith(4, null, ctx.project)
        ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
        expect(ctx.res.body).to.deep.equal(
          JSON.stringify({
            success: true,
            project_id: ctx.project_id,
          })
        )
      })

      it('accepts a nested relativePath', function (ctx) {
        ctx.req.body.relativePath = 'folder/main.tex'
        ctx.ProjectUploadManager.createProjectFromZipArchive = sinon
          .stub()
          .callsArgWith(4, null, ctx.project)
        ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
        expect(ctx.res.body).to.deep.equal(
          JSON.stringify({
            success: true,
            project_id: ctx.project_id,
          })
        )
      })

      it('rejects a relativePath that attempts path traversal', function (ctx) {
        ctx.req.body.relativePath = '../../etc/passwd'
        let error
        try {
          ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
        } catch (err) {
          error = err
        }
        expect(
          sinon
            .match({
              name: 'InvalidRequestError',
              zodError: asZodError({
                code: 'custom',
                path: ['body', 'relativePath'],
                message: 'path traversal detected',
              }),
            })
            .test(error)
        ).to.be.true
        expect(ctx.fs.unlink).not.to.have.been.called
      })
    })
  })

  describe('uploadFile', function () {
    beforeEach(function (ctx) {
      ctx.project_id = '507f191e810c19729de860ea'
      ctx.folder_id = '507f191e810c19729de860eb'
      ctx.path = '/path/to/file/on/disk.png'
      ctx.fileName = 'filename.png'
      ctx.req.file = uploadedFile(ctx.path)
      ctx.req.body = {
        name: ctx.fileName,
      }
      ctx.req.session = {
        user: {
          _id: ctx.user_id,
        },
      }
      ctx.req.params = { Project_id: ctx.project_id }
      ctx.req.query = { folder_id: ctx.folder_id }
      ctx.fs.unlink = sinon.stub()
      ctx.fsPromises.unlink = sinon.stub().resolves()
    })

    it('rejects a duplicate on an upload that asks to keep existing files', async function (ctx) {
      ctx.req.body.noOverwrite = 'true'
      ctx.FileSystemImportManager.addEntity = sinon
        .stub()
        .callsArgWith(6, new DuplicateNameError('filename.png'))

      await ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)

      sinon.assert.calledOnceWithExactly(
        ctx.FileSystemImportManager.addEntity,
        ctx.user_id,
        ctx.project_id,
        ctx.folder_id,
        ctx.fileName,
        ctx.path,
        false,
        sinon.match.func
      )
      expect(ctx.res.statusCode).to.equal(422)
      expect(JSON.parse(ctx.res.body).error).to.equal('duplicate_file_name')
    })

    it('removes the temporary file if the connection closes during the size check', async function (ctx) {
      ctx.req.body.relativePath = 'nested/filename.png'
      ctx.ProjectLocator.promises.findElement = sinon
        .stub()
        .resolves({ path: { fileSystem: '/' } })
      ctx.EditorController.promises.mkdirp = sinon
        .stub()
        .resolves({ lastFolder: { _id: ctx.folder_id } })
      const checking = Promise.withResolvers()
      const checked = Promise.withResolvers()
      ctx.req.refuseUploadOf = sinon.stub().callsFake(() => {
        checking.resolve()
        return checked.promise
      })
      ctx.req.startQuotaUsage = sinon.stub().returns(true)
      ctx.FileSystemImportManager.addEntity = sinon.stub()

      const upload = ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      await Promise.race([checking.promise, upload])
      ctx.req.startQuotaUsage.returns(false)
      checked.resolve(null)
      await upload

      sinon.assert.calledOnceWithExactly(ctx.fsPromises.unlink, ctx.path)
      sinon.assert.notCalled(ctx.EditorController.promises.mkdirp)
      sinon.assert.notCalled(ctx.FileSystemImportManager.addEntity)
    })

    describe('successfully', function () {
      beforeEach(function (ctx) {
        ctx.entity = {
          _id: '1234',
          type: 'file',
        }
        ctx.FileSystemImportManager.addEntity = sinon
          .stub()
          .callsArgWith(6, null, ctx.entity)
        ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      })

      it('should insert the file', function (ctx) {
        return ctx.FileSystemImportManager.addEntity
          .calledWith(
            ctx.user_id,
            ctx.project_id,
            ctx.folder_id,
            ctx.fileName,
            ctx.path
          )
          .should.equal(true)
      })

      it('should return a successful response to the FileUploader client', function (ctx) {
        expect(ctx.res.body).to.deep.equal(
          JSON.stringify({
            success: true,
            entity_id: ctx.entity._id,
            entity_type: 'file',
          })
        )
      })

      it('should time the request', function (ctx) {
        ctx.metrics.Timer.prototype.done.called.should.equal(true)
      })

      it('should remove the uploaded file', function (ctx) {
        ctx.fs.unlink.calledWith(ctx.path).should.equal(true)
      })
    })

    describe('with folder structure', function () {
      beforeEach(async function (ctx) {
        await new Promise(resolve => {
          ctx.entity = {
            _id: '1234',
            type: 'file',
          }
          ctx.FileSystemImportManager.addEntity = sinon
            .stub()
            .callsArgWith(6, null, ctx.entity)
          ctx.ProjectLocator.promises.findElement = sinon.stub().resolves({
            path: { fileSystem: '/test' },
          })
          ctx.EditorController.promises.mkdirp = sinon.stub().resolves({
            lastFolder: { _id: 'folder-id' },
          })
          ctx.req.body.relativePath = 'foo/bar/' + ctx.fileName
          ctx.res.json = data => {
            expect(data.success).to.be.true
            resolve()
          }
          ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
        })
      })

      it('should insert the file', function (ctx) {
        ctx.ProjectLocator.promises.findElement.should.be.calledOnceWithExactly(
          {
            project_id: ctx.project_id,
            element_id: ctx.folder_id,
            type: 'folder',
          }
        )

        ctx.EditorController.promises.mkdirp.should.be.calledWith(
          ctx.project_id,
          '/test/foo/bar',
          ctx.user_id
        )

        ctx.FileSystemImportManager.addEntity.should.be.calledOnceWith(
          ctx.user_id,
          ctx.project_id,
          'folder-id',
          ctx.fileName,
          ctx.path
        )
      })
    })

    describe('when looking up the folder structure fails', function () {
      beforeEach(async function (ctx) {
        await new Promise(resolve => {
          ctx.error = new Error('woops')
          ctx.ProjectLocator.promises.findElement = sinon
            .stub()
            .rejects(ctx.error)
          ctx.req.body.relativePath = 'foo/bar/' + ctx.fileName

          ctx.next = error => {
            ctx.nextError = error
            resolve()
          }

          ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res, ctx.next)
        })
      })

      it('should unlink the file', function (ctx) {
        ctx.fsPromises.unlink.should.have.been.calledWith(ctx.path)
      })

      it('should call next with the error', function (ctx) {
        expect(ctx.nextError).to.equal(ctx.error)
      })
    })

    describe('when FileSystemImportManager.addEntity returns a generic error', function () {
      beforeEach(function (ctx) {
        ctx.FileSystemImportManager.addEntity = sinon
          .stub()
          .callsArgWith(6, new Error('Sorry something went wrong'))
        ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      })

      it('should return an unsuccessful response to the FileUploader client', function (ctx) {
        expect(ctx.res.body).to.deep.equal(
          JSON.stringify({
            success: false,
          })
        )
      })

      it('should remove the uploaded file', function (ctx) {
        ctx.fs.unlink.calledWith(ctx.path).should.equal(true)
      })
    })

    describe('when FileSystemImportManager.addEntity returns a too many files error', function () {
      beforeEach(function (ctx) {
        ctx.FileSystemImportManager.addEntity = sinon
          .stub()
          .callsArgWith(6, new TooManyFilesError('project_has_too_many_files'))
        ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      })

      it('should return an unsuccessful response to the FileUploader client', function (ctx) {
        expect(ctx.res.body).to.deep.equal(
          JSON.stringify({
            success: false,
            error: 'project_has_too_many_files',
          })
        )
      })

      it('should remove the uploaded file', function (ctx) {
        ctx.fs.unlink.calledWith(ctx.path).should.equal(true)
      })
    })

    describe('with an invalid filename', function () {
      beforeEach(function (ctx) {
        ctx.req.body.name = ''
        ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      })

      it('should return a non success response', function (ctx) {
        expect(ctx.res.body).to.deep.equal(
          JSON.stringify({
            success: false,
            error: 'invalid_filename',
          })
        )
      })

      it('should remove the uploaded file', function (ctx) {
        ctx.fsPromises.unlink.calledWith(ctx.path).should.equal(true)
      })
    })

    describe('with a filename that is too long', function () {
      beforeEach(function (ctx) {
        ctx.req.body.name = 'a'.repeat(151)
        ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      })

      it('should return a non success response', function (ctx) {
        expect(ctx.res.body).to.deep.equal(
          JSON.stringify({
            success: false,
            error: 'invalid_filename',
          })
        )
      })

      it('should remove the uploaded file', function (ctx) {
        ctx.fsPromises.unlink.calledWith(ctx.path).should.equal(true)
      })
    })

    describe('request validation', function () {
      beforeEach(function () {
        setReqValidationModeForTests('enforce')
      })

      it('rejects a malformed Project_id param', async function (ctx) {
        ctx.req.params.Project_id = 'not-an-object-id'
        await expect(
          ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
        ).to.be.rejectedWith(InvalidParamsError)
        expect(ctx.fsPromises.unlink).not.to.have.been.called
      })
    })
  })

  describe('importDocument', function () {
    beforeEach(async function (ctx) {
      ctx.req.file = uploadedFile('/path/to/uploaded/file.docx')
      ctx.req.body = {
        name: 'file.docx',
      }
      ctx.req.query = { type: 'docx' }
      ctx.archivePath = '/path/to/archive.zip'
      ctx.fsPromises.unlink = sinon.stub().resolves()
    })

    describe('with conversionType=docx', async function () {
      describe('successfully', async function () {
        beforeEach(async function (ctx) {
          ctx.DocumentConversionManager.promises.convertDocumentToLaTeXZipArchive =
            sinon.stub().resolves(ctx.archivePath)
          ctx.ProjectUploadManager.promises.createProjectFromZipArchive = sinon
            .stub()
            .resolves({
              _id: 'new-project-id',
            })

          await new Promise(resolve => {
            ctx.res.json = data => {
              expect(data.success).to.be.true
              expect(data.project_id).to.equal('new-project-id')
              resolve()
            }
            ctx.ProjectUploadController.importDocument(ctx.req, ctx.res)
          })
        })

        it('should call the DocumentConversionManager with file path and type', function (ctx) {
          expect(
            ctx.DocumentConversionManager.promises
              .convertDocumentToLaTeXZipArchive
          ).to.have.been.calledWith(ctx.req.file.path, ctx.user_id, 'docx')
        })

        it('should use the resulting archive to create a new project', function (ctx) {
          expect(
            ctx.ProjectUploadManager.promises.createProjectFromZipArchive
          ).to.have.been.calledWith(ctx.user_id, 'file', ctx.archivePath)
        })

        it('should set the compiler to lualatex', function (ctx) {
          expect(
            ctx.ProjectOptionsHandler.promises.setCompiler
          ).to.have.been.calledWith('new-project-id', 'lualatex')
        })

        it('should unlink the archive after creating the project', function (ctx) {
          expect(ctx.fsPromises.unlink).to.have.been.calledWith(ctx.archivePath)
        })

        it('should unlink the uploaded file', function (ctx) {
          expect(ctx.fsPromises.unlink).to.have.been.calledWith(
            ctx.req.file.path
          )
        })

        it('should record a successful convert-format analytics event', function (ctx) {
          sinon.assert.calledWith(
            ctx.AnalyticsManager.recordEventForSession,
            ctx.req.session,
            'convert-format',
            {
              sourceFormat: 'docx',
              targetFormat: 'latex',
              status: 'success',
              operation: 'import',
            }
          )
        })
      })
    })

    describe('with conversionType=markdown', async function () {
      beforeEach(async function (ctx) {
        ctx.req.file = uploadedFile('/path/to/uploaded/file.md')
        ctx.req.body = {
          name: 'file.md',
        }
        ctx.req.query = { type: 'markdown' }
        ctx.DocumentConversionManager.promises.convertDocumentToLaTeXZipArchive =
          sinon.stub().resolves(ctx.archivePath)
        ctx.ProjectUploadManager.promises.createProjectFromZipArchive = sinon
          .stub()
          .resolves({
            _id: 'new-project-id',
          })

        await new Promise(resolve => {
          ctx.res.json = data => {
            expect(data.success).to.be.true
            expect(data.project_id).to.equal('new-project-id')
            resolve()
          }
          ctx.ProjectUploadController.importDocument(ctx.req, ctx.res)
        })
      })

      it('should call the DocumentConversionManager with file path and markdown type', function (ctx) {
        expect(
          ctx.DocumentConversionManager.promises
            .convertDocumentToLaTeXZipArchive
        ).to.have.been.calledWith(ctx.req.file.path, ctx.user_id, 'markdown')
      })

      it('should use the resulting archive to create a new project', function (ctx) {
        expect(
          ctx.ProjectUploadManager.promises.createProjectFromZipArchive
        ).to.have.been.calledWith(ctx.user_id, 'file', ctx.archivePath)
      })

      it('should set the compiler to lualatex', function (ctx) {
        expect(
          ctx.ProjectOptionsHandler.promises.setCompiler
        ).to.have.been.calledWith('new-project-id', 'lualatex')
      })

      it('should unlink the archive after creating the project', function (ctx) {
        expect(ctx.fsPromises.unlink).to.have.been.calledWith(ctx.archivePath)
      })

      it('should unlink the uploaded file', function (ctx) {
        expect(ctx.fsPromises.unlink).to.have.been.calledWith(ctx.req.file.path)
      })

      it('should record a successful convert-format analytics event', function (ctx) {
        sinon.assert.calledWith(
          ctx.AnalyticsManager.recordEventForSession,
          ctx.req.session,
          'convert-format',
          {
            sourceFormat: 'markdown',
            targetFormat: 'latex',
            status: 'success',
            operation: 'import',
          }
        )
      })
    })

    describe('with an invalid conversionType', async function () {
      beforeEach(async function (ctx) {
        ctx.req.query = { type: 'invalid' }

        await new Promise(resolve => {
          ctx.res.json = data => {
            expect(data).to.deep.equal({
              success: false,
              error: 'invalid_import_type',
            })
            resolve()
          }
          ctx.ProjectUploadController.importDocument(ctx.req, ctx.res)
        })
      })

      it('should return http 400', function (ctx) {
        expect(ctx.res.statusCode).to.equal(400)
      })

      it('should unlink the uploaded file', function (ctx) {
        expect(ctx.fsPromises.unlink).to.have.been.calledWith(ctx.req.file.path)
      })

      it('should not call DocumentConversionManager', function (ctx) {
        expect(
          ctx.DocumentConversionManager.promises
            .convertDocumentToLaTeXZipArchive
        ).not.to.have.been.called
      })
    })

    describe('unsuccessfully', async function () {
      beforeEach(async function (ctx) {
        ctx.DocumentConversionManager.promises.convertDocumentToLaTeXZipArchive =
          sinon.stub().rejects(new Error('Conversion failed'))

        await new Promise(resolve => {
          ctx.res.json = data => {
            expect(data.success).to.be.false
            resolve()
          }
          ctx.ProjectUploadController.importDocument(ctx.req, ctx.res)
        })
      })

      it('should call the DocumentConversionManager to convert the file', function (ctx) {
        expect(
          ctx.DocumentConversionManager.promises
            .convertDocumentToLaTeXZipArchive
        ).to.have.been.calledWith(ctx.req.file.path, ctx.user_id, 'docx')
      })

      it('should unlink the uploaded file', function (ctx) {
        expect(ctx.fsPromises.unlink).to.have.been.calledWith(ctx.req.file.path)
      })

      it('should return http 500', function (ctx) {
        expect(ctx.res.statusCode).to.equal(500)
      })

      it('should record a failed convert-format analytics event', function (ctx) {
        sinon.assert.calledWith(
          ctx.AnalyticsManager.recordEventForSession,
          ctx.req.session,
          'convert-format',
          {
            sourceFormat: 'docx',
            targetFormat: 'latex',
            status: 'failure',
            operation: 'import',
          }
        )
      })
    })

    describe('when the conversion fails with a user-facing error', async function () {
      beforeEach(async function (ctx) {
        ctx.DocumentConversionManager.promises.convertDocumentToLaTeXZipArchive =
          sinon
            .stub()
            .rejects(new DocumentConversionError('parse error at line 5'))

        await new Promise(resolve => {
          ctx.res.json = data => {
            expect(data).to.deep.equal({
              success: false,
              error: 'parse error at line 5',
            })
            resolve()
          }
          ctx.ProjectUploadController.importDocument(ctx.req, ctx.res)
        })
      })

      it('should return http 422', function (ctx) {
        expect(ctx.res.statusCode).to.equal(422)
      })

      it('should unlink the uploaded file', function (ctx) {
        expect(ctx.fsPromises.unlink).to.have.been.calledWith(ctx.req.file.path)
      })
    })

    describe('when the conversion fails without a specific message', async function () {
      beforeEach(async function (ctx) {
        ctx.DocumentConversionManager.promises.convertDocumentToLaTeXZipArchive =
          sinon.stub().rejects(new DocumentConversionError())

        await new Promise(resolve => {
          ctx.res.json = data => {
            expect(data.success).to.equal(false)
            expect(data.error).to.equal('upload_failed')
            resolve()
          }
          ctx.ProjectUploadController.importDocument(ctx.req, ctx.res)
        })
      })

      it('should return http 422', function (ctx) {
        expect(ctx.res.statusCode).to.equal(422)
      })
    })

    describe('when the converted archive is too large', async function () {
      beforeEach(async function (ctx) {
        ctx.DocumentConversionManager.promises.convertDocumentToLaTeXZipArchive =
          sinon.stub().rejects(new FileTooLargeError('file too large'))

        await new Promise(resolve => {
          ctx.res.json = data => {
            expect(data).to.deep.equal({
              success: false,
              error: 'file_too_large',
            })
            resolve()
          }
          ctx.ProjectUploadController.importDocument(ctx.req, ctx.res)
        })
      })

      it('should return http 422', function (ctx) {
        expect(ctx.res.statusCode).to.equal(422)
      })

      it('should unlink the uploaded file', function (ctx) {
        expect(ctx.fsPromises.unlink).to.have.been.calledWith(ctx.req.file.path)
      })
    })

    describe('request validation', function () {
      beforeEach(function () {
        setReqValidationModeForTests('enforce')
      })

      it('rejects an unrecognized body field', async function (ctx) {
        ctx.req.body.extraField = 'nope'
        await expect(
          ctx.ProjectUploadController.importDocument(ctx.req, ctx.res)
        ).to.be.rejectedWith(InvalidRequestError)
        expect(
          ctx.DocumentConversionManager.promises
            .convertDocumentToLaTeXZipArchive
        ).not.to.have.been.called
      })
    })
  })

  describe('multerMiddleware', function () {
    beforeEach(async function (ctx) {
      vi.resetModules()

      ctx.uploadSingleMiddleware = sinon.stub()

      class MulterError extends Error {
        constructor(code) {
          super(code)
          this.code = code
        }
      }
      ctx.MulterError = MulterError

      vi.doMock('../../../../app/src/infrastructure/Multer.mjs', async () => ({
        ...(await vi.importActual(
          '../../../../app/src/infrastructure/Multer.mjs'
        )),
        multer: { MulterError },
        multerUploadHandler: sinon.stub().returns({
          single: sinon.stub().returns(ctx.uploadSingleMiddleware),
        }),
      }))
      vi.doMock('@overleaf/settings', () => ({ default: { path: {} } }))
      vi.doMock('@overleaf/metrics', () => ({ default: ctx.metrics }))
      vi.doMock(
        '../../../../app/src/Features/Authentication/SessionManager',
        () => ({ default: ctx.SessionManager })
      )
      vi.doMock(
        '../../../../app/src/Features/Uploads/ProjectUploadManager',
        () => ({ default: (ctx.ProjectUploadManager = { promises: {} }) })
      )
      vi.doMock(
        '../../../../app/src/Features/Uploads/FileSystemImportManager',
        () => ({ default: (ctx.FileSystemImportManager = {}) })
      )
      vi.doMock(
        '../../../../app/src/Features/Uploads/ArchiveErrors',
        () => ArchiveErrors
      )
      vi.doMock('../../../../app/src/Features/Project/ProjectLocator', () => ({
        default: ctx.ProjectLocator,
      }))
      vi.doMock('../../../../app/src/Features/Editor/EditorController', () => ({
        default: ctx.EditorController,
      }))
      vi.doMock(
        '../../../../app/src/Features/Project/ProjectOptionsHandler',
        () => ({ default: ctx.ProjectOptionsHandler })
      )
      vi.doMock(
        '../../../../app/src/Features/Uploads/DocumentConversionManager.mjs',
        () => ({ default: ctx.DocumentConversionManager })
      )
      vi.doMock('node:fs', () => ({ default: (ctx.fs = {}) }))
      vi.doMock('node:fs/promises', () => ({
        default: (ctx.fsPromises = {}),
      }))

      ctx.ProjectUploadController = (await import(modulePath)).default
    })

    describe('when the request is aborted', function () {
      describe('without a file on disk', function () {
        beforeEach(function (ctx) {
          ctx.req.destroyed = true
          ctx.uploadSingleMiddleware.callsFake((req, res, cb) => {
            cb(new Error('Request aborted'))
          })
          ctx.next = sinon.stub()
          ctx.fs.unlink = sinon.stub()
          ctx.ProjectUploadController.multerMiddleware(
            ctx.req,
            ctx.res,
            ctx.next
          )
        })

        it('should not call next with the error', function (ctx) {
          expect(ctx.next).not.to.have.been.called
        })

        it('should not attempt to unlink when no file exists', function (ctx) {
          expect(ctx.fs.unlink).not.to.have.been.called
        })
      })

      describe('with a file already written to disk', function () {
        beforeEach(function (ctx) {
          const filePath = '/tmp/uploaded-file'
          ctx.req.destroyed = true
          ctx.req.file = { path: filePath }
          ctx.uploadSingleMiddleware.callsFake((req, res, cb) => {
            cb(new Error('Request aborted'))
          })
          ctx.next = sinon.stub()
          ctx.fs.unlink = sinon.stub()
          ctx.ProjectUploadController.multerMiddleware(
            ctx.req,
            ctx.res,
            ctx.next
          )
        })

        it('should not call next with the error', function (ctx) {
          expect(ctx.next).not.to.have.been.called
        })

        it('should unlink the uploaded file to prevent disk space leak', function (ctx) {
          expect(ctx.fs.unlink).to.have.been.calledWith(ctx.req.file.path)
        })
      })
    })

    describe('when a generic multer error occurs', function () {
      beforeEach(function (ctx) {
        ctx.error = new Error('some other error')
        ctx.uploadSingleMiddleware.callsFake((req, res, cb) => {
          cb(ctx.error)
        })
        ctx.next = sinon.stub()
        ctx.ProjectUploadController.multerMiddleware(ctx.req, ctx.res, ctx.next)
      })

      it('should call next with the error', function (ctx) {
        expect(ctx.next).to.have.been.calledWith(ctx.error)
      })
    })

    describe('when the file is too large', function () {
      beforeEach(function (ctx) {
        ctx.uploadSingleMiddleware.callsFake((req, res, cb) => {
          cb(new ctx.MulterError('LIMIT_FILE_SIZE'))
        })
        ctx.next = sinon.stub()
        ctx.ProjectUploadController.multerMiddleware(ctx.req, ctx.res, ctx.next)
      })

      it('should return a 422 response', function (ctx) {
        expect(ctx.res.statusCode).to.equal(422)
      })

      it('should not call next', function (ctx) {
        expect(ctx.next).not.to.have.been.called
      })
    })
  })

  describe('storage quota handling', function () {
    it('uploadFile refuses via req.refuseUploadOf with the decoded file size and unlinks the file', async function (ctx) {
      ctx.req.params = { Project_id: '507f191e810c19729de860ea' }
      ctx.req.query = { folder_id: '507f191e810c19729de860eb' }
      ctx.req.body = { name: 'figure.pdf' }
      ctx.req.file = { ...uploadedFile('/tmp/figure.pdf'), size: 4096 }
      ctx.req.refuseUploadOf = sinon
        .stub()
        .resolves({ success: false, error: 'storage-quota-exceeded' })
      ctx.fsPromises.unlink = sinon.stub().resolves()
      ctx.FileSystemImportManager.addEntity = sinon.stub()

      await ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)

      expect(ctx.req.refuseUploadOf.calledOnceWithExactly(4096)).to.equal(true)
      expect(ctx.res.statusCode).to.equal(422)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        success: false,
        error: 'storage-quota-exceeded',
      })
      expect(ctx.fsPromises.unlink.calledWith('/tmp/figure.pdf')).to.equal(true)
      expect(ctx.FileSystemImportManager.addEntity.called).to.equal(false)
    })

    it('uploadFile releases charged quota when addEntity fails', async function (ctx) {
      let released = false
      let releasedBeforeResponse = false
      ctx.req.params = { Project_id: '507f191e810c19729de860ea' }
      ctx.req.query = { folder_id: '507f191e810c19729de860eb' }
      ctx.req.body = { name: 'figure.pdf' }
      ctx.req.file = uploadedFile('/tmp/figure.pdf')
      ctx.req.releaseQuota = sinon.stub().callsFake(async () => {
        await Promise.resolve()
        released = true
      })
      ctx.fs.unlink = sinon.stub()
      ctx.FileSystemImportManager.addEntity = sinon
        .stub()
        .callsArgWith(6, new Error('duplicate'))
      const done = new Promise(resolve => {
        ctx.res.json = () => {
          releasedBeforeResponse = released
          resolve()
        }
      })

      await ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      await done

      expect(ctx.req.releaseQuota.calledOnce).to.equal(true)
      expect(releasedBeforeResponse).to.equal(true)
    })

    it('recounts quota when the saved file could not be sent to history', async function (ctx) {
      const error = new Error('document updater unavailable')
      ctx.req.params = { Project_id: '507f191e810c19729de860ea' }
      ctx.req.query = { folder_id: '507f191e810c19729de860eb' }
      ctx.req.body = { name: 'figure.pdf' }
      ctx.req.file = uploadedFile('/tmp/figure.pdf')
      ctx.req.releaseQuota = sinon.stub().resolves()
      ctx.req.commitQuota = sinon.stub().resolves()
      ctx.fs.unlink = sinon.stub()
      ctx.FileSystemImportManager.addEntity = sinon
        .stub()
        .callsArgWith(6, error)
      const done = new Promise(resolve => {
        ctx.res.callback = resolve
      })

      await ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      await done

      sinon.assert.notCalled(ctx.req.commitQuota)
      sinon.assert.calledOnceWithExactly(ctx.req.releaseQuota, null)
      expect(ctx.res.statusCode).to.equal(422)
    })

    it('importDocument returns 422 when quota is exceeded on extracted project', async function (ctx) {
      const Errors = (
        await import('../../../../app/src/Features/Errors/Errors.js')
      ).default
      ctx.req.query = { type: 'docx' }
      ctx.req.body = { name: 'Paper.docx' }
      ctx.req.file = uploadedFile('/tmp/paper.docx')
      ctx.fsPromises.unlink = sinon.stub().resolves()
      ctx.DocumentConversionManager.promises.convertDocumentToLaTeXZipArchive =
        sinon.stub().resolves('/tmp/paper.zip')
      ctx.ProjectUploadManager.promises.createProjectFromZipArchive = sinon
        .stub()
        .rejects(new Errors.StorageQuotaExceededError())

      await ctx.ProjectUploadController.importDocument(ctx.req, ctx.res)

      expect(ctx.res.statusCode).to.equal(422)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        success: false,
        error: 'storage_quota_exceeded',
      })
      expect(ctx.fsPromises.unlink.calledWith('/tmp/paper.zip')).to.equal(true)
      expect(ctx.fsPromises.unlink.calledWith('/tmp/paper.docx')).to.equal(true)
    })

    it('uploadProject preserves keepName alongside alreadyChargedBytes when quota is active', async function (ctx) {
      ctx.req.body = { name: 'Overleaf.zip', keepName: 'true' }
      ctx.req.file = uploadedFile('/tmp/overleaf.zip')
      ctx.req.quotaChargedBytes = 2048
      const releaseQuota = (ctx.req.releaseQuota = sinon.stub().resolves())
      ctx.fs.unlink = sinon.stub()
      ctx.ProjectUploadManager.promises.createProjectFromZipArchive = sinon
        .stub()
        .resolves({ _id: 'proj-1' })

      await ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)

      expect(
        ctx.ProjectUploadManager.promises.createProjectFromZipArchive.calledOnceWithExactly(
          ctx.user_id,
          'Overleaf',
          '/tmp/overleaf.zip',
          {
            keepName: true,
            alreadyChargedBytes: 2048,
            commitQuota: ctx.req.commitQuota,
          }
        )
      ).to.equal(true)
      expect(releaseQuota.called).to.equal(false)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        success: true,
        project_id: 'proj-1',
      })
    })

    it('forwards a failed response without releasing the saved project quota', async function (ctx) {
      ctx.req.body = { name: 'project.zip' }
      ctx.req.file = uploadedFile('/tmp/project.zip')
      ctx.req.quotaChargedBytes = 2048
      ctx.fs.unlink = sinon.stub()
      ctx.ProjectUploadManager.promises.createProjectFromZipArchive = sinon
        .stub()
        .resolves({ _id: 'proj-1' })
      const error = new Error('response failed')
      const releaseQuota = (ctx.req.releaseQuota = sinon.stub().resolves())
      ctx.res.json = sinon.stub().throws(error)
      const next = sinon.spy(() => ctx.req.releaseQuota?.())

      await ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res, next)

      sinon.assert.calledOnceWithExactly(next, error)
      sinon.assert.calledOnce(ctx.res.json)
      sinon.assert.notCalled(releaseQuota)
    })

    it('passes a Word import response failure to Express once', async function (ctx) {
      ctx.req.query = { type: 'docx' }
      ctx.req.body = { name: 'Paper.docx' }
      ctx.req.file = uploadedFile('/tmp/paper.docx')
      ctx.fsPromises.unlink = sinon.stub().resolves()
      ctx.DocumentConversionManager.promises.convertDocumentToLaTeXZipArchive =
        sinon.stub().resolves('/tmp/paper.zip')
      ctx.ProjectUploadManager.promises.createProjectFromZipArchive = sinon
        .stub()
        .resolves({ _id: 'proj-1' })
      const error = new Error('response failed')
      ctx.res.json = sinon.stub().throws(error)
      const next = sinon.stub()

      await ctx.ProjectUploadController.importDocument(ctx.req, ctx.res, next)

      sinon.assert.calledOnce(ctx.res.json)
      sinon.assert.calledOnceWithExactly(next, error)
      sinon.assert.calledWith(ctx.fsPromises.unlink, '/tmp/paper.zip')
      sinon.assert.calledWith(ctx.fsPromises.unlink, '/tmp/paper.docx')
    })

    it('uploadFile releases charged quota on invalid filename and folder lookup failure', async function (ctx) {
      ctx.req.params = { Project_id: '507f191e810c19729de860ea' }
      ctx.req.query = { folder_id: '507f191e810c19729de860eb' }
      ctx.req.body = { name: '' }
      ctx.req.file = uploadedFile('/tmp/bad.pdf')
      ctx.req.releaseQuota = sinon.stub().resolves()
      ctx.fsPromises.unlink = sinon.stub().resolves()

      await ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      expect(ctx.res.statusCode).to.equal(422)
      expect(ctx.req.releaseQuota.callCount).to.equal(1)

      ctx.req.body = { name: 'ok.pdf', relativePath: 'a/b/ok.pdf' }
      ctx.ProjectLocator.promises.findElement = sinon
        .stub()
        .rejects(new Error('folder lookup failed'))
      await expect(
        ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      ).to.be.rejectedWith('folder lookup failed')
      expect(ctx.req.releaseQuota.callCount).to.equal(2)
    })

    it('multerMiddleware releases charged quota on LIMIT_FILE_SIZE, abort, and missing file', async function (ctx) {
      vi.resetModules()
      const uploadSingle = sinon.stub()
      class MulterError extends Error {
        constructor(code) {
          super(code)
          this.code = code
        }
      }
      vi.doMock('../../../../app/src/infrastructure/Multer.mjs', async () => ({
        ...(await vi.importActual(
          '../../../../app/src/infrastructure/Multer.mjs'
        )),
        multer: { MulterError },
        multerUploadHandler: sinon
          .stub()
          .returns({ single: sinon.stub().returns(uploadSingle) }),
      }))
      vi.doMock('@overleaf/settings', () => ({ default: { path: {} } }))
      vi.doMock('@overleaf/metrics', () => ({ default: ctx.metrics }))
      vi.doMock('node:fs', () => ({ default: { unlink: sinon.stub() } }))
      const controller = (await import(modulePath)).default

      const releaseQuota = sinon.stub().resolves()
      const next = sinon.stub()

      uploadSingle.callsFake((_req, _res, cb) =>
        cb(new MulterError('LIMIT_FILE_SIZE'))
      )
      controller.multerMiddleware({ ...ctx.req, releaseQuota }, ctx.res, next)
      expect(releaseQuota.callCount).to.equal(1)

      uploadSingle.callsFake((_req, _res, cb) => cb(new Error('aborted')))
      controller.multerMiddleware(
        { ...ctx.req, destroyed: true, releaseQuota },
        ctx.res,
        next
      )
      expect(releaseQuota.callCount).to.equal(2)

      uploadSingle.callsFake((_req, _res, cb) => cb(null))
      controller.multerMiddleware(
        { ...ctx.req, file: undefined, releaseQuota },
        ctx.res,
        next
      )
      expect(releaseQuota.callCount).to.equal(3)
    })

    it('uploadProject keeps Hindi zip name on deferred upload and uploadFile releases quota on overlong Hindi filename', async function (ctx) {
      ctx.req.body = { name: 'मेरा शोध.ZIP', keepName: 'true' }
      ctx.req.file = uploadedFile('/tmp/hindi.zip')
      ctx.req.refuseUploadOf = sinon.stub()
      ctx.req.quotaChargedBytes = 0
      ctx.fs.unlink = sinon.stub()
      ctx.ProjectUploadManager.promises.createProjectFromZipArchive = sinon
        .stub()
        .resolves({ _id: 'proj-hi' })

      await ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
      expect(
        ctx.ProjectUploadManager.promises.createProjectFromZipArchive.calledOnceWithExactly(
          ctx.user_id,
          'मेरा शोध',
          '/tmp/hindi.zip',
          { keepName: true, alreadyChargedBytes: 0, commitQuota: undefined }
        )
      ).to.equal(true)

      ctx.req.params = { Project_id: '507f191e810c19729de860ea' }
      ctx.req.query = { folder_id: '507f191e810c19729de860eb' }
      ctx.req.body = { name: 'अ'.repeat(151) }
      ctx.req.file = uploadedFile('/tmp/long.pdf')
      ctx.req.releaseQuota = sinon.stub().resolves()
      ctx.fsPromises.unlink = sinon.stub().resolves()
      await ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      expect(ctx.res.statusCode).to.equal(422)
      expect(ctx.req.releaseQuota.calledOnce).to.equal(true)
    })

    it('returns 507 upload_disk_full on ENOSPC across uploadProject, uploadFile, importDocument, and forwards multer errors', async function (ctx) {
      const enospc = Object.assign(new Error('no space left on device'), {
        code: 'ENOSPC',
      })
      ctx.req.i18n = { translate: key => `translated:${key}` }
      ctx.fs.unlink = sinon.stub()
      ctx.fsPromises.unlink = sinon.stub().resolves()

      // uploadProject
      ctx.req.body = { name: 'disk.zip' }
      ctx.req.file = uploadedFile('/tmp/disk.zip')
      ctx.ProjectUploadManager.createProjectFromZipArchive = sinon
        .stub()
        .callsArgWith(4, enospc)
      ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
      expect(ctx.res.statusCode).to.equal(507)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        success: false,
        error: 'translated:upload_disk_full',
      })

      // uploadFile
      ctx.res = new MockResponse(vi)
      ctx.req.params = { Project_id: '507f191e810c19729de860ea' }
      ctx.req.query = { folder_id: '507f191e810c19729de860eb' }
      ctx.req.body = { name: 'file.pdf' }
      ctx.req.file = uploadedFile('/tmp/file.pdf')
      ctx.FileSystemImportManager.addEntity = sinon
        .stub()
        .callsArgWith(6, enospc)
      await ctx.ProjectUploadController.uploadFile(ctx.req, ctx.res)
      expect(ctx.res.statusCode).to.equal(507)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        success: false,
        error: 'upload_disk_full',
      })

      // importDocument
      ctx.res = new MockResponse(vi)
      ctx.req.query = { type: 'docx' }
      ctx.req.body = { name: 'paper.docx' }
      ctx.req.file = uploadedFile('/tmp/paper.docx')
      ctx.DocumentConversionManager.promises.convertDocumentToLaTeXZipArchive =
        sinon
          .stub()
          .rejects(Object.assign(new Error('wrap'), { cause: enospc }))
      await ctx.ProjectUploadController.importDocument(ctx.req, ctx.res)
      expect(ctx.res.statusCode).to.equal(507)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        success: false,
        error: 'translated:upload_disk_full',
      })

      // multerMiddleware
      vi.resetModules()
      const uploadSingle = sinon
        .stub()
        .callsFake((_req, _res, cb) => cb(enospc))
      class MulterError extends Error {}
      vi.doMock('../../../../app/src/infrastructure/Multer.mjs', async () => ({
        ...(await vi.importActual(
          '../../../../app/src/infrastructure/Multer.mjs'
        )),
        multer: { MulterError },
        multerUploadHandler: sinon
          .stub()
          .returns({ single: sinon.stub().returns(uploadSingle) }),
      }))
      vi.doMock('@overleaf/settings', () => ({ default: { path: {} } }))
      vi.doMock('@overleaf/metrics', () => ({ default: ctx.metrics }))
      vi.doMock('node:fs', () => ({ default: { unlink: sinon.stub() } }))
      const controller = (await import(modulePath)).default

      const resProject = new MockResponse(vi)
      const releaseQuota = sinon.stub().resolves()
      const next = sinon.stub()
      controller.multerMiddleware(
        { ...ctx.req, complete: true, destroyed: true, releaseQuota },
        resProject,
        next
      )

      sinon.assert.calledOnceWithExactly(next, enospc)
      sinon.assert.notCalled(releaseQuota)
    })

    it('handles Hindi filenames on ENOSPC and cyclic error causes without hanging', async function (ctx) {
      ctx.req.i18n = { translate: key => `translated:${key}` }
      ctx.fs.unlink = sinon.stub()

      const enospc = Object.assign(new Error('no space'), { code: 'ENOSPC' })
      ctx.req.body = { name: 'शोधपत्र.zip' }
      ctx.req.file = uploadedFile('/tmp/hindi-disk.zip')
      ctx.ProjectUploadManager.createProjectFromZipArchive = sinon
        .stub()
        .callsArgWith(4, enospc)
      ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
      expect(ctx.res.statusCode).to.equal(507)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        success: false,
        error: 'translated:upload_disk_full',
      })

      const cyclic = new Error('cyclic failure')
      cyclic.cause = cyclic
      ctx.res = new MockResponse(vi)
      ctx.req.body = { name: 'अ'.repeat(200) + '.zip' }
      ctx.req.file = uploadedFile('/tmp/cyclic.zip')
      ctx.ProjectUploadManager.createProjectFromZipArchive = sinon
        .stub()
        .callsArgWith(4, cyclic)
      ctx.ProjectUploadController.uploadProject(ctx.req, ctx.res)
      expect(ctx.res.statusCode).to.equal(500)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        success: false,
        error: 'translated:upload_failed',
      })
    })
  })
})
