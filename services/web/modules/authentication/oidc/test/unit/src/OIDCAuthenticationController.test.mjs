import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import { inspect } from 'node:util'
import sinon from 'sinon'
import passport from 'passport'
import { Strategy } from 'passport-openidconnect'
import MockRequest from '../../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../../test/unit/src/helpers/MockResponse.mjs'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/OIDCAuthenticationController.mjs'
)
const STATE_KEY = 'openidconnect:accounts.example.com'
const SECRETS = {
  client: 'client-secret-value',
  code: 'code-value',
  access: 'access-token-value',
  refresh: 'refresh-token-value',
}

function idToken(claims) {
  const part = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${part({ alg: 'RS256' })}.${part(claims)}.signature-value`
}

describe('OIDCAuthenticationController', function () {
  beforeEach(async function (ctx) {
    vi.stubEnv('OVERLEAF_OIDC_LOGOUT_URL', undefined)
    ctx.settings = { siteUrl: 'https://latex.example.com' }
    ctx.account = { _id: 'user-1', email: 'asha@iitmandi.ac.in' }
    ctx.AuthenticationController = {
      setAuditInfo: sinon.stub(),
      getAuditInfo: sinon.stub().returns({ fromKnownDevice: true }),
      promises: {
        finishLogin: sinon
          .stub()
          .callsFake(async (user, req, res) => res.redirect('/project')),
      },
    }
    ctx.UserController = { doLogout: sinon.stub().resolves() }
    ctx.Identities = { promises: { unlink: sinon.stub().resolves() } }
    ctx.Manager = {
      promises: {
        findOrCreateUser: sinon.stub().resolves(ctx.account),
        linkAccount: sinon.stub().resolves(),
      },
    }
    vi.doMock('@overleaf/settings', () => ({ default: ctx.settings }))
    vi.doMock(
      '../../../../../../app/src/Features/Authentication/AuthenticationController.mjs',
      () => ({ default: ctx.AuthenticationController })
    )
    vi.doMock(
      '../../../../../../app/src/Features/User/UserController.mjs',
      () => ({ default: ctx.UserController })
    )
    vi.doMock(
      '../../../../../../app/src/Features/User/ThirdPartyIdentityManager.mjs',
      () => ({ default: ctx.Identities })
    )
    vi.doMock('../../../app/src/OIDCAuthenticationManager.mjs', () => ({
      default: ctx.Manager,
    }))
    ctx.Controller = (await import(modulePath)).default
    ;({ OIDCSignInRefusedError: ctx.Refused } =
      await import('../../../app/src/OIDCErrors.mjs'))

    // The real library, with the provider's two answers in its place
    ctx.strategy = new Strategy(
      {
        issuer: 'https://accounts.example.com',
        authorizationURL: 'https://accounts.example.com/auth',
        tokenURL: 'https://accounts.example.com/token',
        userInfoURL: 'https://accounts.example.com/userinfo',
        clientID: 'client-1',
        clientSecret: SECRETS.client,
        callbackURL: 'https://latex.example.com/oidc/login/callback',
        scope: 'profile email',
        nonce: true,
        passReqToCallback: true,
      },
      ctx.Controller.doPassportLogin
    )
    const now = Math.floor(Date.now() / 1000)
    ctx.claims = {
      iss: 'https://accounts.example.com',
      aud: 'client-1',
      sub: 'sub-1',
      nonce: 'nonce-1',
      iat: now,
      exp: now + 600,
    }
    ctx.userInfo = {
      sub: 'sub-1',
      email: 'asha@iitmandi.ac.in',
      email_verified: true,
    }
    ctx.getToken = sinon
      .stub(ctx.strategy._oauth2, 'getOAuthAccessToken')
      .callsFake((code, params, callback) => {
        ctx.idToken = idToken(ctx.claims)
        callback(null, SECRETS.access, SECRETS.refresh, {
          id_token: ctx.idToken,
        })
      })
    ctx.getUserInfo = sinon
      .stub(ctx.strategy._oauth2, 'get')
      .callsFake((url, token, callback) =>
        callback(null, JSON.stringify(ctx.userInfo))
      )
    passport.use(ctx.strategy)

    ctx.req = new MockRequest(vi)
    ctx.req.ip = '10.0.0.1'
    ctx.req.session[STATE_KEY] = {
      state: { handle: 'state-1', nonce: 'nonce-1' },
    }
    ctx.req.query = { code: SECRETS.code, state: 'state-1' }
    ctx.res = new MockResponse(vi)
    // Resolves with the redirect, page or next() that ends the request
    ctx.run = handler =>
      new Promise(resolve => {
        ctx.next = sinon
          .stub()
          .callsFake(error => resolve({ next: true, error }))
        ctx.res.callback = () => resolve({ redirect: ctx.res.redirectedTo })
        handler(ctx.req, ctx.res, ctx.next)
      })
    ctx.callback = () => ctx.run(ctx.Controller.passportLoginCallback)
    ctx.logged = () =>
      inspect(
        Object.values(ctx.logger).map(method => method.mock?.calls),
        { depth: null, maxStringLength: null }
      )
    ctx.logIn = () => {
      ctx.req.session.passport = { user: { _id: 'user-1' } }
    }
  })

  afterEach(function (ctx) {
    passport.unuse('openidconnect')
    vi.unstubAllEnvs()
    const logged = ctx.logged()
    for (const secret of [...Object.values(SECRETS), 'signature-value']) {
      expect(logged).not.to.contain(secret)
    }
  })

  describe('passportLogin', function () {
    beforeEach(function (ctx) {
      ctx.req.query = {}
      ctx.res.statusCode = 200
      ctx.res.setHeader = (name, value) => {
        if (name === 'Location') ctx.location = new URL(value)
      }
      ctx.res.end = () => ctx.res.callback()
    })

    it('sends the browser to the provider', async function (ctx) {
      await ctx.run(ctx.Controller.passportLogin)
      expect(ctx.location.origin).to.equal('https://accounts.example.com')
      expect(ctx.location.searchParams.get('nonce')).to.be.a('string')
      expect(ctx.location.searchParams.get('state')).to.equal(
        ctx.req.session[STATE_KEY].state.handle
      )
      expect(ctx.location.href).not.to.contain(SECRETS.client)
    })

    it('keeps the wish to link an account', async function (ctx) {
      ctx.req.query = { intent: 'link' }
      await ctx.run(ctx.Controller.passportLogin)
      expect(ctx.req.session.intent).to.equal('link')
    })

    for (const query of [{}, { intent: 'other' }, { intent: ['link'] }]) {
      it(`drops an old wish to link for ${JSON.stringify(query)}`, async function (ctx) {
        ctx.req.session.intent = 'link'
        ctx.req.query = query
        await ctx.run(ctx.Controller.passportLogin)
        expect(ctx.req.session).not.to.have.property('intent')
      })
    }

    // Otherwise the library signs in here without finishLogin, which refuses
    // suspended accounts and writes the audit log
    for (const [name, query] of [
      ['a code', { code: SECRETS.code, state: 'state-1' }],
      ['an empty code', { code: '' }],
      ['a list of codes', { code: ['a', 'b'] }],
      ['an error', { error: 'access_denied' }],
    ]) {
      it(`starts again when it gets ${name}`, async function (ctx) {
        ctx.req.logIn = sinon.stub()
        ctx.req.query = query
        expect(await ctx.run(ctx.Controller.passportLogin)).to.deep.equal({
          redirect: '/oidc/login',
        })
        sinon.assert.notCalled(ctx.req.logIn)
        sinon.assert.notCalled(ctx.getToken)
        expect(ctx.req.session[STATE_KEY].state.handle).to.equal('state-1')
      })
    }
  })

  describe('the page for an answer in the fragment', function () {
    beforeEach(function (ctx) {
      ctx.req.query = {}
      ctx.req.session.intent = 'link'
    })

    it('is shown when the query is empty', async function (ctx) {
      await ctx.callback()
      expect(path.basename(ctx.res.renderedTemplate)).to.equal('callback')
      expect(ctx.res.renderedVariables).to.deep.equal({ title: 'logging_in' })
      expect(ctx.res.headers['Cache-Control']).to.equal('no-store')
      expect(ctx.res.headers['Referrer-Policy']).to.equal('no-referrer')
    })

    it('leaves the session as it is for the second request', async function (ctx) {
      await ctx.callback()
      expect(ctx.req.session.intent).to.equal('link')
      expect(ctx.req.session[STATE_KEY].state.handle).to.equal('state-1')
      sinon.assert.notCalled(ctx.getToken)
    })
  })

  describe('a query that is not made of strings', function () {
    for (const query of [
      { code: ['a', 'b'], state: 'state-1' },
      { code: 'a', state: ['state-1'] },
      { code: { a: 'b' } },
      { error: ['access_denied'] },
    ]) {
      it(`is refused: ${JSON.stringify(query)}`, async function (ctx) {
        ctx.req.query = query
        expect(await ctx.callback()).to.deep.equal({
          redirect: '/login?signin_error=failed',
        })
        sinon.assert.notCalled(ctx.getToken)
      })
    }
  })

  describe('a sign-in', function () {
    it('finishes the login', async function (ctx) {
      expect(await ctx.callback()).to.deep.equal({ redirect: '/project' })
      sinon.assert.calledOnceWithExactly(
        ctx.AuthenticationController.promises.finishLogin,
        ctx.account,
        ctx.req,
        ctx.res
      )
      expect(ctx.account.externalAuth).to.equal('oidc')
      sinon.assert.calledWith(
        ctx.AuthenticationController.setAuditInfo,
        ctx.req,
        { method: 'OIDC login' }
      )
      const [profile, auditLog] =
        ctx.Manager.promises.findOrCreateUser.firstCall.args
      // Only hd may come from the id token
      expect(profile._json).to.deep.equal({
        ...ctx.userInfo,
        hd: ctx.claims.hd,
      })
      expect(auditLog).to.deep.equal({
        ipAddress: '10.0.0.1',
        info: { method: 'OIDC login', fromKnownDevice: true },
      })
    })

    it('takes the organisation from the id token, and user info first', async function (ctx) {
      ctx.claims.hd = 'iitmandi.ac.in'
      ctx.claims.email = 'old@iitmandi.ac.in'
      await ctx.callback()
      const [profile] = ctx.Manager.promises.findOrCreateUser.firstCall.args
      expect(profile._json.hd).to.equal('iitmandi.ac.in')
      expect(profile._json.email).to.equal('asha@iitmandi.ac.in')
    })

    it('does not store the id token without a logout page', async function (ctx) {
      await ctx.callback()
      expect(ctx.req.session).not.to.have.property('idToken')
    })

    it('stores the id token for a logout page', async function (ctx) {
      vi.stubEnv('OVERLEAF_OIDC_LOGOUT_URL', 'https://sso.example.com/logout')
      await ctx.callback()
      expect(ctx.req.session.idToken).to.equal(ctx.idToken)
    })

    it('passes on an error of finishLogin', async function (ctx) {
      const error = new Error('session store down')
      ctx.AuthenticationController.promises.finishLogin.rejects(error)
      expect(await ctx.callback()).to.deep.equal({ next: true, error })
    })
  })

  describe('a refusal', function () {
    afterEach(function (ctx) {
      sinon.assert.notCalled(ctx.AuthenticationController.promises.finishLogin)
      expect(ctx.logger.warn.mock.calls).to.have.length(1)
    })

    for (const reason of ['account_not_allowed', 'account_conflict']) {
      it(`tells the login page about ${reason}`, async function (ctx) {
        ctx.Manager.promises.findOrCreateUser.rejects(new ctx.Refused(reason))
        expect(await ctx.callback()).to.deep.equal({
          redirect: `/login?signin_error=${reason}`,
        })
        expect(ctx.logger.warn.mock.calls[0][0].reason).to.equal(reason)
      })
    }

    it('tells the login page about a cancelled sign-in', async function (ctx) {
      ctx.req.query = { error: 'access_denied', state: 'state-1' }
      expect(await ctx.callback()).to.deep.equal({
        redirect: '/login?signin_error=cancelled',
      })
    })

    it('hides any other error of the provider', async function (ctx) {
      ctx.req.query = { error: 'server_error', state: 'state-1' }
      expect(await ctx.callback()).to.deep.equal({
        redirect: '/login?signin_error=failed',
      })
      expect(ctx.logger.warn.mock.calls[0][0].errorCode).to.equal(
        'server_error'
      )
    })

    it('hides an error of the database', async function (ctx) {
      ctx.Manager.promises.findOrCreateUser.rejects(new Error('database down'))
      expect(await ctx.callback()).to.deep.equal({
        redirect: '/login?signin_error=failed',
      })
    })

    it('refuses a wrong state', async function (ctx) {
      ctx.req.query.state = 'other'
      expect(await ctx.callback()).to.deep.equal({
        redirect: '/login?signin_error=failed',
      })
      sinon.assert.notCalled(ctx.getToken)
    })

    it('refuses a wrong nonce', async function (ctx) {
      ctx.claims.nonce = 'other'
      expect(await ctx.callback()).to.deep.equal({
        redirect: '/login?signin_error=failed',
      })
      sinon.assert.notCalled(ctx.Manager.promises.findOrCreateUser)
    })

    for (const sub of ['sub-2', undefined]) {
      it(`refuses user info about the person ${sub}`, async function (ctx) {
        ctx.userInfo.sub = sub
        expect(await ctx.callback()).to.deep.equal({
          redirect: '/login?signin_error=failed',
        })
        sinon.assert.notCalled(ctx.Manager.promises.findOrCreateUser)
      })
    }

    it("does not log the provider's answer to a failed exchange", async function (ctx) {
      ctx.getToken.callsFake((code, params, callback) =>
        callback({
          statusCode: 502,
          data: `${SECRETS.client} ${SECRETS.code} ${SECRETS.access}`,
        })
      )
      expect(await ctx.callback()).to.deep.equal({
        redirect: '/login?signin_error=failed',
      })
    })

    it('logs the code of a network error', async function (ctx) {
      ctx.getToken.callsFake((code, params, callback) =>
        callback(Object.assign(new Error('timed out'), { code: 'ABORT_ERR' }))
      )
      await ctx.callback()
      expect(ctx.logger.warn.mock.calls[0][0].errorCode).to.equal('ABORT_ERR')
    })
  })

  describe('linking', function () {
    beforeEach(function (ctx) {
      ctx.req.session.intent = 'link'
      ctx.logIn()
    })

    it('hands on the organisation from the id token', async function (ctx) {
      ctx.claims.hd = 'iitmandi.ac.in'
      await ctx.callback()
      const [, profile] = ctx.Manager.promises.linkAccount.firstCall.args
      expect(profile._json.hd).to.equal('iitmandi.ac.in')
    })

    it('links the account and returns to the settings', async function (ctx) {
      expect(await ctx.callback()).to.deep.equal({ redirect: '/user/settings' })
      sinon.assert.calledOnceWithExactly(
        ctx.Manager.promises.linkAccount,
        'user-1',
        sinon.match({ id: 'sub-1' }),
        { ipAddress: '10.0.0.1', initiatorId: 'user-1' }
      )
      sinon.assert.notCalled(ctx.Manager.promises.findOrCreateUser)
      sinon.assert.notCalled(ctx.AuthenticationController.promises.finishLogin)
      expect(ctx.req.session).not.to.have.property('intent')
    })

    it('returns to the settings after a refusal', async function (ctx) {
      ctx.Manager.promises.linkAccount.rejects(
        new ctx.Refused('account_conflict')
      )
      expect(await ctx.callback()).to.deep.equal({ redirect: '/user/settings' })
      expect(ctx.logger.warn.mock.calls[0][0].reason).to.equal(
        'account_conflict'
      )
    })

    it('forgets the wish to link after a cancelled sign-in', async function (ctx) {
      ctx.req.query = { error: 'access_denied' }
      expect(await ctx.callback()).to.deep.equal({ redirect: '/user/settings' })
      expect(ctx.req.session).not.to.have.property('intent')
    })

    it('neither links nor signs in when the session has ended', async function (ctx) {
      delete ctx.req.session.passport
      expect(await ctx.callback()).to.deep.equal({
        redirect: '/login?signin_error=failed',
      })
      sinon.assert.notCalled(ctx.Manager.promises.linkAccount)
      sinon.assert.notCalled(ctx.Manager.promises.findOrCreateUser)
    })
  })

  describe('doPassportLogin', function () {
    it('has the ten parameters by which the library picks its arguments', function (ctx) {
      expect(ctx.Controller.doPassportLogin).to.have.length(10)
    })
  })

  describe('passportLogout', function () {
    it('goes on to the usual log out without a logout page', async function (ctx) {
      expect(await ctx.run(ctx.Controller.passportLogout)).to.deep.equal({
        next: true,
        error: undefined,
      })
      sinon.assert.notCalled(ctx.UserController.doLogout)
    })

    it('ends the session and sends the browser to the logout page', async function (ctx) {
      vi.stubEnv(
        'OVERLEAF_OIDC_LOGOUT_URL',
        'https://sso.example.com/logout?realm=a'
      )
      ctx.req.session.idToken = 'token+/='
      ctx.UserController.doLogout.callsFake(async req => {
        req.session = {}
      })
      const { redirect } = await ctx.run(ctx.Controller.passportLogout)
      const url = new URL(redirect)
      expect(url.origin + url.pathname).to.equal(
        'https://sso.example.com/logout'
      )
      expect(Object.fromEntries(url.searchParams)).to.deep.equal({
        realm: 'a',
        id_token_hint: 'token+/=',
        post_logout_redirect_uri: 'https://latex.example.com',
      })
      sinon.assert.calledOnce(ctx.UserController.doLogout)
    })

    it('leaves out a missing id token', async function (ctx) {
      vi.stubEnv('OVERLEAF_OIDC_LOGOUT_URL', 'https://sso.example.com/logout')
      const { redirect } = await ctx.run(ctx.Controller.passportLogout)
      expect(redirect).not.to.contain('id_token_hint')
      expect(redirect).not.to.contain('undefined')
    })

    it('answers with JSON redirect for async logout requests', async function (ctx) {
      vi.stubEnv('OVERLEAF_OIDC_LOGOUT_URL', 'https://sso.example.com/logout')
      ctx.req.accepts = () => 'json'
      ctx.req.session.idToken = 'token-1'
      ctx.UserController.doLogout.callsFake(async req => {
        req.session = {}
      })
      await ctx.run(ctx.Controller.passportLogout)
      expect(ctx.res.redirect).not.toHaveBeenCalled()
      expect(JSON.parse(ctx.res.body)).to.deep.equal({
        redir:
          'https://sso.example.com/logout?id_token_hint=token-1&post_logout_redirect_uri=https%3A%2F%2Flatex.example.com',
      })
    })
  })

  describe('unlinkAccount', function () {
    it('removes the link of the signed-in user', async function (ctx) {
      ctx.req.user = { _id: 'user-1' }
      ctx.req.body = { providerId: 'google' }
      await ctx.run(ctx.Controller.unlinkAccount)
      expect(ctx.res.statusCode).to.equal(204)
      sinon.assert.calledOnceWithExactly(
        ctx.Identities.promises.unlink,
        'user-1',
        'google',
        { ipAddress: '10.0.0.1', initiatorId: 'user-1' }
      )
    })

    it('answers 401 without a signed-in user', async function (ctx) {
      ctx.req.user = undefined
      ctx.req.body = { providerId: 'google' }
      ctx.next = sinon.stub()
      await ctx.Controller.unlinkAccount(ctx.req, ctx.res, ctx.next)
      expect(ctx.res.statusCode).to.equal(401)
      sinon.assert.notCalled(ctx.Identities.promises.unlink)
      sinon.assert.notCalled(ctx.next)
    })

    for (const body of [{}, { providerId: '' }, { providerId: ['google'] }]) {
      it(`answers 400 for invalid providerId ${JSON.stringify(body)}`, async function (ctx) {
        ctx.req.user = { _id: 'user-1' }
        ctx.req.body = body
        ctx.next = sinon.stub()
        await ctx.Controller.unlinkAccount(ctx.req, ctx.res, ctx.next)
        expect(ctx.res.statusCode).to.equal(400)
        sinon.assert.notCalled(ctx.Identities.promises.unlink)
        sinon.assert.notCalled(ctx.next)
      })
    }
  })
})
