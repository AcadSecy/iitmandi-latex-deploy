import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'
import mongodb from 'mongodb-legacy'
import { setReqValidationModeForTests } from '@overleaf/validation-tools'

const { ObjectId } = mongodb

const MODULE_PATH =
  '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'

describe('AuthorizationMiddleware', function () {
  beforeEach(async function (ctx) {
    ctx.userId = new ObjectId().toString()
    ctx.project_id = new ObjectId().toString()
    ctx.doc_id = new ObjectId().toString()
    ctx.thread_id = new ObjectId().toString()
    ctx.token = 'some-token'
    ctx.AuthenticationController = {
      setRedirectInSession: sinon.stub(),
    }
    ctx.SessionManager = {
      getSessionUser: sinon.stub().returns(null),
      getLoggedInUserId: sinon.stub().returns(ctx.userId),
      isUserLoggedIn: sinon.stub().returns(true),
    }
    ctx.AuthorizationManager = {
      promises: {
        canUserReadProject: sinon.stub(),
        canUserWriteProjectSettings: sinon.stub(),
        canUserWriteProjectContent: sinon.stub(),
        canUserWriteOrReviewProjectContent: sinon.stub(),
        canUserDeleteOrResolveThread: sinon.stub(),
        canUserAdminProject: sinon.stub(),
        canUserRenameProject: sinon.stub(),
        isUserSiteAdmin: sinon.stub(),
        isRestrictedUserForProject: sinon.stub(),
      },
    }
    ctx.HttpErrorHandler = {
      forbidden: sinon.stub(),
    }
    ctx.TokenAccessHandler = {
      getRequestToken: sinon.stub().returns(ctx.token),
    }
    ctx.DocumentUpdaterHandler = {
      promises: {
        getComment: sinon.stub().resolves(),
      },
    }
    ctx.NotificationsHandler = {
      promises: {
        getUserNotifications: sinon.stub().resolves([]),
      },
    }
    ctx.logger = {
      debug: sinon.stub(),
      info: sinon.stub(),
      warn: sinon.stub(),
      err: sinon.stub(),
      error: sinon.stub(),
    }

    vi.doMock(
      '../../../../app/src/Features/Authorization/AuthorizationManager',
      () => ({
        default: ctx.AuthorizationManager,
      })
    )

    vi.doMock('../../../../app/src/Features/Errors/HttpErrorHandler', () => ({
      default: ctx.HttpErrorHandler,
    }))

    vi.doMock('mongodb-legacy', () => ({
      default: { ObjectId },
    }))

    vi.doMock(
      '../../../../app/src/Features/Authentication/AuthenticationController',
      () => ({
        default: ctx.AuthenticationController,
      })
    )

    vi.doMock(
      '../../../../app/src/Features/Authentication/SessionManager',
      () => ({
        default: ctx.SessionManager,
      })
    )

    vi.doMock(
      '../../../../app/src/Features/TokenAccess/TokenAccessHandler',
      () => ({
        default: ctx.TokenAccessHandler,
      })
    )

    vi.doMock(
      '../../../../app/src/Features/Helpers/AdminAuthorizationHelper',
      () => ({
        default: {
          canRedirectToAdminDomain: sinon.stub().returns(false),
        },
      })
    )

    vi.doMock(
      '../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler',
      () => ({
        default: ctx.DocumentUpdaterHandler,
      })
    )

    vi.doMock(
      '../../../../app/src/Features/Notifications/NotificationsHandler.mjs',
      () => ({
        default: ctx.NotificationsHandler,
      })
    )

    vi.doMock('@overleaf/logger', () => ({
      default: ctx.logger,
    }))

    ctx.AuthorizationMiddleware = (await import(MODULE_PATH)).default
    ctx.req = {
      params: {
        project_id: ctx.project_id,
      },
      body: {},
    }
    ctx.res = {
      redirect: sinon.stub(),
      locals: {
        currentUrl: '/current/url',
      },
    }
    ctx.next = sinon.stub()
  })

  afterEach(function () {
    setReqValidationModeForTests(null)
  })

  describe('ensureCanReadProject', function () {
    testMiddleware('ensureUserCanReadProject', 'canUserReadProject')
  })

  describe('ensureUserCanOpenProject', function () {
    beforeEach(function (ctx) {
      ctx.inviteToken = 'invite-token-secret/with?chars#and space%'
      ctx.inviteNotification = {
        templateKey: 'notification_project_invite',
        messageOpts: {
          projectId: ctx.project_id,
          token: ctx.inviteToken,
        },
      }
      ctx.AuthorizationManager.promises.canUserReadProject.resolves(false)
    })

    describe('with missing project_id', function () {
      setupMissingProjectId()
      invokeMiddleware('ensureUserCanOpenProject')
      expectError()
    })

    describe('with malformed project id', function () {
      setupMalformedProjectId()
      invokeMiddleware('ensureUserCanOpenProject')
      expectNotFound()
    })

    describe('when user already has read access', function () {
      setupPermission('canUserReadProject', true)
      invokeMiddleware('ensureUserCanOpenProject')
      expectNext()

      it('does not look up notifications', function (ctx) {
        expect(ctx.NotificationsHandler.promises.getUserNotifications).not.to
          .have.been.called
      })
    })

    describe('when a signed-in user has a waiting invite for this project', function () {
      beforeEach(function (ctx) {
        ctx.NotificationsHandler.promises.getUserNotifications
          .withArgs(ctx.userId)
          .resolves([
            {
              templateKey: 'notification_project_invite',
              messageOpts: { projectId: ctx.project_id },
            },
            {
              templateKey: 'notification_group_invitation',
              messageOpts: {
                projectId: ctx.project_id,
                token: 'wrong-template-token',
              },
            },
            ctx.inviteNotification,
          ])
      })

      invokeMiddleware('ensureUserCanOpenProject')

      it('redirects to the invite page with the encoded token', function (ctx) {
        expect(ctx.res.redirect).to.have.been.calledOnceWithExactly(
          `/project/${ctx.project_id}/invite/token/${encodeURIComponent(ctx.inviteToken)}`
        )
        expect(ctx.next).not.to.have.been.called
        expect(ctx.HttpErrorHandler.forbidden).not.to.have.been.called
      })

      it('never writes the invite token to the logs', function (ctx) {
        for (const method of ['debug', 'info', 'warn', 'err', 'error']) {
          const serialized = JSON.stringify(ctx.logger[method].args)
          expect(serialized).not.to.include(ctx.inviteToken)
          expect(serialized).not.to.include(encodeURIComponent(ctx.inviteToken))
        }
      })
    })

    describe('when signed out', function () {
      setupAnonymousUser()

      beforeEach(function (ctx) {
        ctx.NotificationsHandler.promises.getUserNotifications.resolves([
          ctx.inviteNotification,
        ])
      })

      invokeMiddleware('ensureUserCanOpenProject')
      expectForbidden()

      it('does not look up notifications or redirect', function (ctx) {
        expect(ctx.NotificationsHandler.promises.getUserNotifications).not.to
          .have.been.called
        expect(ctx.res.redirect).not.to.have.been.called
      })
    })

    describe('with an oauth user and no session', function () {
      setupOAuthUser()

      beforeEach(function (ctx) {
        ctx.NotificationsHandler.promises.getUserNotifications.resolves([
          ctx.inviteNotification,
        ])
      })

      invokeMiddleware('ensureUserCanOpenProject')
      expectForbidden()

      it('does not look up notifications or redirect', function (ctx) {
        expect(ctx.NotificationsHandler.promises.getUserNotifications).not.to
          .have.been.called
        expect(ctx.res.redirect).not.to.have.been.called
      })
    })

    describe('when invited to another project', function () {
      beforeEach(function (ctx) {
        ctx.NotificationsHandler.promises.getUserNotifications
          .withArgs(ctx.userId)
          .resolves([
            {
              templateKey: 'notification_project_invite',
              messageOpts: {
                projectId: new ObjectId().toString(),
                token: 'other-project-token',
              },
            },
          ])
      })

      invokeMiddleware('ensureUserCanOpenProject')
      expectForbidden()
    })

    describe('when the notification has no token', function () {
      beforeEach(function (ctx) {
        delete ctx.inviteNotification.messageOpts.token
        ctx.NotificationsHandler.promises.getUserNotifications.resolves([
          ctx.inviteNotification,
        ])
      })

      invokeMiddleware('ensureUserCanOpenProject')
      expectForbidden()
    })

    describe('when user has no notifications', function () {
      beforeEach(function (ctx) {
        ctx.NotificationsHandler.promises.getUserNotifications
          .withArgs(ctx.userId)
          .resolves([])
      })

      invokeMiddleware('ensureUserCanOpenProject')
      expectForbidden()
    })
  })

  describe('checkOutputAccess', function () {
    beforeEach(function (ctx) {
      ctx.res.sendStatus = sinon.stub()
      ctx.canRead = ctx.AuthorizationManager.promises.canUserReadProject
    })

    it('lets someone read the files of their project', async function (ctx) {
      ctx.canRead.withArgs(ctx.userId, ctx.project_id, ctx.token).resolves(true)
      await ctx.AuthorizationMiddleware.checkOutputAccess(
        ctx.req,
        ctx.res,
        ctx.next
      )
      expect(ctx.res.sendStatus).to.have.been.calledOnceWithExactly(204)
      expect(ctx.HttpErrorHandler.forbidden).not.to.have.been.called
    })

    it('refuses someone else', async function (ctx) {
      ctx.canRead.resolves(false)
      await ctx.AuthorizationMiddleware.checkOutputAccess(
        ctx.req,
        ctx.res,
        ctx.next
      )
      expect(ctx.HttpErrorHandler.forbidden).to.have.been.calledOnce
      expect(ctx.res.sendStatus).not.to.have.been.called
    })

    it('refuses when the project is gone', async function (ctx) {
      const { default: Errors } =
        await import('../../../../app/src/Features/Errors/Errors.js')
      ctx.canRead.rejects(new Errors.NotFoundError('no project'))
      await ctx.AuthorizationMiddleware.checkOutputAccess(
        ctx.req,
        ctx.res,
        ctx.next
      )
      expect(ctx.HttpErrorHandler.forbidden).to.have.been.calledOnce
      expect(ctx.res.sendStatus).not.to.have.been.called
      expect(ctx.next).not.to.have.been.called
    })

    it('passes on any other error, and lets nobody in', async function (ctx) {
      const error = new Error('database is down')
      ctx.canRead.rejects(error)
      await ctx.AuthorizationMiddleware.checkOutputAccess(
        ctx.req,
        ctx.res,
        ctx.next
      )
      expect(ctx.next).to.have.been.calledOnceWithExactly(error)
      expect(ctx.res.sendStatus).not.to.have.been.called
    })
  })

  describe('ensureUserCanWriteProjectContent', function () {
    testMiddleware(
      'ensureUserCanWriteProjectContent',
      'canUserWriteProjectContent'
    )
  })

  describe('ensureUserCanWriteOrReviewProjectContent', function () {
    testMiddleware(
      'ensureUserCanWriteOrReviewProjectContent',
      'canUserWriteOrReviewProjectContent'
    )
  })

  describe('ensureUserCanDeleteOrResolveThread', function () {
    beforeEach(function (ctx) {
      ctx.req.params.thread_id = ctx.thread_id
    })
    describe('when user has permission', function () {
      beforeEach(function (ctx) {
        ctx.AuthorizationManager.promises.canUserDeleteOrResolveThread
          .withArgs(ctx.userId, ctx.project_id, ctx.thread_id, ctx.token)
          .resolves(true)
      })

      invokeMiddleware('ensureUserCanDeleteOrResolveThread')
      expectNext()
    })

    describe("when user doesn't have permission", function () {
      beforeEach(function (ctx) {
        ctx.AuthorizationManager.promises.canUserDeleteOrResolveThread
          .withArgs(ctx.userId, ctx.project_id, ctx.thread_id, ctx.token)
          .resolves(false)
      })

      invokeMiddleware('ensureUserCanDeleteOrResolveThread')
      expectForbidden()
    })
  })

  describe('ensureUserCanWriteProjectSettings', function () {
    describe('when renaming a project', function () {
      beforeEach(function (ctx) {
        ctx.req.body.name = 'new project name'
      })

      testMiddleware(
        'ensureUserCanWriteProjectSettings',
        'canUserRenameProject'
      )
    })

    describe('when setting another parameter', function () {
      beforeEach(function (ctx) {
        ctx.req.body.compiler = 'texlive-2017'
      })

      testMiddleware(
        'ensureUserCanWriteProjectSettings',
        'canUserWriteProjectSettings'
      )
    })

    describe('request validation', function () {
      beforeEach(function (ctx) {
        setReqValidationModeForTests('enforce')
        ctx.req.body.name = 42
      })

      invokeMiddleware('ensureUserCanWriteProjectSettings')
      expectBadRequest()

      it('does not check any write permissions', function (ctx) {
        expect(ctx.AuthorizationManager.promises.canUserRenameProject).to.not
          .have.been.called
        expect(ctx.AuthorizationManager.promises.canUserWriteProjectSettings).to
          .not.have.been.called
      })
    })
  })

  describe('ensureUserCanAdminProject', function () {
    testMiddleware('ensureUserCanAdminProject', 'canUserAdminProject')
  })

  describe('ensureUserIsSiteAdmin', function () {
    describe('with logged in user', function () {
      describe('when user has permission', function () {
        setupSiteAdmin(true)
        invokeMiddleware('ensureUserIsSiteAdmin')
        expectNext()
      })

      describe("when user doesn't have permission", function () {
        setupSiteAdmin(false)
        invokeMiddleware('ensureUserIsSiteAdmin')
        expectRedirectToRestricted()
      })
    })

    describe('with oauth user', function () {
      setupOAuthUser()

      describe('when user has permission', function () {
        setupSiteAdmin(true)
        invokeMiddleware('ensureUserIsSiteAdmin')
        expectNext()
      })

      describe("when user doesn't have permission", function () {
        setupSiteAdmin(false)
        invokeMiddleware('ensureUserIsSiteAdmin')
        expectRedirectToRestricted()
      })
    })

    describe('with anonymous user', function () {
      setupAnonymousUser()
      invokeMiddleware('ensureUserIsSiteAdmin')
      expectRedirectToRestricted()
    })
  })

  describe('blockRestrictedUserFromProject', function () {
    describe('for a restricted user', function () {
      setupPermission('isRestrictedUserForProject', true)
      invokeMiddleware('blockRestrictedUserFromProject')
      expectForbidden()
    })

    describe('for a regular user', function () {
      setupPermission('isRestrictedUserForProject', false)
      invokeMiddleware('blockRestrictedUserFromProject')
      expectNext()
    })
  })

  describe('ensureUserCanReadMultipleProjects', function () {
    beforeEach(function (ctx) {
      ctx.req.query = { project_ids: 'project1,project2' }
    })

    describe('with logged in user', function () {
      describe('when user has permission to access all projects', function () {
        beforeEach(function (ctx) {
          ctx.AuthorizationManager.promises.canUserReadProject
            .withArgs(ctx.userId, 'project1', ctx.token)
            .resolves(true)
          ctx.AuthorizationManager.promises.canUserReadProject
            .withArgs(ctx.userId, 'project2', ctx.token)
            .resolves(true)
        })

        invokeMiddleware('ensureUserCanReadMultipleProjects')
        expectNext()
      })

      describe("when user doesn't have permission to access one of the projects", function () {
        beforeEach(function (ctx) {
          ctx.AuthorizationManager.promises.canUserReadProject
            .withArgs(ctx.userId, 'project1', ctx.token)
            .resolves(true)
          ctx.AuthorizationManager.promises.canUserReadProject
            .withArgs(ctx.userId, 'project2', ctx.token)
            .resolves(false)
        })

        invokeMiddleware('ensureUserCanReadMultipleProjects')
        expectRedirectToRestricted()
      })
    })

    describe('with oauth user', function () {
      setupOAuthUser()

      beforeEach(function (ctx) {
        ctx.AuthorizationManager.promises.canUserReadProject
          .withArgs(ctx.userId, 'project1', ctx.token)
          .resolves(true)
        ctx.AuthorizationManager.promises.canUserReadProject
          .withArgs(ctx.userId, 'project2', ctx.token)
          .resolves(true)
      })

      invokeMiddleware('ensureUserCanReadMultipleProjects')
      expectNext()
    })

    describe('with anonymous user', function () {
      setupAnonymousUser()

      describe('when user has permission', function () {
        describe('when user has permission to access all projects', function () {
          beforeEach(function (ctx) {
            ctx.AuthorizationManager.promises.canUserReadProject
              .withArgs(null, 'project1', ctx.token)
              .resolves(true)
            ctx.AuthorizationManager.promises.canUserReadProject
              .withArgs(null, 'project2', ctx.token)
              .resolves(true)
          })

          invokeMiddleware('ensureUserCanReadMultipleProjects')
          expectNext()
        })

        describe("when user doesn't have permission to access one of the projects", function () {
          beforeEach(function (ctx) {
            ctx.AuthorizationManager.promises.canUserReadProject
              .withArgs(null, 'project1', ctx.token)
              .resolves(true)
            ctx.AuthorizationManager.promises.canUserReadProject
              .withArgs(null, 'project2', ctx.token)
              .resolves(false)
          })

          invokeMiddleware('ensureUserCanReadMultipleProjects')
          expectRedirectToRestricted()
        })
      })
    })

    describe('request validation', function () {
      beforeEach(function (ctx) {
        setReqValidationModeForTests('enforce')
        ctx.req.query = { project_ids: ['project1', 'project2'] }
      })

      invokeMiddleware('ensureUserCanReadMultipleProjects')
      expectBadRequest()

      it('does not check any project permissions', function (ctx) {
        expect(ctx.AuthorizationManager.promises.canUserReadProject).to.not.have
          .been.called
      })
    })
  })

  describe('restricted', function () {
    setupAnonymousUser()

    describe('with a redirect target', function () {
      beforeEach(function (ctx) {
        ctx.req.query = { from: '/project/123' }
      })

      it('stores the redirect target and sends the user to login', function (ctx) {
        ctx.AuthorizationMiddleware.restricted(ctx.req, ctx.res, ctx.next)
        expect(
          ctx.AuthenticationController.setRedirectInSession
        ).to.have.been.calledWith(ctx.req, '/project/123')
        expect(ctx.res.redirect).to.have.been.calledWith('/login')
      })
    })

    describe('without a redirect target', function () {
      beforeEach(function (ctx) {
        ctx.req.query = {}
      })

      it('sends the user to login', function (ctx) {
        ctx.AuthorizationMiddleware.restricted(ctx.req, ctx.res, ctx.next)
        expect(ctx.AuthenticationController.setRedirectInSession).to.not.have
          .been.called
        expect(ctx.res.redirect).to.have.been.calledWith('/login')
      })
    })

    describe('request validation', function () {
      beforeEach(function (ctx) {
        setReqValidationModeForTests('enforce')
        ctx.req.query = { from: ['not-a-string'] }
      })

      it('rejects a non-string from parameter', function (ctx) {
        let error
        try {
          ctx.AuthorizationMiddleware.restricted(ctx.req, ctx.res, ctx.next)
        } catch (err) {
          error = err
        }
        expect(error).to.exist
        expect(error.name).to.equal('InvalidRequestError')
        expect(ctx.AuthenticationController.setRedirectInSession).to.not.have
          .been.called
        expect(ctx.res.redirect).to.not.have.been.called
      })
    })
  })
})

