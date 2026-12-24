import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'
import Path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

const modulePath =
  '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
const rateLimiterModulePath =
  '../../../../app/src/infrastructure/RateLimiter.mjs'
const ldapRouterPath =
  '../../../../modules/authentication/ldap/app/src/LDAPRouter.mjs'

describe('RateLimiterMiddleware', function () {
  beforeEach(async function (ctx) {
    ctx.SessionManager = {
      getLoggedInUserId: () => ctx.req.session?.user?._id,
    }

    vi.doMock('@overleaf/settings', () => ({
      default: (ctx.settings = {}),
    }))

    vi.doMock('../../../../app/src/Features/Security/LoginRateLimiter', () => ({
      default: {},
    }))

    vi.doMock(
      '../../../../app/src/Features/Authentication/SessionManager',
      () => ({
        default: ctx.SessionManager,
      })
    )

    ctx.RateLimiterMiddleware = (await import(modulePath)).default
    ctx.req = { params: {} }
    ctx.res = {
      status: sinon.stub(),
      write: sinon.stub(),
      end: sinon.stub(),
    }
    ctx.next = sinon.stub()
  })

  describe('rateLimit', function () {
    beforeEach(function (ctx) {
      ctx.projectId = 'project-id'
      ctx.docId = 'doc-id'
      ctx.rateLimiter = {
        consume: sinon.stub().resolves({ remainingPoints: 2 }),
      }
      ctx.middleware = ctx.RateLimiterMiddleware.rateLimit(ctx.rateLimiter, {
        params: ['projectId', 'docId'],
      })
      ctx.req.params = { projectId: ctx.projectId, docId: ctx.docId }
    })

    describe('when there is no session', function () {
      beforeEach(async function (ctx) {
        await new Promise(resolve => {
          ctx.req.ip = ctx.ip = '1.2.3.4'
          ctx.middleware(ctx.req, ctx.res, () => {
            resolve()
          })
        })
      })

      it('should call the rate limiter with the ip address', function (ctx) {
        ctx.rateLimiter.consume.should.have.been.calledWith(
          `${ctx.projectId}:${ctx.docId}:${ctx.ip}`
        )
      })
    })

    describe('when smoke test user', function () {
      beforeEach(async function (ctx) {
        await new Promise(resolve => {
          ctx.userId = 'smoke-test-user-id'
          ctx.req.session = {
            user: { _id: ctx.userId },
          }
          ctx.settings.smokeTest = { userId: ctx.userId }
          ctx.middleware(ctx.req, ctx.res, () => {
            resolve()
          })
        })
      })

      it('should not call the rate limiter', function (ctx) {
        ctx.rateLimiter.consume.should.not.have.been.called
      })
    })

    describe('when under the rate limit with logged in user', function () {
      beforeEach(async function (ctx) {
        await new Promise(resolve => {
          ctx.userId = 'user-id'
          ctx.req.session = {
            user: { _id: ctx.userId },
          }
          ctx.middleware(ctx.req, ctx.res, () => {
            resolve()
          })
        })
      })

      it('should call the rate limiter backend with the userId', function (ctx) {
        ctx.rateLimiter.consume.should.have.been.calledWith(
          `${ctx.projectId}:${ctx.docId}:${ctx.userId}`
        )
      })
    })

    describe('when under the rate limit with anonymous user', function () {
      beforeEach(async function (ctx) {
        await new Promise(resolve => {
          ctx.req.ip = '1.2.3.4'
          ctx.middleware(ctx.req, ctx.res, () => {
            resolve()
          })
        })
      })

      it('should call the rate limiter backend with the ip address', function (ctx) {
        ctx.rateLimiter.consume.should.have.been.calledWith(
          `${ctx.projectId}:${ctx.docId}:${ctx.req.ip}`
        )
      })
    })

    describe('when over the rate limit', function () {
      beforeEach(async function (ctx) {
        await new Promise(resolve => {
          ctx.userId = 'user-id'
          ctx.req.session = {
            user: { _id: ctx.userId },
          }
          ctx.res.end.callsFake(() => {
            resolve()
          })
          ctx.rateLimiter.consume.rejects({ remainingPoints: 0 })
          ctx.middleware(ctx.req, ctx.res, ctx.next)
        })
      })

      it('should return a 429', function (ctx) {
        ctx.res.status.should.have.been.calledWith(429)
      })

      it('should not continue', function (ctx) {
        ctx.next.should.not.have.been.called
      })
    })
  })

  describe('loginEmailKey', function () {
    it('normalizes whitespace and case for submitted email or username', function (ctx) {
      const { loginEmailKey } = ctx.RateLimiterMiddleware
      ctx.req.ip = '10.0.0.1'
      ctx.req.body = { email: '  Alice.Smith@IITMandi.AC.IN \t' }
      expect(loginEmailKey(ctx.req)).to.equal(
        'email:alice.smith@iitmandi.ac.in'
      )

      ctx.req.body = { email: ' B22001 ' }
      expect(loginEmailKey(ctx.req)).to.equal('email:b22001')
    })

    it('falls back to req.ip when email is missing, empty or non-string', function (ctx) {
      const { loginEmailKey } = ctx.RateLimiterMiddleware
      ctx.req.ip = '10.0.0.1'

      expect(loginEmailKey(ctx.req)).to.equal('10.0.0.1')

      for (const email of [undefined, null, '', '   ', 123, ['a@b.c'], {}]) {
        ctx.req.body = { email }
        expect(loginEmailKey(ctx.req)).to.equal('10.0.0.1')
      }
    })

    it('reads raw body under request-input lockdown', function (ctx) {
      const { loginEmailKey } = ctx.RateLimiterMiddleware
      const RAW_BODY = Symbol.for('overleaf.lockdown.rawBody')
      const RAW_PARAMS = Symbol.for('overleaf.lockdown.rawParams')
      const INSTALLED = Symbol.for('overleaf.lockdown.installed')
      const lockedReq = {
        ip: '10.0.0.1',
        [INSTALLED]: true,
        [RAW_PARAMS]: {},
        [RAW_BODY]: { email: ' Locked@Example.COM ' },
        get body() {
          throw new Error('direct req.body access blocked')
        },
      }
      expect(loginEmailKey(lockedReq)).to.equal('email:locked@example.com')
    })
  })

  describe('passwordPageKey', function () {
    it('counts for each link, so that people do not share a limit', function (ctx) {
      const { passwordPageKey } = ctx.RateLimiterMiddleware
      const ip = '172.18.0.1'

      expect(
        passwordPageKey({ ip, body: { passwordResetToken: 'one' }, query: {} })
      ).to.equal('token:one')
      expect(
        passwordPageKey({
          ip,
          query: { passwordResetToken: 'two', email: 'a@iitmandi.ac.in' },
        })
      ).to.equal('token:two')
      expect(
        passwordPageKey({ ip, query: {}, session: { resetToken: 'three' } })
      ).to.equal('token:three')
    })

    it('counts for the email address when there is no link yet', function (ctx) {
      const { passwordPageKey } = ctx.RateLimiterMiddleware
      expect(
        passwordPageKey({
          ip: '172.18.0.1',
          body: { email: 'A@iitmandi.ac.in' },
        })
      ).to.equal('email:a@iitmandi.ac.in')
    })

    it('falls back to the address', function (ctx) {
      const { passwordPageKey } = ctx.RateLimiterMiddleware
      expect(
        passwordPageKey({
          ip: '172.18.0.1',
          body: { passwordResetToken: ['one'] },
        })
      ).to.equal('172.18.0.1')
    })
  })

  describe('everyoneSharesOneAddress', function () {
    it('follows the setting for the shared proxy', function (ctx) {
      const { everyoneSharesOneAddress } = ctx.RateLimiterMiddleware
      expect(everyoneSharesOneAddress()).to.equal(false)
      ctx.settings.rateLimit = { login: { byEmail: true } }
      expect(everyoneSharesOneAddress()).to.equal(true)
    })
  })

  describe('loginRateLimitOptions', function () {
    it('returns getUserId option only when enabled', function (ctx) {
      const { loginEmailKey, loginRateLimitOptions } = ctx.RateLimiterMiddleware

      expect(loginRateLimitOptions()).to.be.undefined
      expect(loginRateLimitOptions(false)).to.be.undefined
      expect(loginRateLimitOptions(true)).to.deep.equal({
        getUserId: loginEmailKey,
      })

      ctx.settings.rateLimit = { login: { byEmail: true } }
      expect(loginRateLimitOptions()).to.deep.equal({
        getUserId: loginEmailKey,
      })
    })
  })

  describe('rateLimit with getUserId: loginEmailKey', function () {
    beforeEach(function (ctx) {
      ctx.rateLimiter = {
        consume: sinon.stub().resolves({ remainingPoints: 19 }),
      }
      ctx.middleware = ctx.RateLimiterMiddleware.rateLimit(ctx.rateLimiter, {
        getUserId: ctx.RateLimiterMiddleware.loginEmailKey,
      })
    })

    it('uses email key and userId method when email is provided', async function (ctx) {
      ctx.req.ip = '172.18.0.1'
      ctx.req.body = { email: ' Student@IITMandi.ac.in ' }

      await new Promise((resolve, reject) => {
        ctx.middleware(ctx.req, ctx.res, err => (err ? reject(err) : resolve()))
      })

      expect(ctx.rateLimiter.consume).to.have.been.calledOnceWithExactly(
        'email:student@iitmandi.ac.in',
        1,
        { method: 'userId' }
      )
    })

    it('falls back to req.ip and ip method when email is missing or non-string', async function (ctx) {
      ctx.req.ip = '172.18.0.1'
      ctx.req.body = { email: ['not', 'a', 'string'] }

      await new Promise((resolve, reject) => {
        ctx.middleware(ctx.req, ctx.res, err => (err ? reject(err) : resolve()))
      })

      expect(ctx.rateLimiter.consume).to.have.been.calledOnceWithExactly(
        '172.18.0.1',
        1,
        { method: 'ip' }
      )
    })

    it('does not bypass anonymous login when smokeTest.userId is set', async function (ctx) {
      ctx.settings.smokeTest = { userId: 'smoke-test-user-id' }
      ctx.req.ip = '172.18.0.1'
      ctx.req.body = { email: 'user@example.com' }

      await new Promise((resolve, reject) => {
        ctx.middleware(ctx.req, ctx.res, err => (err ? reject(err) : resolve()))
      })

      expect(ctx.rateLimiter.consume).to.have.been.calledOnceWithExactly(
        'email:user@example.com',
        1,
        { method: 'userId' }
      )
    })

    it('still bypasses when authenticated as the smoke test user', async function (ctx) {
      ctx.settings.smokeTest = { userId: 'smoke-test-user-id' }
      ctx.req.ip = '172.18.0.1'
      ctx.req.body = { email: 'smoke@example.com' }
      ctx.req.session = { user: { _id: 'smoke-test-user-id' } }

      await new Promise((resolve, reject) => {
        ctx.middleware(ctx.req, ctx.res, err => (err ? reject(err) : resolve()))
      })

      expect(ctx.rateLimiter.consume).not.to.have.been.called
    })

    it('does not throw when smokeTest.userId is set and clientId is undefined', async function (ctx) {
      ctx.settings.smokeTest = { userId: 'smoke-test-user-id' }
      ctx.req.body = {}

      await new Promise((resolve, reject) => {
        ctx.middleware(ctx.req, ctx.res, err => (err ? reject(err) : resolve()))
      })

      expect(ctx.rateLimiter.consume).to.have.been.calledOnce
    })

    describe('subnet limiter interaction with RateLimiter', function () {
      beforeEach(async function (ctx) {
        ctx.mainLimiter = { consume: sinon.stub().resolves({}) }
        ctx.subnetLimiter = { consume: sinon.stub().resolves({}) }

        vi.doMock(
          '../../../../app/src/infrastructure/RedisWrapper.mjs',
          () => ({ default: { client: sinon.stub().returns({}) } })
        )
        vi.doMock('rate-limiter-flexible', () => ({
          default: {
            RateLimiterRedis: class {
              constructor(opts) {
                if (opts.keyPrefix === 'rate-limit:test-login') {
                  return opts.points === 200
                    ? ctx.subnetLimiter
                    : ctx.mainLimiter
                }
                return { consume: sinon.stub().resolves({}) }
              }
            },
          },
        }))

        const { RateLimiter } = await import(rateLimiterModulePath)
        ctx.realLimiter = new RateLimiter('test-login', {
          points: 20,
          subnetPoints: 200,
          duration: 60,
        })
        ctx.realMiddleware = ctx.RateLimiterMiddleware.rateLimit(
          ctx.realLimiter,
          { getUserId: ctx.RateLimiterMiddleware.loginEmailKey }
        )
      })

      it('skips subnet limiter when email key is used', async function (ctx) {
        ctx.req.ip = '172.18.0.1'
        ctx.req.body = { email: 'Alice@Example.com' }

        await new Promise((resolve, reject) => {
          ctx.realMiddleware(ctx.req, ctx.res, err =>
            err ? reject(err) : resolve()
          )
        })

        expect(ctx.mainLimiter.consume).to.have.been.calledOnceWithExactly(
          'email:alice@example.com',
          1,
          { method: 'userId' }
        )
        expect(ctx.subnetLimiter.consume).not.to.have.been.called
      })

      it('consumes IP and subnet limiters when falling back to req.ip', async function (ctx) {
        ctx.req.ip = '172.18.0.1'
        ctx.req.body = {}

        await new Promise((resolve, reject) => {
          ctx.realMiddleware(ctx.req, ctx.res, err =>
            err ? reject(err) : resolve()
          )
        })

        expect(ctx.mainLimiter.consume).to.have.been.calledOnceWithExactly(
          '172.18.0.1',
          1,
          { method: 'ip' }
        )
        expect(ctx.subnetLimiter.consume).to.have.been.calledOnceWithExactly(
          '172.18.0',
          1,
          { method: 'ip' }
        )
      })
    })
  })

  describe('OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL setting and LDAPRouter wiring', function () {
    const originalFlag = process.env.OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL
    const defaultsPath = Path.resolve(
      import.meta.dirname,
      '../../../../config/settings.defaults.js'
    )
    const serverCeSettingsPath = Path.resolve(
      import.meta.dirname,
      '../../../../../../server-ce/config/settings.js'
    )
    const mergePath = Path.resolve(
      import.meta.dirname,
      '../../../../../../libraries/settings/merge.js'
    )

    function loadMergedSettings() {
      delete require.cache[require.resolve(defaultsPath)]
      delete require.cache[require.resolve(serverCeSettingsPath)]
      const defaults = require(defaultsPath)
      const serverCe = require(serverCeSettingsPath)
      const { merge } = require(mergePath)
      return merge(serverCe, defaults)
    }

    afterEach(function () {
      if (originalFlag === undefined) {
        delete process.env.OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL
      } else {
        process.env.OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL = originalFlag
      }
      delete require.cache[require.resolve(defaultsPath)]
      delete require.cache[require.resolve(serverCeSettingsPath)]
    })

    it('defaults rateLimit.login.byEmail to false and enables it via env after server-ce merge', function () {
      delete process.env.OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL
      let merged = loadMergedSettings()
      expect(merged.rateLimit.login).to.deep.equal({
        ip: { points: 20, subnetPoints: 200, duration: 60 },
        email: { points: 10, duration: 120 },
        byEmail: false,
      })

      process.env.OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL = 'false'
      merged = loadMergedSettings()
      expect(merged.rateLimit.login.byEmail).to.equal(false)

      process.env.OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL = 'true'
      merged = loadMergedSettings()
      expect(merged.rateLimit.login).to.deep.equal({
        ip: { points: 20, subnetPoints: 200, duration: 60 },
        email: { points: 10, duration: 120 },
        byEmail: true,
      })
    })

    it('wires loginRateLimitOptions in LDAPRouter according to Settings.rateLimit.login.byEmail', async function (ctx) {
      const rateLimitSpy = sinon.stub().returns((req, res, next) => next())
      const loginLimiterSentinel = { name: 'overleaf-login' }

      vi.doMock(
        '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs',
        () => ({
          default: {
            rateLimit: rateLimitSpy,
            loginRateLimitEmail: () => (req, res, next) => next(),
            loginRateLimitOptions:
              ctx.RateLimiterMiddleware.loginRateLimitOptions,
          },
        })
      )
      vi.doMock(
        '../../../../app/src/Features/Captcha/CaptchaMiddleware.mjs',
        () => ({
          default: { validateCaptcha: () => (req, res, next) => next() },
        })
      )
      vi.doMock(
        '../../../../app/src/Features/Authentication/AuthenticationController.mjs',
        () => ({ default: { passportLogin: (req, res, next) => next() } })
      )
      vi.doMock('../../../../app/src/infrastructure/RateLimiter.mjs', () => ({
        overleafLoginRateLimiter: loginLimiterSentinel,
      }))
      vi.doMock(
        '../../../../modules/authentication/ldap/app/src/LDAPAuthenticationController.mjs',
        () => ({ default: { passportLogin: (req, res, next) => next() } })
      )
      vi.doMock(
        '../../../../modules/authentication/ldap/app/src/LDAPRateLimitMiddleware.mjs',
        () => ({
          prepareLdapLoginForRateLimitEmail: () => (req, res, next) => next(),
          restoreLdapLoginAfterRateLimitEmail: () => (req, res, next) => next(),
        })
      )

      const LDAPRouter = (await import(ldapRouterPath)).default
      const fakeWebRouter = { post: sinon.stub() }

      ctx.settings.rateLimit = { login: { byEmail: false } }
      LDAPRouter.apply(fakeWebRouter)
      expect(rateLimitSpy.firstCall.args).to.deep.equal([
        loginLimiterSentinel,
        undefined,
      ])

      rateLimitSpy.resetHistory()
      ctx.settings.rateLimit = { login: { byEmail: true } }
      LDAPRouter.apply(fakeWebRouter)
      expect(rateLimitSpy.firstCall.args).to.deep.equal([
        loginLimiterSentinel,
        { getUserId: ctx.RateLimiterMiddleware.loginEmailKey },
      ])
    })
  })
})
