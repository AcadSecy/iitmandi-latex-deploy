import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pug from 'pug'
import { describe, expect, it } from 'vitest'

const viewsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../app/views'
)

function renderLogin(settings, query = {}) {
  return pug.renderFile(path.join(viewsDir, 'user/login.pug'), {
    basedir: viewsDir,
    settings: {
      appName: 'IIT Mandi LaTeX',
      i18n: { subdomainLang: {} },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
      devToolbar: { enabled: false },
      ldap: { enable: false },
      saml: { enable: false },
      ...settings,
    },
    nav: { left_footer: [], right_footer: [], header_extras: [] },
    suppressNavbar: true,
    suppressFooter: true,
    suppressPugCookieBanner: true,
    suppressAnalytics: true,
    csrfToken: 'csrf-token',
    scriptNonce: 'nonce',
    currentLngCode: 'en',
    currentUrl: '/login',
    signinError: query.signinError,
    entrypointStyles: () => [],
    entrypointScripts: () => [],
    buildCssPath: () => '/main.css',
    buildJsPath: () => '/main.js',
    buildImgPath: file => `/img/${file}`,
    buildBaseAssetPath: () => '/',
    translate: (key, args) =>
      key === 'login_description'
        ? `Sign in to access your ${args.appName} account and projects.`
        : key,
    hasFeature: () => false,
    hasAdminAccess: () => false,
    getUserEmail: () => '',
    getLoggedInUserId: () => undefined,
    getSessionUser: () => undefined,
    getReqQueryParam: key => query[key],
    moduleIncludes: () => '',
    ExposedSettings: {},
  })
}

describe('login view', () => {
  it('renders the OIDC sign-in button and optional error', () => {
    const html = renderLogin(
      { oidc: { enable: true, identityServiceName: 'Campus sign in' } },
      {}
    )
    expect(html).toContain('href="/oidc/login"')
    expect(html).toContain('Campus sign in')
    expect(html).not.toContain('name="loginForm"')

    const errorHtml = renderLogin(
      { oidc: { enable: true, identityServiceName: 'Campus sign in' } },
      { signinError: 'login_failed' }
    )
    expect(errorHtml).toContain('role="alert"')
    expect(errorHtml).toContain('login_failed')
  })

  it('renders the local password form when OIDC local access is requested', () => {
    const html = renderLogin(
      { oidc: { enable: true, identityServiceName: 'Campus sign in' } },
      { local: '1' }
    )
    expect(html).toContain('name="loginForm"')
    expect(html).toContain('name="_csrf"')
    expect(html).toContain('value="csrf-token"')
    expect(html).toContain('id="email"')
    expect(html).toContain('id="password"')
  })

  it('renders the LDAP campus account selector and roll number placeholder', () => {
    const html = renderLogin({
      ldap: { enable: true, campusEnabled: true, placeholder: 'Roll number' },
    })
    expect(html).toContain('id="ldap-provider"')
    expect(html).toContain('value="campus"')
    expect(html).toContain('placeholder="Roll number"')
    expect(html).toContain('autocomplete="username"')
  })
})
