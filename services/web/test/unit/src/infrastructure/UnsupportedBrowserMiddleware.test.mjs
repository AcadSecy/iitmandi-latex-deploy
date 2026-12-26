import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'
import {
  InvalidRequestError,
  setReqValidationModeForTests,
} from '@overleaf/validation-tools'
import MockRequest from '../helpers/MockRequest.mjs'
import MockResponse from '../helpers/MockResponse.mjs'

const MODULE_PATH =
  '../../../../app/src/infrastructure/UnsupportedBrowserMiddleware.mjs'

describe('UnsupportedBrowserMiddleware', function () {
  beforeEach(async function (ctx) {
    vi.doMock('@overleaf/settings', () => ({
      default: (ctx.settings = {
        unsupportedBrowsers: { chrome: '<50' },
        siteUrl: 'https://www.overleaf.com',
      }),
    }))

    ctx.UnsupportedBrowserMiddleware = (await import(MODULE_PATH)).default
    ctx.req = new MockRequest(vi)
    ctx.req.path = '/project'
    ctx.res = new MockResponse(vi)
    ctx.next = sinon.stub()
  })

  afterEach(function () {
    setReqValidationModeForTests(null)
  })

  describe('unsupportedBrowserMiddleware', function () {
    describe('request validation', function () {
      beforeEach(function (ctx) {
        setReqValidationModeForTests('enforce')
        ctx.req.headers = { 'user-agent': ['a', 'b'] }
      })

      it('rejects a non-string user-agent header', function (ctx) {
        let error
        try {
          ctx.UnsupportedBrowserMiddleware.unsupportedBrowserMiddleware(
            ctx.req,
            ctx.res,
            ctx.next
          )
        } catch (err) {
          error = err
        }
        expect(error).to.be.instanceOf(InvalidRequestError)
        sinon.assert.notCalled(ctx.next)
      })
    })
  })

  describe('renderUnsupportedBrowserPage', function () {
    it('strips query strings, omits token paths and avoids double slashes', function (ctx) {
      ctx.settings.siteUrl = 'https://www.overleaf.com/'

      ctx.req.query = { fromURL: '/project/60867f47174dfd13f1e00000' }
      ctx.UnsupportedBrowserMiddleware.renderUnsupportedBrowserPage(
        ctx.req,
        ctx.res
      )
      expect(ctx.res.renderedVariables.fromURL).to.equal(
        'https://www.overleaf.com/project/60867f47174dfd13f1e00000'
      )

      ctx.req.query = { fromURL: '/user/password/set?token=secret#frag' }
      ctx.UnsupportedBrowserMiddleware.renderUnsupportedBrowserPage(
        ctx.req,
        ctx.res
      )
      expect(ctx.res.renderedVariables.fromURL).to.equal(
        'https://www.overleaf.com/user/password/set'
      )

      for (const secretPath of [
        '/read/abcdefghijkl',
        '/123456abcdef',
        '/project/60867f47174dfd13f1e00000/invite/token/secretvalue',
        '/subscription/invites/secretteamtoken',
        '/foo/../read/abcdefghijkl',
      ]) {
        ctx.req.query = { fromURL: secretPath }
        ctx.UnsupportedBrowserMiddleware.renderUnsupportedBrowserPage(
          ctx.req,
          ctx.res
        )
        expect(ctx.res.renderedVariables.fromURL, secretPath).to.equal(
          undefined
        )
      }
    })
  })

  describe('redirect fromURL redaction', function () {
    it('strips query strings and token paths before redirecting', function (ctx) {
      ctx.req.headers = {
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/40.0.0.0 Safari/537.36',
      }
      ctx.req.originalUrl = '/user/password/set?token=secret'
      ctx.UnsupportedBrowserMiddleware.unsupportedBrowserMiddleware(
        ctx.req,
        ctx.res,
        ctx.next
      )
      expect(ctx.res.redirectedTo).to.equal(
        '/unsupported-browser?fromURL=%2Fuser%2Fpassword%2Fset'
      )

      ctx.req.originalUrl = '/read/abcdefghijkl'
      ctx.UnsupportedBrowserMiddleware.unsupportedBrowserMiddleware(
        ctx.req,
        ctx.res,
        ctx.next
      )
      expect(ctx.res.redirectedTo).to.equal('/unsupported-browser')
    })
  })
})
