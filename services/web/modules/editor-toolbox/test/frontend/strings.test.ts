import { expect } from 'chai'
import strings from '../../../../locales/en.json'

describe('strings of the tools', function () {
  it('have their values between underscores, or the braces would show', function () {
    const wrong = Object.entries(strings as Record<string, string>).filter(
      ([, text]) => /\{\{\s*\w+\s*\}\}/.test(text)
    )
    expect(wrong).to.deep.equal([])
  })
})