function testMiddleware(middleware, permission) {
  describe(middleware, function () {
    describe('with missing project_id', function () {
      setupMissingProjectId()
      invokeMiddleware(middleware)
      expectError()
    })

    describe('with logged in user', function () {
      describe('when user has permission', function () {
        setupPermission(permission, true)
        invokeMiddleware(middleware)
        expectNext()
      })

      describe("when user doesn't have permission", function () {
        setupPermission(permission, false)
        invokeMiddleware(middleware)
        expectForbidden()
      })
    })

    describe('with oauth user', function () {
      setupOAuthUser()

      describe('when user has permission', function () {
        setupPermission(permission, true)
        invokeMiddleware(middleware)
        expectNext()
      })

      describe("when user doesn't have permission", function () {
        setupPermission(permission, false)
        invokeMiddleware(middleware)
        expectForbidden()
      })
    })

    describe('with anonymous user', function () {
      setupAnonymousUser()

      describe('when user has permission', function () {
        setupAnonymousPermission(permission, true)
        invokeMiddleware(middleware)
        expectNext()
      })

      describe("when user doesn't have permission", function () {
        setupAnonymousPermission(permission, false)
        invokeMiddleware(middleware)
        expectForbidden()
      })
    })

    describe('with malformed project id', function () {
      setupMalformedProjectId()
      invokeMiddleware(middleware)
      expectNotFound()
    })
  })
}

