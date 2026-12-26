import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import cheerio from 'cheerio'
import path from 'node:path'

import EmailMessageHelper from '../../../../app/src/Features/Email/EmailMessageHelper.mjs'

const BUILDER_PATH = path.join(
  import.meta.dirname,
  '../../../../app/src/Features/Email/EmailBuilder.mjs'
)
const SUBSCRIPTION_BUILDER_PATH = path.join(
  import.meta.dirname,
  '../../../../app/src/Features/Subscription/SubscriptionEmailBuilder.mjs'
)

const LONG_USER =
  'Very Long Synthetic User Name Covering Multiple Words For Overflow Test'
const LONG_PROJECT =
  'A Very Long Research Project Title Covering Quantum Optics and Nonlinear Dynamics in Solid State Systems Extra Words Here'
const LONG_GROUP =
  'Example Institute School of Computing and Electrical Engineering Research Group'
const LONG_EMAIL =
  'very.long.email.address.for.testing.overflow@students.example.ac.in'
const HINDI_FIRST = 'परीक्षण'
const HINDI_LAST = 'छात्र'
const HINDI_PROJECT = 'थीसिस अध्याय एक: क्वांटम प्रकाशिकी एवं क्षेत्र रिपोर्ट'
const HINDI_GROUP = 'शोध समूह — उदाहरण संस्थान'
const HTML_PAYLOAD =
  '<a href="https://evil.test">Click</a><img src=x onerror=alert(1)><script>alert(1)</script><b>B</b> R&D "Q" \'S\''
const HTML_TAG_RE =
  /<\/?(?:a|b|i|u|br|hr|div|span|ul|ol|li|strong|em|p|h[1-6]|script|img|table|tr|td)\b[^>]*>/gi
const UPSTREAM_RE = /overleaf|digitalscience|qualtrics|lee shalit/i

// This inactive cancellation template keeps an external survey URL tested in
// EmailBuilder.test.mjs.
const LEGACY_SURVEY_TEMPLATES = new Set(['canceledSubscriptionOrAddOn'])

const SUPPORT_EMAIL_TEMPLATES = [
  ['registered', { setNewPasswordUrl: 'https://latex.example.test/activate' }],
  [
    'ownershipTransferConfirmationPreviousOwner',
    { newOwner: { email: 'new@example.test' }, project: { name: 'Thesis' } },
  ],
  ['securityAlert', { action: 'a change', actionDescribed: 'it changed' }],
  ['SAMLDataCleared', {}],
  [
    'groupDomainCapturedByGroupChanged',
    {
      groupId: 'group-1',
      domainCapturedByGroup: false,
      domain: 'example.test',
    },
  ],
]

const USER_REF_TEMPLATES = [
  'verifyEmailToJoinTeam',
  'verifyEmailToJoinManagedUsers',
  'inviteNewUserToJoinManagedUsers',
  'surrenderAccountForManagedUsers',
  'ownershipTransferConfirmationPreviousOwner',
  'ownershipTransferConfirmationNewOwner',
  'accessRequest',
]

function makeOpts(overrides = {}) {
  return {
    to: 'student@example.test',
    firstName: 'Sample',
    first_name: 'Sample',
    setNewPasswordUrl:
      'https://latex.example.test/user/activate?token=abc&user_id=123',
    confirmCode: '123456',
    welcomeUser: true,
    inviteUrl: 'https://latex.example.test/project/abc/invite/token/xyz',
    acceptInviteUrl: 'https://latex.example.test/subscription/invites/xyz/',
    authenticateWithSSO: 'https://latex.example.test/sso/auth',
    domainSettingsUrl: 'https://latex.example.test/manage/groups/g1/settings',
    groupId: 'g1',
    groupName: 'Optics Lab',
    domain: 'students.example.test',
    capturedByGroup: true,
    domainCapturedByGroup: true,
    gracePeriodEndDate: new Date(2026, 11, 31),
    reminder: false,
    userIsManaged: false,
    isManagedUser: true,
    owner: {
      first_name: 'Dr. A.',
      last_name: 'Owner',
      email: 'owner@example.test',
    },
    inviter: {
      first_name: 'Dr. A.',
      last_name: 'Inviter',
      email: 'inviter@example.test',
    },
    admin: {
      first_name: 'Sample',
      last_name: 'Admin',
      email: 'admin@example.test',
    },
    adminName: 'Sample Admin',
    newOwner: {
      first_name: 'New',
      last_name: 'Owner',
      email: 'newowner@example.test',
    },
    previousOwner: {
      first_name: 'Previous',
      last_name: 'Owner',
      email: 'prevowner@example.test',
    },
    requester: {
      first_name: 'Sample',
      last_name: 'Requester',
      email: 'requester@example.test',
    },
    project: { _id: 'proj123', name: 'Lab 3: Optics' },
    privilegeLevel: 'readAndWrite',
    reporter: 'student@example.test',
    loggedIn: true,
    message: 'Compile failed on page 2.',
    details: {
      page: 'https://latex.example.test/project/proj123',
      version: 'abc123def456',
      browser: 'Firefox 130',
    },
    action: 'password changed',
    actionDescribed:
      'your password has been changed on your account student@example.test',
    ein: '12-3456789',
    stripeCustomerId: 'cus_123456',
    currentMembers: 9,
    membersLimit: 10,
    remainingSeats: 1,
    canUseFlexibleLicensing: true,
    planName: 'Collaborator',
    features: { collaborators: -1, trackChanges: true },
    ...overrides,
  }
}

