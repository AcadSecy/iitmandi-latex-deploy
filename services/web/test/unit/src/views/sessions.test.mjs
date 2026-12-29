import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import moment from 'moment'
import pug from 'pug'
import { describe, expect, it } from 'vitest'

const viewsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../app/views'
)

function renderSessions(sessions) {
  return pug.renderFile(path.join(viewsDir, 'user/sessions.pug'), {
    basedir: viewsDir,
    moment,
    currentSession: {
      browser: 'Firefox',
      ip_address: '127.0.0.1',
      session_created: '2026-12-29T06:00:00.000Z',
    },
    sessions,
    settings: {
      appName: '__appName__',
      i18n: { subdomainLang: {} },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
      devToolbar: { enabled: false },
      ldap: { enable: false },
      saml: { enable: false },
    },
    nav: { left_footer: [], right_footer: [], header_extras: [] },
    suppressNavbar: true,
    suppressFooter: true,
    suppressPugCookieBanner: true,
    suppressAnalytics: true,
    csrfToken: 'csrf-token',
    scriptNonce: 'nonce',
    currentLngCode: 'en',
    currentUrl: '/user/sessions',
    entrypointStyles: () => [],
    entrypointScripts: () => [],
    buildCssPath: () => '/main.css',
    buildJsPath: () => '/main.js',
    buildImgPath: file => `/img/${file}`,
    buildBaseAssetPath: () => '/',
    translate: key => key,
    hasFeature: () => false,
    hasAdminAccess: () => false,
    getUserEmail: () => 'user@example.org',
    getLoggedInUserId: () => '1',
    getSessionUser: () => ({ _id: '1', email: 'user@example.org' }),
    moduleIncludes: () => '',
    ExposedSettings: {},
  })
}

describe('sessions view', () => {
  it('includes error message containers in both async logout forms', () => {
    const html = renderSessions([
      {
        id: 'a'.repeat(64),
        browser: 'Chrome',
        ip_address: '10.0.0.2',
        session_created: '2026-12-28T06:00:00.000Z',
      },
    ])
    const dom = new JSDOM(html)
    try {
      const forms = [
        ...dom.window.document.querySelectorAll('form[data-ol-async-form]'),
      ]
      expect(forms.map(form => form.getAttribute('action'))).toEqual([
        '/user/sessions/end',
        '/user/sessions/clear',
      ])
      for (const form of forms) {
        const messageContainer = form.querySelector(
          '[data-ol-form-messages-new-style], [data-ol-form-messages]'
        )
        expect(
          messageContainer,
          `missing message container in ${form.getAttribute('action')}`
        ).not.toBeNull()
        expect(messageContainer.getAttribute('role')).toBe('alert')
      }
    } finally {
      dom.window.close()
    }
  })
})
