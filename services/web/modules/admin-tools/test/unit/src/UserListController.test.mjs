import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'
import Settings from '@overleaf/settings'
import mongodb from 'mongodb-legacy'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const { ObjectId } = mongodb
const APP = '../../../../../app/src'
const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/UserListController.mjs'
)

const USER_ID = '507f1f77bcf86cd799439012'
const NEW_OWNER_ID = '507f1f77bcf86cd799439013'

// Every module the controller loads, so that nothing opens a connection
const OTHER_MODULES = [
  'models/DeletedProject',
  'Features/User/UserGetter',
  'Features/User/UserUpdater',
  'Features/User/UserSessionsManager',
  'Features/Project/UserSettingsHelper',
  'Features/Project/ProjectDeleter',
  'Features/Project/ProjectGetter',
  'Features/Editor/EditorRealTimeController',
]

describe('UserListController', function () {
  beforeEach(async function (ctx) {
    ctx.projectIds = [new ObjectId(), new ObjectId()]
    ctx.Transfer = {
      promises: {
        transferAllProjectsToUser: sinon.stub().resolves(),
        transferOwnership: sinon.stub().resolves(),
      },
    }
    ctx.UserDeleter = {
      promises: {
        deleteUser: sinon.stub().resolves(),
        expireDeletedUser: sinon.stub().resolves(),
      },
    }
    ctx.UserAuditLogHandler = {
      promises: {
        addEntry: sinon.stub().resolves(),
      },
    }
    ctx.DeletedProject = {
      find: sinon.stub().returns({ exec: async () => [] }),
    }
    ctx.ProjectDeleter = {
      promises: {
        undeleteProject: sinon.stub().resolves(),
      },
    }
    ctx.Retention = {
      recordRestored: sinon.stub().resolves(),
    }
    ctx.user = { email: 'old@example.com', save: sinon.stub().resolves() }
    ctx.User = {
      findById: () => ({ exec: async () => ctx.user }),
      findOne: sinon.stub().returns({ lean: async () => null }),
      create: sinon.stub().resolves(),
      countDocuments: sinon.stub().resolves(1),
      updateOne: sinon.stub().returns({ exec: async () => {} }),
    }
    ctx.Registration = { promises: { registerNewUser: sinon.stub() } }
    ctx.HttpErrorHandler = { unprocessableEntity: sinon.stub() }
    ctx.find = sinon.stub().returns({
      toArray: async () => ctx.projectIds.map(_id => ({ _id })),
    })
    ctx.findToken = sinon.stub().resolves(null)
    ctx.ErrorController = {
      notFound: sinon.stub(),
      forbidden: sinon.stub(),
    }

    const mock = (name, value) =>
      vi.doMock(path.join(import.meta.dirname, APP, `${name}.mjs`), () => value)
    for (const name of OTHER_MODULES) {
      mock(name, { default: {}, DeletedProject: {} })
    }
    mock('infrastructure/mongodb', {
      db: { projects: { find: ctx.find }, tokens: { findOne: ctx.findToken } },
      ObjectId,
    })
    mock('Features/Errors/ErrorController', { default: ctx.ErrorController })
    mock('models/User', { User: ctx.User })
    mock('models/DeletedUser', {
      DeletedUser: {
        findOne: () => ({
          lean: async () => ({ deleterData: { deletedAt: 'today' } }),
        }),
      },
    })
    ctx.sendEmail = sinon.stub().resolves()
    mock('Features/Email/EmailHandler', {
      default: { promises: { sendEmail: ctx.sendEmail } },
    })
    mock('Features/Security/OneTimeTokenHandler', {
      default: {
        MAX_PEEKS: 4,
        promises: { getNewToken: sinon.stub().resolves('token') },
      },
    })
    mock('Features/User/UserRegistrationHandler', { default: ctx.Registration })
    mock('Features/User/UserDeleter', { default: ctx.UserDeleter })
    mock('Features/User/UserAuditLogHandler', {
      default: ctx.UserAuditLogHandler,
    })
    mock('models/DeletedProject', { DeletedProject: ctx.DeletedProject })
    mock('Features/Project/ProjectDeleter', { default: ctx.ProjectDeleter })
    vi.doMock(
      path.join(
        import.meta.dirname,
        '../../../../retention/app/src/Retention.mjs'
      ),
      () => ({ default: ctx.Retention })
    )
    mock('Features/Collaborators/OwnershipTransferHandler', {
      default: ctx.Transfer,
    })
    mock('Features/Errors/HttpErrorHandler', { default: ctx.HttpErrorHandler })
    mock('Features/Authentication/SessionManager', {
      default: { getLoggedInUserId: () => '507f1f77bcf86cd799439011' },
    })
    ctx.UserGetter = {
      promises: {
        getUsers: sinon.stub().resolves([]),
        getUser: sinon.stub().resolves({ email: 'user@example.com' }),
      },
    }
    ctx.UserSettingsHelper = {
      buildUserSettings: sinon.stub().resolves({ overallTheme: 'light-' }),
      getInitialTheme: sinon.stub().returns('light'),
    }
    mock('Features/User/UserGetter', { default: ctx.UserGetter })
    mock('Features/Project/UserSettingsHelper', {
      default: ctx.UserSettingsHelper,
    })
    ctx.DeletedUser = {
      aggregate: sinon.stub().resolves([]),
      findOne: () => ({
        lean: async () => ({ deleterData: { deletedAt: 'today' } }),
      }),
      deleteOne: sinon.stub().resolves({ deletedCount: 1 }),
    }
    mock('models/DeletedUser', { DeletedUser: ctx.DeletedUser })

    ctx.Controller = (await import(modulePath)).default
    ctx.req = new MockRequest(vi)
    ctx.req.params = { userId: USER_ID }
    ctx.res = new MockResponse(vi)
    ctx.next = sinon.stub()
  })

  it('passes the account theme into the rendered users page', async function (ctx) {
    const user = { ace: {}, signUpDate: new Date('2026-01-01T00:00:00Z') }
    ctx.User.findById = sinon.stub().resolves(user)
    await ctx.Controller.manageUsersPage(ctx.req, ctx.res, ctx.next)
    sinon.assert.calledWithExactly(
      ctx.User.findById,
      '507f1f77bcf86cd799439011',
      'ace signUpDate'
    )
    expect(ctx.res.renderedVariables.initialTheme).to.equal('light')
    sinon.assert.calledWithExactly(
      ctx.UserSettingsHelper.getInitialTheme,
      'light-'
    )
  })

  describe('deleting an account that cannot be deleted', function () {
    beforeEach(async function (ctx) {
      ctx.UserDeleter.promises.deleteUser.rejects(new Error('boom'))
      ctx.req.body = { toUserId: NEW_OWNER_ID }
      await ctx.Controller.deleteUser(ctx.req, ctx.res, ctx.next)
    })

    it('says so', async function (ctx) {
      sinon.assert.notCalled(ctx.next)
      sinon.assert.calledOnce(ctx.HttpErrorHandler.unprocessableEntity)
    })

    it('gives back the projects it had handed over, and no others', async function (ctx) {
      sinon.assert.calledOnce(ctx.Transfer.promises.transferAllProjectsToUser)
      expect(
        ctx.Transfer.promises.transferAllProjectsToUser.firstCall.args[0]
          .ipAddress
      ).to.equal(ctx.req.ip)
      const calls = ctx.Transfer.promises.transferOwnership.args
      expect(
        calls.map(([projectId, owner, opts]) => [
          projectId,
          owner,
          opts.ipAddress,
        ])
      ).to.deep.equal(ctx.projectIds.map(id => [id, USER_ID, ctx.req.ip]))
    })
  })

  it('leaves the projects with their new owner once the account is deleted', async function (ctx) {
    ctx.req.body = { toUserId: NEW_OWNER_ID }
    await ctx.Controller.deleteUser(ctx.req, ctx.res, ctx.next)
    expect(JSON.parse(ctx.res.body)).to.deep.equal({ deletedAt: 'today' })
    expect(
      ctx.Transfer.promises.transferAllProjectsToUser.firstCall.args[0]
        .ipAddress
    ).to.equal(ctx.req.ip)
    sinon.assert.notCalled(ctx.Transfer.promises.transferOwnership)
  })

  it('returns 422 without transferring projects or calling UserDeleter when the account no longer exists', async function (ctx) {
    ctx.user = null
    ctx.req.body = { toUserId: NEW_OWNER_ID }
    await ctx.Controller.deleteUser(ctx.req, ctx.res, ctx.next)
    sinon.assert.calledOnceWithExactly(
      ctx.HttpErrorHandler.unprocessableEntity,
      ctx.req,
      ctx.res,
      'Something went wrong. Does the account still exist?'
    )
    sinon.assert.notCalled(ctx.Transfer.promises.transferAllProjectsToUser)
    sinon.assert.notCalled(ctx.UserDeleter.promises.deleteUser)
  })

  describe('restoring a deleted account', function () {
    beforeEach(function (ctx) {
      ctx.HttpErrorHandler.conflict = sinon.stub()
      ctx.HttpErrorHandler.legacyInternal = sinon.stub()
      ctx.deletedUserData = {
        _id: USER_ID,
        email: 'primary@example.com',
        emails: [
          { email: 'primary@example.com' },
          { email: 'secondary@example.com' },
        ],
        suspended: true,
      }
      ctx.DeletedUser.findOne = () => ({
        lean: async () => ({ user: ctx.deletedUserData }),
      })
    })

    it('checks both primary and secondary email addresses before restoring', async function (ctx) {
      ctx.User.findOne.returns({ lean: async () => ({ _id: NEW_OWNER_ID }) })
      await ctx.Controller.restoreDeletedUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnce(ctx.User.findOne)
      expect(ctx.User.findOne.firstCall.args[0]).to.deep.equal({
        $or: [
          {
            email: {
              $in: ['primary@example.com', 'secondary@example.com'],
            },
          },
          {
            'emails.email': {
              $in: ['primary@example.com', 'secondary@example.com'],
            },
          },
        ],
      })
      sinon.assert.calledOnceWithExactly(
        ctx.HttpErrorHandler.conflict,
        ctx.req,
        ctx.res,
        'email_already_registered'
      )
      sinon.assert.notCalled(ctx.User.create)
      sinon.assert.notCalled(ctx.DeletedUser.deleteOne)
      sinon.assert.notCalled(ctx.UserAuditLogHandler.promises.addEntry)
    })

    it('answers with a conflict message instead of 500 when a concurrent click triggers E11000', async function (ctx) {
      ctx.User.create.rejects(
        Object.assign(new Error('E11000 duplicate key error'), {
          code: 11000,
          keyPattern: { _id: 1 },
        })
      )
      await ctx.Controller.restoreDeletedUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnce(ctx.HttpErrorHandler.conflict)
      expect(ctx.HttpErrorHandler.conflict.firstCall.args[2]).to.equal(
        'The account has already been restored.'
      )
      sinon.assert.notCalled(ctx.HttpErrorHandler.legacyInternal)
      sinon.assert.notCalled(ctx.DeletedUser.deleteOne)
      sinon.assert.notCalled(ctx.UserAuditLogHandler.promises.addEntry)
      sinon.assert.notCalled(ctx.DeletedProject.find)
    })

    it('answers with email_already_registered when a concurrent signup takes an address (E11000)', async function (ctx) {
      ctx.User.create.rejects(
        Object.assign(new Error('E11000 duplicate key error'), {
          code: 11000,
          keyPattern: { 'emails.email': 1 },
        })
      )
      await ctx.Controller.restoreDeletedUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnceWithExactly(
        ctx.HttpErrorHandler.conflict,
        ctx.req,
        ctx.res,
        'email_already_registered'
      )
      sinon.assert.notCalled(ctx.HttpErrorHandler.legacyInternal)
      sinon.assert.notCalled(ctx.UserAuditLogHandler.promises.addEntry)
    })

    it('writes a restore-account audit entry and restores only projects deleted with the account', async function (ctx) {
      const deletedProjectId = new ObjectId()
      ctx.DeletedProject.find.returns({
        exec: async () => [{ deleterData: { deletedProjectId } }],
      })
      await ctx.Controller.restoreDeletedUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnceWithExactly(
        ctx.UserAuditLogHandler.promises.addEntry,
        USER_ID,
        'restore-account',
        '507f1f77bcf86cd799439011',
        ctx.req.ip,
        {}
      )
      sinon.assert.calledOnceWithExactly(ctx.DeletedProject.find, {
        'project.owner_ref': USER_ID,
        'deleterData.deletedReason': 'account-deletion',
      })
      sinon.assert.calledOnceWithExactly(
        ctx.ProjectDeleter.promises.undeleteProject,
        deletedProjectId,
        { suffix: '' }
      )
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        restoredId: USER_ID,
        email: 'primary@example.com',
      })
    })

    it('clears stale trash retention dates for restored projects', async function (ctx) {
      const deletedProjectId = new ObjectId()
      ctx.DeletedProject.find.returns({
        exec: async () => [{ deleterData: { deletedProjectId } }],
      })
      await ctx.Controller.restoreDeletedUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnceWithExactly(
        ctx.Retention.recordRestored,
        deletedProjectId,
        USER_ID
      )
    })

    it('waits for remaining projects and logs errors when one project fails to undelete', async function (ctx) {
      const firstProjectId = new ObjectId()
      const secondProjectId = new ObjectId()
      let secondFinished = false
      ctx.DeletedProject.find.returns({
        exec: async () => [
          { deleterData: { deletedProjectId: firstProjectId } },
          { deleterData: { deletedProjectId: secondProjectId } },
        ],
      })
      ctx.ProjectDeleter.promises.undeleteProject
        .onFirstCall()
        .rejects(new Error('docstore failure'))
      ctx.ProjectDeleter.promises.undeleteProject
        .onSecondCall()
        .callsFake(async () => {
          await new Promise(resolve => setTimeout(resolve, 20))
          secondFinished = true
        })

      await ctx.Controller.restoreDeletedUser(ctx.req, ctx.res, ctx.next)

      expect(secondFinished).to.equal(true)
      sinon.assert.calledTwice(ctx.ProjectDeleter.promises.undeleteProject)
      sinon.assert.calledOnceWithExactly(
        ctx.Retention.recordRestored,
        secondProjectId,
        USER_ID
      )
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        restoredId: USER_ID,
        email: 'primary@example.com',
        failedProjectIds: [firstProjectId.toString()],
      })
    })

    it('reports projectListFailed when deleted projects cannot be listed', async function (ctx) {
      ctx.DeletedProject.find.returns({
        exec: async () => {
          throw new Error('mongo unavailable')
        },
      })

      await ctx.Controller.restoreDeletedUser(ctx.req, ctx.res, ctx.next)

      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        restoredId: USER_ID,
        email: 'primary@example.com',
        projectListFailed: true,
      })
    })
  })

  for (const badIsAdmin of ['true', 1, null, {}]) {
    it(`rejects registering a user when isAdmin is ${JSON.stringify(badIsAdmin)}`, async function (ctx) {
      ctx.req.body = { email: 'new@example.com', isAdmin: badIsAdmin }
      await ctx.Controller.registerNewUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnceWithExactly(
        ctx.HttpErrorHandler.unprocessableEntity,
        ctx.req,
        ctx.res,
        'invalid user update'
      )
      sinon.assert.notCalled(ctx.Registration.promises.registerNewUser)
      sinon.assert.notCalled(ctx.UserAuditLogHandler.promises.addEntry)
    })
  }

  it('writes an admin-granted audit entry when registering an admin account', async function (ctx) {
    const newId = new ObjectId()
    ctx.Registration.promises.registerNewUser.resolves({
      _id: newId,
      id: newId.toString(),
      email: 'admin.new@example.com',
    })
    ctx.req.body = {
      email: 'admin.new@example.com',
      isAdmin: true,
      isExternal: true,
    }
    await ctx.Controller.registerNewUser(ctx.req, ctx.res, ctx.next)
    expect(ctx.User.updateOne.firstCall.args[1].$set.isAdmin).to.equal(true)
    sinon.assert.calledOnceWithExactly(
      ctx.UserAuditLogHandler.promises.addEntry,
      newId,
      'admin-granted',
      '507f1f77bcf86cd799439011',
      ctx.req.ip,
      {}
    )
    expect(JSON.parse(ctx.res.body).user.isAdmin).to.equal(true)
  })

  it('stores isAdmin as false and skips the admin audit entry when omitted on registration', async function (ctx) {
    const newId = new ObjectId()
    ctx.Registration.promises.registerNewUser.resolves({
      _id: newId,
      id: newId.toString(),
      email: 'plain@example.com',
    })
    ctx.req.body = { email: 'plain@example.com', isExternal: true }
    await ctx.Controller.registerNewUser(ctx.req, ctx.res, ctx.next)
    expect(ctx.User.updateOne.firstCall.args[1].$set.isAdmin).to.equal(false)
    sinon.assert.notCalled(ctx.UserAuditLogHandler.promises.addEntry)
    expect(JSON.parse(ctx.res.body).user.isAdmin).to.equal(false)
  })

  describe('the activation mail of a new account', function () {
    beforeEach(function (ctx) {
      ctx.email = Settings.email
      const email = 'new@example.com'
      ctx.Registration.promises.registerNewUser.resolves({
        _id: new ObjectId(),
        email,
      })
      ctx.User.findById = () => ({ lean: async () => ({ email }) })
      ctx.req.logger = { addFields: sinon.stub() }
      ctx.req.body = { email }
    })

    afterEach(function (ctx) {
      Settings.email = ctx.email
    })

    it('is reported as not sent where no mail server is set', async function (ctx) {
      Settings.email = undefined
      await ctx.Controller.registerNewUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.notCalled(ctx.sendEmail)
      expect(JSON.parse(ctx.res.body).emailIsNotSent).to.equal(true)
    })

    it('is sent where one is set', async function (ctx) {
      Settings.email = { parameters: { host: 'mail.example.com' } }
      await ctx.Controller.registerNewUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnce(ctx.sendEmail)
      expect(JSON.parse(ctx.res.body).emailIsNotSent).to.equal(false)
    })
  })

  it('says so when an account cannot be purged', async function (ctx) {
    ctx.UserDeleter.promises.expireDeletedUser.rejects(new Error('boom'))
    await ctx.Controller.purgeDeletedUser(ctx.req, ctx.res, ctx.next)
    sinon.assert.notCalled(ctx.next)
    sinon.assert.calledOnce(ctx.HttpErrorHandler.unprocessableEntity)
  })

  it('says that a new address is not an email address', async function (ctx) {
    ctx.req.logger = { addFields: sinon.stub() }
    ctx.req.i18n = { translate: key => key }
    ctx.req.body = { email: 'someone@localhost' }
    await ctx.Controller.updateUser(ctx.req, ctx.res, ctx.next)
    sinon.assert.calledOnceWithExactly(
      ctx.HttpErrorHandler.unprocessableEntity,
      ctx.req,
      ctx.res,
      'email_address_is_invalid'
    )
  })

  for (const [what, body] of [
    ['a field that the page does not have', { hashedPassword: 'x' }],
    ['one unknown field among others', { firstName: 'A', features: {} }],
    ['a value of the wrong kind', { isAdmin: 'true' }],
    ['a list', []],
  ]) {
    it(`does not change a person with ${what}`, async function (ctx) {
      ctx.req.body = body
      await ctx.Controller.updateUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnceWithExactly(
        ctx.HttpErrorHandler.unprocessableEntity,
        ctx.req,
        ctx.res,
        'invalid user update'
      )
    })
  }

  it('stores the address of a new account in the form used to look it up', async function (ctx) {
    ctx.Registration.promises.registerNewUser.resolves({
      _id: new ObjectId(),
      id: 'new-user',
      email: 'new.person@example.com',
    })
    ctx.req.body = { email: ' New.Person@Example.com ', isExternal: true }
    await ctx.Controller.registerNewUser(ctx.req, ctx.res, ctx.next)
    const { $set } = ctx.User.updateOne.firstCall.args[1]
    expect($set.emails[0].email).to.equal('new.person@example.com')
    expect(JSON.parse(ctx.res.body).user.email).to.equal(
      'new.person@example.com'
    )
  })

  it('refuses to delete your own account before transferring projects', async function (ctx) {
    ctx.req.params = { userId: '507f1f77bcf86cd799439011' }
    ctx.req.body = { toUserId: NEW_OWNER_ID }
    await ctx.Controller.deleteUser(ctx.req, ctx.res, ctx.next)
    sinon.assert.calledOnceWithExactly(
      ctx.HttpErrorHandler.unprocessableEntity,
      ctx.req,
      ctx.res,
      'cannot_delete_own_account'
    )
    sinon.assert.notCalled(ctx.Transfer.promises.transferAllProjectsToUser)
    sinon.assert.notCalled(ctx.UserDeleter.promises.deleteUser)
  })

  it('refuses to delete your own account when userId differs only by hex case', async function (ctx) {
    ctx.req.params = { userId: '507F1F77BCF86CD799439011' }
    ctx.req.body = { toUserId: NEW_OWNER_ID }
    await ctx.Controller.deleteUser(ctx.req, ctx.res, ctx.next)
    sinon.assert.calledOnceWithExactly(
      ctx.HttpErrorHandler.unprocessableEntity,
      ctx.req,
      ctx.res,
      'cannot_delete_own_account'
    )
    sinon.assert.notCalled(ctx.Transfer.promises.transferAllProjectsToUser)
    sinon.assert.notCalled(ctx.UserDeleter.promises.deleteUser)
  })

  it('refuses to delete the last active admin before transferring projects', async function (ctx) {
    ctx.user = { _id: USER_ID, isAdmin: true, suspended: false }
    ctx.User.countDocuments.resolves(0)
    ctx.req.body = { toUserId: NEW_OWNER_ID }
    await ctx.Controller.deleteUser(ctx.req, ctx.res, ctx.next)
    sinon.assert.calledOnceWithExactly(
      ctx.HttpErrorHandler.unprocessableEntity,
      ctx.req,
      ctx.res,
      'cannot_delete_last_admin'
    )
    sinon.assert.notCalled(ctx.Transfer.promises.transferAllProjectsToUser)
    sinon.assert.notCalled(ctx.UserDeleter.promises.deleteUser)
  })

  it('allows deleting a suspended admin even when no other active admins exist', async function (ctx) {
    ctx.user = { _id: USER_ID, isAdmin: true, suspended: true }
    ctx.User.countDocuments.resolves(0)
    ctx.req.body = {}
    await ctx.Controller.deleteUser(ctx.req, ctx.res, ctx.next)
    sinon.assert.notCalled(ctx.User.countDocuments)
    sinon.assert.calledOnce(ctx.UserDeleter.promises.deleteUser)
    expect(JSON.parse(ctx.res.body)).to.deep.equal({ deletedAt: 'today' })
  })

  it('does not query admin count when deleting a non-admin', async function (ctx) {
    ctx.user = { _id: USER_ID, isAdmin: false, suspended: false }
    ctx.req.body = {}
    await ctx.Controller.deleteUser(ctx.req, ctx.res, ctx.next)
    sinon.assert.notCalled(ctx.User.countDocuments)
    sinon.assert.calledOnce(ctx.UserDeleter.promises.deleteUser)
  })

  it('returns 422 when deleting an invalid user id', async function (ctx) {
    ctx.User.findById = () => ({
      exec: async () => {
        throw new Error('Cast to ObjectId failed')
      },
    })
    ctx.req.params = { userId: 'not-an-id' }
    ctx.req.body = {}
    await ctx.Controller.deleteUser(ctx.req, ctx.res, ctx.next)
    sinon.assert.calledOnce(ctx.HttpErrorHandler.unprocessableEntity)
    sinon.assert.notCalled(ctx.UserDeleter.promises.deleteUser)
  })

  it('allows editing a newly created account right away', async function (ctx) {
    ctx.Registration.promises.registerNewUser.resolves({
      _id: new ObjectId(),
      id: 'new-user',
      email: 'new.person@example.com',
      first_name: 'आशा',
      last_name: 'देवी',
    })
    ctx.req.body = { email: 'new.person@example.com', isExternal: false }
    await ctx.Controller.registerNewUser(ctx.req, ctx.res, ctx.next)
    const { user } = JSON.parse(ctx.res.body)
    expect(user.firstName).to.equal('आशा')
    expect(user.lastName).to.equal('देवी')
    expect(user.authMethods).to.deep.equal(['local'])
    expect(user.allowUpdateDetails).to.equal(true)
    expect(user.allowUpdateIsAdmin).to.equal(true)
    expect(user.suspended).to.equal(false)
    expect(user.loginCount).to.equal(0)
  })

  it('allows editing a newly created external account right away', async function (ctx) {
    ctx.Registration.promises.registerNewUser.resolves({
      _id: new ObjectId(),
      id: 'ext-user',
      email: 'ext.person@example.com',
      first_name: 'New',
      last_name: 'External',
    })
    ctx.req.body = { email: 'ext.person@example.com', isExternal: true }
    await ctx.Controller.registerNewUser(ctx.req, ctx.res, ctx.next)
    const { user } = JSON.parse(ctx.res.body)
    expect(user.authMethods).to.deep.equal([])
    expect(user.allowUpdateDetails).to.equal(true)
    expect(user.allowUpdateIsAdmin).to.equal(true)
    expect(user.suspended).to.equal(false)
    expect(user.loginCount).to.equal(0)
  })

  describe('activateAccountPage', function () {
    beforeEach(function (ctx) {
      ctx.res.render = sinon.stub()
      ctx.req.session = {}
    })

    it('answers 404 without reading the user when the token is not valid', async function (ctx) {
      ctx.req.query = { user_id: USER_ID, token: 'missing-token' }
      ctx.findToken.resolves(null)
      await ctx.Controller.activateAccountPage(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnceWithExactly(
        ctx.ErrorController.notFound,
        ctx.req,
        ctx.res
      )
      sinon.assert.notCalled(ctx.UserGetter.promises.getUser)
      sinon.assert.notCalled(ctx.res.render)
      expect(ctx.req.session.doLoginAfterPasswordReset).to.equal(undefined)
    })

    it('answers 404 for a malformed user id or non-string token', async function (ctx) {
      for (const query of [
        { user_id: 'not-an-id', token: 'abc' },
        { user_id: USER_ID, token: '' },
        { user_id: USER_ID, token: { nested: 'value' } },
      ]) {
        ctx.ErrorController.notFound.resetHistory()
        ctx.UserGetter.promises.getUser.resetHistory()
        ctx.findToken.resetHistory()
        ctx.res.render.resetHistory()
        ctx.req.query = query
        await ctx.Controller.activateAccountPage(ctx.req, ctx.res, ctx.next)
        sinon.assert.calledOnce(ctx.ErrorController.notFound)
        sinon.assert.notCalled(ctx.findToken)
        sinon.assert.notCalled(ctx.UserGetter.promises.getUser)
        sinon.assert.notCalled(ctx.res.render)
      }
    })

    it('answers 404 for a suspended account even with a valid token', async function (ctx) {
      ctx.req.query = { user_id: USER_ID, token: 'valid-token' }
      ctx.findToken.resolves({ _id: new ObjectId() })
      ctx.UserGetter.promises.getUser.resolves({
        email: 'suspended@example.com',
        suspended: true,
      })
      await ctx.Controller.activateAccountPage(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnce(ctx.ErrorController.notFound)
      sinon.assert.notCalled(ctx.res.render)
      expect(ctx.req.session.doLoginAfterPasswordReset).to.equal(undefined)
    })

    it('renders the activation page for a valid token and active account', async function (ctx) {
      ctx.req.query = { user_id: USER_ID.toUpperCase(), token: 'valid-token' }
      ctx.findToken.resolves({ _id: new ObjectId() })
      ctx.UserGetter.promises.getUser.resolves({
        email: 'active@example.com',
        suspended: false,
      })
      await ctx.Controller.activateAccountPage(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnce(ctx.findToken)
      expect(ctx.findToken.firstCall.args[0]).to.include({
        use: 'password',
        token: 'valid-token',
        'data.user_id': USER_ID,
      })
      sinon.assert.calledOnceWithExactly(
        ctx.UserGetter.promises.getUser,
        USER_ID,
        { email: 1, suspended: 1 }
      )
      sinon.assert.calledOnce(ctx.res.render)
      expect(ctx.res.render.firstCall.args[1]).to.include({
        email: 'active@example.com',
        token: 'valid-token',
      })
      expect(ctx.req.session.doLoginAfterPasswordReset).to.equal(true)
    })
  })

  describe('server-side update permissions for external login', function () {
    beforeEach(async function (ctx) {
      ctx.previousExternalAuth = process.env.EXTERNAL_AUTH
      ctx.previousSaml = Settings.saml
      process.env.EXTERNAL_AUTH = 'saml'
      Settings.saml = {
        updateUserDetailsOnLogin: true,
        attAdmin: 'role',
        valAdmin: 'admin',
      }
      vi.resetModules()

      ctx.UserUpdater = {
        promises: {
          changeEmailAddress: sinon.stub().resolves(),
          suspendUser: sinon.stub().resolves(),
        },
      }
      ctx.UserSessionsManager = {
        promises: { removeSessionsFromRedis: sinon.stub().resolves(1) },
      }
      ctx.ProjectGetter = {
        promises: { findAllUsersProjects: sinon.stub().resolves({}) },
      }
      ctx.user = {
        _id: USER_ID,
        email: 'old@example.com',
        first_name: 'Asha',
        last_name: 'Devi',
        isAdmin: false,
        samlIdentifiers: ['saml-id-1'],
        save: sinon.stub().resolves(),
      }
      ctx.User.findById = sinon.stub().returns({ exec: async () => ctx.user })

      const mock = (name, value) =>
        vi.doMock(path.join(import.meta.dirname, APP, `${name}.mjs`), () => value)
      for (const name of OTHER_MODULES) {
        mock(name, { default: {}, DeletedProject: {} })
      }
      mock('infrastructure/mongodb', {
        db: { projects: { find: ctx.find }, tokens: { findOne: ctx.findToken } },
        ObjectId,
      })
      mock('Features/Errors/ErrorController', { default: ctx.ErrorController })
      mock('models/User', { User: ctx.User })
      mock('models/DeletedUser', { DeletedUser: ctx.DeletedUser })
      mock('Features/Email/EmailHandler', {
        default: { promises: { sendEmail: ctx.sendEmail } },
      })
      mock('Features/Security/OneTimeTokenHandler', {
        default: {
          MAX_PEEKS: 4,
          promises: { getNewToken: sinon.stub().resolves('token') },
        },
      })
      mock('Features/User/UserRegistrationHandler', { default: ctx.Registration })
      mock('Features/User/UserDeleter', { default: ctx.UserDeleter })
      mock('Features/User/UserAuditLogHandler', {
        default: ctx.UserAuditLogHandler,
      })
      mock('Features/User/UserUpdater', { default: ctx.UserUpdater })
      mock('Features/User/UserSessionsManager', {
        default: ctx.UserSessionsManager,
      })
      mock('Features/Project/ProjectGetter', { default: ctx.ProjectGetter })
      mock('Features/Collaborators/OwnershipTransferHandler', {
        default: ctx.Transfer,
      })
      mock('Features/Errors/HttpErrorHandler', { default: ctx.HttpErrorHandler })
      mock('Features/Authentication/SessionManager', {
        default: {
          getLoggedInUserId: () => '507f1f77bcf86cd799439011',
          setInSessionUser: sinon.stub(),
        },
      })
      vi.doMock(
        path.join(
          import.meta.dirname,
          '../../../../retention/app/src/Retention.mjs'
        ),
        () => ({ default: ctx.Retention })
      )

      ctx.Controller = (await import(modulePath)).default
      ctx.req.logger = { addFields: sinon.stub() }
      ctx.req.i18n = { translate: key => key }
    })

    afterEach(function (ctx) {
      if (ctx.previousExternalAuth === undefined) {
        delete process.env.EXTERNAL_AUTH
      } else {
        process.env.EXTERNAL_AUTH = ctx.previousExternalAuth
      }
      Settings.saml = ctx.previousSaml
    })

    it('refuses changing firstName or lastName without touching email when login updates details', async function (ctx) {
      ctx.req.body = { firstName: 'Changed', email: 'new@example.com' }
      await ctx.Controller.updateUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnceWithExactly(
        ctx.HttpErrorHandler.unprocessableEntity,
        ctx.req,
        ctx.res,
        'invalid user update'
      )
      expect(ctx.User.findById.firstCall.args[1]).to.include({
        hashedPassword: 1,
        samlIdentifiers: 1,
        thirdPartyIdentifiers: 1,
        campusLdapId: 1,
        loginCount: 1,
      })
      sinon.assert.notCalled(ctx.UserUpdater.promises.changeEmailAddress)
      sinon.assert.notCalled(ctx.user.save)
    })

    it('refuses changing isAdmin without writing an audit entry when login updates admin rights', async function (ctx) {
      ctx.req.body = { isAdmin: true }
      await ctx.Controller.updateUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.calledOnceWithExactly(
        ctx.HttpErrorHandler.unprocessableEntity,
        ctx.req,
        ctx.res,
        'invalid user update'
      )
      sinon.assert.notCalled(ctx.UserAuditLogHandler.promises.addEntry)
      sinon.assert.notCalled(ctx.user.save)
    })

    it('allows changing email and echoing unchanged login-managed fields', async function (ctx) {
      ctx.req.body = {
        email: 'new@example.com',
        firstName: 'Asha',
        lastName: 'Devi',
        isAdmin: false,
      }
      await ctx.Controller.updateUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.notCalled(ctx.HttpErrorHandler.unprocessableEntity)
      sinon.assert.calledOnceWithExactly(
        ctx.UserUpdater.promises.changeEmailAddress,
        USER_ID,
        'new@example.com',
        { initiatorId: '507f1f77bcf86cd799439011', ipAddress: ctx.req.ip }
      )
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        email: 'new@example.com',
      })
    })

    it('allows changing details and admin rights when the user also has a local login', async function (ctx) {
      ctx.user.hashedPassword = 'hash'
      ctx.req.body = { firstName: 'Bala', isAdmin: true }
      await ctx.Controller.updateUser(ctx.req, ctx.res, ctx.next)
      sinon.assert.notCalled(ctx.HttpErrorHandler.unprocessableEntity)
      sinon.assert.calledOnce(ctx.UserAuditLogHandler.promises.addEntry)
      sinon.assert.calledOnce(ctx.user.save)
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        firstName: 'Bala',
        isAdmin: true,
      })
    })
  })
})
