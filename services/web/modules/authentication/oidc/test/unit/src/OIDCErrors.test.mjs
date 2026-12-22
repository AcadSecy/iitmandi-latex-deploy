import { describe, expect, it } from 'vitest'
import { OIDCSignInRefusedError } from '../../../app/src/OIDCErrors.mjs'

describe('OIDCSignInRefusedError', function () {
  it('is an error that carries its reason', function () {
    const error = new OIDCSignInRefusedError('account_conflict')
    expect(error).to.be.instanceOf(Error)
    expect(error.name).to.equal('OIDCSignInRefusedError')
    expect(error.reason).to.equal('account_conflict')
  })
})
