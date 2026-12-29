import { beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = '../../../app/src/TemplateGalleryRouter.mjs'
const FEATURES = '../../../../../app/src/Features'

class MemoryRateLimiter {
  constructor(name, opts) {
    this.name = name
    this.points = opts.points
    this.duration = opts.duration
    this.counts = new Map()
  }

  async consume(key, points = 1) {
    const next = (this.counts.get(key) || 0) + points
    this.counts.set(key, next)
    if (next > this.points) {
      throw { remainingPoints: 0, consumedPoints: next }
    }
    return { remainingPoints: this.points - next, consumedPoints: next }
  }
}

async function runHandler(handler, req) {
  let statusCode = 200
  const res = {
    status(code) {
      statusCode = code
      return this
    },
    write() {},
    end() {},
  }
  return await new Promise((resolve, reject) => {
    res.end = () => resolve(statusCode)
    handler(req, res, err => (err ? reject(err) : resolve(statusCode)))
  })
}

describe('TemplateGalleryRouter', function () {
  beforeEach(async function (ctx) {
    vi.doMock(`${FEATURES}/Authentication/AuthenticationController.mjs`, () => ({
      default: { requireLogin: () => 'requireLogin' },
    }))
    vi.doMock(`${FEATURES}/Authorization/AuthorizationMiddleware.mjs`, () => ({
      default: { ensureUserCanReadProject: 'ensureUserCanReadProject' },
    }))
    vi.doMock(`${FEATURES}/Security/RateLimiterMiddleware.mjs`, () => ({
      default: {
        rateLimit: () => 'rateLimit',
        everyoneSharesOneAddress: () => false,
      },
    }))
    vi.doMock('../../../../../app/src/infrastructure/RateLimiter.mjs', () => ({
      RateLimiter: class {},
    }))
    vi.doMock('../../../app/src/TemplateGalleryController.mjs', () => ({
      default: { createTemplateFromProject: 'createTemplateFromProject' },
    }))
    vi.doMock('../../../app/src/TemplateAuthorizationMiddleware.mjs', () => ({
      default: {
        ensureTemplateManagementAccess: 'ensureTemplateManagementAccess',
      },
    }))

    ctx.webRouter = { get: vi.fn(), post: vi.fn(), delete: vi.fn() }
    const { default: router } = await import(MODULE_PATH)
    router.apply(ctx.webRouter)
  })

  it('checks access to the project before publishing it', function (ctx) {
    expect(ctx.webRouter.post).toHaveBeenCalledWith(
      '/template/new/:Project_id',
      'requireLogin',
      'rateLimit',
      'ensureTemplateManagementAccess',
      'ensureUserCanReadProject',
      'createTemplateFromProject'
    )
  })
})

describe('TemplateGalleryRouter rate limits behind one campus address', function () {
  async function mountWithRealLimiter(byEmail) {
    vi.resetModules()
    vi.doUnmock(`${FEATURES}/Security/RateLimiterMiddleware.mjs`)
    const settings = { rateLimit: { login: { byEmail } } }
    vi.doMock('@overleaf/settings', () => ({ default: settings }))
    vi.doMock(`${FEATURES}/Security/LoginRateLimiter.mjs`, () => ({
      default: {},
    }))
    vi.doMock(`${FEATURES}/Authentication/AuthenticationController.mjs`, () => ({
      default: { requireLogin: () => (req, res, next) => next() },
    }))
    vi.doMock(`${FEATURES}/Authorization/AuthorizationMiddleware.mjs`, () => ({
      default: { ensureUserCanReadProject: (req, res, next) => next() },
    }))
    vi.doMock('../../../../../app/src/infrastructure/RateLimiter.mjs', () => ({
      RateLimiter: MemoryRateLimiter,
    }))
    vi.doMock('../../../app/src/TemplateGalleryController.mjs', () => ({
      default: {},
    }))
    vi.doMock('../../../app/src/TemplateAuthorizationMiddleware.mjs', () => ({
      default: { ensureTemplateManagementAccess: (req, res, next) => next() },
    }))
    const routes = new Map()
    const { default: router } = await import(MODULE_PATH)
    router.apply({
      get: (path, ...handlers) => routes.set(`GET ${path}`, handlers[0]),
      post: () => {},
      delete: () => {},
    })
    return routes
  }

  it('lets 30 logged-out students browse the gallery and open a template from one address when byEmail is enabled', async function () {
    const routes = await mountWithRealLimiter(true)
    const gallery = routes.get('GET /templates/:category?')
    const api = routes.get('GET /api/templates')
    const details = routes.get('GET /template/:template_id')
    const preview = routes.get('GET /template/:template_id/preview')

    for (let i = 0; i < 30; i++) {
      const baseReq = { ip: '172.18.0.1', params: {}, query: {}, session: {} }
      expect(await runHandler(gallery, baseReq)).to.equal(200)
      expect(await runHandler(api, baseReq)).to.equal(200)
      expect(await runHandler(details, baseReq)).to.equal(200)
      expect(
        await runHandler(preview, { ...baseReq, query: { style: 'preview' } })
      ).to.equal(200)
      for (let t = 0; t < 6; t++) {
        expect(
          await runHandler(preview, {
            ...baseReq,
            query: { style: 'thumbnail' },
          })
        ).to.equal(200)
      }
    }
  })

  it('counts style=preview against the image limit even for signed-in users', async function () {
    const routes = await mountWithRealLimiter(false)
    const details = routes.get('GET /template/:template_id')
    const preview = routes.get('GET /template/:template_id/preview')
    const userReq = {
      ip: '10.0.0.1',
      params: {},
      query: {},
      session: { user: { _id: 'user-1' } },
    }
    for (let i = 0; i < 60; i++) {
      expect(await runHandler(details, userReq)).to.equal(200)
    }
    expect(await runHandler(details, userReq)).to.equal(429)
    expect(
      await runHandler(preview, { ...userReq, query: { style: 'preview' } })
    ).to.equal(200)
  })
})
