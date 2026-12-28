import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/LandingPageController.mjs'
)

describe('LandingPageController', function () {
  beforeEach(async function (ctx) {
    ctx.SessionManager = { isUserLoggedIn: sinon.stub().returns(false) }
    vi.doMock(
      '../../../../../app/src/Features/Authentication/SessionManager.mjs',
      () => ({ default: ctx.SessionManager })
    )
    ctx.Controller = (await import(modulePath)).default
    ctx.req = new MockRequest(vi)
    ctx.res = new MockResponse(vi)
    ctx.next = sinon.stub()
  })

  it('shows the page to people who are not logged in', function (ctx) {
    ctx.Controller.landingPage(ctx.req, ctx.res, ctx.next)

    expect(ctx.next).not.to.have.been.called
    expect(ctx.res.renderedTemplate).to.match(/views\/landing-page$/)
    expect(ctx.res.renderedVariables.pictures).to.have.property('title-wide')
    expect(ctx.res.renderedVariables.sourceLines).not.to.be.empty
    expect(ctx.res.headers['Cache-Control']).to.equal('private, no-cache')
  })

  it('leaves people who are logged in to the platform’s own route', function (ctx) {
    ctx.SessionManager.isUserLoggedIn.returns(true)
    ctx.Controller.landingPage(ctx.req, ctx.res, ctx.next)

    expect(ctx.next).to.have.been.calledOnceWithExactly()
    expect(ctx.res.rendered).not.to.equal(true)
  })
})
