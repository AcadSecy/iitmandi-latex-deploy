import { beforeEach, describe, expect, it, vi } from 'vitest'

const ROUTER = '../../../../app/src/Features/History/HistoryRouter.mjs'
const AUTH =
  '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
const AUTHZ =
  '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
const CTRL = '../../../../app/src/Features/History/HistoryController.mjs'
const RL = '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
const LIMITER = '../../../../app/src/infrastructure/RateLimiter.mjs'
const ALS = '../../../../app/src/infrastructure/AsyncLocalStorage.mjs'

const READ = 'ensureUserCanReadProject'
const WRITE = 'ensureUserCanWriteProjectContent'
const WRITE_OR_REVIEW = 'ensureUserCanWriteOrReviewProjectContent'
const BLOCK_RESTRICTED = 'blockRestrictedUserFromProject'

const WEB_RULES = [
  ['head', '/project/:project_id/blob/:hash', [READ]],
  ['get', '/project/:project_id/blob/:hash', [READ]],
  ['get', '/project/:Project_id/updates', [BLOCK_RESTRICTED, READ]],
  ['get', '/project/:Project_id/doc/:doc_id/diff', [BLOCK_RESTRICTED, READ]],
  ['get', '/project/:Project_id/diff', [BLOCK_RESTRICTED, READ]],
  ['get', '/project/:Project_id/filetree/diff', [BLOCK_RESTRICTED, READ]],
  ['post', '/project/:project_id/restore_file', [WRITE]],
  ['post', '/project/:project_id/revert_file', [WRITE]],
  ['post', '/project/:project_id/revert-project', [WRITE]],
  [
    'get',
    '/project/:project_id/version/:version/zip',
    [BLOCK_RESTRICTED, READ],
  ],
  ['post', '/project/:Project_id/flush', [BLOCK_RESTRICTED, READ]],
  ['get', '/project/:Project_id/labels', [BLOCK_RESTRICTED, READ]],
  ['post', '/project/:Project_id/labels', [WRITE_OR_REVIEW]],
  ['delete', '/project/:Project_id/labels/:label_id', [WRITE_OR_REVIEW]],
  ['get', '/project/:project_id/latest/history', [BLOCK_RESTRICTED, READ]],
  ['get', '/project/:project_id/changes', [BLOCK_RESTRICTED, READ]],
]

describe('HistoryRouter', function () {
  beforeEach(async function (ctx) {
    vi.doMock('@overleaf/settings', () => ({
      default: { maxEntitiesPerProject: 2000 },
    }))
    vi.doMock(AUTH, () => ({
      default: { requirePrivateApiAuth: () => 'requirePrivateApiAuth' },
    }))
    vi.doMock(AUTHZ, () => ({
      default: {
        [READ]: READ,
        [WRITE]: WRITE,
        [WRITE_OR_REVIEW]: WRITE_OR_REVIEW,
        [BLOCK_RESTRICTED]: BLOCK_RESTRICTED,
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
        head: add(ctx.webRoutes, 'head'),
        get: add(ctx.webRoutes, 'get'),
        post: add(ctx.webRoutes, 'post'),
        delete: add(ctx.webRoutes, 'delete'),
      },
      { post: add(ctx.apiRoutes, 'post') }
    )
  })

  for (const [method, path, expected] of WEB_RULES) {
    it(`${method} ${path} enforces ${expected.join(', ')}`, function (ctx) {
      const route = ctx.webRoutes.find(
        r => r.method === method && r.path === path
      )
      const middleware = route.handlers.filter(
        h =>
          h !== 'rateLimit' &&
          h !== 'als' &&
          !String(h).startsWith('controller.')
      )
      expect(middleware).to.deep.equal(expected)
    })
  }

  it('has no web route without a rule here', function (ctx) {
    expect(ctx.webRoutes).to.have.length(WEB_RULES.length)
  })

  it('protects private history resync with private API auth', function (ctx) {
    expect(ctx.apiRoutes).to.have.length(1)
    expect(ctx.apiRoutes[0].handlers[0]).to.equal('requirePrivateApiAuth')
  })
})
