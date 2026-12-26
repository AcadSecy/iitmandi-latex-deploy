import { beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'

const modulePath =
  '../../../../app/src/Features/LinkedFiles/LinkedFilesController.mjs'

describe('LinkedFilesController storage quota error handling', function () {
  beforeEach(async function (ctx) {
    vi.doMock(
      '../../../../app/src/Features/SplitTests/SplitTestHandler',
      () => ({ default: { promises: { featureFlagEnabled: sinon.stub() } } })
    )
    vi.doMock(
      '../../../../app/src/Features/Authentication/SessionManager',
      () => ({ default: { getLoggedInUserId: sinon.stub() } })
    )
    vi.doMock(
      '../../../../app/src/Features/Analytics/AnalyticsManager',
      () => ({ default: {} })
    )
    vi.doMock(
      '../../../../app/src/Features/LinkedFiles/LinkedFilesHandler',
      () => ({ default: { promises: { getFileById: sinon.stub() } } })
    )
    vi.doMock(
      '../../../../app/src/Features/Editor/EditorRealTimeController',
      () => ({ default: { emitToRoom: sinon.stub() } })
    )
    vi.doMock(
      '../../../../app/src/Features/LinkedFiles/ProjectOutputFileAgent',
      () => ({ default: {} })
    )
    vi.doMock(
      '../../../../app/src/Features/LinkedFiles/ProjectFileAgent',
      () => ({ default: {} })
    )
    vi.doMock('../../../../app/src/Features/LinkedFiles/UrlAgent', () => ({
      default: {},
    }))
    vi.doMock('../../../../app/src/infrastructure/Modules.mjs', () => ({
      default: { linkedFileAgentsIncludes: sinon.stub().resolves({}) },
    }))
    ctx.LinkedFilesController = (await import(modulePath)).default
  })

  it('maps StorageQuotaExceededError to 400 with the translated quota message', async function (ctx) {
    const Errors = (
      await import('../../../../app/src/Features/Errors/Errors.js')
    ).default
    const res = {
      status: sinon.stub().returnsThis(),
      json: sinon.stub().returnsThis(),
      locals: { translate: key => `t:${key}` },
    }
    const next = sinon.stub()
    ctx.LinkedFilesController.handleError(
      new Errors.StorageQuotaExceededError(),
      {},
      { provider: 'url', url: 'https://example.com/a.pdf' },
      {},
      res,
      next
    )
    expect(next.called).to.equal(false)
    expect(res.status.calledOnceWithExactly(400)).to.equal(true)
    expect(
      res.json.calledOnceWithExactly({ message: 't:storage_quota_exceeded' })
    ).to.equal(true)
  })
})
