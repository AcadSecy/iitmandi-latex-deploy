import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/OIDCAuthenticationManager.mjs'
)

function profile(claims = {}) {
  const json = {
    sub: 'sub-1',
    email: 'asha@iitmandi.ac.in',
    email_verified: true,
    given_name: 'Asha',
    family_name: 'Rao',
    ...claims,
  }
  return {
    id: json.sub,
    name: { givenName: json.given_name, familyName: json.family_name },
    emails: [{ value: json.email }],
    _json: json,
  }
}

async function failure(promise) {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a rejection')
}

describe('OIDCAuthenticationManager', function () {
  beforeEach(async function (ctx) {
    ctx.settings = {
      oidc: {
        providerId: 'google',
        attUserId: 'id',
        updateUserDetailsOnLogin: false,
        allowedOIDCEmailDomains: ['iitmandi.ac.in', '*.iitmandi.ac.in'],
      },
    }
    ctx.auditLog = { ipAddress: '10.0.0.1', info: { method: 'OIDC login' } }
    ctx.linkedUser = {
      _id: 'user-1',
      email: 'asha@iitmandi.ac.in',
      loginEpoch: 4,
      thirdPartyIdentifiers: [
        { providerId: 'google', externalUserId: 'sub-1' },
      ],
    }
    ctx.localUser = {
      _id: 'user-2',
      email: 'asha@iitmandi.ac.in',
      loginEpoch: 2,
      isAdmin: true,
      thirdPartyIdentifiers: [],
    }
    ctx.newUser = {
      _id: 'user-3',
      email: 'asha@iitmandi.ac.in',
      thirdPartyIdentifiers: [],
    }

    ctx.findOneExec = sinon.stub().resolves(null)
    ctx.updateExec = sinon.stub().resolves({ modifiedCount: 1 })
    ctx.User = {
      findOne: sinon.stub().returns({ exec: ctx.findOneExec }),
      exists: sinon.stub().resolves(null),
      updateOne: sinon.stub().returns({ exec: ctx.updateExec }),
    }
    ctx.UserCreator = {
      promises: { createNewUser: sinon.stub().resolves(ctx.newUser) },
    }
    ctx.Identities = {
      promises: { login: sinon.stub(), link: sinon.stub().resolves({}) },
    }

    ctx.Sessions = {
      promises: { removeSessionsFromRedis: sinon.stub().resolves(1) },
    }

    vi.doMock('@overleaf/settings', () => ({ default: ctx.settings }))
    vi.doMock(
      '../../../../../../app/src/Features/User/UserSessionsManager.mjs',
      () => ({ default: ctx.Sessions })
    )
    vi.doMock('../../../../../../app/src/models/User.mjs', () => ({
      User: ctx.User,
    }))
    vi.doMock(
      '../../../../../../app/src/Features/User/UserCreator.mjs',
      () => ({ default: ctx.UserCreator })
    )
    vi.doMock(
      '../../../../../../app/src/Features/User/ThirdPartyIdentityManager.mjs',
      () => ({ default: ctx.Identities })
    )

    ctx.Errors = (
      await import('../../../../../../app/src/Features/Errors/Errors.js')
    ).default
    ;({ ParallelLoginError: ctx.ParallelLoginError } =
      await import('../../../../../../app/src/Features/Authentication/AuthenticationErrors.mjs'))
    ctx.Identities.promises.login.rejects(
      new ctx.Errors.ThirdPartyUserNotFoundError()
    )
    ctx.Manager = (await import(modulePath)).default.promises
    ctx.signIn = claims =>
      ctx.Manager.findOrCreateUser(profile(claims), ctx.auditLog)
    ctx.dropsPassword = sinon.match({ $unset: { hashedPassword: '' } })
    // The last update is the one that counts the login
    ctx.loginUpdate = () => ctx.User.updateOne.lastCall.args
    ctx.expectNothingWritten = () => {
      sinon.assert.notCalled(ctx.UserCreator.promises.createNewUser)
      sinon.assert.notCalled(ctx.Identities.promises.link)
      sinon.assert.notCalled(ctx.User.updateOne)
    }
  })

  describe('a new account', function () {
    it('is created, linked and confirmed', async function (ctx) {
      const user = await ctx.signIn({ email: 'Asha@IITMandi.ac.in' })
      expect(user).to.equal(ctx.newUser)
      sinon.assert.calledOnceWithExactly(
        ctx.UserCreator.promises.createNewUser,
        {
          email: 'asha@iitmandi.ac.in',
          first_name: 'Asha',
          last_name: 'Rao',
          isAdmin: false,
          holdingAccount: false,
          analyticsId: sinon.match.string,
        }
      )
      sinon.assert.calledOnceWithExactly(
        ctx.Identities.promises.link,
        'user-3',
        'google',
        'sub-1',
        null,
        {
          ipAddress: '10.0.0.1',
          info: { method: 'OIDC login' },
          initiatorId: 'user-3',
        }
      )
      sinon.assert.calledWith(
        ctx.User.updateOne,
        { _id: 'user-3', 'emails.email': 'asha@iitmandi.ac.in' },
        { $set: { 'emails.$.confirmedAt': sinon.match.date } }
      )
      expect(ctx.loginUpdate()[1].$inc).to.deep.equal({ loginEpoch: 1 })
      sinon.assert.neverCalledWith(
        ctx.User.updateOne,
        sinon.match.any,
        ctx.dropsPassword
      )
      sinon.assert.notCalled(ctx.Sessions.promises.removeSessionsFromRedis)
    })

    describe('when the database refuses a duplicate key', function () {
      beforeEach(function (ctx) {
        ctx.UserCreator.promises.createNewUser.rejects(
          Object.assign(new Error('E11000 duplicate key'), { code: 11000 })
        )
      })

      it('reports a parallel login if that made the account', async function (ctx) {
        ctx.User.exists
          .withArgs({ email: 'asha@iitmandi.ac.in' })
          .resolves({ _id: 'user-9' })
        const error = await failure(ctx.signIn())
        expect(error).to.be.instanceOf(ctx.ParallelLoginError)
        sinon.assert.notCalled(ctx.Identities.promises.link)
      })

      it('reports a conflict with an address in another letter case', async function (ctx) {
        const error = await failure(ctx.signIn())
        expect(error.reason).to.equal('account_conflict')
        sinon.assert.notCalled(ctx.Identities.promises.link)
      })
    })

    it('passes on any other error of the creation', async function (ctx) {
      const cause = new Error('database down')
      ctx.UserCreator.promises.createNewUser.rejects(cause)
      expect(await failure(ctx.signIn())).to.equal(cause)
    })

    it('is refused if the address is only a secondary one of an account', async function (ctx) {
      ctx.User.exists
        .withArgs({
          'emails.email': 'asha@iitmandi.ac.in',
          email: { $ne: 'asha@iitmandi.ac.in' },
        })
        .resolves({ _id: 'user-9' })
      const error = await failure(ctx.signIn())
      expect(error.reason).to.equal('account_conflict')
      ctx.expectNothingWritten()
    })
  })

  describe('refused addresses', function () {
    for (const [name, claims] of [
      ['not verified', { email_verified: false }],
      ['without the verified claim', { email_verified: undefined }],
      ['missing', { email: undefined }],
      ['outside the allowed domains', { email: 'asha@gmail.com' }],
      ['on a lookalike domain', { email: 'asha@evil-iitmandi.ac.in' }],
      ['without a provider id', { sub: undefined }],
    ]) {
      it(`refuses an address ${name} before it reads the database`, async function (ctx) {
        const error = await failure(ctx.signIn(claims))
        expect(error.reason).to.equal('account_not_allowed')
        sinon.assert.notCalled(ctx.Identities.promises.login)
        sinon.assert.notCalled(ctx.User.findOne)
        ctx.expectNothingWritten()
      })
    }

    it('refuses a personal account when an organisation is required', async function (ctx) {
      ctx.settings.oidc.requireHostedDomain = true
      ctx.Identities.promises.login.resolves(ctx.linkedUser)
      const error = await failure(ctx.signIn())
      expect(error.reason).to.equal('account_not_allowed')
      ctx.expectNothingWritten()
    })

    it('accepts an account of the required organisation', async function (ctx) {
      ctx.settings.oidc.requireHostedDomain = true
      expect(await ctx.signIn({ hd: 'iitmandi.ac.in' })).to.equal(ctx.newUser)
    })

    it('refuses a linked account whose domain is no longer allowed', async function (ctx) {
      ctx.Identities.promises.login.resolves(ctx.linkedUser)
      ctx.settings.oidc.allowedOIDCEmailDomains = ['students.iitmandi.ac.in']
      const error = await failure(ctx.signIn())
      expect(error.reason).to.equal('account_not_allowed')
      ctx.expectNothingWritten()
    })
  })

  describe('an existing local account', function () {
    beforeEach(function (ctx) {
      ctx.findOneExec.resolves(ctx.localUser)
    })

    it('is linked and stays an administrator', async function (ctx) {
      const user = await ctx.signIn()
      expect(user).to.equal(ctx.localUser)
      expect(user.isAdmin).to.equal(true)
      sinon.assert.calledWith(ctx.User.findOne, {
        email: 'asha@iitmandi.ac.in',
      })
      sinon.assert.calledOnce(ctx.Identities.promises.link)
      sinon.assert.calledWith(
        ctx.Identities.promises.link,
        'user-2',
        'google',
        'sub-1'
      )
      sinon.assert.notCalled(ctx.UserCreator.promises.createNewUser)
      expect(ctx.loginUpdate()).to.deep.equal([
        { _id: 'user-2', loginEpoch: 2 },
        { $inc: { loginEpoch: 1 }, $set: {} },
        {},
      ])
    })

    it('keeps the password and sessions of an administrator', async function (ctx) {
      await ctx.signIn()
      sinon.assert.neverCalledWith(
        ctx.User.updateOne,
        sinon.match.any,
        ctx.dropsPassword
      )
      sinon.assert.notCalled(ctx.Sessions.promises.removeSessionsFromRedis)
    })

    it('loses its old password and sessions at the first link', async function (ctx) {
      ctx.localUser.isAdmin = false
      await ctx.signIn()
      sinon.assert.calledWith(
        ctx.User.updateOne,
        { _id: 'user-2' },
        { $unset: { hashedPassword: '' } }
      )
      sinon.assert.calledOnceWithExactly(
        ctx.Sessions.promises.removeSessionsFromRedis,
        ctx.localUser
      )
    })

    // A linked account skips this step, so a link that stays after a failure
    // would leave the old holder's password or sessions for good
    for (const step of ['password', 'sessions']) {
      it(`is not left linked if its old ${step} cannot be removed`, async function (ctx) {
        ctx.localUser.isAdmin = false
        const cause = new Error('database down')
        if (step === 'password') {
          ctx.updateExec.onFirstCall().rejects(cause)
        } else {
          ctx.Sessions.promises.removeSessionsFromRedis.rejects(cause)
        }
        expect(await failure(ctx.signIn())).to.equal(cause)
        sinon.assert.notCalled(ctx.Identities.promises.link)
      })
    }

    it('keeps its links to other providers out of the decision', async function (ctx) {
      ctx.localUser.thirdPartyIdentifiers = [
        { providerId: 'orcid', externalUserId: 'other' },
      ]
      await ctx.signIn()
      sinon.assert.calledOnce(ctx.Identities.promises.link)
    })

    it('is refused if it is linked to another id of the provider', async function (ctx) {
      ctx.localUser.thirdPartyIdentifiers = [
        { providerId: 'google', externalUserId: 'sub-old' },
      ]
      const error = await failure(ctx.signIn())
      expect(error.reason).to.equal('account_conflict')
      ctx.expectNothingWritten()
    })

    it('does not count the login if the link fails', async function (ctx) {
      const cause = new Error('link failed')
      ctx.Identities.promises.link.rejects(cause)
      expect(await failure(ctx.signIn())).to.equal(cause)
      sinon.assert.notCalled(ctx.User.updateOne)
    })

    it('leaves a suspended local account untouched', async function (ctx) {
      ctx.localUser.isAdmin = false
      ctx.localUser.suspended = true
      ctx.settings.oidc.updateUserDetailsOnLogin = true
      ctx.settings.oidc.attAdmin = 'email'
      ctx.settings.oidc.valAdmin = 'asha@iitmandi.ac.in'
      const user = await ctx.signIn()
      expect(user).to.equal(ctx.localUser)
      expect(user.isAdmin).to.equal(false)
      sinon.assert.notCalled(ctx.Sessions.promises.removeSessionsFromRedis)
      ctx.expectNothingWritten()
    })
  })

  describe('a linked account', function () {
    beforeEach(function (ctx) {
      ctx.Identities.promises.login.resolves(ctx.linkedUser)
    })

    it('leaves a suspended linked account untouched', async function (ctx) {
      ctx.linkedUser.suspended = true
      ctx.settings.oidc.updateUserDetailsOnLogin = true
      ctx.settings.oidc.attAdmin = 'email'
      ctx.settings.oidc.valAdmin = 'asha@iitmandi.ac.in'
      const user = await ctx.signIn()
      expect(user).to.equal(ctx.linkedUser)
      expect(user.isAdmin).to.not.equal(true)
      ctx.expectNothingWritten()
    })

    it('is found by its id when the address has changed', async function (ctx) {
      const user = await ctx.signIn({ email: 'asha.rao@iitmandi.ac.in' })
      expect(user).to.equal(ctx.linkedUser)
      sinon.assert.calledWith(
        ctx.Identities.promises.login,
        'google',
        'sub-1',
        null
      )
      sinon.assert.notCalled(ctx.User.findOne)
      sinon.assert.notCalled(ctx.UserCreator.promises.createNewUser)
      sinon.assert.notCalled(ctx.Identities.promises.link)
      sinon.assert.calledOnce(ctx.User.updateOne)
      sinon.assert.notCalled(ctx.Sessions.promises.removeSessionsFromRedis)
    })

    it('reports a lost login race', async function (ctx) {
      ctx.updateExec.resolves({ modifiedCount: 0 })
      expect(await failure(ctx.signIn())).to.be.instanceOf(
        ctx.ParallelLoginError
      )
    })

    it('confirms the matching email if a previous sign-in linked the account without confirming it', async function (ctx) {
      ctx.linkedUser.emails = [{ email: 'asha@iitmandi.ac.in' }]
      await ctx.signIn()
      sinon.assert.calledWith(
        ctx.User.updateOne,
        {
          _id: 'user-1',
          emails: {
            $elemMatch: { email: 'asha@iitmandi.ac.in', confirmedAt: null },
          },
        },
        { $set: { 'emails.$.confirmedAt': sinon.match.date } }
      )
    })

    it('does not confirm an unconfirmed email on a suspended linked account', async function (ctx) {
      ctx.linkedUser.suspended = true
      ctx.linkedUser.emails = [{ email: 'asha@iitmandi.ac.in' }]
      await ctx.signIn()
      sinon.assert.notCalled(ctx.User.updateOne)
    })

    it('does not rewrite confirmedAt when the matching email is already confirmed', async function (ctx) {
      ctx.linkedUser.emails = [
        { email: 'asha@iitmandi.ac.in', confirmedAt: new Date() },
      ]
      await ctx.signIn()
      sinon.assert.calledOnce(ctx.User.updateOne)
      expect(ctx.loginUpdate()[1].$inc).to.deep.equal({ loginEpoch: 1 })
    })

    it('uses the lower-case address as the id if so configured', async function (ctx) {
      ctx.settings.oidc.attUserId = 'email'
      await ctx.signIn({ email: 'Asha@IITMandi.ac.in' })
      sinon.assert.calledWith(
        ctx.Identities.promises.login,
        'google',
        'asha@iitmandi.ac.in'
      )
    })
  })

  describe('names', function () {
    beforeEach(function (ctx) {
      ctx.Identities.promises.login.resolves(ctx.linkedUser)
      ctx.settings.oidc.updateUserDetailsOnLogin = true
    })

    it('are updated if so configured', async function (ctx) {
      const user = await ctx.signIn()
      expect(ctx.loginUpdate()[1].$set).to.deep.equal({
        first_name: 'Asha',
        last_name: 'Rao',
      })
      expect(user.first_name).to.equal('Asha')
      expect(user.last_name).to.equal('Rao')
    })

    for (const [claims, expected] of [
      [{ family_name: undefined }, { first_name: 'Asha' }],
      [{ given_name: undefined }, { last_name: 'Rao' }],
    ]) {
      it(`only change to ${JSON.stringify(expected)} if that is all there is`, async function (ctx) {
        await ctx.signIn(claims)
        expect(ctx.loginUpdate()[1].$set).to.deep.equal(expected)
      })
    }

    it('are left alone if the setting is off', async function (ctx) {
      ctx.settings.oidc.updateUserDetailsOnLogin = false
      await ctx.signIn()
      expect(ctx.loginUpdate()[1].$set).to.deep.equal({})
    })

    it('are not blanked by an answer without names', async function (ctx) {
      await ctx.signIn({ given_name: undefined, family_name: undefined })
      expect(ctx.loginUpdate()[1].$set).to.deep.equal({})
    })

    it('are not blanked by an answer without a name object', async function (ctx) {
      const answer = profile()
      delete answer.name
      await ctx.Manager.findOrCreateUser(answer, ctx.auditLog)
      expect(ctx.loginUpdate()[1].$set).to.deep.equal({})
    })
  })

  describe('the administrator claim', function () {
    beforeEach(function (ctx) {
      ctx.Identities.promises.login.resolves(ctx.linkedUser)
      ctx.settings.oidc.attAdmin = 'email'
    })

    it('makes the named address an administrator', async function (ctx) {
      ctx.settings.oidc.valAdmin = 'asha@iitmandi.ac.in'
      const user = await ctx.signIn()
      expect(user.isAdmin).to.equal(true)
      expect(ctx.loginUpdate()[1].$set).to.deep.equal({ isAdmin: true })
    })

    it('ignores the case of the configured address', async function (ctx) {
      ctx.settings.oidc.valAdmin = 'Asha@IITMandi.ac.in'
      const user = await ctx.signIn({ email: 'Asha@IITMandi.ac.in' })
      expect(user.isAdmin).to.equal(true)
    })

    it('takes the role from anyone else', async function (ctx) {
      ctx.settings.oidc.valAdmin = 'dean@iitmandi.ac.in'
      ctx.linkedUser.isAdmin = true
      expect((await ctx.signIn()).isAdmin).to.equal(false)
    })

    it('reads another claim of the answer', async function (ctx) {
      ctx.settings.oidc.attAdmin = 'role'
      ctx.settings.oidc.valAdmin = 'staff'
      expect((await ctx.signIn({ role: 'staff' })).isAdmin).to.equal(true)
    })
  })

  describe('a database error', function () {
    it('in the search by id is not taken for a new user', async function (ctx) {
      const cause = new Error('database down')
      ctx.Identities.promises.login.rejects(cause)
      expect(await failure(ctx.signIn())).to.equal(cause)
      sinon.assert.notCalled(ctx.User.findOne)
      ctx.expectNothingWritten()
    })

    it('in the search by address is passed on', async function (ctx) {
      const cause = new Error('database down')
      ctx.findOneExec.rejects(cause)
      expect(await failure(ctx.signIn())).to.equal(cause)
      ctx.expectNothingWritten()
    })

    it('in the search by secondary address is passed on', async function (ctx) {
      const cause = new Error('database down')
      ctx.User.exists.rejects(cause)
      expect(await failure(ctx.signIn())).to.equal(cause)
      ctx.expectNothingWritten()
    })
  })

  describe('linkAccount', function () {
    beforeEach(function (ctx) {
      ctx.audit = { ipAddress: '10.0.0.1', initiatorId: 'user-1' }
      ctx.link = (userId, claims) =>
        ctx.Manager.linkAccount(userId, profile(claims), ctx.audit)
    })

    it('links a free identity', async function (ctx) {
      await ctx.link('user-1')
      sinon.assert.calledOnceWithExactly(
        ctx.Identities.promises.link,
        'user-1',
        'google',
        'sub-1',
        null,
        ctx.audit
      )
    })

    it('does nothing if the account already has the identity', async function (ctx) {
      ctx.Identities.promises.login.resolves(ctx.linkedUser)
      await ctx.link({ toString: () => 'user-1' })
      sinon.assert.notCalled(ctx.Identities.promises.link)
    })

    it('refuses an identity of another account', async function (ctx) {
      ctx.Identities.promises.login.resolves(ctx.linkedUser)
      const error = await failure(ctx.link('user-2'))
      expect(error.reason).to.equal('account_conflict')
      sinon.assert.notCalled(ctx.Identities.promises.link)
    })

    it('refuses an address that may not sign in', async function (ctx) {
      const error = await failure(
        ctx.link('user-1', { email: 'asha@gmail.com' })
      )
      expect(error.reason).to.equal('account_not_allowed')
      sinon.assert.notCalled(ctx.Identities.promises.link)
    })

    it('passes on a database error', async function (ctx) {
      const cause = new Error('database down')
      ctx.Identities.promises.login.rejects(cause)
      expect(await failure(ctx.link('user-1'))).to.equal(cause)
      sinon.assert.notCalled(ctx.Identities.promises.link)
    })
  })
})
