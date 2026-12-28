import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/LandingPageRouter.mjs'
)

describe('LandingPageRouter', function () {
  beforeEach(async function (ctx) {
    ctx.AuthenticationController = { addEndpointToLoginWhitelist: sinon.stub() }
    ctx.LandingPageController = { landingPage: sinon.stub() }
    vi.doMock(
      '../../../../../app/src/Features/Authentication/AuthenticationController.mjs',
      () => ({ default: ctx.AuthenticationController })
    )
    vi.doMock('../../../app/src/LandingPageController.mjs', () => ({
      default: ctx.LandingPageController,
    }))
    ctx.webRouter = { get: sinon.stub() }
    ctx.Router = (await import(modulePath)).default
  })

  it('opens only "/" without a login, once', function (ctx) {
    ctx.Router.apply(ctx.webRouter)
    ctx.Router.apply(ctx.webRouter)

    expect(
      ctx.AuthenticationController.addEndpointToLoginWhitelist.args
    ).to.deep.equal([['/']])
    expect(ctx.webRouter.get.args).to.deep.equal([
      ['/', ctx.LandingPageController.landingPage],
    ])
  })
})
