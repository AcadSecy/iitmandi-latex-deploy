import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import http from 'node:http'
import { once } from 'node:events'
import { inspect } from 'node:util'
import sinon from 'sinon'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/OIDCModuleManager.mjs'
)

describe('OIDCModuleManager', function () {
  beforeEach(async function (ctx) {
    for (const name of Object.keys(process.env)) {
      if (name.startsWith('OVERLEAF_OIDC_')) vi.stubEnv(name, undefined)
    }
    ctx.env = values => {
      for (const [name, value] of Object.entries(values)) {
        vi.stubEnv(`OVERLEAF_OIDC_${name}`, value)
      }
    }
    ctx.env({
      PROVIDER_ID: 'google',
      ISSUER: 'https://accounts.google.com',
      AUTHORIZATION_URL: 'https://accounts.google.com/o/oauth2/v2/auth',
      TOKEN_URL: 'https://oauth2.googleapis.com/token',
      USER_INFO_URL: 'https://openidconnect.googleapis.com/v1/userinfo',
      CLIENT_ID: 'client-1',
      CLIENT_SECRET: 'client-secret-value',
    })
    ctx.settings = {
      siteUrl: 'https://latex.example.com/',
      oauthProviders: { google: { name: 'Google' } },
    }
    ctx.Controller = { doPassportLogin: sinon.stub() }
    vi.doMock('@overleaf/settings', () => ({ default: ctx.settings }))
    vi.doMock(
      '../../../../../../app/src/Features/Authorization/PermissionsManager.mjs',
      () => ({ default: {} })
    )
    vi.doMock('../../../app/src/OIDCAuthenticationController.mjs', () => ({
      default: ctx.Controller,
    }))
    ctx.Manager = (await import(modulePath)).default

    ctx.setup = () => {
      const passport = { use: sinon.stub() }
      ctx.done = sinon.stub()
      ctx.Manager.passportSetup(passport, ctx.done)
      return passport.use.firstCall?.args[0]
    }
    // The query of the first redirect to the provider
    ctx.request = options => {
      const strategy = ctx.setup()
      strategy.redirect = sinon.stub()
      strategy.error = error => {
        throw error
      }
      ctx.session = {}
      const redirect = strategy.redirect
      strategy.authenticate({ query: {}, session: ctx.session }, options ?? {})
      return new URL(redirect.firstCall.args[0]).searchParams
    }
  })

  afterEach(function (ctx) {
    vi.unstubAllEnvs()
    expect(
      inspect(
        Object.values(ctx.logger).map(method => method.mock?.calls),
        { depth: null }
      )
    ).not.to.contain('client-secret-value')
  })

  describe('initSettings', function () {
    it('reads the allowed domains in lower case', function (ctx) {
      ctx.env({ ALLOWED_EMAIL_DOMAINS: ' IITMandi.ac.in, *.IITMANDI.ac.in ,,' })
      ctx.Manager.initSettings()
      expect(ctx.settings.oidc.allowedOIDCEmailDomains).to.deep.equal([
        'iitmandi.ac.in',
        '*.iitmandi.ac.in',
      ])
    })

    it('has no list of domains if none is set', function (ctx) {
      ctx.Manager.initSettings()
      expect(ctx.settings.oidc.allowedOIDCEmailDomains).to.equal(null)
    })

    it('has safe defaults', function (ctx) {
      ctx.Manager.initSettings()
      expect(ctx.settings.oidc).to.deep.include({
        providerId: 'google',
        identityServiceName: 'Log in with Google',
        attUserId: 'id',
        attAdmin: undefined,
        updateUserDetailsOnLogin: undefined,
      })
    })
  })

  it('goes on to the provider by itself only if told to', function (ctx) {
    ctx.Manager.initSettings()
    expect(ctx.settings.oidc.autoLogin).to.equal(false)
    ctx.env({ AUTO_LOGIN: 'true' })
    ctx.Manager.initSettings()
    expect(ctx.settings.oidc.autoLogin).to.equal(true)
  })

  it('requires an organisation only if one is configured', function (ctx) {
    ctx.Manager.initSettings()
    expect(ctx.settings.oidc.requireHostedDomain).to.equal(false)
    ctx.env({ HOSTED_DOMAIN: '*' })
    ctx.Manager.initSettings()
    expect(ctx.settings.oidc.requireHostedDomain).to.equal(true)
  })

  describe('the user info', function () {
    beforeEach(function (ctx) {
      ctx.getUserInfo = (error, body) => {
        const strategy = ctx.setup()
        const callback = sinon.stub()
        sinon
          .stub(strategy._oauth2, '_request')
          .callsFake((method, url, headers, postBody, token, done) =>
            done(error, body, 'response')
          )
        strategy._oauth2.get('https://example.com', 'token-1', callback)
        sinon.assert.calledOnce(callback)
        return callback.firstCall.args
      }
    })

    // The library throws outside any handler for some of these
    for (const body of [
      '<html>Blocked</html>',
      '',
      undefined,
      'null',
      '[]',
      '"text"',
      '7',
    ]) {
      it(`is an error if it is ${JSON.stringify(body)}`, function (ctx) {
        const [error, ...rest] = ctx.getUserInfo(null, body)
        expect(error).to.be.instanceOf(Error)
        expect(rest).to.deep.equal([])
      })
    }

    it('is passed on if it is a JSON object', function (ctx) {
      expect(ctx.getUserInfo(null, '{"sub":"1"}')).to.deep.equal([
        null,
        '{"sub":"1"}',
        'response',
      ])
    })

    it('keeps an error of the request', function (ctx) {
      const cause = { statusCode: 502, data: '<html>' }
      expect(ctx.getUserInfo(cause)[0]).to.equal(cause)
    })
  })

  describe('the request to the provider', function () {
    it('carries the configured options', function (ctx) {
      ctx.env({
        RESPONSE_MODE: 'fragment',
        PROMPT: 'select_account',
        HOSTED_DOMAIN: '*',
      })
      const query = ctx.request()
      expect(query.get('response_mode')).to.equal('fragment')
      expect(query.get('prompt')).to.equal('select_account')
      expect(query.get('hd')).to.equal('*')
    })

    it('leaves out the options that are not set', function (ctx) {
      ctx.env({ RESPONSE_MODE: '', PROMPT: '', HOSTED_DOMAIN: '' })
      const query = ctx.request()
      for (const name of ['response_mode', 'prompt', 'hd']) {
        expect(query.has(name)).to.equal(false)
      }
    })

    it('asks for the configured kind of answer', function (ctx) {
      ctx.env({ RESPONSE_TYPE: 'code id_token' })
      const query = ctx.request()
      expect(query.get('response_type')).to.equal('code id_token')
      expect(query.get('scope')).to.equal('openid profile email')
      expect(query.get('nonce')).to.have.length.above(15)
    })

    it('leaves out the account chooser when nobody clicked', function (ctx) {
      ctx.env({ PROMPT: 'select_account', HOSTED_DOMAIN: '*' })
      expect(ctx.request({ quick: true }).has('prompt')).to.equal(false)
      expect(ctx.request({ quick: true }).get('hd')).to.equal('*')
      expect(ctx.request({ quick: false }).get('prompt')).to.equal(
        'select_account'
      )
    })

    it('has a nonce and a state that the session keeps', function (ctx) {
      const query = ctx.request()
      const { state } = Object.values(ctx.session)[0]
      expect(query.get('nonce')).to.have.length.above(15)
      expect(state.nonce).to.equal(query.get('nonce'))
      expect(state.handle).to.equal(query.get('state'))
    })

    it('asks for the address and names, and answers to this site', function (ctx) {
      const query = ctx.request()
      expect(query.get('scope')).to.equal('openid profile email')
      expect(query.get('response_type')).to.equal('code')
      expect(query.get('client_id')).to.equal('client-1')
      expect(query.get('redirect_uri')).to.equal(
        'https://latex.example.com/oidc/login/callback'
      )
      expect(query.toString()).not.to.contain('client-secret-value')
    })
  })

  it('passes a configuration error to the callback', function (ctx) {
    ctx.env({ ISSUER: undefined })
    expect(ctx.setup()).to.equal(undefined)
    expect(ctx.done.firstCall.args[0]).to.be.instanceOf(TypeError)
  })

  describe('a provider that does not answer', function () {
    beforeEach(async function (ctx) {
      ctx.timeout = AbortSignal.timeout
      sinon.stub(AbortSignal, 'timeout').callsFake(() => ctx.timeout(100))
      ctx.server = http.createServer((req, res) => ctx.answer(req, res))
      ctx.server.listen(0, '127.0.0.1')
      await once(ctx.server, 'listening')
      ctx.url = `http://127.0.0.1:${ctx.server.address().port}`
      ctx.env({ TOKEN_URL: `${ctx.url}/token` })
      ctx.getToken = () =>
        new Promise(resolve => {
          ctx
            .setup()
            ._oauth2.getOAuthAccessToken('code-1', {}, (error, token) =>
              resolve({ error, token })
            )
        })
    })

    afterEach(function (ctx) {
      ctx.server.closeAllConnections()
      ctx.server.close()
    })

    it('is given up after ten seconds', async function (ctx) {
      ctx.answer = () => {}
      const { error } = await ctx.getToken()
      expect(error.name).to.equal('AbortError')
      sinon.assert.calledOnceWithExactly(AbortSignal.timeout, 10000)
    })

    it('is given up when it stops in the middle of its answer', async function (ctx) {
      ctx.answer = (req, res) => {
        res.writeHead(200, { 'Content-Length': 100 })
        res.write('{"access_token":')
      }
      const { error } = await ctx.getToken()
      expect(error).to.be.instanceOf(Error)
    })

    it('gets a new time limit for each request, and an answer in time is used', async function (ctx) {
      ctx.answer = (req, res) => res.end('{"access_token":"token-1"}')
      expect(await ctx.getToken()).to.deep.equal({
        error: null,
        token: 'token-1',
      })
      await new Promise(resolve => {
        ctx.setup()._oauth2.get(`${ctx.url}/userinfo`, 'token-1', resolve)
      })
      sinon.assert.calledTwice(AbortSignal.timeout)
    })
  })
})
