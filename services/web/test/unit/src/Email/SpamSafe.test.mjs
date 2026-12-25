import SpamSafe from '../../../../app/src/Features/Email/SpamSafe.mjs'
import { describe, expect, it } from 'vitest'

describe('SpamSafe', function () {
  it('should reject spammy names', function () {
    expect(SpamSafe.isSafeUserName('Charline Wałęsa')).to.equal(true)
    expect(
      SpamSafe.isSafeUserName(
        "hey come buy this product im selling it's really good for you and it'll make your latex 10x guaranteed"
      )
    ).to.equal(false)
    expect(SpamSafe.isSafeUserName('隆太郎 宮本')).to.equal(true)
    expect(SpamSafe.isSafeUserName('Visit haxx0red.com')).to.equal(false)
    expect(
      SpamSafe.isSafeUserName(
        '加美汝VX：hihi661，金沙2001005com the first deposit will be _100%_'
      )
    ).to.equal(false)
    expect(
      SpamSafe.isSafeProjectName(
        'Neural Networks: good for your health and will solve all your problems'
      )
    ).to.equal(true)
    expect(
      SpamSafe.isSafeProjectName(
        'An analysis of the questions of the universe!'
      )
    ).to.equal(true)
    expect(SpamSafe.isSafeProjectName("A'p'o's't'r'o'p'h'e gallore")).to.equal(
      true
    )
    expect(
      SpamSafe.isSafeProjectName(
        'come buy this => http://www.dopeproduct.com/search/?q=user123'
      )
    ).to.equal(false)
    expect(
      SpamSafe.isSafeEmail('realistic-email+1@domain.sub-hyphen.com')
    ).to.equal(true)
    expect(SpamSafe.isSafeEmail('jnd-9807408-1oos68@@example.com')).to.equal(
      false
    )
    expect(SpamSafe.isSafeEmail('123456789@example.com')).to.equal(true)
    expect(SpamSafe.isSafeEmail('abcdefghi@example.com')).to.equal(true)
    expect(SpamSafe.isSafeEmail('notquiteRight@evil$.com')).to.equal(false)

    expect(SpamSafe.safeUserName('Tammy Weinstįen', 'A User')).to.equal(
      'Tammy Weinstįen'
    )
    expect(SpamSafe.safeUserName('haxx0red.com', 'A User')).to.equal('A User')
    expect(SpamSafe.safeUserName('What$ Upp', 'A User')).to.equal('A User')
    expect(SpamSafe.safeProjectName('Math-ematics!', 'A Project')).to.equal(
      'Math-ematics!'
    )
    expect(
      SpamSafe.safeProjectName(
        `A Very long title for a very long book that will never be read${'a'.repeat(
          250
        )}`,
        'A Project'
      )
    ).to.equal('A Project')
    expect(SpamSafe.safeProjectName(`JND-123456-100s68`, 'A Project')).to.equal(
      'A Project'
    )
    expect(
      SpamSafe.safeProjectName(`JiAqun123456s100sf68`, 'A Project')
    ).to.equal('A Project')
    expect(
      SpamSafe.safeEmail('safe-ëmail@domain.com', 'A collaborator')
    ).to.equal('safe-ëmail@domain.com')
    expect(
      SpamSafe.safeEmail('Բարեւ@another.domain', 'A collaborator')
    ).to.equal('Բարեւ@another.domain')
    expect(
      SpamSafe.safeEmail(`me+${'a'.repeat(40)}@googoole.con`, 'A collaborator')
    ).to.equal('A collaborator')
    expect(
      SpamSafe.safeEmail('sendME$$$@iAmAprince.com', 'A collaborator')
    ).to.equal('A collaborator')
  })

  it('accepts names in Indian scripts', function () {
    for (const name of [
      'थीसिस अध्याय एक',
      'தமிழ் ஆய்வு',
      'ગુજરાતી લેખ',
      'বাংলা প্রবন্ধ',
      'क्\u200dषेत्र रिपोर्ट',
    ]) {
      expect(SpamSafe.isSafeProjectName(name), name).to.equal(true)
      expect(SpamSafe.isSafeUserName(name), name).to.equal(true)
    }
  })

  it('accepts names with initials and long names of people', function () {
    expect(SpamSafe.isSafeUserName('Dr. A. Kumar')).to.equal(true)
    expect(
      SpamSafe.isSafeUserName('Venkata Satyanarayana Ramachandran Iyer')
    ).to.equal(true)
    expect(SpamSafe.isSafeUserName('Visit haxx0red.co. in')).to.equal(false)
  })

  it('accepts course numbers and years, but no long numbers', function () {
    expect(SpamSafe.isSafeProjectName('CS301 Assignment 2 (2026)')).to.equal(
      true
    )
    expect(SpamSafe.isSafeProjectName('call 98765 43210')).to.equal(false)
    expect(SpamSafe.isSafeProjectName('group 12-34-56')).to.equal(false)
  })

  it('accepts the signs that are common in names of projects', function () {
    for (const name of [
      'Lab 3: Optics',
      'Report, final',
      'Thesis v2.1',
      'Assignment #4',
      'C++ notes',
      'प्रयोग ३: प्रकाश',
      'Quiz (set A); answers',
      'Notes of 24.12.',
    ]) {
      expect(SpamSafe.isSafeProjectName(name), name).to.equal(true)
    }
  })

  it('refuses names that a mail program would turn into a link', function () {
    for (const name of [
      'visit evil.example now',
      'evil.example.',
      'http://evil',
      'mailto:someone',
      'evil,example',
      '..',
      'call 98765.43210',
      'call 98765:43210',
      'a@evil.example',
    ]) {
      expect(SpamSafe.isSafeProjectName(name), name).to.equal(false)
    }
  })

  it('refuses a new line in a name', function () {
    expect(SpamSafe.isSafeProjectName('a\r\nb')).to.equal(false)
  })

  it('accepts a long address of an institute', function () {
    expect(
      SpamSafe.isSafeEmail('firstname_lastname@students.example.ac.in')
    ).to.equal(true)
  })

  it('rejects missing or non-string user names instead of throwing', function () {
    expect(SpamSafe.isSafeUserName(null)).to.equal(false)
    expect(SpamSafe.isSafeUserName(undefined)).to.equal(false)
    expect(SpamSafe.safeUserName(undefined, 'A User')).to.equal('A User')
  })

  it('rejects missing or non-string project names instead of throwing', function () {
    expect(SpamSafe.isSafeProjectName(null)).to.equal(false)
    expect(SpamSafe.isSafeProjectName(undefined)).to.equal(false)
    expect(SpamSafe.isSafeProjectName(123)).to.equal(false)
    expect(SpamSafe.safeProjectName(undefined, 'A Project')).to.equal(
      'A Project'
    )
  })

  it('rejects whitespace-only user and project names', function () {
    for (const blank of [
      '',
      ' ',
      '   ',
      '\u00a0',
      '\u200c',
      '\u200d',
      '\u093e\u093f\u0947',
      '---',
      '.',
    ]) {
      expect(SpamSafe.isSafeUserName(blank), JSON.stringify(blank)).to.equal(
        false
      )
      expect(SpamSafe.isSafeProjectName(blank), JSON.stringify(blank)).to.equal(
        false
      )
    }
  })

  it('enforces length limits for Hindi names and keeps combining marks and initials', function () {
    const hindi60 = 'अ'.repeat(60)
    const hindi61 = 'अ'.repeat(61)
    expect(SpamSafe.isSafeUserName(hindi60)).to.equal(true)
    expect(SpamSafe.isSafeUserName(hindi61)).to.equal(false)
    expect(SpamSafe.isSafeUserName('डॉ. अ. ख.')).to.equal(true)
    expect(SpamSafe.isSafeProjectName('प्रयोग ३: प्रकाश (2026)')).to.equal(true)
  })
})
