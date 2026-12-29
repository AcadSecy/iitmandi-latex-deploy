import { beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'

const modulePath = '../../../app/src/UserRegistrationHandler.mjs'

describe('registration-page UserRegistrationHandler', function () {
  beforeEach(async function (ctx) {
    ctx.user = { _id: 'user-1', email: 'student@example.com' }
    ctx.UserRegistrationHandler = {
      promises: {
        registerNewUser: sinon.stub().resolves(ctx.user),
      },
    }
    ctx.UserDeleter = {
      promises: {
        deleteUser: sinon.stub().resolves(),
        expireDeletedUser: sinon.stub().resolves(),
      },
    }
    ctx.EmailHandler = {
      promises: {
        sendEmail: sinon.stub().resolves(),
      },
    }
    ctx.OneTimeTokenHandler = {
      promises: {
        getNewToken: sinon.stub().resolves('tok-1'),
      },
    }

    vi.doMock('@overleaf/settings', () => ({
      default: { siteUrl: 'https://latex.example.com' },
    }))
    vi.doMock(
      '../../../../../app/src/Features/User/UserRegistrationHandler.mjs',
      () => ({ default: ctx.UserRegistrationHandler })
    )
    vi.doMock('../../../../../app/src/Features/User/UserDeleter.mjs', () => ({
      default: ctx.UserDeleter,
    }))
    vi.doMock('../../../../../app/src/Features/Email/EmailHandler.mjs', () => ({
      default: ctx.EmailHandler,
    }))
    vi.doMock(
      '../../../../../app/src/Features/Security/OneTimeTokenHandler.mjs',
      () => ({ default: ctx.OneTimeTokenHandler })
    )

    ctx.registerNewUserAndSendActivationEmail = (
      await import(modulePath)
    ).default
  })

  it('passes an analyticsId when creating the user', async function (ctx) {
    const ok = await ctx.registerNewUserAndSendActivationEmail({
      email: 'student@example.com',
      first_name: 'Asha',
      last_name: 'Rao',
    })
    expect(ok).to.equal(true)
    const arg =
      ctx.UserRegistrationHandler.promises.registerNewUser.firstCall.args[0]
    expect(arg.analyticsId).to.be.a('string').and.not.equal('')
  })
})
