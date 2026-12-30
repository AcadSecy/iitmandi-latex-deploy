import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const APP = '../../../../../app/src'
const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/ProjectListController.mjs'
)

const OWNER_ID = '507f1f77bcf86cd799439011'
const PROJECT_ID = '507f1f77bcf86cd799439021'

const OTHER_MODULES = [
  'Features/Authentication/SessionManager',
  'Features/Authorization/PrivilegeLevels',
  'Features/Project/ProjectHelper',
  'Features/Project/ProjectGetter',
  'Features/Project/UserSettingsHelper',
  'Features/User/UserGetter',
  'models/User',
]

describe('ProjectListController', function () {
  beforeEach(async function (ctx) {
    ctx.projects = [
      {
        _id: 'p1',
        name: 'Alpha Thesis',
        owner_ref: OWNER_ID,
        lastUpdated: new Date('2026-01-01T00:00:00.000Z'),
      },
      {
        _id: 'p2',
        name: 'Beta Notes',
        owner_ref: OWNER_ID,
        lastUpdated: new Date('2026-01-02T00:00:00.000Z'),
      },
      {
        _id: 'p3',
        name: null,
        owner_ref: OWNER_ID,
        lastUpdated: new Date('2026-01-03T00:00:00.000Z'),
      },
    ]
    ctx.ProjectDeleter = {
      promises: {
        trashProject: sinon.stub().resolves(),
        untrashProject: sinon.stub().resolves(),
        undeleteProject: sinon
          .stub()
          .resolves({ name: 'Restored', owner_ref: OWNER_ID }),
        deleteProject: sinon.stub().resolves({}),
        expireDeletedProject: sinon.stub().resolves(),
      },
    }
    ctx.HttpErrorHandler = { unprocessableEntity: sinon.stub() }

    const mock = (name, value) =>
      vi.doMock(path.join(import.meta.dirname, APP, `${name}.mjs`), () => value)
    for (const name of OTHER_MODULES) {
      mock(name, { default: { isTrashed: () => false }, User: {} })
    }
    mock('models/Project', {
      Project: {
        find: () => ({ lean: () => ({ exec: async () => ctx.projects }) }),
      },
    })
    mock('models/DeletedProject', {
      DeletedProject: {
        find: () => ({ lean: () => ({ exec: async () => [] }) }),
      },
    })
    ctx.User = {
      findById: sinon.stub().resolves({
        ace: {},
        signUpDate: new Date('2026-01-01T00:00:00Z'),
      }),
    }
    ctx.UserSettingsHelper = {
      buildUserSettings: sinon.stub().resolves({ overallTheme: '' }),
      getInitialTheme: sinon.stub().returns('dark'),
    }
    mock('models/User', { User: ctx.User })
    mock('Features/Authentication/SessionManager', {
      default: { getLoggedInUserId: () => OWNER_ID },
    })
    mock('Features/Project/UserSettingsHelper', {
      default: ctx.UserSettingsHelper,
    })
    mock('Features/Project/ProjectDeleter', { default: ctx.ProjectDeleter })
    mock('Features/Errors/HttpErrorHandler', { default: ctx.HttpErrorHandler })

    ctx.Controller = (await import(modulePath)).default
    ctx.req = new MockRequest(vi)
    ctx.req.params = { project_id: PROJECT_ID }
    ctx.req.body = {}
    ctx.res = new MockResponse(vi)
    ctx.next = sinon.stub()
    ctx.list = async body => {
      ctx.req.body = body
      await ctx.Controller.getProjectsJson(ctx.req, ctx.res, ctx.next)
      if (ctx.next.called) throw ctx.next.firstCall.args[0]
      return JSON.parse(ctx.res.body).projects
    }
  })

  it('passes the account theme into the rendered projects page', async function (ctx) {
    await ctx.Controller.manageProjectsPage(ctx.req, ctx.res, ctx.next)
    sinon.assert.calledWithExactly(ctx.User.findById, OWNER_ID, 'ace signUpDate')
    expect(ctx.res.renderedVariables.initialTheme).to.equal('dark')
    sinon.assert.calledWithExactly(ctx.UserSettingsHelper.getInitialTheme, '')
  })

  it('leaves the list of all projects out of the page, which asks for it', async function (ctx) {
    await ctx.Controller.manageProjectsPage(ctx.req, ctx.res, ctx.next)

    expect(ctx.next.called).to.equal(false)
    expect(ctx.res.renderedVariables).to.not.have.property(
      'prefetchedProjectsBlob'
    )
  })

  it('trims search spaces and skips projects without a name', async function (ctx) {
    const result = await ctx.list({ filters: { search: ' Alpha ' } })
    expect(result.map(p => p.id)).to.deep.equal(['p1'])
  })

  it('treats empty and spaces-only search as no search', async function (ctx) {
    expect(await ctx.list({ filters: { search: '' } })).to.have.length(3)
    expect(await ctx.list({ filters: { search: '   ' } })).to.have.length(3)
  })

  it('matches Hindi, regex special characters, and very long searches literally', async function (ctx) {
    ctx.projects = [
      {
        _id: 'h1',
        name: 'हिंदी शोध पत्र',
        owner_ref: OWNER_ID,
        lastUpdated: new Date(),
      },
      {
        _id: 'r1',
        name: 'a+b*(c)?[1]\\^$',
        owner_ref: OWNER_ID,
        lastUpdated: new Date(),
      },
      {
        _id: 'l1',
        name: 'x'.repeat(5000),
        owner_ref: OWNER_ID,
        lastUpdated: new Date(),
      },
    ]
    expect(
      (await ctx.list({ filters: { search: ' हिंदी ' } })).map(p => p.id)
    ).to.deep.equal(['h1'])
    expect(
      (await ctx.list({ filters: { search: 'a+b*(c)?[1]\\^$' } })).map(
        p => p.id
      )
    ).to.deep.equal(['r1'])
    expect(
      (await ctx.list({ filters: { search: 'x'.repeat(5000) } })).map(p => p.id)
    ).to.deep.equal(['l1'])
  })

  it('sorts by title descending when requested', async function (ctx) {
    ctx.projects = ctx.projects.filter(p => p.name != null)
    const result = await ctx.list({ sort: { by: 'title', order: 'desc' } })
    expect(result.map(p => p.name)).to.deep.equal([
      'Beta Notes',
      'Alpha Thesis',
    ])
  })

  it('sorts Hindi titles in both directions', async function (ctx) {
    ctx.projects = [
      { _id: 'h1', name: 'कमल', owner_ref: OWNER_ID, lastUpdated: new Date() },
      { _id: 'h2', name: 'अमन', owner_ref: OWNER_ID, lastUpdated: new Date() },
      { _id: 'h3', name: null, owner_ref: OWNER_ID, lastUpdated: new Date() },
    ]
    const asc = await ctx.list({ sort: { by: 'title', order: 'asc' } })
    const desc = await ctx.list({ sort: { by: 'title', order: 'desc' } })
    expect(asc.map(p => p.id)).to.deep.equal(['h2', 'h1', 'h3'])
    expect(desc.map(p => p.id)).to.deep.equal(['h3', 'h1', 'h2'])
  })

  it('rejects trash and untrash requests without a valid user id', async function (ctx) {
    for (const userId of [
      undefined,
      null,
      '',
      '123456789012',
      'bad-id',
      123,
      { $ne: null },
    ]) {
      ctx.req.body = { userId }
      await ctx.Controller.trashProjectForUser(ctx.req, ctx.res, ctx.next)
      await ctx.Controller.untrashProjectForUser(ctx.req, ctx.res, ctx.next)
    }
    sinon.assert.callCount(ctx.HttpErrorHandler.unprocessableEntity, 14)
    sinon.assert.notCalled(ctx.ProjectDeleter.promises.trashProject)
    sinon.assert.notCalled(ctx.ProjectDeleter.promises.untrashProject)
  })

  it('rejects undelete requests with a malformed userId', async function (ctx) {
    for (const userId of ['', '123456789012', 'bad-id', 123, { $ne: null }]) {
      ctx.req.body = { userId }
      await ctx.Controller.undeleteProject(ctx.req, ctx.res, ctx.next)
    }
    sinon.assert.callCount(ctx.HttpErrorHandler.unprocessableEntity, 5)
    sinon.assert.notCalled(ctx.ProjectDeleter.promises.undeleteProject)
  })

  it('untrashes for the restored owner when userId is omitted', async function (ctx) {
    ctx.req.body = {}
    await ctx.Controller.undeleteProject(ctx.req, ctx.res, ctx.next)
    sinon.assert.calledOnceWithExactly(
      ctx.ProjectDeleter.promises.undeleteProject,
      PROJECT_ID,
      {}
    )
    sinon.assert.calledOnceWithExactly(
      ctx.ProjectDeleter.promises.untrashProject,
      PROJECT_ID,
      OWNER_ID
    )
  })

  it('passes a valid userId through on undelete', async function (ctx) {
    const newOwner = '507f1f77bcf86cd799439099'
    ctx.req.body = { userId: newOwner }
    await ctx.Controller.undeleteProject(ctx.req, ctx.res, ctx.next)
    sinon.assert.calledOnceWithExactly(
      ctx.ProjectDeleter.promises.undeleteProject,
      PROJECT_ID,
      { userId: newOwner }
    )
    sinon.assert.calledOnceWithExactly(
      ctx.ProjectDeleter.promises.untrashProject,
      PROJECT_ID,
      newOwner
    )
  })

  it('registers POST /admin/projects with site-admin guard for all-projects fallback', async function () {
    const ensureUserIsSiteAdmin = sinon.stub()
    const getProjectsJson = sinon.stub()
    const noop = sinon.stub()
    vi.doMock(
      path.join(import.meta.dirname, '../../../app/src/UserListController.mjs'),
      () => ({ default: new Proxy({}, { get: () => noop }) })
    )
    vi.doMock(
      path.join(
        import.meta.dirname,
        '../../../app/src/ProjectListController.mjs'
      ),
      () => ({
        default: {
          manageProjectsPage: noop,
          getProjectsJson,
          trashProjectForUser: noop,
          untrashProjectForUser: noop,
          purgeDeletedProject: noop,
          deleteProject: noop,
          undeleteProject: noop,
        },
      })
    )
    vi.doMock(
      path.join(
        import.meta.dirname,
        '../../../app/src/AdminToolsController.mjs'
      ),
      () => ({ default: { activeProjects: noop } })
    )
    vi.doMock(
      path.join(
        import.meta.dirname,
        '../../../app/src/CapacityDashboardController.mjs'
      ),
      () => ({ default: { page: noop, json: noop } })
    )
    vi.doMock(
      path.join(
        import.meta.dirname,
        APP,
        'Features/Authorization/AuthorizationMiddleware.mjs'
      ),
      () => ({ default: { ensureUserIsSiteAdmin } })
    )
    vi.doMock(
      path.join(
        import.meta.dirname,
        APP,
        'Features/Authentication/AuthenticationController.mjs'
      ),
      () => ({
        default: {
          requireLogin: () => noop,
          addEndpointToLoginWhitelist: noop,
        },
      })
    )
    const router = (
      await import(
        path.join(import.meta.dirname, '../../../app/src/AdminToolsRouter.mjs')
      )
    ).default
    const webRouter = { get: sinon.stub(), post: sinon.stub(), delete: sinon.stub() }
    router.apply(webRouter)
    sinon.assert.calledWithExactly(
      webRouter.post,
      '/admin/projects',
      ensureUserIsSiteAdmin,
      getProjectsJson
    )
  })
})
