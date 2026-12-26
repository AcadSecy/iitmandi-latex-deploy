import { beforeEach, describe, expect, it, vi } from 'vitest'

const ROUTER = '../../../../app/src/Features/LinkedFiles/LinkedFilesRouter.mjs'
const AUTH =
  '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
const AUTHZ =
  '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
const CTRL =
  '../../../../app/src/Features/LinkedFiles/LinkedFilesController.mjs'
const RL = '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
const LIMITER = '../../../../app/src/infrastructure/RateLimiter.mjs'

const RULES = [
  ['post', '/project/:project_id/linked_file'],
  ['post', '/project/:project_id/linked_file/:file_id/refresh'],
]

describe('LinkedFilesRouter', function () {
  beforeEach(async function (ctx) {
    vi.doMock(AUTH, () => ({ default: { requireLogin: () => 'requireLogin' } }))
    vi.doMock(AUTHZ, () => ({
      default: {
        ensureUserCanWriteProjectContent: 'ensureUserCanWriteProjectContent',
      },
    }))
    vi.doMock(CTRL, () => ({
      default: new Proxy(
        {},
        { get: (_, name) => `controller.${String(name)}` }
      ),
    }))
    vi.doMock(RL, () => ({ default: { rateLimit: () => 'rateLimit' } }))
    vi.doMock(LIMITER, () => ({ RateLimiter: class {} }))
    ctx.routes = []
    const add =
      method =>
      (path, ...handlers) =>
        ctx.routes.push({ method, path, handlers })
    const { default: router } = await import(ROUTER)
    router.apply({ post: add('post') })
  })

  for (const [method, path] of RULES) {
    it(`${method} ${path} requires login and write access`, function (ctx) {
      const route = ctx.routes.find(r => r.method === method && r.path === path)
      expect(route.handlers.slice(0, 2)).to.deep.equal([
        'requireLogin',
        'ensureUserCanWriteProjectContent',
      ])
    })
  }

  it('has no route without a rule here', function (ctx) {
    expect(ctx.routes).to.have.length(RULES.length)
  })
})
