import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pug from 'pug'
import { describe, expect, it } from 'vitest'

const viewsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../app/views'
)

function renderView(relPath, settings, { emailEnabled } = {}) {
  return pug.renderFile(path.join(viewsDir, relPath), {
    basedir: viewsDir,
    settings: {
      appName: 'IIT Mandi LaTeX',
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
    currentUrl: '/user/password/reset',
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
    ExposedSettings: { emailEnabled },
  })
}

describe('password reset views', () => {
  for (const view of ['user/passwordReset.pug', 'user/passwordResetCiam.pug']) {
    it(`${view} links Back to log in to /login?local=1 when oidc is enabled`, () => {
      const html = renderView(view, { oidc: { enable: true } })
      const hrefs = [...html.matchAll(/href="([^"]+)"/g)]
        .map(m => m[1])
        .filter(href => href.startsWith('/login'))
      expect(hrefs).toEqual(['/login?local=1', '/login?local=1'])
    })

    it(`${view} links Back to log in to /login when oidc is disabled`, () => {
      const html = renderView(view, { oidc: { enable: false } })
      const hrefs = [...html.matchAll(/href="([^"]+)"/g)]
        .map(m => m[1])
        .filter(href => href.startsWith('/login'))
      expect(hrefs).toEqual(['/login', '/login'])
    })
  }

  it('hides the password reset form and explains why when email is off', () => {
    const html = renderView(
      'user/passwordReset.pug',
      { oidc: { enable: false } },
      { emailEnabled: false }
    )
    expect(html).not.toContain('<form')
    expect(html).toContain('password_reset_no_email')
    expect(html).toContain('href="/login"')
  })

  it('keeps the password reset form when email is on', () => {
    const html = renderView(
      'user/passwordReset.pug',
      { oidc: { enable: false } },
      { emailEnabled: true }
    )
    expect(html).toContain('<form')
    expect(html).not.toContain('password_reset_no_email')
  })

  it('hides the reconfirm form and explains why when email is off', () => {
    const html = renderView(
      'user/reconfirm.pug',
      { adminEmail: 'help@example.edu' },
      { emailEnabled: false }
    )
    expect(html).not.toContain('<form')
    expect(html).toContain('password_reset_no_email')
    expect(html).toContain('mailto:help@example.edu')
  })

  it('keeps the reconfirm form when email is on', () => {
    const html = renderView(
      'user/reconfirm.pug',
      { adminEmail: 'help@example.edu' },
      { emailEnabled: true }
    )
    expect(html).toContain('<form')
    expect(html).not.toContain('password_reset_no_email')
  })
})
