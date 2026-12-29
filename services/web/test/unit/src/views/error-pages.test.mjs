import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pug from 'pug'
import { describe, expect, it } from 'vitest'

const viewsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../app/views'
)
const repoRoot = path.resolve(viewsDir, '../../../..')
const reportProblemView = path.resolve(
  viewsDir,
  '../../modules/support/app/views/report-problem.pug'
)

function baseLocals(settings) {
  return {
    basedir: viewsDir,
    settings: {
      appName: 'IIT Mandi LaTeX',
      adminEmail: 'help@example.edu',
      i18n: { subdomainLang: {} },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
      devToolbar: { enabled: false },
      ...settings,
    },
    nav: { left_footer: [], right_footer: [], header_extras: [] },
    suppressNavbar: true,
    suppressFooter: true,
    suppressPugCookieBanner: true,
    suppressAnalytics: true,
    csrfToken: 'csrf',
    scriptNonce: 'nonce',
    currentLngCode: 'en',
    currentUrl: '/',
    entrypointStyles: () => [],
    entrypointScripts: () => [],
    buildCssPath: () => '/main.css',
    buildJsPath: () => '/main.js',
    buildImgPath: p => `/img/${p}`,
    buildBaseAssetPath: () => '/',
    translate: key => key,
    hasFeature: () => false,
    hasAdminAccess: () => false,
    getUserEmail: () => '',
    getLoggedInUserId: () => undefined,
    getSessionUser: () => undefined,
    moduleIncludes: () => '',
    ExposedSettings: {},
  }
}

