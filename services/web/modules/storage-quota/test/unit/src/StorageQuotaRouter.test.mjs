import { beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'
import express from 'express'
import http from 'node:http'

const routerPath = '../../../app/src/StorageQuotaRouter.mjs'

describe('StorageQuotaRouter', function () {
  beforeEach(async function (ctx) {
    ctx.loggedIn = false
    ctx.Settings = { allowAnonymousReadAndWriteSharing: false }
    ctx.canWriteCalled = false
    ctx.canReadCalled = false
    ctx.checkLinkedFileCalled = false
    ctx.checkFileUploadCalled = false
    ctx.fallbackCloneHit = false
    ctx.fallbackNewUploadHit = false
    ctx.ensureUserIsSiteAdmin = sinon.stub()
    ctx.getAdminStorage = sinon.stub()
    ctx.setAdminStorage = sinon.stub()

    vi.doMock('@overleaf/settings', () => ({ default: ctx.Settings }))

    const appSrc = '../../../../../app/src'
    vi.doMock(
      `${appSrc}/Features/Authentication/AuthenticationController.mjs`,
      () => ({
        default: {
          requireLogin: () => (req, res, next) => {
            if (!ctx.loggedIn) return res.status(401).json({ error: 'login' })
            next()
          },
        },
      })
    )
    vi.doMock(`${appSrc}/Features/Authentication/SessionManager.mjs`, () => ({
      default: {
        isUserLoggedIn: () => ctx.loggedIn,
      },
    }))
    vi.doMock(
      `${appSrc}/Features/Authorization/AuthorizationMiddleware.mjs`,
      () => ({
        default: {
          ensureUserCanWriteProjectContent: (req, res, next) => {
            ctx.canWriteCalled = true
            next()
          },
          ensureUserCanReadProject: (req, res, next) => {
            ctx.canReadCalled = true
            next()
          },
          ensureUserIsSiteAdmin: ctx.ensureUserIsSiteAdmin,
        },
      })
    )
    vi.doMock(`${appSrc}/infrastructure/AsyncLocalStorage.mjs`, () => ({
      default: { middleware: (req, res, next) => next() },
    }))
    vi.doMock('../../../app/src/StorageQuotaController.mjs', () => ({
      default: {
        checkFileUpload: (req, res, next) => {
          ctx.checkFileUploadCalled = true
          next()
        },
        checkLinkedFile: (req, res, next) => {
          ctx.checkLinkedFileCalled = true
          next()
        },
        checkProjectUpload: (req, res, next) =>
          res.json({ route: 'new-upload' }),
        checkClone: (req, res, next) => next(),
        getUserStorage: sinon.stub(),
        getUserProjectSizes: sinon.stub(),
        getAdminStorage: ctx.getAdminStorage,
        setAdminStorage: ctx.setAdminStorage,
      },
    }))

    const router = (await import(routerPath)).default
    const app = express()
    ctx.getRoute = sinon.spy(app, 'get')
    ctx.postRoute = sinon.spy(app, 'post')
    router.apply(app)
    app.post('/Project/:Project_id/upload', (req, res) => {
      res.json({ route: 'file-upload' })
    })
    app.post(
      '/project/:project_id/linked_file/:file_id/refresh',
      (req, res) => {
        res.json({ route: 'refresh' })
      }
    )
    app.post('/Project/:Project_id/clone', (req, res) => {
      ctx.fallbackCloneHit = true
      res.json({ redir: '/register' })
    })
    app.post('/project/new/upload', (req, res) => {
      ctx.fallbackNewUploadHit = true
      res.json({ route: 'new-upload' })
    })

    ctx.startServer = async () => {
      ctx.server = http.createServer(app)
      await new Promise((resolve, reject) => {
        ctx.server.once('error', reject).listen(0, '127.0.0.1', resolve)
      })
    }
    ctx.post = async pathname => {
      const response = await fetch(
        `http://127.0.0.1:${ctx.server.address().port}${pathname}`,
        { method: 'POST' }
      )
      return { status: response.status, body: await response.json() }
    }
  })

  it('runs the site admin check before reading or changing a storage quota', function (ctx) {
    const path = '/admin/user/:userId/storage'
    sinon.assert.calledWithExactly(
      ctx.getRoute,
      path,
      ctx.ensureUserIsSiteAdmin,
      ctx.getAdminStorage
    )
    sinon.assert.calledWithExactly(
      ctx.postRoute,
      path,
      ctx.ensureUserIsSiteAdmin,
      ctx.setAdminStorage
    )
  })

  it('hands logged-out clone requests to the existing route instead of blocking with login', async function (ctx) {
    await ctx.startServer()
    try {
      ctx.loggedIn = false
      const result = await ctx.post('/Project/507f191e810c19729de860ea/clone')
      expect(result).to.deep.equal({
        status: 200,
        body: { redir: '/register' },
      })
      expect(ctx.fallbackCloneHit).to.equal(true)
      expect(ctx.canReadCalled).to.equal(false)
    } finally {
      await new Promise(resolve => ctx.server.close(resolve))
    }
  })

  it('skips the project file upload check for /project/NEW/upload regardless of case', async function (ctx) {
    await ctx.startServer()
    try {
      ctx.loggedIn = true
      const result = await ctx.post('/project/NEW/upload')
      expect(result).to.deep.equal({
        status: 200,
        body: { route: 'new-upload' },
      })
      expect(ctx.canWriteCalled).to.equal(false)
    } finally {
      await new Promise(resolve => ctx.server.close(resolve))
    }
  })

  it('checks quota for anonymous uploads when allowAnonymousReadAndWriteSharing is enabled', async function (ctx) {
    await ctx.startServer()
    try {
      ctx.loggedIn = false
      ctx.Settings.allowAnonymousReadAndWriteSharing = true
      const result = await ctx.post('/Project/507f191e810c19729de860ea/upload')
      expect(result).to.deep.equal({
        status: 200,
        body: { route: 'file-upload' },
      })
      expect(ctx.canWriteCalled).to.equal(true)
      expect(ctx.checkFileUploadCalled).to.equal(true)
    } finally {
      await new Promise(resolve => ctx.server.close(resolve))
    }
  })

  it('lets linked file refresh reach LinkedFilesHandler instead of pre-blocking at quota', async function (ctx) {
    await ctx.startServer()
    try {
      ctx.loggedIn = true
      const result = await ctx.post(
        '/project/507f191e810c19729de860ea/linked_file/507f191e810c19729de860eb/refresh'
      )
      expect(result).to.deep.equal({
        status: 200,
        body: { route: 'refresh' },
      })
      expect(ctx.checkLinkedFileCalled).to.equal(false)
    } finally {
      await new Promise(resolve => ctx.server.close(resolve))
    }
  })
})
