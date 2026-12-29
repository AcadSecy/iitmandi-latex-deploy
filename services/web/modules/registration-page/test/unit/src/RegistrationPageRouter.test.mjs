import { beforeEach, describe, expect, it, vi } from 'vitest'

const ROUTER_PATH = '../../../app/src/RegistrationPageRouter.mjs'
const APP_SRC = '../../../../../app/src'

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

async function runMiddlewares(handlers, req) {
  let statusCode = 200
  const res = {
    status(code) {
      statusCode = code
      return this
    },
    write() {},
    end() {},
  }
  const flat = handlers.flat()
  for (const handler of flat) {
    const result = await new Promise((resolve, reject) => {
      res.end = () => resolve({ statusCode, blocked: true })
      try {
        const ret = handler(req, res, err =>
          err ? reject(err) : resolve({ statusCode, blocked: false })
        )
        if (ret && typeof ret.then === 'function') ret.catch(reject)
      } catch (err) {
        reject(err)
      }
    })
    if (result.blocked) return result
  }
  return { statusCode, blocked: false }
}

describe('RegistrationPageRouter', function () {
  beforeEach(async function (ctx) {
    ctx.settings = { rateLimit: { login: { byEmail: true } } }
    vi.doMock('@overleaf/settings', () => ({ default: ctx.settings }))
    vi.doMock('../../../app/src/RegistrationPageController.mjs', () => ({
      default: { registrationPage: () => {}, registerNewUser: () => {} },
    }))
    vi.doMock(
      `${APP_SRC}/Features/Authentication/AuthenticationController.mjs`,
      () => ({ default: {} })
    )
    vi.doMock(`${APP_SRC}/Features/Authentication/SessionManager.mjs`, () => ({
      default: { getLoggedInUserId: () => null },
    }))
    vi.doMock(`${APP_SRC}/Features/Security/LoginRateLimiter.mjs`, () => ({
      default: {},
    }))
    vi.doMock(`${APP_SRC}/infrastructure/RateLimiter.mjs`, () => ({
      RateLimiter: MemoryRateLimiter,
    }))
  })

  async function mountPostRegister() {
    vi.resetModules()
    const { default: router } = await import(ROUTER_PATH)
    const routes = []
    router.apply({
      stack: [],
      get: () => {},
      post: (path, ...handlers) => routes.push({ path, handlers }),
    })
    const post = routes.find(route => route.path === '/register')
    // Exclude final controller handler so only rate-limit middlewares run
    return post.handlers.slice(0, -1)
  }

  it('lets 300 distinct students register from one campus address when byEmail is enabled', async function () {
    const middlewares = await mountPostRegister()
    const statuses = []
    for (let i = 0; i < 300; i++) {
      const result = await runMiddlewares(middlewares, {
        ip: '172.18.0.1',
        body: { email: `student${i}@iitmandi.ac.in` },
        params: {},
      })
      statuses.push(result.statusCode)
    }
    expect(statuses.every(code => code === 200)).to.equal(true)

    const overCampusLimit = await runMiddlewares(middlewares, {
      ip: '172.18.0.1',
      body: { email: 'student300@iitmandi.ac.in' },
      params: {},
    })
    expect(overCampusLimit.statusCode).to.equal(429)
  })

  it('still limits repeated attempts for the same email behind one campus address', async function () {
    const middlewares = await mountPostRegister()
    for (let i = 0; i < 5; i++) {
      const ok = await runMiddlewares(middlewares, {
        ip: '172.18.0.1',
        body: { email: 'asha@iitmandi.ac.in' },
        params: {},
      })
      expect(ok.statusCode).to.equal(200)
    }
    const blocked = await runMiddlewares(middlewares, {
      ip: '172.18.0.1',
      body: { email: '  ASHA@iitmandi.ac.in ' },
      params: {},
    })
    expect(blocked.statusCode).to.equal(429)
  })

  it('keeps the 5-per-minute per-address limit when byEmail is false', async function (ctx) {
    ctx.settings.rateLimit.login.byEmail = false
    const middlewares = await mountPostRegister()
    for (let i = 0; i < 5; i++) {
      const ok = await runMiddlewares(middlewares, {
        ip: '10.0.0.1',
        body: { email: `student${i}@example.com` },
        params: {},
      })
      expect(ok.statusCode).to.equal(200)
    }
    const blocked = await runMiddlewares(middlewares, {
      ip: '10.0.0.1',
      body: { email: 'student5@example.com' },
      params: {},
    })
    expect(blocked.statusCode).to.equal(429)
  })
})
