import { beforeEach, describe, expect, it, vi } from 'vitest'

const ROUTER =
  '../../../../app/src/Features/Collaborators/CollaboratorsRouter.mjs'
const AUTH =
  '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
const AUTHZ =
  '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
const COLLAB =
  '../../../../app/src/Features/Collaborators/CollaboratorsController.mjs'
const INVITE =
  '../../../../app/src/Features/Collaborators/CollaboratorsInviteController.mjs'
const RL = '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
const LIMITER = '../../../../app/src/infrastructure/RateLimiter.mjs'
const ANALYTICS =
  '../../../../app/src/Features/Analytics/AnalyticsRegistrationSourceMiddleware.mjs'
const SPLIT = '../../../../app/src/Features/SplitTests/SplitTestMiddleware.mjs'

const LOGIN = 'requireLogin'
const ADMIN = 'ensureUserCanAdminProject'
const READ = 'ensureUserCanReadProject'
const BLOCK_RESTRICTED = 'blockRestrictedUserFromProject'

// Exact middleware sequence for every route in CollaboratorsRouter.
const RULES = [
  ['post', '/project/:Project_id/leave', [LOGIN]],
  ['put', '/project/:Project_id/users/:user_id', [LOGIN, ADMIN]],
  ['delete', '/project/:Project_id/users/:user_id', [LOGIN, ADMIN]],
  ['get', '/project/:Project_id/members', [LOGIN, BLOCK_RESTRICTED, READ]],
  ['post', '/project/:Project_id/request-access', [LOGIN, READ]],
  ['get', '/project/:Project_id/access-requests', [LOGIN, ADMIN]],
  ['delete', '/project/:Project_id/access-requests/:user_id', [LOGIN, ADMIN]],
  [
    'post',
    '/project/:Project_id/access-requests/:user_id/grant',
    [LOGIN, ADMIN],
  ],
  ['post', '/project/:Project_id/transfer-ownership', [LOGIN, ADMIN]],
  ['post', '/project/:Project_id/invite', [LOGIN, ADMIN]],
  ['get', '/project/:Project_id/invites', [LOGIN, ADMIN]],
  ['get', '/project/:Project_id/sharing-link', [LOGIN, 'splitTest', ADMIN]],
  ['post', '/project/:Project_id/sharing-link', [LOGIN, 'splitTest', ADMIN]],
  ['delete', '/project/:Project_id/invite/:invite_id', [LOGIN, ADMIN]],
  ['post', '/project/:Project_id/invite/:invite_id/resend', [LOGIN, ADMIN]],
  ['get', '/project/:Project_id/invite/token/:token', []],
  ['post', '/project/:Project_id/invite/token/:token/accept', [LOGIN]],
  ['get', '/project/:Project_id/share', ['splitTest']],
  ['post', '/project/:Project_id/share', [LOGIN, 'splitTest']],
  ['post', '/project/:Project_id/share/validate', ['splitTest']],
  ['get', '/project/:Project_id/tokens', [READ]],
  ['post', '/project/:Project_id/tokens/renew', [LOGIN, ADMIN]],
]

const IGNORED = new Set(['rateLimit', 'setSource', 'clearSource'])

describe('CollaboratorsRouter', function () {
  beforeEach(async function (ctx) {
    vi.doMock(AUTH, () => ({ default: { requireLogin: () => LOGIN } }))
    vi.doMock(AUTHZ, () => ({
      default: {
        [ADMIN]: ADMIN,
        [READ]: READ,
        [BLOCK_RESTRICTED]: BLOCK_RESTRICTED,
      },
    }))
    vi.doMock(COLLAB, () => ({
      default: new Proxy({}, { get: (_, name) => `collab.${String(name)}` }),
    }))
    vi.doMock(INVITE, () => ({
      default: new Proxy({}, { get: (_, name) => `invite.${String(name)}` }),
    }))
    vi.doMock(RL, () => ({
      default: {
        rateLimit: () => 'rateLimit',
        everyoneSharesOneAddress: () => false,
      },
    }))
    vi.doMock(LIMITER, () => ({ RateLimiter: class {} }))
    vi.doMock(ANALYTICS, () => ({
      default: {
        setSource: () => 'setSource',
        clearSource: () => 'clearSource',
      },
    }))
    vi.doMock(SPLIT, () => ({
      default: { ensureSplitTestEnabledForUser: () => 'splitTest' },
    }))
    ctx.routes = []
    const add =
      method =>
      (path, ...handlers) =>
        ctx.routes.push({ method, path, handlers })
    const { default: router } = await import(ROUTER)
    router.apply({
      get: add('get'),
      post: add('post'),
      put: add('put'),
      delete: add('delete'),
    })
  })

  for (const [method, path, expected] of RULES) {
    it(`${method} ${path} enforces ${expected.join(', ') || 'public access'}`, function (ctx) {
      const route = ctx.routes.find(r => r.method === method && r.path === path)
      const middleware = route.handlers.filter(
        h =>
          !IGNORED.has(h) &&
          !String(h).startsWith('collab.') &&
          !String(h).startsWith('invite.')
      )
      expect(middleware).to.deep.equal(expected)
    })
  }

  it('has no route without a rule here', function (ctx) {
    expect(ctx.routes).to.have.length(RULES.length)
  })
})
