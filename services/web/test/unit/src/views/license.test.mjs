import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pug from 'pug'
import { describe, expect, it } from 'vitest'

const viewsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../app/views'
)

function renderLicense(settings = {}) {
  return pug.renderFile(path.join(viewsDir, 'general/license.pug'), {
    basedir: viewsDir,
    settings: {
      appName: 'IIT Mandi LaTeX',
      sourceCodeUrl: '/source',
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
    currentUrl: '/license',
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

describe('license.pug', () => {
  it('credits InkTeX v4-Mini, PP-OCRv6 and wordfreq with their licences', () => {
    const html = renderLicense()
    expect(html).toContain('InkTeX v4-Mini')
    expect(html).toContain('Oscar Laredo')
    expect(html).toContain('CC BY-NC-SA 4.0')
    expect(html).toContain('https://creativecommons.org/licenses/by-nc-sa/4.0/')
    expect(html).toContain('PP-OCRv6 small')
    expect(html).toContain('RapidOCR 3.10.1')
    expect(html).toContain('Apache-2.0')
    expect(html).toContain('wordfreq 3.1.1')
    expect(html).toContain('Robyn Speer')
    expect(html).toContain('CC BY-SA 4.0')
    expect(html).toContain('https://creativecommons.org/licenses/by-sa/4.0/')
    expect(html).toContain('/opt/handwriting/NOTICE')
  })

  it('says that handwriting is switched off only where it is', () => {
    expect(renderLicense()).toContain('(currently switched off)')
    expect(renderLicense({ handwriting: { enabled: true } })).not.toContain(
      'switched off'
    )
  })
})