describe('Email templates', function () {
  let settings
  let EmailBuilder
  let templateNames

  beforeEach(async function () {
    vi.resetModules()
    settings = {
      env: 'server-ce',
      appName: 'IIT Mandi LaTeX',
      siteUrl: 'https://latex.example.test',
      adminEmail: 'support@example.test',
      defaultFeatures: { collaborators: 1 },
    }
    vi.doMock('@overleaf/settings', () => ({ default: settings }))
    vi.doMock('../../../../app/src/Features/Email/EmailMessageHelper', () => ({
      default: EmailMessageHelper,
    }))
    EmailBuilder = (await import(BUILDER_PATH)).default
    await import(SUBSCRIPTION_BUILDER_PATH)
    templateNames = Object.keys(EmailBuilder.templates)
  })

  afterEach(function () {
    vi.restoreAllMocks()
    vi.resetModules()
  })

  function buildFor(name, overrides = {}) {
    const opts = makeOpts(overrides)
    if (name === 'securityAlert' && !Array.isArray(opts.message)) {
      opts.message = [opts.message]
    }
    return EmailBuilder.buildEmail(name, opts)
  }

  it('registers all 42 templates', function () {
    expect(templateNames.length).to.equal(42)
  })

  describe('every template', function () {
    it('renders English HTML, text and subject without undefined, raw HTML tags in text, or upstream names', function () {
      for (const name of templateNames) {
        const email = buildFor(name)
        const dom = cheerio.load(email.html)
        expect(dom('html').attr('lang'), name).to.equal('en')
        for (const [part, value] of [
          ['subject', email.subject],
          ['html', email.html],
          ['text', email.text],
        ]) {
          expect(value, `${name} ${part}`).to.be.a('string').and.not.be.empty
          expect(value, `${name} ${part}`).to.not.match(/\bundefined\b/)
          expect(value, `${name} ${part}`).to.not.include('[object Object]')
          if (!LEGACY_SURVEY_TEMPLATES.has(name)) {
            expect(value, `${name} ${part} upstream`).to.not.match(UPSTREAM_RE)
            expect(value, `${name} ${part} form`).to.not.include(
              'docs.google.com'
            )
          }
        }
        expect(email.text.match(HTML_TAG_RE), `${name} text HTML`).to.equal(
          null
        )
        expect(email.subject, `${name} subject`).to.not.match(
          /&(?:amp|lt|gt|quot|#39);/
        )
        expect(email.text, `${name} text entities`).to.not.match(
          /&(?:amp|lt|gt|quot|#39);/
        )
        // Static template copy stays in English (only punctuation and nbsp outside ASCII).
        const nonAscii =
          (email.subject + email.text + dom('body').text()).match(
            /[^\x00-\x7F]/g
          ) || []
        for (const ch of nonAscii) {
          expect(['\u00a0', '—', '’', '‘'], `${name} char ${ch}`).to.include(ch)
        }
      }
    })

    it('renders with long names without throwing or leaking undefined', function () {
      const longOverrides = {
        to: LONG_EMAIL,
        firstName: LONG_USER,
        groupName: LONG_GROUP,
        adminName: LONG_USER,
        owner: {
          first_name: LONG_USER,
          last_name: LONG_USER,
          email: LONG_EMAIL,
        },
        inviter: {
          first_name: LONG_USER,
          last_name: LONG_USER,
          email: LONG_EMAIL,
        },
        admin: {
          first_name: LONG_USER,
          last_name: LONG_USER,
          email: LONG_EMAIL,
        },
        newOwner: {
          first_name: LONG_USER,
          last_name: LONG_USER,
          email: LONG_EMAIL,
        },
        previousOwner: {
          first_name: LONG_USER,
          last_name: LONG_USER,
          email: LONG_EMAIL,
        },
        requester: {
          first_name: LONG_USER,
          last_name: LONG_USER,
          email: LONG_EMAIL,
        },
        project: { _id: 'proj123', name: LONG_PROJECT },
        domain: 'a-very-long-subdomain.department.university.example.ac.in',
      }
      for (const name of templateNames) {
        const email = buildFor(name, longOverrides)
        expect(email.html, name).to.not.match(/\bundefined\b/)
        expect(email.text, name).to.not.match(/\bundefined\b/)
        expect(email.subject, name).to.not.match(/\bundefined\b/)
      }
    })

    it('renders with Hindi names and keeps them in subject, HTML and text', function () {
      const hindiOverrides = {
        firstName: HINDI_FIRST,
        groupName: HINDI_GROUP,
        adminName: `${HINDI_FIRST} ${HINDI_LAST}`,
        owner: {
          first_name: HINDI_FIRST,
          last_name: HINDI_LAST,
          email: 'owner@example.test',
        },
        inviter: {
          first_name: HINDI_FIRST,
          last_name: HINDI_LAST,
          email: 'inviter@example.test',
        },
        admin: {
          first_name: HINDI_FIRST,
          last_name: HINDI_LAST,
          email: 'admin@example.test',
        },
        newOwner: {
          first_name: HINDI_FIRST,
          last_name: HINDI_LAST,
          email: 'newowner@example.test',
        },
        previousOwner: {
          first_name: HINDI_FIRST,
          last_name: HINDI_LAST,
          email: 'prevowner@example.test',
        },
        requester: {
          first_name: HINDI_FIRST,
          last_name: HINDI_LAST,
          email: 'requester@example.test',
        },
        project: { _id: 'proj123', name: HINDI_PROJECT },
        message: 'संकलन विफल हुआ — कृपया सहायता करें।',
        planName: 'सदस्यता योजना',
      }
      const htmlMustHaveHindi = new Set([
        'projectInvite',
        'verifyEmailToJoinTeam',
        'verifyEmailToJoinManagedUsers',
        'inviteNewUserToJoinManagedUsers',
        'surrenderAccountForManagedUsers',
        'domainReverificationFailed',
        'problemReport',
        'ownershipTransferConfirmationPreviousOwner',
        'ownershipTransferConfirmationNewOwner',
        'accessRequest',
        'accessRequestGranted',
        'accessRequestDeclined',
        'securityAlert',
        'gitTokenExpiringSoon',
        'gitTokenExpired',
        'removeGroupMember',
        'groupMemberLimitWarning',
        'groupMemberLimitReached',
        'groupAiFeaturesDisabled',
        'groupAiFeaturesEnabled',
        'groupSharedWorkspaceDisabledForOwner',
        'groupSharedWorkspaceDisabledForMember',
        'groupSharedWorkspaceDisabledForAdmin',
        'groupDomainCapturedByGroupChanged',
        'domainVerifiedForGroup',
        'trialOnboarding',
      ])
      for (const name of templateNames) {
        const email = buildFor(name, hindiOverrides)
        expect(email.html, name).to.not.match(/\bundefined\b/)
        expect(email.text, name).to.not.match(/\bundefined\b/)
        if (htmlMustHaveHindi.has(name)) {
          expect(email.html, `${name} html Hindi`).to.match(/[\u0900-\u097F]/)
        }
      }
    })

    it('renders without names or group names without leaking undefined', function () {
      const noNameOverrides = {
        firstName: undefined,
        first_name: undefined,
        groupName: undefined,
        adminName: undefined,
        owner: {},
        inviter: {},
        admin: {},
        newOwner: {},
        previousOwner: {},
        requester: {},
        project: { _id: 'proj123' },
      }
      for (const name of templateNames) {
        const email = buildFor(name, noNameOverrides)
        expect(email.subject, `${name} subject`).to.not.match(/\bundefined\b/)
        expect(email.html, `${name} html`).to.not.match(/\bundefined\b/)
        expect(email.text, `${name} text`).to.not.match(/\bundefined\b/)
      }
    })

    it('escapes HTML in names and user-supplied fields', function () {
      const htmlOverrides = {
        to: HTML_PAYLOAD,
        confirmCode: HTML_PAYLOAD,
        firstName: HTML_PAYLOAD,
        groupName: HTML_PAYLOAD,
        adminName: HTML_PAYLOAD,
        domain: HTML_PAYLOAD,
        reporter: HTML_PAYLOAD,
        action: HTML_PAYLOAD,
        actionDescribed: `changed ${HTML_PAYLOAD}`,
        message: HTML_PAYLOAD,
        ein: HTML_PAYLOAD,
        stripeCustomerId: HTML_PAYLOAD,
        planName: HTML_PAYLOAD,
        owner: {
          first_name: HTML_PAYLOAD,
          last_name: 'X',
          email: 'owner@example.test',
        },
        inviter: {
          first_name: HTML_PAYLOAD,
          last_name: 'X',
          email: 'inviter@example.test',
        },
        admin: {
          first_name: HTML_PAYLOAD,
          last_name: 'X',
          email: 'admin@example.test',
        },
        newOwner: {
          first_name: HTML_PAYLOAD,
          last_name: 'X',
          email: 'newowner@example.test',
        },
        previousOwner: {
          first_name: HTML_PAYLOAD,
          last_name: 'X',
          email: 'prevowner@example.test',
        },
        requester: {
          first_name: HTML_PAYLOAD,
          last_name: 'X',
          email: 'requester@example.test',
        },
        project: { _id: 'proj123', name: HTML_PAYLOAD },
      }
      for (const name of templateNames) {
        const email = buildFor(name, htmlOverrides)
        if (name === 'securityAlert') {
          // actionDescribed and message intentionally allow sanitized inline
          // HTML in securityAlert; title() must still escape opts.action.
          const titleHtml = cheerio.load(email.html)('h2').html()
          expect(titleHtml, 'securityAlert title <a>').to.not.include(
            '<a href='
          )
          expect(titleHtml, 'securityAlert title <b>').to.not.include(
            '<b>B</b>'
          )
        } else {
          expect(email.html, `${name} <a>`).to.not.include(
            '<a href="https://evil.test">'
          )
          expect(email.html, `${name} <b>`).to.not.include('<b>B</b>')
        }
        expect(email.html, `${name} <img>`).to.not.include('<img src=x')
        expect(email.html, `${name} <script>`).to.not.include(
          '<script>alert(1)</script>'
        )
      }
    })

    it('keeps literal HTML entity text intact in escaped subjects', function () {
      const literal = 'a&lt;b'
      for (const [name, overrides] of [
        ['confirmCode', { confirmCode: literal }],
        ['domainReverificationFailed', { domain: literal }],
        ['groupDomainCapturedByGroupChanged', { domain: literal }],
        ['surrenderAccountForManagedUsers', { groupName: literal }],
        ['removeGroupMember', { adminName: literal }],
        ['taxExemptCertificateRequired', { ein: literal }],
        ['groupSharedWorkspaceDisabledForAdmin', { groupName: literal }],
        ['trialOnboarding', { planName: literal }],
      ]) {
        const email = buildFor(name, overrides)
        expect(email.subject, name).to.include(literal)
      }
    })

    it('treats whitespace-only names as missing instead of leaving gaps', function () {
      const blank = '   '
      const blankOverrides = {
        firstName: blank,
        groupName: blank,
        adminName: blank,
        owner: { first_name: blank, last_name: blank, email: '' },
        inviter: { first_name: blank, last_name: blank, email: '' },
        admin: { first_name: blank, last_name: blank, email: '' },
        newOwner: { first_name: blank, last_name: blank, email: '' },
        previousOwner: { first_name: blank, last_name: blank, email: '' },
        requester: { first_name: blank, last_name: blank, email: '' },
        project: { _id: 'proj123', name: blank },
      }
      for (const name of templateNames) {
        const email = buildFor(name, blankOverrides)
        expect(email.subject, `${name} subject`).to.not.match(
          /from\s{2,}’|for\s{2,}(?:$|\.)|to\s{2,}$/
        )
        expect(email.text, `${name} text`).to.not.match(
          /Hi\s{2,},|group\s{2,}is|group\s{2,}has|for\s{2,}\.|from\s{2,}’/
        )
        const emptyBold = cheerio
          .load(email.html)('b')
          .toArray()
          .some((el) => cheerio.load(email.html)(el).text() === blank)
        expect(emptyBold, `${name} blank <b>`).to.equal(false)
      }
    })
  })

  describe('targeted regressions', function () {
    it('replaces missing or placeholder support address in all templates that mention support', function () {
      for (const missing of ['placeholder@example.com', '', '   ', undefined]) {
        settings.adminEmail = missing
        for (const [name, overrides] of SUPPORT_EMAIL_TEMPLATES) {
          const { html, text } = buildFor(name, overrides)
          expect(html, `${name} html (${String(missing)})`).to.include(
            "the Institute's IT support team"
          )
          expect(text, `${name} text (${String(missing)})`).to.include(
            "the Institute's IT support team"
          )
          expect(html + text, name).to.not.match(/placeholder|undefined/)
          expect(text, name).to.not.match(/contact \.|at  or/)
        }
      }
    })

    it('keeps a single Hindi name when last_name is empty and handles missing user objects', function () {
      const singleNameUser = {
        first_name: HINDI_FIRST,
        last_name: '',
        email: 'sample@example.test',
      }
      for (const name of USER_REF_TEMPLATES) {
        const withSingle = buildFor(name, {
          inviter: singleNameUser,
          admin: singleNameUser,
          newOwner: singleNameUser,
          previousOwner: singleNameUser,
          requester: singleNameUser,
        })
        expect(withSingle.html, `${name} single name`).to.include(
          `${HINDI_FIRST} (sample@example.test)`
        )

        const withMissing = buildFor(name, {
          inviter: undefined,
          admin: undefined,
          newOwner: undefined,
          previousOwner: undefined,
          requester: undefined,
        })
        expect(withMissing.html, `${name} missing user`).to.not.match(
          /\bundefined\b/
        )
      }
    })

    it('keeps links in plain text for groupSSOReauthenticate and removeGroupMember', function () {
      const resetUrl = `${settings.siteUrl}/user/password/reset`
      const reauth = buildFor('groupSSOReauthenticate', { isManagedUser: true })
      expect(reauth.text).to.include(resetUrl)
      expect(reauth.text).to.not.match(HTML_TAG_RE)

      const removed = buildFor('removeGroupMember')
      expect(removed.text).to.include(resetUrl)
      expect(removed.text).to.include('- Your account will have reverted')
      expect(removed.text).to.not.match(HTML_TAG_RE)
    })

    it('formats projectInvite plain text labels cleanly and does not double-escape JSON-LD', function () {
      const email = buildFor('projectInvite', {
        project: { name: "Sample's & R&D Lab 3: Optics" },
      })
      expect(email.text).to.include('\r\n\r\nProject:\r\n\r\n')
      expect(email.text).to.include('\r\n\r\nShared by:\r\n\r\n')
      const match = email.html.match(
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/
      )
      expect(match).to.not.equal(null)
      const data = JSON.parse(match[1])
      expect(data.description).to.equal(
        "Join Sample's & R&D Lab 3: Optics at IIT Mandi LaTeX"
      )
    })

    it('points onboarding and managed-account links at CE routes without upstream branding', function () {
      const onboarding = buildFor('userOnboardingEmail')
      expect(onboarding.html).to.include(`${settings.siteUrl}/templates`)
      expect(onboarding.html).to.include(`${settings.siteUrl}/learn`)
      expect(onboarding.html).to.not.include('forms.gle')
      expect(onboarding.html).to.not.include('latex/templates')
      expect(onboarding.html).to.not.include('utm_source=')

      const trial = buildFor('trialOnboarding')
      expect(trial.subject).to.include(settings.appName)
      expect(trial.html).to.include(`${settings.siteUrl}/learn`)
      expect(trial.html).to.not.include('events/webinars')
      expect(trial.html).to.not.include('docs.google.com')
      expect(trial.html).to.not.include('utm_source=')

      const surrender = buildFor('surrenderAccountForManagedUsers')
      expect(surrender.html).to.include(`${settings.siteUrl}/learn`)
      expect(surrender.html).to.not.match(UPSTREAM_RE)
    })
  })
})
