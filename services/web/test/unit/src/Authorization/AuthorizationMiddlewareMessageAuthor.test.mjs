import { beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'
import mongodb from 'mongodb-legacy'

const { ObjectId } = mongodb

const MODULE_PATH =
  '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'

// Guards the routes behind the `chat-edit-delete` feature:
// DELETE /project/:project_id/messages/:message_id and
// POST /project/:project_id/messages/:message_id/edit
describe('AuthorizationMiddleware.ensureUserIsMessageAuthor', function () {
  beforeEach(async function (ctx) {
    ctx.userId = new ObjectId().toString()
    ctx.projectId = new ObjectId().toString()
    ctx.messageId = new ObjectId().toString()

    ctx.SessionManager = {
      getLoggedInUserId: sinon.stub().returns(ctx.userId),
    }
    ctx.HttpErrorHandler = { forbidden: sinon.stub(), notFound: sinon.stub() }
    ctx.ChatApiHandler = {
      promises: { getGlobalMessage: sinon.stub() },
    }

    vi.doMock(
      '../../../../app/src/Features/Authorization/AuthorizationManager',
      () => ({ default: { promises: {} } })
    )
    vi.doMock('../../../../app/src/Features/Errors/HttpErrorHandler', () => ({
      default: ctx.HttpErrorHandler,
    }))
    vi.doMock(
      '../../../../app/src/Features/Authentication/AuthenticationController',
      () => ({ default: {} })
    )
    vi.doMock(
      '../../../../app/src/Features/Authentication/SessionManager',
      () => ({ default: ctx.SessionManager })
    )
    vi.doMock(
      '../../../../app/src/Features/TokenAccess/TokenAccessHandler',
      () => ({ default: {} })
    )
    vi.doMock(
      '../../../../app/src/Features/Helpers/AdminAuthorizationHelper',
      () => ({ default: { canRedirectToAdminDomain: () => false } })
    )
    vi.doMock(
      '../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler',
      () => ({ default: {} })
    )
    vi.doMock('../../../../app/src/Features/Chat/ChatApiHandler', () => ({
      default: ctx.ChatApiHandler,
    }))

    ctx.AuthorizationMiddleware = (await import(MODULE_PATH)).default
    ctx.req = {
      params: { project_id: ctx.projectId, message_id: ctx.messageId },
      session: {},
    }
    ctx.res = {}
    ctx.next = sinon.stub()
  })

  it('lets the author of the message through', async function (ctx) {
    ctx.ChatApiHandler.promises.getGlobalMessage.resolves({
      id: ctx.messageId,
      user_id: ctx.userId,
    })

    await ctx.AuthorizationMiddleware.ensureUserIsMessageAuthor(
      ctx.req,
      ctx.res,
      ctx.next
    )

    sinon.assert.calledWith(
      ctx.ChatApiHandler.promises.getGlobalMessage,
      ctx.projectId,
      ctx.messageId
    )
    sinon.assert.calledOnce(ctx.next)
    expect(ctx.next.firstCall.args).to.have.length(0)
    sinon.assert.notCalled(ctx.HttpErrorHandler.forbidden)
  })

  it('refuses another member of the project', async function (ctx) {
    ctx.ChatApiHandler.promises.getGlobalMessage.resolves({
      id: ctx.messageId,
      user_id: new ObjectId().toString(),
    })

    await ctx.AuthorizationMiddleware.ensureUserIsMessageAuthor(
      ctx.req,
      ctx.res,
      ctx.next
    )

    sinon.assert.calledWith(ctx.HttpErrorHandler.forbidden, ctx.req, ctx.res)
    sinon.assert.notCalled(ctx.next)
  })

  it('refuses a request without a logged in user', async function (ctx) {
    ctx.SessionManager.getLoggedInUserId.returns(null)

    await ctx.AuthorizationMiddleware.ensureUserIsMessageAuthor(
      ctx.req,
      ctx.res,
      ctx.next
    )

    sinon.assert.calledWith(ctx.HttpErrorHandler.forbidden, ctx.req, ctx.res)
    sinon.assert.notCalled(ctx.ChatApiHandler.promises.getGlobalMessage)
    sinon.assert.notCalled(ctx.next)
  })

  it('answers 404 when the chat service has no such message', async function (ctx) {
    const error = Object.assign(new Error('request failed'), {
      response: { status: 404 },
    })
    ctx.ChatApiHandler.promises.getGlobalMessage.rejects(error)

    await ctx.AuthorizationMiddleware.ensureUserIsMessageAuthor(
      ctx.req,
      ctx.res,
      ctx.next
    )

    sinon.assert.calledWith(ctx.HttpErrorHandler.notFound, ctx.req, ctx.res)
    sinon.assert.notCalled(ctx.HttpErrorHandler.forbidden)
    sinon.assert.notCalled(ctx.next)
  })

  it('passes any other error on', async function (ctx) {
    const error = new Error('chat service unavailable')
    ctx.ChatApiHandler.promises.getGlobalMessage.rejects(error)

    await ctx.AuthorizationMiddleware.ensureUserIsMessageAuthor(
      ctx.req,
      ctx.res,
      ctx.next
    )

    sinon.assert.calledWith(ctx.next, error)
    sinon.assert.notCalled(ctx.HttpErrorHandler.forbidden)
  })
})
