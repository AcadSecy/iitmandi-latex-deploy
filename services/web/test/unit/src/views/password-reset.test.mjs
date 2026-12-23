import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pug from 'pug'
import { describe, expect, it } from 'vitest'

const viewsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../app/views'
)

function renderView(relPath, settings) {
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
    ExposedSettings: {},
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
})
