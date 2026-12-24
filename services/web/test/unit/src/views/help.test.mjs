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
