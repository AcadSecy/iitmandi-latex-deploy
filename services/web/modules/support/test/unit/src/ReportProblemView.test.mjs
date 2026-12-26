import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pug from 'pug'
import { describe, expect, it } from 'vitest'

const supportDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
)
const viewsDir = path.resolve(supportDir, '../../app/views')
const reportView = path.join(supportDir, 'app/views/report-problem.pug')

// Matches deploy/server/operations/smoke-check.py and live-deep-check-12dec.mjs
const VERSION_PATTERN = /<code>([0-9a-f]{7,40})<\/code>/
const MAILTO_PATTERN = /href="mailto:([^"?]+)/

function renderReport(overrides = {}) {
  return pug.renderFile(reportView, {
    basedir: viewsDir,
    settings: {
      appName: 'IIT Mandi LaTeX',
      i18n: { subdomainLang: {} },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
      devToolbar: { enabled: false },
    },
    nav: { left_footer: [], right_footer: [], header_extras: [] },
    suppressNavbar: true,
    suppressFooter: true,
    suppressPugCookieBanner: true,
    suppressAnalytics: true,
    csrfToken: 'csrf',
    scriptNonce: 'nonce',
    currentLngCode: 'en',
    currentUrl: '/report-problem',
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
    page: '',
    email: 'latex-support@iitmandi.ac.in',
    sendsMail: false,
    maxMessageLength: 1000,
    reporter: undefined,
    details: {
      page: '',
      version: '0123456789ab',
      browser: 'Firefox/130',
    },
    ...overrides,
  })
}

describe('report-problem.pug', () => {
  it('exposes the served version and mailto link when SMTP is configured', () => {
    const html = renderReport({
      sendsMail: true,
      maxMessageLength: 5000,
    })
    expect(html.match(VERSION_PATTERN)?.[1]).toBe('0123456789ab')
    expect(html.match(MAILTO_PATTERN)?.[1]).toBe('latex-support@iitmandi.ac.in')
    expect(html).toContain('action="/report-problem"')
  })

  it('exposes the served version and mailto link in email-app fallback mode', () => {
    const html = renderReport({ sendsMail: false })
    expect(html.match(VERSION_PATTERN)?.[1]).toBe('0123456789ab')
    expect(html.match(MAILTO_PATTERN)?.[1]).toBe('latex-support@iitmandi.ac.in')
    expect(html).toContain('action="/report-problem/email"')
  })

  it('exposes the served version even when no support mailbox is set', () => {
    const html = renderReport({ email: null, sendsMail: false })
    expect(html.match(VERSION_PATTERN)?.[1]).toBe('0123456789ab')
    expect(html).not.toMatch(MAILTO_PATTERN)
  })

  it('omits the version code element when the version is unknown', () => {
    const details = { page: '', version: 'unknown', browser: 'Firefox/130' }
    for (const overrides of [
      { sendsMail: true, details },
      { sendsMail: false, details },
      { email: null, sendsMail: false, details },
    ]) {
      const html = renderReport(overrides)
      expect(html).not.toContain('<code>')
    }
  })

  it('keeps the served version as the only code element when a page link is shown', () => {
    const html = renderReport({
      page: '/project/abc123',
      details: {
        page: 'https://latex.iitmandi.ac.in/project/abc123',
        version: 'abcdef012345',
        browser: 'Firefox/130',
      },
    })
    expect(html.match(VERSION_PATTERN)?.[1]).toBe('abcdef012345')
    expect(html.match(/<code>/g)).toHaveLength(1)
  })

  it('shows the sent confirmation when rendered after a plain HTML submit', () => {
    const html = renderReport({
      sendsMail: true,
      maxMessageLength: 5000,
      sent: true,
    })
    expect(html).toMatch(/data-ol-sent[^>]*>/)
    expect(html).not.toMatch(/hidden[^>]*data-ol-sent/)
    expect(html).toMatch(/data-ol-not-sent[^>]*hidden/)
  })

  it('shows the error and keeps the typed draft when a plain HTML submit fails', () => {
    const html = renderReport({
      sendsMail: true,
      maxMessageLength: 5000,
      errorMessage: 'Your report could not be sent.',
      page: '/project/abc123',
      details: {
        page: 'https://latex.iitmandi.ac.in/project/abc123',
        version: 'abcdef012345',
        browser: 'Firefox/130',
      },
      draft: {
        message: 'मेरी रिपोर्ट <tag>',
        email: 'ravi@example.com',
        includePage: false,
      },
    })
    expect(html).toContain('Your report could not be sent.')
    expect(html).toContain('मेरी रिपोर्ट &lt;tag&gt;')
    expect(html).toContain('value="ravi@example.com"')
    expect(html).not.toMatch(/id="include-page"[^>]*checked/)
    expect(html.match(/role="alert"/g)).toHaveLength(1)
  })

  it('escapes HTML in errorMessage and draft email', () => {
    const html = renderReport({
      sendsMail: true,
      maxMessageLength: 5000,
      errorMessage: '<img src=x onerror=alert(1)>',
      draft: {
        message: 'ok',
        email: 'a"@b.com<script>',
        includePage: true,
      },
    })
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(html).not.toContain('<script>')
    expect(html).toContain('value="a&quot;@b.com&lt;script&gt;"')
  })
})
