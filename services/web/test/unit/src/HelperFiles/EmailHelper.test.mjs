import { describe, expect, it } from 'vitest'
import EmailHelper from '../../../../app/src/Features/Helpers/EmailHelper.mjs'

describe('EmailHelper', function () {
  it('should parse a single email', function () {
    const address = 'test@example.com'
    const expected = 'test@example.com'
    expect(EmailHelper.parseEmail(address)).to.equal(expected)
    expect(EmailHelper.parseEmail(address, true)).to.equal(expected)
  })

  it('should parse a valid email address', function () {
    const address = '"Test Person" <test@example.com>'
    const expected = 'test@example.com'
    expect(EmailHelper.parseEmail(address)).to.equal(null)
    expect(EmailHelper.parseEmail(address, true)).to.equal(expected)
  })

  it('should return null for garbage input', function () {
    const cases = [
      undefined,
      null,
      '',
      42,
      ['test@example.com'],
      {},
      { length: 42 },
      { trim: true, match: true },
      { toString: true },
    ]
    for (const input of cases) {
      expect(EmailHelper.parseEmail(input)).to.equal(null, input)
      expect(EmailHelper.parseEmail(input, true)).to.equal(null, input)
    }
  })

  it('should return null for an invalid single email', function () {
    const address = 'testexample.com'
    expect(EmailHelper.parseEmail(address)).to.equal(null)
    expect(EmailHelper.parseEmail(address, true)).to.equal(null)
  })

  it('should return null for an invalid email address', function () {
    const address = '"Test Person" test@example.com>'
    expect(EmailHelper.parseEmail(address)).to.equal(null)
    expect(EmailHelper.parseEmail(address, true)).to.equal(null)
  })

  it('should return null for a group of addresses', function () {
    const address = 'Group name:test1@example.com,test2@example.com;'
    expect(EmailHelper.parseEmail(address)).to.equal(null)
    expect(EmailHelper.parseEmail(address, true)).to.equal(null)
  })

  describe('canSendMail', function () {
    it('returns false when email settings or transport parameters are missing or incomplete', function () {
      const cases = [
        undefined,
        null,
        {},
        { parameters: null },
        { parameters: {} },
        { parameters: { host: '   ' } },
        { parameters: { url: 'smtp://smtp.example.com' } },
        { parameters: { service: 'gmail' } },
        { parameters: { sendmail: true } },
        {
          parameters: {
            AWSAccessKeyID: 'key-only',
            host: 'smtp.example.com',
          },
        },
        {
          parameters: {
            AWSAccessKeyID: '   ',
            host: 'smtp.example.com',
          },
        },
        {
          driver: 'ses',
          parameters: { host: 'smtp.example.com' },
        },
        {
          driver: 'ses',
          parameters: { AWSAccessKeyID: '   ', AWSSecretKey: 'secret' },
        },
      ]
      for (const settings of cases) {
        expect(EmailHelper.canSendMail(settings)).to.equal(false)
      }
    })

    it('returns true for SMTP with a host and SES with both keys', function () {
      expect(
        EmailHelper.canSendMail({ parameters: { host: 'smtp.example.com' } })
      ).to.equal(true)
      expect(
        EmailHelper.canSendMail({
          driver: 'ses',
          parameters: { AWSAccessKeyID: 'key', AWSSecretKey: 'secret' },
        })
      ).to.equal(true)
      expect(
        EmailHelper.canSendMail({
          parameters: { AWSAccessKeyID: 'key', AWSSecretKey: 'secret' },
        })
      ).to.equal(true)
    })
  })
})