function setupAnonymousUser() {
  beforeEach(function (ctx) {
    ctx.SessionManager.getLoggedInUserId.returns(null)
    ctx.SessionManager.isUserLoggedIn.returns(false)
  })
}

function setupOAuthUser() {
  beforeEach(function (ctx) {
    ctx.SessionManager.getLoggedInUserId.returns(null)
    ctx.req.oauth_user = { _id: ctx.userId }
  })
}

function setupPermission(permission, value) {
  beforeEach(function (ctx) {
    ctx.AuthorizationManager.promises[permission]
      .withArgs(ctx.userId, ctx.project_id, ctx.token)
      .resolves(value)
  })
}

function setupAnonymousPermission(permission, value) {
  beforeEach(function (ctx) {
    ctx.AuthorizationManager.promises[permission]
      .withArgs(null, ctx.project_id, ctx.token)
      .resolves(value)
  })
}

function setupSiteAdmin(value) {
  beforeEach(function (ctx) {
    ctx.AuthorizationManager.promises.isUserSiteAdmin
      .withArgs(ctx.userId)
      .resolves(value)
  })
}

function setupMissingProjectId() {
  beforeEach(function (ctx) {
    delete ctx.req.params.project_id
  })
}

function setupMalformedProjectId() {
  beforeEach(function (ctx) {
    ctx.req.params = { project_id: 'bad-project-id' }
  })
}

