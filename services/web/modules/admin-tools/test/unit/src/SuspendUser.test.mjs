import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const APP = '../../../../../app/src'
const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/UserListController.mjs'
)

const ADMIN_ID = '507f1f77bcf86cd799439011'
const USER_ID = '507f1f77bcf86cd799439012'

// Every module the controller loads, so that nothing opens a connection
const OTHER_MODULES = [
  'models/DeletedUser',
  'models/DeletedProject',
  'Features/User/UserRegistrationHandler',
  'Features/Email/EmailHandler',
  'Features/Security/OneTimeTokenHandler',
  'Features/User/UserGetter',
  'Features/User/UserDeleter',
  'Features/Project/UserSettingsHelper',
  'Features/Project/ProjectDeleter',
  'Features/Collaborators/OwnershipTransferHandler',
  'Features/Errors/ErrorController',
  'infrastructure/mongodb',
]

describe('suspending an account from the admin page', function () {
  beforeEach(async function (ctx) {
    ctx.user = { _id: USER_ID, suspended: false, save: sinon.stub().resolves() }
    ctx.User = {
      findById: sinon.stub().returns({ exec: async () => ctx.user }),
      countDocuments: sinon.stub().resolves(1),
    }
    ctx.UserUpdater = {
      promises: {
        suspendUser: sinon.stub().resolves(),
        changeEmailAddress: sinon.stub().resolves(),
      },
    }
    ctx.UserSessionsManager = {
      promises: { removeSessionsFromRedis: sinon.stub().resolves(1) },
    }
    ctx.UserAuditLogHandler = {
      promises: { addEntry: sinon.stub().resolves() },
    }
    ctx.ProjectGetter = {
      promises: {
        findAllUsersProjects: sinon.stub().resolves({
          owned: [{ _id: 'project-1' }],
          readAndWrite: [{ _id: 'project-2' }],
          readOnly: [],
        }),
      },
    }
    ctx.EditorRealTimeController = { emitToRoom: sinon.stub() }
    ctx.HttpErrorHandler = { unprocessableEntity: sinon.stub() }

    for (const name of OTHER_MODULES) {
      vi.doMock(path.join(import.meta.dirname, APP, `${name}.mjs`), () => ({
        default: {},
        db: {},
        DeletedUser: {},
        DeletedProject: {},
      }))
    }
    vi.doMock(
      path.join(
        import.meta.dirname,
        '../../../../retention/app/src/Retention.mjs'
      ),
      () => ({ default: {} })
    )
    const mock = (name, value) =>
      vi.doMock(path.join(import.meta.dirname, APP, `${name}.mjs`), () => value)
    mock('models/User', { User: ctx.User })
    mock('Features/User/UserUpdater', { default: ctx.UserUpdater })
    mock('Features/User/UserSessionsManager', {
      default: ctx.UserSessionsManager,
    })
    mock('Features/User/UserAuditLogHandler', {
      default: ctx.UserAuditLogHandler,
    })
    mock('Features/Project/ProjectGetter', { default: ctx.ProjectGetter })
    mock('Features/Editor/EditorRealTimeController', {
      default: ctx.EditorRealTimeController,
    })
    mock('Features/Errors/HttpErrorHandler', { default: ctx.HttpErrorHandler })
    mock('Features/Authentication/SessionManager', {
      default: {
        getLoggedInUserId: () => ADMIN_ID,
        setInSessionUser: sinon.stub(),
      },
    })

    // The same copy of the class as the controller, which is loaded afresh
    ctx.Errors = (await import(`${APP}/Features/Errors/Errors.js`)).default
    ctx.Controller = (await import(modulePath)).default
    ctx.req = new MockRequest(vi)
    ctx.req.ip = '10.0.0.1'
    ctx.req.logger = { addFields: sinon.stub() }
    ctx.req.i18n = { translate: key => key }
    ctx.res = new MockResponse(vi)
    ctx.update = async (userId, body) => {
      ctx.req.params = { userId }
      ctx.req.body = body
      const next = sinon.stub()
      await ctx.Controller.updateUser(ctx.req, ctx.res, next)
      if (next.called) throw next.firstCall.args[0]
      return ctx.res.body && JSON.parse(ctx.res.body)
    }
  })

  it('ends the sessions of the account and records who did it', async function (ctx) {
    expect(await ctx.update(USER_ID, { suspended: true })).to.deep.equal({
      suspended: true,
    })
    sinon.assert.calledOnceWithExactly(
      ctx.UserUpdater.promises.suspendUser,
      USER_ID,
      { initiatorId: ADMIN_ID, ip: '10.0.0.1' }
    )
  })

  it('closes the projects the person has open, after their session', async function (ctx) {
    await ctx.update(USER_ID, { suspended: true })
    for (const projectId of ['project-1', 'project-2']) {
      sinon.assert.calledWithExactly(
        ctx.EditorRealTimeController.emitToRoom,
        projectId,
        'userRemovedFromProject',
        USER_ID
      )
    }
    sinon.assert.calledTwice(ctx.EditorRealTimeController.emitToRoom)
    // otherwise the editor would connect again at once
    sinon.assert.callOrder(
      ctx.UserUpdater.promises.suspendUser,
      ctx.EditorRealTimeController.emitToRoom
    )
  })

  it('finishes a suspension that stopped half way', async function (ctx) {
    ctx.user.suspended = true
    ctx.UserUpdater.promises.suspendUser.rejects(
      new ctx.Errors.NotFoundError('user id not found or already suspended')
    )
    await ctx.update(USER_ID, { suspended: true })
    sinon.assert.calledOnceWithExactly(
      ctx.UserSessionsManager.promises.removeSessionsFromRedis,
      { _id: USER_ID }
    )
    sinon.assert.calledTwice(ctx.EditorRealTimeController.emitToRoom)
  })

  it('reports a suspension that failed', async function (ctx) {
    ctx.UserUpdater.promises.suspendUser.rejects(new Error('redis is down'))
    await expect(ctx.update(USER_ID, { suspended: true })).to.be.rejectedWith(
      'redis is down'
    )
    expect(ctx.res.body).to.equal(undefined)
  })

  it('refuses to suspend your own account', async function (ctx) {
    await ctx.update(ADMIN_ID, { suspended: true })
    sinon.assert.calledOnceWithExactly(
      ctx.HttpErrorHandler.unprocessableEntity,
      ctx.req,
      ctx.res,
      'cannot_suspend_own_account'
    )
    sinon.assert.notCalled(ctx.UserUpdater.promises.suspendUser)
    sinon.assert.notCalled(ctx.user.save)
  })

  it('records lifting a suspension through UserUpdater without touching sessions or projects', async function (ctx) {
    ctx.user.suspended = true
    ctx.UserUpdater.promises.unsuspendUser = sinon.stub().resolves()
    expect(await ctx.update(USER_ID, { suspended: false })).to.deep.equal({
      suspended: false,
    })
    sinon.assert.calledOnceWithExactly(
      ctx.UserUpdater.promises.unsuspendUser,
      USER_ID,
      { initiatorId: ADMIN_ID, ip: '10.0.0.1' }
    )
    sinon.assert.notCalled(ctx.user.save)
    sinon.assert.notCalled(ctx.UserUpdater.promises.suspendUser)
    sinon.assert.notCalled(ctx.EditorRealTimeController.emitToRoom)
  })

  it('handles lifting a suspension that another admin already lifted', async function (ctx) {
    ctx.user.suspended = true
    ctx.UserUpdater.promises.unsuspendUser = sinon
      .stub()
      .rejects(
        new ctx.Errors.NotFoundError('user id not found or not suspended')
      )
    expect(await ctx.update(USER_ID, { suspended: false })).to.deep.equal({
      suspended: false,
    })
    sinon.assert.calledOnce(ctx.UserUpdater.promises.unsuspendUser)
    sinon.assert.notCalled(ctx.user.save)
  })

  it('reports lifting a suspension that failed', async function (ctx) {
    ctx.user.suspended = true
    ctx.UserUpdater.promises.unsuspendUser = sinon
      .stub()
      .rejects(new Error('db is down'))
    await expect(ctx.update(USER_ID, { suspended: false })).to.be.rejectedWith(
      'db is down'
    )
    expect(ctx.res.body).to.equal(undefined)
  })

  it('leaves other updates as they were', async function (ctx) {
    ctx.user.first_name = 'Asha'
    expect(await ctx.update(USER_ID, { firstName: ' Usha ' })).to.deep.equal({
      firstName: 'Usha',
    })
    sinon.assert.notCalled(ctx.UserUpdater.promises.suspendUser)
  })

  it('refuses to remove your own admin access', async function (ctx) {
    await ctx.update(ADMIN_ID, { isAdmin: false })
    sinon.assert.calledOnceWithExactly(
      ctx.HttpErrorHandler.unprocessableEntity,
      ctx.req,
      ctx.res,
      'cannot_remove_own_admin'
    )
    sinon.assert.notCalled(ctx.user.save)
  })

  it('refuses self suspend and self demote when userId differs only by hex case', async function (ctx) {
    await ctx.update(ADMIN_ID.toUpperCase(), { suspended: true })
    sinon.assert.calledWithExactly(
      ctx.HttpErrorHandler.unprocessableEntity,
      ctx.req,
      ctx.res,
      'cannot_suspend_own_account'
    )
    await ctx.update(ADMIN_ID.toUpperCase(), { isAdmin: false })
    sinon.assert.calledWithExactly(
      ctx.HttpErrorHandler.unprocessableEntity,
      ctx.req,
      ctx.res,
      'cannot_remove_own_admin'
    )
    sinon.assert.notCalled(ctx.UserUpdater.promises.suspendUser)
    sinon.assert.notCalled(ctx.user.save)
  })

  it('refuses to suspend the last active admin', async function (ctx) {
    ctx.user.isAdmin = true
    ctx.User.countDocuments.resolves(0)
    await ctx.update(USER_ID, { suspended: true })
    sinon.assert.calledOnceWithExactly(
      ctx.HttpErrorHandler.unprocessableEntity,
      ctx.req,
      ctx.res,
      'cannot_remove_last_admin'
    )
    sinon.assert.notCalled(ctx.UserUpdater.promises.suspendUser)
  })

  it('refuses to remove admin access from the last active admin', async function (ctx) {
    ctx.user.isAdmin = true
    ctx.User.countDocuments.resolves(0)
    await ctx.update(USER_ID, { isAdmin: false })
    sinon.assert.calledOnceWithExactly(
      ctx.HttpErrorHandler.unprocessableEntity,
      ctx.req,
      ctx.res,
      'cannot_remove_last_admin'
    )
    sinon.assert.notCalled(ctx.user.save)
  })

  it('allows demoting an active admin when another active admin exists', async function (ctx) {
    ctx.user.isAdmin = true
    ctx.user.suspended = false
    ctx.User.countDocuments.resolves(1)
    expect(await ctx.update(USER_ID, { isAdmin: false })).to.deep.equal({
      isAdmin: false,
    })
    sinon.assert.calledOnce(ctx.user.save)
    sinon.assert.calledOnceWithExactly(
      ctx.UserAuditLogHandler.promises.addEntry,
      USER_ID,
      'admin-revoked',
      ADMIN_ID,
      '10.0.0.1',
      {}
    )
    sinon.assert.calledOnceWithExactly(
      ctx.UserSessionsManager.promises.removeSessionsFromRedis,
      { _id: USER_ID }
    )
    sinon.assert.callOrder(
      ctx.user.save,
      ctx.UserSessionsManager.promises.removeSessionsFromRedis
    )
  })

  it('does not end sessions when admin status was already false or saving fails', async function (ctx) {
    ctx.user.isAdmin = false
    await ctx.update(USER_ID, { isAdmin: false })
    sinon.assert.notCalled(
      ctx.UserSessionsManager.promises.removeSessionsFromRedis
    )

    ctx.user.isAdmin = true
    ctx.user.suspended = false
    ctx.User.countDocuments.resolves(1)
    ctx.user.save.rejects(new Error('save failed'))
    await expect(ctx.update(USER_ID, { isAdmin: false })).to.be.rejectedWith(
      'problem updating user settings'
    )
    sinon.assert.notCalled(
      ctx.UserSessionsManager.promises.removeSessionsFromRedis
    )
  })

  it('changes no rights when the audit entry cannot be written', async function (ctx) {
    ctx.user.isAdmin = false
    ctx.UserAuditLogHandler.promises.addEntry.rejects(new Error('no database'))
    await expect(ctx.update(USER_ID, { isAdmin: true })).to.be.rejectedWith(
      'no database'
    )
    expect(ctx.user.save).not.to.have.been.called
    expect(ctx.user.isAdmin).to.equal(false)
  })

  it('writes an admin-granted audit entry when promoting a user to admin', async function (ctx) {
    ctx.user.isAdmin = false
    expect(await ctx.update(USER_ID, { isAdmin: true })).to.deep.equal({
      isAdmin: true,
    })
    sinon.assert.calledOnce(ctx.user.save)
    sinon.assert.calledOnceWithExactly(
      ctx.UserAuditLogHandler.promises.addEntry,
      USER_ID,
      'admin-granted',
      ADMIN_ID,
      '10.0.0.1',
      {}
    )
  })

  it('does not write an admin audit entry when admin status does not change', async function (ctx) {
    ctx.user.isAdmin = undefined
    expect(await ctx.update(USER_ID, { isAdmin: false })).to.deep.equal({
      isAdmin: false,
    })
    ctx.user.isAdmin = true
    expect(await ctx.update(USER_ID, { isAdmin: true })).to.deep.equal({})
    sinon.assert.notCalled(ctx.UserAuditLogHandler.promises.addEntry)
  })

  it('writes the admin audit entry before it saves the change', async function (ctx) {
    ctx.user.isAdmin = false
    await ctx.update(USER_ID, { isAdmin: true })
    sinon.assert.callOrder(
      ctx.UserAuditLogHandler.promises.addEntry,
      ctx.user.save
    )
  })

  it('allows demoting an already suspended admin without another active admin', async function (ctx) {
    ctx.user.isAdmin = true
    ctx.user.suspended = true
    ctx.User.countDocuments.resolves(0)
    expect(await ctx.update(USER_ID, { isAdmin: false })).to.deep.equal({
      isAdmin: false,
    })
    sinon.assert.notCalled(ctx.User.countDocuments)
    sinon.assert.calledOnce(ctx.user.save)
    sinon.assert.calledOnceWithExactly(
      ctx.UserAuditLogHandler.promises.addEntry,
      USER_ID,
      'admin-revoked',
      ADMIN_ID,
      '10.0.0.1',
      {}
    )
  })

  it('uses the lowercase user id when suspending sessions and closing editors', async function (ctx) {
    await ctx.update(USER_ID.toUpperCase(), { suspended: true })
    sinon.assert.calledOnceWithExactly(
      ctx.UserUpdater.promises.suspendUser,
      USER_ID,
      { initiatorId: ADMIN_ID, ip: '10.0.0.1' }
    )
    for (const projectId of ['project-1', 'project-2']) {
      sinon.assert.calledWithExactly(
        ctx.EditorRealTimeController.emitToRoom,
        projectId,
        'userRemovedFromProject',
        USER_ID
      )
    }
  })

  it('uses the lowercase user id when finishing a partial suspension', async function (ctx) {
    ctx.user.suspended = true
    ctx.UserUpdater.promises.suspendUser.rejects(
      new ctx.Errors.NotFoundError('user id not found or already suspended')
    )
    await ctx.update(USER_ID.toUpperCase(), { suspended: true })
    sinon.assert.calledOnceWithExactly(
      ctx.UserSessionsManager.promises.removeSessionsFromRedis,
      { _id: USER_ID }
    )
  })
})