describe('error and report-problem views', () => {
  for (const page of ['general/400.pug', 'general/500.pug']) {
    it(`${page} gates /report-problem and hides placeholder adminEmail`, () => {
      const noSupport = pug.renderFile(
        path.join(viewsDir, page),
        baseLocals({
          adminEmail: 'placeholder@example.com',
          nav: { left_footer: [], right_footer: [], header_extras: [] },
        })
      )
      expect(noSupport).not.toContain('href="/report-problem"')
      expect(noSupport).not.toContain('placeholder@example.com')

      const routeWithoutEmail = pug.renderFile(
        path.join(viewsDir, page),
        baseLocals({
          adminEmail: 'placeholder@example.com',
          nav: {
            left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
            right_footer: [],
            header_extras: [],
          },
        })
      )
      expect(routeWithoutEmail).not.toContain('href="/report-problem"')
      expect(routeWithoutEmail).not.toContain('placeholder@example.com')
      expect(routeWithoutEmail).toContain("Institute's IT support team")

      for (const badEmail of [
        'a@b.c',
        'a@b.123',
        'a@b..com',
        'a<x>@example.com',
        'a@example.com?bcc=b@example.com',
        'a@example.com&bcc=b@example.com',
        'a@example.com#frag',
      ]) {
        const badHtml = pug.renderFile(
          path.join(viewsDir, page),
          baseLocals({
            adminEmail: badEmail,
            nav: {
              left_footer: [
                { text: 'report_a_problem', url: '/report-problem' },
              ],
              right_footer: [],
              header_extras: [],
            },
          })
        )
        expect(badHtml).not.toContain('href="mailto:')
        expect(badHtml).not.toContain('href="/report-problem"')
      }

      const withSupport = pug.renderFile(
        path.join(viewsDir, page),
        baseLocals({
          adminEmail: 'help+latex@example.edu',
          nav: {
            left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
            right_footer: [],
            header_extras: [],
          },
        })
      )
      expect(withSupport).toContain('href="/report-problem"')
      expect(withSupport).toContain('href="mailto:help%2Blatex@example.edu"')

      const withQueryLocal = pug.renderFile(
        path.join(viewsDir, page),
        baseLocals({
          adminEmail: 'help?desk+latex@example.com',
          nav: { left_footer: [], right_footer: [], header_extras: [] },
        })
      )
      expect(withQueryLocal).toContain(
        'href="mailto:help%3Fdesk%2Blatex@example.com"'
      )
    })
  }

  it('500.pug hides placeholder adminEmail when statusPageUrl is set', () => {
    const html = pug.renderFile(
      path.join(viewsDir, 'general/500.pug'),
      baseLocals({
        adminEmail: 'placeholder@example.com',
        statusPageUrl: 'https://status.example.edu/',
      })
    )
    expect(html).toContain('status.example.edu')
    expect(html).not.toContain('placeholder@example.com')
  })

  it('500.pug does not crash on a malformed or non-http statusPageUrl', () => {
    for (const statusPageUrl of ['not-a-url', 'javascript:alert(1)']) {
      const html = pug.renderFile(
        path.join(viewsDir, 'general/500.pug'),
        baseLocals({
          adminEmail: 'help@example.edu',
          statusPageUrl,
          nav: {
            left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
            right_footer: [],
            header_extras: [],
          },
        })
      )
      expect(html).toContain('href="/report-problem"')
      expect(html).not.toContain('javascript:')
    }
  })

  it('no-JS error pages include a phone viewport meta tag and wrap long messages', () => {
    for (const page of [
      'general/400.pug',
      'general/500.pug',
      'general/unsupported-browser.pug',
    ]) {
      const html = pug.renderFile(path.join(viewsDir, page), {
        ...baseLocals({}),
        message: 'x'.repeat(120),
      })
      expect(html, page).toContain('name="viewport"')
    }
    const html400 = pug.renderFile(path.join(viewsDir, 'general/400.pug'), {
      ...baseLocals({}),
      message: 'x'.repeat(120),
    })
    expect(html400).toMatch(/error-box[^"]*text-break/)
  })

  it('404.pug gates /report-problem on a valid adminEmail and shows it when signed out', () => {
    const route = {
      left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
      right_footer: [],
      header_extras: [],
    }
    const placeholderSignedIn = pug.renderFile(
      path.join(viewsDir, 'general/404.pug'),
      {
        ...baseLocals({ adminEmail: 'placeholder@example.com', nav: route }),
        getSessionUser: () => ({ _id: 'u1', email: 'a@example.edu' }),
      }
    )
    expect(placeholderSignedIn).not.toContain('href="/report-problem"')

    const signedOutValid = pug.renderFile(
      path.join(viewsDir, 'general/404.pug'),
      baseLocals({ adminEmail: 'help@example.edu', nav: route })
    )
    expect(signedOutValid).toContain('href="/report-problem"')
  })

  it('closed.pug hides placeholder or invalid adminEmail and encodes valid mailto', () => {
    for (const adminEmail of [
      'placeholder@example.com',
      'not-an-email',
      'a@example.com?bcc=b@example.com',
    ]) {
      const html = pug.renderFile(
        path.join(viewsDir, 'general/closed.pug'),
        baseLocals({ adminEmail })
      )
      expect(html).not.toContain(adminEmail)
      expect(html).not.toContain('mailto:')
      expect(html).toContain("Institute's IT support team")
    }
    const valid = pug.renderFile(
      path.join(viewsDir, 'general/closed.pug'),
      baseLocals({ adminEmail: 'help+ops@example.edu' })
    )
    expect(valid).toContain('href="mailto:help%2Bops@example.edu"')
  })

  it('closed.pug ignores a malformed or non-http statusPageUrl', () => {
    for (const statusPageUrl of ['not-a-url', 'javascript:alert(1)']) {
      const html = pug.renderFile(
        path.join(viewsDir, 'general/closed.pug'),
        baseLocals({ adminEmail: 'help@example.edu', statusPageUrl })
      )
      expect(html).not.toContain('javascript:')
      expect(html).toContain('href="mailto:help@example.edu"')
    }
  })

  it('closed.pug reloads itself on GET/HEAD and skips auto-refresh when autoRefresh is false', () => {
    const defaultHtml = pug.renderFile(
      path.join(viewsDir, 'general/closed.pug'),
      baseLocals({})
    )
    expect(defaultHtml).toContain('http-equiv="refresh"')
    expect(defaultHtml).toContain('content="60"')

    const postHtml = pug.renderFile(path.join(viewsDir, 'general/closed.pug'), {
      ...baseLocals({}),
      autoRefresh: false,
    })
    expect(postHtml).not.toContain('http-equiv="refresh"')
  })

  // What nginx answers with it is checked in server-ce/nginx/check-updating.sh
  it('updating.html reloads itself and needs nothing else', () => {
    const html = fs.readFileSync(
      path.join(repoRoot, 'services/web/public/updating.html'),
      'utf8'
    )
    expect(html).toContain('http-equiv="refresh"')
    expect(html).toContain('being updated')
    expect(html).not.toMatch(/<(script|link|img)\b/i)
    expect(html).not.toMatch(/https?:\/\//i)
  })

  it('unsupported-browser.pug hides placeholder or invalid adminEmail and encodes valid mailto', () => {
    for (const adminEmail of [
      'placeholder@example.com',
      'not-an-email',
      'a@example.com?bcc=b@example.com',
    ]) {
      const html = pug.renderFile(
        path.join(viewsDir, 'general/unsupported-browser.pug'),
        baseLocals({ adminEmail })
      )
      expect(html).not.toContain(adminEmail)
      expect(html).not.toContain('mailto:')
      expect(html).toContain("Institute's IT support team")
    }
    const valid = pug.renderFile(
      path.join(viewsDir, 'general/unsupported-browser.pug'),
      baseLocals({ adminEmail: 'help+browser@example.edu' })
    )
    expect(
      valid.match(/href="mailto:help%2Bbrowser@example\.edu"/g)
    ).toHaveLength(3)
  })

  it('report-problem.pug only links to #storage when storageQuota is enabled', () => {
    const locals = settings => ({
      ...baseLocals(settings),
      getSessionUser: () => ({ _id: 'u1', email: 'a@example.edu' }),
      page: '',
      email: 'help@example.edu',
      sendsMail: false,
      maxMessageLength: 1000,
      details: { page: '', version: 'abc123def456', browser: 'Test' },
    })
    const offHtml = pug.renderFile(
      reportProblemView,
      locals({ storageQuota: { defaultMB: 0, maxMB: 0 } })
    )
    expect(offHtml).not.toContain('/learn#storage')

    const onHtml = pug.renderFile(
      reportProblemView,
      locals({ storageQuota: { defaultMB: 500, maxMB: 500 } })
    )
    expect(onHtml).toContain('/learn#storage')
  })
})
