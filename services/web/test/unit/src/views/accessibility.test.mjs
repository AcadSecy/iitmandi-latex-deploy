import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import pug from 'pug'
import { describe, expect, it } from 'vitest'

const webRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../..'
)
const requireFromHere = createRequire(import.meta.url)
const requireFromAddon = createRequire(
  requireFromHere.resolve('@storybook/addon-a11y/package.json')
)
const axeSource = fs.readFileSync(
  requireFromAddon.resolve('axe-core/axe.min.js'),
  'utf8'
)

function pugLocals() {
  return {
    title: 'Test',
    currentLngCode: 'en',
    currentUrl: '/learn',
    currentUrlWithQueryParams: '/learn',
    csrfToken: 'tok',
    scriptNonce: 'nonce',
    showThinFooter: true,
    deferScripts: true,
    settings: {
      appName: '__appName__',
      siteUrl: 'http://localhost',
      allowPublicAccess: false,
      templates: true,
      i18n: {
        subdomainLang: {
          en: { lngCode: 'en', url: 'http://localhost', hide: false },
          hi: { lngCode: 'hi', url: 'http://localhost/hi', hide: false },
        },
      },
      translatedLanguages: { en: 'English', hi: 'Hindi' },
      nav: {
        title: '__appName__',
        header_extras: [],
        left_footer: [{ text: 'Help', url: '/learn' }],
        right_footer: [],
        hide_powered_by: false,
      },
      devToolbar: { enabled: false },
      oidc: { enable: false },
      saml: { enable: false },
      ldap: { enable: false },
      recaptcha: {},
      isDevEnv: true,
    },
    nav: {
      title: '__appName__',
      header_extras: [],
      left_footer: [{ text: 'Help', url: '/learn' }],
      right_footer: [],
    },
    ExposedSettings: {},
    splitTestVariants: {},
    splitTestInfo: {},
    userRestrictions: [],
    isManagedAccount: false,
    projectDashboardReact: false,
    usersBestSubscription: null,
    suppressAnalytics: true,
    suppressPugCookieBanner: true,
    buildCssPath: () => '/main.css',
    buildJsPath: f => `/${f}`,
    buildImgPath: f => `/${f}`,
    buildBaseAssetPath: () => '/',
    entrypointStyles: () => [],
    entrypointScripts: () => [],
    translate: k => k,
    hasFeature: () => false,
    hasAdminAccess: () => false,
    canRedirectToAdminDomain: () => false,
    hasAdminCapability: () => false,
    hasNonAdminDomainCapability: () => false,
    getSessionUser: () => ({ _id: '1', email: 'user@example.org' }),
    getUserEmail: () => 'user@example.org',
    getLoggedInUserId: () => '1',
    getReqQueryParam: () => undefined,
    externalAuthenticationSystemUsed: () => false,
    cloneAndTranslateText: x => x,
    moduleIncludes: () => '',
    jsAssets: {},
    metadata: {},
    mathJaxPath: '/mj',
    dictionariesRoot: '/dict',
    initialTheme: 'light',
  }
}

describe('rendered pug views accessibility', () => {
  it('passes axe-core on help, login, and fat-footer pages including Hindi, empty, special chars, and very long email', async () => {
    const baseLocals = pugLocals()
    const cases = [
      ['help logged in', 'app/views/general/help.pug', pugLocals()],
      [
        'help logged out',
        'app/views/general/help.pug',
        { ...pugLocals(), getSessionUser: () => null, getUserEmail: () => '' },
      ],
      [
        'help Hindi and special chars',
        'app/views/general/help.pug',
        {
          ...pugLocals(),
          currentLngCode: 'hi',
          settings: {
            ...baseLocals.settings,
            translatedLanguages: { en: 'English', hi: 'हिन्दी' },
            nav: {
              ...baseLocals.settings.nav,
              title: 'हिन्दी <पोर्टल> & "परीक्षण"',
              left_footer: [{ text: 'सहायता', url: '/learn' }],
            },
          },
          nav: {
            ...baseLocals.nav,
            title: 'हिन्दी <पोर्टल> & "परीक्षण"',
            left_footer: [{ text: 'सहायता', url: '/learn' }],
          },
          getSessionUser: () => ({
            _id: '1',
            email: 'उपयोगकर्ता+test@example.org',
          }),
        },
      ],
      [
        'help empty nav and languages',
        'app/views/general/help.pug',
        {
          ...pugLocals(),
          settings: {
            ...baseLocals.settings,
            i18n: { subdomainLang: {} },
            nav: {
              ...baseLocals.settings.nav,
              left_footer: [],
              right_footer: [],
            },
          },
          nav: { ...baseLocals.nav, left_footer: [], right_footer: [] },
        },
      ],
      [
        'login logged out',
        'app/views/user/login.pug',
        {
          ...pugLocals(),
          getSessionUser: () => null,
          getUserEmail: () => '',
          currentUrl: '/login',
          currentUrlWithQueryParams: '/login',
        },
      ],
      [
        'login oidc Hindi',
        'app/views/user/login.pug',
        {
          ...pugLocals(),
          getSessionUser: () => null,
          getUserEmail: () => '',
          currentUrl: '/login',
          currentUrlWithQueryParams: '/login',
          settings: {
            ...baseLocals.settings,
            oidc: { enable: true, identityServiceName: 'हिन्दी SSO' },
          },
        },
      ],
      [
        'login fat footer',
        'app/views/user/login.pug',
        {
          ...pugLocals(),
          showThinFooter: false,
          getSessionUser: () => null,
          getUserEmail: () => '',
          currentUrl: '/login',
          currentUrlWithQueryParams: '/login',
        },
      ],
      [
        'help very long email',
        'app/views/general/help.pug',
        {
          ...pugLocals(),
          getSessionUser: () => ({
            _id: '1',
            email: `${'a'.repeat(240)}@example.org`,
          }),
        },
      ],
    ]

    for (const [label, tpl, locals] of cases) {
      const html = pug.renderFile(path.join(webRoot, tpl), locals)
      const dom = new JSDOM(html, {
        pretendToBeVisual: true,
        runScripts: 'outside-only',
      })
      try {
        dom.window.eval(axeSource)
        const result = await dom.window.axe.run(dom.window.document, {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
          },
          rules: { 'color-contrast': { enabled: false } },
        })
        expect(
          result.violations.map(v => v.id),
          `${label}: ${JSON.stringify(result.violations, null, 2)}`
        ).toEqual([])
        if (label === 'help logged in') {
          expect(
            dom.window.document.querySelector(
              '.dropdown-menu .disabled.dropdown-item'
            )
          ).toBeNull()
          expect(
            dom.window.document.querySelector(
              '.dropdown-menu li.dropdown-header[role="presentation"]'
            )?.textContent
          ).toBe('user@example.org')
          expect(
            dom.window.document.querySelector(
              '.language-picker .dropdown-menu li.lng-option[role="none"] a[aria-current="true"]'
            )
          ).not.toBeNull()
          expect(
            dom.window.document.querySelector(
              '.language-picker .dropdown-menu a[aria-selected]'
            )
          ).toBeNull()
        }
      } finally {
        dom.window.close()
      }
    }
  }, 30000)
})
