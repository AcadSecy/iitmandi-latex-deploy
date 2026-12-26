import { beforeEach, describe, expect, it, vi } from 'vitest'

const ROUTER = '../../../../app/src/Features/TokenAccess/TokenAccessRouter.mjs'
const AUTH =
  '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
const AUTHZ =
  '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
const CTRL =
  '../../../../app/src/Features/TokenAccess/TokenAccessController.mjs'

const RULES = [
  ['get', '/project/:Project_id/sharing-updates'],
  ['post', '/project/:Project_id/sharing-updates/join'],
  ['post', '/project/:Project_id/sharing-updates/view'],
]

describe('TokenAccessRouter', function () {
  beforeEach(async function (ctx) {
    vi.doMock(AUTH, () => ({ default: { requireLogin: () => 'requireLogin' } }))
    vi.doMock(AUTHZ, () => ({
      default: { ensureUserCanReadProject: 'ensureUserCanReadProject' },
    }))
    vi.doMock(CTRL, () => ({
      default: new Proxy(
        {},
        { get: (_, name) => `controller.${String(name)}` }
      ),
    }))
    ctx.routes = []
    const add =
      method =>
      (path, ...handlers) =>
        ctx.routes.push({ method, path, handlers })
    const { default: router } = await import(ROUTER)
    router.apply({ get: add('get'), post: add('post') })
  })

  for (const [method, path] of RULES) {
    it(`${method} ${path} requires login, read access, and consent eligibility`, function (ctx) {
      const route = ctx.routes.find(r => r.method === method && r.path === path)
      expect(route.handlers.slice(0, -1)).to.deep.equal([
        'requireLogin',
        'ensureUserCanReadProject',
        'controller.ensureUserCanUseSharingUpdatesConsentPage',
      ])
    })
  }

  it('has no route without a rule here', function (ctx) {
    expect(ctx.routes).to.have.length(RULES.length)
  })
})
