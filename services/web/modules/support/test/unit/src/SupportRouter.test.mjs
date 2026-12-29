import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'

const APP = path.join(import.meta.dirname, '../../../../../app/src')
const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/SupportRouter.mjs'
)

describe('SupportRouter', function () {
  beforeEach(async function (ctx) {
    vi.resetModules()
    ctx.settings = { nav: {}, rateLimit: { login: { byEmail: true } } }
    vi.doMock('@overleaf/settings', () => ({ default: ctx.settings }))
    vi.doMock(
      path.join(APP, 'Features/Authentication/AuthenticationController.mjs'),
      () => ({ default: { addEndpointToLoginWhitelist: () => {} } })
    )
    vi.doMock(
      path.join(
        import.meta.dirname,
        '../../../app/src/ReportProblemController.mjs'
      ),
      () => ({
        default: {
          showReport: () => {},
          sendReport: () => {},
          submitReport: () => {},
        },
      })
    )
    vi.doMock(path.join(APP, 'infrastructure/RateLimiter.mjs'), () => ({
      RateLimiter: class {
        constructor(name, { points }) {
          this.points = points
          this.used = new Map()
        }

        async consume(key) {
          const used = (this.used.get(key) || 0) + 1
          this.used.set(key, used)
          // the real one rejects with its state, not with an Error
          // eslint-disable-next-line prefer-promise-reject-errors
          if (used > this.points) return Promise.reject({ remainingPoints: 0 })
        }
      },
    }))
    // Sends `count` reports and gives back how many got through the limits
    ctx.report = async (count, makeReq) => {
      const router = (await import(modulePath)).default
      let handlers = ctx.handlers
      if (!handlers) {
        router.apply({
          get: () => {},
          post: (url, ...rest) => {
            if (url === '/report-problem') handlers = rest.slice(0, -1)
          },
        })
        ctx.handlers = handlers
      }
      let passed = 0
      for (let i = 0; i < count; i++) {
        const req = { ip: '10.0.0.1', headers: {}, session: {}, ...makeReq(i) }
        let refused = false
        for (const handler of handlers) {
          await new Promise(resolve => {
            const res = {
              status: () => {},
              write: () => {},
              end: () => {
                refused = true
                resolve()
              },
            }
            handler(req, res, resolve)
          })
          if (refused) break
        }
        if (!refused) passed++
      }
      return passed
    }
  })

  const visitor = email => ({ body: { email } })
  const member = id => ({ body: {}, session: { user: { _id: id } } })

  describe('when everyone comes from the address of one proxy', function () {
    it('lets more people report than one person may', async function (ctx) {
      expect(await ctx.report(40, i => visitor(`s${i}@example.com`))).to.equal(
        40
      )
    })

    it('stops one person after 20 reports, and nobody else', async function (ctx) {
      expect(await ctx.report(25, () => visitor('a@example.com'))).to.equal(20)
      expect(await ctx.report(1, () => visitor('b@example.com'))).to.equal(1)
    })

    it('stops visitors together after 60 reports, but nobody who is logged in', async function (ctx) {
      expect(await ctx.report(70, i => visitor(`s${i}@example.com`))).to.equal(
        60
      )
      expect(await ctx.report(25, () => member('a'))).to.equal(20)
      expect(await ctx.report(1, () => member('b'))).to.equal(1)
    })
  })

  it('counts visitors by address when addresses tell them apart', async function (ctx) {
    ctx.settings.rateLimit.login.byEmail = false
    expect(await ctx.report(25, i => visitor(`s${i}@example.com`))).to.equal(20)
    expect(await ctx.report(25, () => member('a'))).to.equal(20)
  })
})
