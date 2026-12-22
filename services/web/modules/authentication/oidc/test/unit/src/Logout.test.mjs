import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'

const modulePath = path.join(import.meta.dirname, '../../../../logout.mjs')

describe('logout of the external sign-in methods', function () {
  beforeEach(function (ctx) {
    ctx.oidc = { passportLogout: sinon.stub().resolves() }
    ctx.saml = { passportLogout: sinon.stub().resolves() }
    vi.doMock('../../../app/src/OIDCAuthenticationController.mjs', () => ({
      default: ctx.oidc,
    }))
    vi.doMock(
      '../../../../saml/app/src/SAMLAuthenticationController.mjs',
      () => ({ default: ctx.saml })
    )
    ctx.res = {}
    ctx.next = sinon.stub()
    ctx.logout = async (methods, user) => {
      vi.stubEnv('EXTERNAL_AUTH', methods)
      const { default: logout } = await import(modulePath)
      await logout({ user }, ctx.res, ctx.next)
    }
  })

  afterEach(function () {
    vi.unstubAllEnvs()
  })

  it('leaves an OIDC session to its controller', async function (ctx) {
    await ctx.logout('oidc', { externalAuth: 'oidc' })
    sinon.assert.calledOnce(ctx.oidc.passportLogout)
    expect(ctx.oidc.passportLogout.firstCall.args[2]).to.equal(ctx.next)
    sinon.assert.notCalled(ctx.next)
  })

  it('leaves a SAML session to its controller', async function (ctx) {
    await ctx.logout('saml oidc', { externalAuth: 'saml' })
    sinon.assert.calledOnce(ctx.saml.passportLogout)
    sinon.assert.notCalled(ctx.oidc.passportLogout)
  })

  for (const [name, methods, user] of [
    ['a local session', 'oidc', { externalAuth: false }],
    ['a session of the removed LDAP method', 'oidc', { externalAuth: 'ldap' }],
    ['a session of a SAML method now off', 'oidc', { externalAuth: 'saml' }],
    ['a session of an OIDC method now off', 'ldap', { externalAuth: 'oidc' }],
    ['a session that has already ended', 'oidc', undefined],
    ['no external method at all', undefined, { externalAuth: 'oidc' }],
  ]) {
    it(`goes on to the usual log out for ${name}`, async function (ctx) {
      await ctx.logout(methods, user)
      sinon.assert.calledOnceWithExactly(ctx.next)
      sinon.assert.notCalled(ctx.oidc.passportLogout)
      sinon.assert.notCalled(ctx.saml.passportLogout)
    })
  }
})
