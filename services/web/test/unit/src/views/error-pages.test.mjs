import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pug from 'pug'
import { describe, expect, it } from 'vitest'

const viewsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../app/views'
)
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
