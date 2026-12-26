import { beforeEach, describe, expect, it, vi } from 'vitest'

const ROUTER = '../../../../app/src/Features/Editor/EditorRouter.mjs'
const AUTH =
  '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
const AUTHZ =
  '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
const CTRL = '../../../../app/src/Features/Editor/EditorHttpController.mjs'
const RL = '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
const LIMITER = '../../../../app/src/infrastructure/RateLimiter.mjs'
const ALS = '../../../../app/src/infrastructure/AsyncLocalStorage.mjs'

const WRITE = 'ensureUserCanWriteProjectContent'

const WEB_RULES = [
  ['post', '/project/:Project_id/doc', WRITE],
  ['post', '/project/:Project_id/folder', WRITE],
  ['post', '/project/:Project_id/:entity_type/:entity_id/rename', WRITE],
  ['post', '/project/:Project_id/:entity_type/:entity_id/move', WRITE],
  ['delete', '/project/:Project_id/file/:entity_id', WRITE],
  ['delete', '/project/:Project_id/doc/:entity_id', WRITE],
  ['delete', '/project/:Project_id/folder/:entity_id', WRITE],
]

describe('EditorRouter', function () {
  beforeEach(async function (ctx) {
    vi.doMock(AUTH, () => ({
      default: { requirePrivateApiAuth: () => 'requirePrivateApiAuth' },
    }))
    vi.doMock(AUTHZ, () => ({ default: { [WRITE]: WRITE } }))
    vi.doMock(CTRL, () => ({
      joinProjectSchema: {},
      default: new Proxy(
        {},
        { get: (_, name) => `controller.${String(name)}` }
      ),
    }))
    vi.doMock(RL, () => ({
      default: { rateLimit: () => 'rateLimit' },
    }))
    vi.doMock(LIMITER, () => ({ RateLimiter: class {} }))
    vi.doMock(ALS, () => ({ default: { middleware: 'als' } }))
    ctx.webRoutes = []
    ctx.apiRoutes = []
    const add =
      (list, method) =>
      (path, ...handlers) =>
        list.push({ method, path, handlers })
    const { default: router } = await import(ROUTER)
    router.apply(
      {
        post: add(ctx.webRoutes, 'post'),
        delete: add(ctx.webRoutes, 'delete'),
      },
      { post: add(ctx.apiRoutes, 'post') }
    )
  })

  for (const [method, path, permission] of WEB_RULES) {
    it(`${method} ${path} requires ${permission}`, function (ctx) {
      const route = ctx.webRoutes.find(
        r => r.method === method && r.path === path
      )
      expect(route.handlers).to.include(permission)
    })
  }

  it('has no web route without a rule here', function (ctx) {
    expect(ctx.webRoutes).to.have.length(WEB_RULES.length)
  })

  it('protects private /project/:Project_id/join with private API auth', function (ctx) {
    expect(ctx.apiRoutes).to.have.length(1)
    expect(ctx.apiRoutes[0].method).to.equal('post')
    expect(ctx.apiRoutes[0].path).to.equal('/project/:Project_id/join')
    expect(ctx.apiRoutes[0].handlers[0]).to.equal('requirePrivateApiAuth')
  })
})