function invokeMiddleware(method) {
  beforeEach(async function (ctx) {
    await new Promise(resolve => {
      ctx.next.callsFake(() => resolve())
      ctx.HttpErrorHandler.forbidden.callsFake(() => resolve())
      ctx.res.redirect.callsFake(() => resolve())
      ctx.AuthorizationMiddleware[method](ctx.req, ctx.res, ctx.next)
    })
  })
}

function expectNext() {
  it('calls the next middleware', function (ctx) {
    expect(ctx.next).to.have.been.calledWithExactly()
  })
}

function expectError() {
  it('calls the error middleware', function (ctx) {
    expect(ctx.next).to.have.been.calledWith(sinon.match.instanceOf(Error))
  })
}

function expectNotFound() {
  it('raises a 404', function (ctx) {
    // a malformed id fails zz.objectId() validation in parseReq(), which
    // throws InvalidParamsError (@overleaf/validation-tools) -- handled by
    // handleValidationError into a 404, same as the old manual check
    expect(ctx.next).to.have.been.calledWith(
      sinon.match.has('name', 'InvalidParamsError')
    )
  })
}

function expectBadRequest() {
  it('raises a 400', function (ctx) {
    expect(ctx.next).to.have.been.calledWith(
      sinon.match.has('name', 'InvalidRequestError')
    )
  })
}

function expectForbidden() {
  it('raises a 403', function (ctx) {
    expect(ctx.HttpErrorHandler.forbidden).to.have.been.calledWith(
      ctx.req,
      ctx.res
    )
    expect(ctx.next).not.to.have.been.called
  })
}

function expectRedirectToRestricted() {
  it('redirects to restricted', function (ctx) {
    expect(ctx.res.redirect).to.have.been.calledWith(
      '/restricted?from=%2Fcurrent%2Furl'
    )
    expect(ctx.next).not.to.have.been.called
  })
}
