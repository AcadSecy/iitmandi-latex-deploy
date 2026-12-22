import { describe, expect, it } from 'vitest'
import {
  isAllowedDomain,
  verifiedEmail,
} from '../../../app/src/OIDCIdentity.mjs'

function profile(email, verified = true) {
  return { id: 'sub-1', _json: { email, email_verified: verified } }
}

describe('OIDCIdentity', function () {
  describe('verifiedEmail', function () {
    it('returns a verified address', function () {
      expect(verifiedEmail(profile('a@iitmandi.ac.in'), null)).to.equal(
        'a@iitmandi.ac.in'
      )
    })

    it("accepts the claim as the string 'true'", function () {
      expect(verifiedEmail(profile('a@iitmandi.ac.in', 'true'), null)).to.equal(
        'a@iitmandi.ac.in'
      )
    })

    for (const claim of [false, 'false', null, 1, 'TRUE', 'yes', {}, [true]]) {
      it(`refuses the verified claim ${JSON.stringify(claim)}`, function () {
        expect(
          verifiedEmail(profile('a@iitmandi.ac.in', claim), null)
        ).to.equal(null)
      })
    }

    it('refuses an answer without the verified claim', function () {
      const answer = { _json: { email: 'a@iitmandi.ac.in' } }
      expect(verifiedEmail(answer, null)).to.equal(null)
    })

    for (const email of [undefined, null, '', 7, ['a@iitmandi.ac.in']]) {
      it(`refuses the address ${JSON.stringify(email)}`, function () {
        expect(verifiedEmail(profile(email), null)).to.equal(null)
      })
    }

    it('refuses an answer without claims', function () {
      expect(verifiedEmail(undefined, null)).to.equal(null)
      expect(verifiedEmail({}, null)).to.equal(null)
    })

    it('does not trust the parsed address, which has no verified claim', function () {
      const answer = { emails: [{ value: 'a@iitmandi.ac.in' }], _json: {} }
      expect(verifiedEmail(answer, null)).to.equal(null)
    })

    it('puts the address in lower case before it checks the domain', function () {
      expect(
        verifiedEmail(profile(' B21001@IITMandi.AC.IN '), ['iitmandi.ac.in'])
      ).to.equal('b21001@iitmandi.ac.in')
    })

    for (const email of [
      'a@evil.com@iitmandi.ac.in',
      'a@iitmandi.ac.in@evil.com',
      'a@@iitmandi.ac.in',
      '@iitmandi.ac.in',
      'a@',
      'a b@iitmandi.ac.in',
      'a@evil.com\n@iitmandi.ac.in',
      'iitmandi.ac.in',
    ]) {
      it(`refuses the malformed address ${JSON.stringify(email)}`, function () {
        expect(verifiedEmail(profile(email), null)).to.equal(null)
        expect(verifiedEmail(profile(email), ['iitmandi.ac.in'])).to.equal(null)
      })
    }
  })

  describe('verifiedEmail with a required hosted domain', function () {
    const domains = ['iitmandi.ac.in', '*.iitmandi.ac.in']

    function signIn(hd, email = 'a@iitmandi.ac.in', allowed = domains) {
      const answer = profile(email)
      answer._json.hd = hd
      return verifiedEmail(answer, allowed, true)
    }

    for (const hd of [
      'iitmandi.ac.in',
      'IITMandi.ac.in',
      'students.iitmandi.ac.in',
    ]) {
      it(`accepts the organisation ${hd}`, function () {
        expect(signIn(hd)).to.equal('a@iitmandi.ac.in')
      })
    }

    for (const hd of [
      undefined,
      null,
      '',
      true,
      ['iitmandi.ac.in'],
      'example.com',
      'evil-iitmandi.ac.in',
      'iitmandi.ac.in.evil.com',
    ]) {
      it(`refuses the organisation ${JSON.stringify(hd)}`, function () {
        expect(signIn(hd)).to.equal(null)
      })
    }

    it('still checks the address', function () {
      expect(signIn('iitmandi.ac.in', 'a@gmail.com')).to.equal(null)
    })

    it('needs some organisation when every domain is allowed', function () {
      expect(signIn('example.com', 'a@example.com', null)).to.equal(
        'a@example.com'
      )
      expect(signIn(undefined, 'a@example.com', null)).to.equal(null)
    })

    it('ignores the organisation when none is required', function () {
      expect(
        verifiedEmail(profile('a@iitmandi.ac.in'), domains, false)
      ).to.equal('a@iitmandi.ac.in')
    })
  })

  describe('isAllowedDomain', function () {
    const exact = ['iitmandi.ac.in']
    const wildcard = ['*.iitmandi.ac.in']

    it('allows every domain without a list', function () {
      expect(isAllowedDomain('a@example.com', null)).to.equal(true)
    })

    it('allows no domain with an empty list', function () {
      expect(isAllowedDomain('a@iitmandi.ac.in', [])).to.equal(false)
    })

    it('matches an exact domain without its subdomains', function () {
      expect(isAllowedDomain('a@iitmandi.ac.in', exact)).to.equal(true)
      expect(isAllowedDomain('a@students.iitmandi.ac.in', exact)).to.equal(
        false
      )
    })

    it('matches a wildcard against subdomains at any depth only', function () {
      expect(isAllowedDomain('a@students.iitmandi.ac.in', wildcard)).to.equal(
        true
      )
      expect(isAllowedDomain('a@x.y.iitmandi.ac.in', wildcard)).to.equal(true)
      expect(isAllowedDomain('a@iitmandi.ac.in', wildcard)).to.equal(false)
    })

    it('accepts any domain of a longer list', function () {
      const both = [...exact, ...wildcard]
      expect(isAllowedDomain('a@iitmandi.ac.in', both)).to.equal(true)
      expect(isAllowedDomain('a@students.iitmandi.ac.in', both)).to.equal(true)
    })

    for (const domain of [
      'evil-iitmandi.ac.in',
      'eviliitmandi.ac.in',
      'iitmandi.ac.in.evil.com',
      'iitmandi.ac.in.',
      'iitmandiXac.in',
      'ac.in',
    ]) {
      it(`refuses the lookalike ${domain}`, function () {
        expect(
          isAllowedDomain(`a@${domain}`, [...exact, ...wildcard])
        ).to.equal(false)
      })
    }
  })
})
