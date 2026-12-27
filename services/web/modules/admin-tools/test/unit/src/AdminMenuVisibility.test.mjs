import { describe, expect, it } from 'vitest'
import path from 'node:path'
import pug from 'pug'
import { JSDOM } from 'jsdom'

const navbarView = path.resolve('app/views/layout/navbar-marketing.pug')
const layoutReactView = path.resolve('app/views/layout-react.pug')

function baseLocals({
  isAdmin,
  instanceStats,
  canRedirect = !isAdmin,
  hasSplitTest = true,
}) {
  return {
    settings: {
      appName: 'Portal',
      nav: { header_extras: [], left_footer: [], right_footer: [] },
      i18n: { subdomainLang: null },
      translatedLanguages: {},
      adminPrivilegeAvailable: true,
      adminUrl: 'https://admin.example.test',
      ...(instanceStats === undefined ? {} : { instanceStats }),
      devToolbar: { enabled: false },
    },
    nav: { title: 'Portal', header_extras: [] },
    currentUrl: '/project',
    currentLngCode: 'en',
    isWebsiteRedesign: false,
    projectDashboardReact: false,
    suppressFooter: true,
    suppressPugCookieBanner: true,
    suppressRelAlternateLinks: true,
    suppressAnalytics: true,
    translate: key => key,
    cloneAndTranslateText: items => items,
    hasAdminAccess: () => Boolean(isAdmin),
    canRedirectToAdminDomain: () => Boolean(canRedirect),
    hasAdminCapability: () => false,
    hasNonAdminDomainCapability: () => Boolean(hasSplitTest),
    hasFeature: name => name === 'saas',
    getSessionUser: () => ({ email: 'person@example.test' }),
    getUserEmail: () => 'person@example.test',
    getLoggedInUserId: () => '507f1f77bcf86cd799439011',
    buildCssPath: () => '/app.css',
    buildJsPath: () => '/app.js',
    buildBaseAssetPath: () => '/',
    entrypointStyles: () => [],
    entrypointScripts: () => [],
    entrypoint: 'marketing',
    ExposedSettings: {},
    metadata: {},
  }
}

describe('Instance Statistics menu visibility', () => {
  it('hides Instance Statistics from non-admins in navbar-marketing.pug', () => {
    const html = pug.renderFile(
      navbarView,
      baseLocals({ isAdmin: false, instanceStats: { enabled: true } })
    )
    const { document } = new JSDOM(html).window
    expect(document.querySelector('a[href="/admin/instance-stats"]')).toBeNull()
  })

  it('hides the Admin menu from ordinary users in navbar-marketing.pug even when instanceStats is enabled', () => {
    const html = pug.renderFile(
      navbarView,
      baseLocals({
        isAdmin: false,
        instanceStats: { enabled: true },
        canRedirect: false,
        hasSplitTest: false,
      })
    )
    const { document } = new JSDOM(html).window
    expect(document.querySelector('a[href="/admin/instance-stats"]')).toBeNull()
    expect(document.querySelector('[event-segmentation*="admin"]')).toBeNull()
  })

  it('shows Instance Statistics to admins in navbar-marketing.pug when enabled', () => {
    const html = pug.renderFile(
      navbarView,
      baseLocals({ isAdmin: true, instanceStats: { enabled: true } })
    )
    const { document } = new JSDOM(html).window
    expect(
      document.querySelector('a[href="/admin/instance-stats"]')
    ).not.toBeNull()
  })

  for (const [label, isAdmin, instanceStats, expected] of [
    ['non-admin with enabled', false, { enabled: true }, false],
    ['undefined admin with enabled', undefined, { enabled: true }, false],
    ['admin with enabled', true, { enabled: true }, true],
    ['admin with disabled', true, { enabled: false }, false],
    ['admin with missing instanceStats', true, undefined, false],
    ['admin with null instanceStats', true, null, false],
    ['admin with empty instanceStats object', true, {}, false],
  ]) {
    it(`sets canDisplayInstanceStats=${expected} in layout-react.pug for ${label}`, () => {
      const html = pug.renderFile(
        layoutReactView,
        baseLocals({ isAdmin, instanceStats })
      )
      const { document } = new JSDOM(html).window
      const meta = JSON.parse(
        document.querySelector('meta[name="ol-navbar"]').getAttribute('content')
      )
      expect(meta.canDisplayInstanceStats).toBe(expected)
    })
  }
})
