import { beforeEach, describe, expect, it, vi } from 'vitest'
import MockRequest from '../helpers/MockRequest.mjs'
import MockResponse from '../helpers/MockResponse.mjs'

const FEATURES = '../../../../app/src/Features'

describe('ErrorController', function () {
  describe('a form sent from a page that is out of date', function () {
    beforeEach(async function (ctx) {
      vi.doMock(`${FEATURES}/Authentication/SessionManager.mjs`, () => ({
        default: { getSessionUser: () => undefined },
      }))
      vi.doMock(`${FEATURES}/SamlLog/SamlLogHandler.mjs`, () => ({
        default: {},
      }))
      ctx.ErrorController = (
        await import(`${FEATURES}/Errors/ErrorController.mjs`)
      ).default
      ctx.res = new MockResponse(vi)
      ctx.send = async accepted => {
        const req = new MockRequest(vi)
        req.logger = { addFields: vi.fn(), setLevel: vi.fn() }
        req.accepts = types => types.find(type => accepted.includes(type))
        const error = Object.assign(new Error('invalid csrf token'), {
          code: 'EBADCSRFTOKEN',
        })
        await ctx.ErrorController.handleError(error, req, ctx.res, vi.fn())
      }
    })

    it('shows a person a page that says so', async function (ctx) {
      await ctx.send(['html'])
      expect(ctx.res.statusCode).to.equal(403)
      expect(ctx.res.renderedTemplate).to.equal('general/400')
      expect(ctx.res.renderedVariables.message).to.match(/out of date/)
    })

    it('answers a script with the status alone', async function (ctx) {
      await ctx.send(['json', 'html'])
      expect(ctx.res.statusCode).to.equal(403)
      expect(ctx.res.renderedTemplate).to.equal(undefined)
    })
  })

  describe('a malformed URL parameter', function () {
    beforeEach(async function (ctx) {
      vi.doMock(`${FEATURES}/Authentication/SessionManager.mjs`, () => ({
        default: { getSessionUser: () => undefined },
      }))
      vi.doMock(`${FEATURES}/SamlLog/SamlLogHandler.mjs`, () => ({
        default: {},
      }))
      ctx.ErrorController = (
        await import(`${FEATURES}/Errors/ErrorController.mjs`)
      ).default
      ctx.res = new MockResponse(vi)
    })

    it('renders the 400 error page with a plain message', async function (ctx) {
      const req = new MockRequest(vi)
      req.logger = { addFields: vi.fn(), setLevel: vi.fn() }
      const error = new URIError('Failed to decode param \'%E0%A4\'')
      await ctx.ErrorController.handleError(error, req, ctx.res, vi.fn())
      expect(ctx.res.statusCode).to.equal(400)
      expect(ctx.res.renderedTemplate).to.equal('general/400')
      expect(ctx.res.renderedVariables.message).to.match(/not valid/i)
    })
  })
})
