import crypto from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'

const APP = path.join(import.meta.dirname, '../../../../../app/src')
const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/GitBridgeRouter.mjs'
)

describe('GitBridgeRouter /oauth/token/info rate limit keys', function () {
  beforeEach(async function (ctx) {
    ctx.limiters = []
    ctx.routes = new Map()
    const makeRouter = () => ({
      get: (route, ...handlers) => ctx.routes.set(`GET ${route}`, handlers),
      post: (route, ...handlers) => ctx.routes.set(`POST ${route}`, handlers),
      delete: (route, ...handlers) =>
        ctx.routes.set(`DELETE ${route}`, handlers),
    })
    ctx.webRouter = makeRouter()
    ctx.privateApiRouter = makeRouter()
    ctx.publicApiRouter = makeRouter()

    vi.doMock(path.join(APP, 'infrastructure/RateLimiter.mjs'), () => ({
      RateLimiter: class {
        constructor(name, opts) {
          this.name = name
          this.opts = opts
        }
      },
    }))
    vi.doMock(
      path.join(APP, 'Features/Security/RateLimiterMiddleware.mjs'),
      () => ({
        default: {
          rateLimit: (limiter, opts) => {
            ctx.limiters.push({ limiter, opts })
            return () => {}
          },
        },
      })
    )
    vi.doMock(
      path.join(APP, 'Features/Authentication/AuthenticationController.mjs'),
      () => ({ default: { requireLogin: () => () => {} } })
    )
    vi.doMock(
      path.join(APP, 'Features/Authorization/AuthorizationMiddleware.mjs'),
      () => ({ default: {} })
    )
    vi.doMock(
      path.join(import.meta.dirname, '../../../app/src/GitBridgeController.mjs'),
      () => ({ default: {} })
    )
    vi.doMock(
      path.join(
        import.meta.dirname,
        '../../../app/src/GitBridgeAuthMiddleware.mjs'
      ),
      () => ({ default: () => () => {} })
    )
    vi.doMock(
      path.join(
        import.meta.dirname,
        '../../../app/src/GitBridgePATController.mjs'
      ),
      () => ({ default: { validatePersonalAccessToken: () => {} } })
    )
    ctx.Router = (await import(modulePath)).default
    ctx.Router.apply(ctx.webRouter, ctx.privateApiRouter, ctx.publicApiRouter)
  })

  it('keys the global limiter as all and hashes normalized tokens', function (ctx) {
    expect(ctx.limiters).to.have.length(2)
    const [globalLimiter, perTokenLimiter] = ctx.limiters
    expect(globalLimiter.limiter.name).to.equal('oauth-token-info-all')
    expect(globalLimiter.opts.getUserId({})).to.equal('all')

    expect(perTokenLimiter.limiter.name).to.equal('oauth-token-info')
    const key1 = perTokenLimiter.opts.getUserId({
      headers: { authorization: 'Bearer olp_secret' },
    })
    const key2 = perTokenLimiter.opts.getUserId({
      headers: { authorization: '  bearer   olp_secret  ' },
    })
    const keyOther = perTokenLimiter.opts.getUserId({
      headers: { authorization: 'Bearer olp_other' },
    })
    const expected =
      'token:' +
      crypto.createHash('sha256').update('bearer olp_secret').digest('hex')
    expect(key1).to.equal(expected)
    expect(key2).to.equal(expected)
    expect(keyOther).not.to.equal(key1)
    expect(key1).not.to.include('olp_secret')
  })
})
