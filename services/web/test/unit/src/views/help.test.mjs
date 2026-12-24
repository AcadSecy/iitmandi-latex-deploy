import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pug from 'pug'
import { describe, expect, it } from 'vitest'

const viewsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../app/views'
)

function renderHelp(settings) {
  return pug.renderFile(path.join(viewsDir, 'general/help.pug'), {
    basedir: viewsDir,
    settings: {
      appName: 'IIT Mandi LaTeX',
      adminEmail: 'help@example.edu',
      i18n: { subdomainLang: {} },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
      devToolbar: { enabled: false },
      projectHardDeletionDelay: 86400000 * 90,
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
    currentUrl: '/learn',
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
  })
}

describe('help.pug', () => {
  it('formats storageQuota values the same way as storage-status.ts', () => {
    const html = renderHelp({
      storageQuota: { defaultMB: 5000, maxMB: 10240 },
    })
    expect(html).toContain('Each account has 4.9 GB')
    expect(html).toContain('up to 10 GB')
    expect(html).not.toContain('5000 MB')
    expect(html).not.toContain('10240 MB')
  })

  it('keeps MB values below 1024 MB', () => {
    const html = renderHelp({
      storageQuota: { defaultMB: 500, maxMB: 500 },
    })
    expect(html).toContain('Each account has 500 MB')
  })

  it('names the Google account sign-in when oidc is enabled and keeps the generic text otherwise', () => {
    const oidcHtml = renderHelp({ oidc: { enable: true } })
    expect(oidcHtml).toContain('Sign in with your IIT Mandi Google account.')
    expect(oidcHtml).not.toContain('account provided')

    const localHtml = renderHelp({ oidc: { enable: false } })
    expect(localHtml).toContain(
      'Sign in using the account provided for IIT Mandi LaTeX.'
    )
  })

  it('names the compile time limit from settings.defaultFeatures.compileTimeout', () => {
    const html = renderHelp({ defaultFeatures: { compileTimeout: 120 } })
    expect(html).toContain('Every compile has a time limit of 120 seconds.')

    const fallbackHtml = renderHelp({ defaultFeatures: {} })
    expect(fallbackHtml).toContain('Every compile has a time limit.')
  })

  it('hides the handwriting section when handwriting is off and shows it when enabled', () => {
    const offHtml = renderHelp({ handwriting: { enabled: false } })
    expect(offHtml).not.toContain('id="handwriting"')

    const onHtml = renderHelp({ handwriting: { enabled: true } })
    expect(onHtml).toContain('id="handwriting"')
  })

  it('states that glossaries, nomenclature and memoize extra pages are handled automatically', () => {
    const html = renderHelp({})
    expect(html).not.toContain('is not printed here yet')
    expect(html).toContain('\\makenomenclature')
    expect(html).toContain('\\printnomenclature')
    expect(html).toContain('runs again automatically')
    expect(html).not.toContain('the next compile removes it')
  })

  it('mentions the Ask AI sparkle button only for valid Ask AI modes or a URL', () => {
    for (const mode of ['local', 'api']) {
      const html = renderHelp({
        askAi: { managed: { mode } },
      })
      expect(html).toContain('id="ask-ai"')
      expect(html).toContain('Click the sparkle button on the error to ask AI')
    }

    for (const mode of ['off', 'enabled', '', undefined]) {
      const html = renderHelp({
        askAi: { managed: { mode } },
      })
      expect(html).not.toContain('id="ask-ai"')
      expect(html).not.toContain('Click the sparkle button on the error')
    }
  })

  it('gates /report-problem links behind the footer route and valid adminEmail', () => {
    const noSupportHtml = renderHelp({
      adminEmail: 'placeholder@example.com',
      storageQuota: { defaultMB: 500, maxMB: 500 },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
    })
    expect(noSupportHtml).not.toContain('href="/report-problem"')
    expect(noSupportHtml).not.toContain('placeholder@example.com')

    const routeWithoutEmailHtml = renderHelp({
      adminEmail: 'placeholder@example.com',
      storageQuota: { defaultMB: 500, maxMB: 500 },
      nav: {
        left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
        right_footer: [],
        header_extras: [],
      },
    })
    expect(routeWithoutEmailHtml).not.toContain('href="/report-problem"')
    expect(routeWithoutEmailHtml).not.toContain('placeholder@example.com')
    expect(routeWithoutEmailHtml).not.toContain(
      'The page also shows the support address.'
    )

    for (const badEmail of [
      'a@b.c',
      'a@b.123',
      'a@b..com',
      'a<x>@example.com',
      'a@example.com?bcc=b@example.com',
      'a@example.com&bcc=b@example.com',
      'a@example.com#frag',
    ]) {
      const badHtml = renderHelp({
        adminEmail: badEmail,
        storageQuota: { defaultMB: 500, maxMB: 500 },
        nav: {
          left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
          right_footer: [],
          header_extras: [],
        },
      })
      expect(badHtml).not.toContain('href="mailto:')
      expect(badHtml).not.toContain('href="/report-problem"')
    }

    const mailOnlyHtml = renderHelp({
      adminEmail: 'support@example.edu',
      storageQuota: { defaultMB: 500, maxMB: 500 },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
    })
    expect(mailOnlyHtml).not.toContain('href="/report-problem"')
    expect(mailOnlyHtml).toContain('href="mailto:support@example.edu"')

    const queryLocalHtml = renderHelp({
      adminEmail: 'help?desk+latex@example.com',
      storageQuota: { defaultMB: 500, maxMB: 500 },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
    })
    expect(queryLocalHtml).toContain(
      'href="mailto:help%3Fdesk%2Blatex@example.com"'
    )

    const fullHtml = renderHelp({
      adminEmail: 'help+latex@example.edu',
      storageQuota: { defaultMB: 500, maxMB: 500 },
      nav: {
        left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
        right_footer: [],
        header_extras: [],
      },
    })
    expect(fullHtml).toContain('href="/report-problem"')
    expect(fullHtml).toContain('href="mailto:help%2Blatex@example.edu"')
  })

  it('renders cleanly signed out with the navbar and thin footer', () => {
    const html = pug.renderFile(path.join(viewsDir, 'general/help.pug'), {
      basedir: viewsDir,
      settings: {
        appName: 'IIT Mandi LaTeX',
        adminEmail: 'help@example.edu',
        i18n: { subdomainLang: {} },
        nav: { left_footer: [], right_footer: [], header_extras: [] },
        devToolbar: { enabled: false },
        projectHardDeletionDelay: 86400000 * 90,
        oidc: { enable: true },
        defaultFeatures: { compileTimeout: 120 },
        storageQuota: { defaultMB: 5000, maxMB: 5000 },
      },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
      showThinFooter: true,
      suppressPugCookieBanner: true,
      suppressAnalytics: true,
      csrfToken: 'csrf',
      scriptNonce: 'nonce',
      currentLngCode: 'en',
      currentUrl: '/learn',
      entrypointStyles: () => [],
      entrypointScripts: () => [],
      buildCssPath: () => '/main.css',
      buildJsPath: () => '/main.js',
      buildImgPath: p => `/img/${p}`,
      buildBaseAssetPath: () => '/',
      translate: key => key,
      hasFeature: () => false,
      hasAdminAccess: () => false,
      canRedirectToAdminDomain: () => false,
      getUserEmail: () => '',
      getLoggedInUserId: () => undefined,
      getSessionUser: () => undefined,
      moduleIncludes: () => '',
      ExposedSettings: {},
    })
    expect(html).toContain('href="/login"')
    expect(html).toContain('href="/license"')
  })
})
