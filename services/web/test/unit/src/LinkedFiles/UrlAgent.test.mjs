import { beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'
import { Readable } from 'node:stream'

const modulePath = '../../../../app/src/Features/LinkedFiles/UrlAgent.mjs'

describe('UrlAgent', function () {
  beforeEach(async function (ctx) {
    ctx.projectId = 'project-id'
    ctx.fileName = 'linked-file.pdf'
    ctx.parentFolderId = 'parent-folder-id'
    ctx.userId = 'user-id'
    ctx.linkedFileData = {
      provider: 'url',
      url: 'https://example.com/file.pdf',
    }
    ctx.file = { _id: 'new-file-id' }
    ctx.readStream = Readable.from(['content'])
    ctx.Settings = { maxUploadSize: 2048 }
    ctx.RequestFailedError = class RequestFailedError extends Error {}
    ctx.fetchStream = sinon.stub().resolves(ctx.readStream)
    ctx.LinkedFilesHandler = {
      promises: {
        importFromStream: sinon.stub().resolves(ctx.file),
      },
    }
    ctx.UrlHelper = {
      prependHttpIfNeeded: url => url,
      wrapUrlWithProxy: url => url,
    }

    vi.doMock('@overleaf/settings', () => ({ default: ctx.Settings }))
    vi.doMock('@overleaf/fetch-utils', () => ({
      fetchStream: ctx.fetchStream,
      RequestFailedError: ctx.RequestFailedError,
    }))
    vi.doMock(
      '../../../../app/src/Features/LinkedFiles/LinkedFilesHandler.mjs',
      () => ({ default: ctx.LinkedFilesHandler })
    )
    vi.doMock(
      '../../../../app/src/Features/Helpers/UrlHelper.mjs',
      () => ({ default: ctx.UrlHelper })
    )
    // Import the error classes from the same module graph as the module under
    // test, so that instanceof checks on both sides agree.
    ctx.Errors = (
      await import('../../../../app/src/Features/Errors/Errors.js')
    ).default
    ctx.LinkedFilesErrors = (
      await import('../../../../app/src/Features/LinkedFiles/LinkedFilesErrors.mjs')
    ).default
    ctx.UrlAgent = (await import(modulePath)).default
    ctx.createLinkedFile = () =>
      ctx.UrlAgent.promises.createLinkedFile(
        ctx.projectId,
        ctx.linkedFileData,
        ctx.fileName,
        ctx.parentFolderId,
        ctx.userId
      )
  })

  it('passes the max upload size to importFromStream', async function (ctx) {
    expect(await ctx.createLinkedFile()).to.equal('new-file-id')

    expect(
      ctx.LinkedFilesHandler.promises.importFromStream
    ).to.have.been.calledWith(
      ctx.projectId,
      ctx.readStream,
      sinon.match({ provider: 'url', url: ctx.linkedFileData.url }),
      ctx.fileName,
      ctx.parentFolderId,
      ctx.userId,
      { maxSizeBytes: ctx.Settings.maxUploadSize }
    )
  })

  it('rethrows a FileTooLargeError from importFromStream as FileTooLargeError', async function (ctx) {
    ctx.LinkedFilesHandler.promises.importFromStream.rejects(
      new ctx.Errors.FileTooLargeError('file too large')
    )
    const error = await ctx.createLinkedFile().then(
      () => null,
      error => error
    )
    expect(error).to.be.instanceOf(ctx.Errors.FileTooLargeError)
    expect(error).to.not.be.instanceOf(
      ctx.LinkedFilesErrors.UrlFetchFailedError
    )
  })
})
