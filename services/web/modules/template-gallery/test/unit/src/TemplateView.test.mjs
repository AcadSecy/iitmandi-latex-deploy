import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pug from 'pug'
import { describe, expect, it } from 'vitest'

const moduleViewsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../app/views/template_gallery'
)
const appViewsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../app/views'
)

function renderTemplateView(fileName) {
  return pug.renderFile(path.join(moduleViewsDir, fileName), {
    basedir: appViewsDir,
    settings: {
      appName: 'IIT Mandi LaTeX',
      i18n: { subdomainLang: {} },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
      devToolbar: { enabled: false },
    },
    nav: { left_footer: [], right_footer: [], header_extras: [] },
    csrfToken: 'csrf',
    scriptNonce: 'nonce',
    currentLngCode: 'en',
    currentUrl: '/templates/example',
    category: '',
    template: { name: 'Example' },
    languages: [],
    userIsTemplatesManager: false,
    entrypointStyles: () => [],
    entrypointScripts: () => [],
    buildCssPath: () => '/main.css',
    buildJsPath: () => '/main.js',
    buildImgPath: p => `/img/${p}`,
    buildBaseAssetPath: () => '/',
    translate: key => key,
    cloneAndTranslateText: value => value,
    hasFeature: () => false,
    hasAdminAccess: () => false,
    hasAdminCapability: () => false,
    canRedirectToAdminDomain: () => false,
    getUserEmail: () => '',
    getLoggedInUserId: () => undefined,
    getSessionUser: () => undefined,
    moduleIncludes: () => '',
    ExposedSettings: {},
  })
}

describe('template gallery views', () => {
  it('renders the skip-to-content link on a template page', () => {
    const html = renderTemplateView('template.pug')
    expect(html).toContain(
      '<a class="skip-to-content" href="#main-content">skip_to_content</a>'
    )
  })

  it('renders the skip-to-content link on the gallery page', () => {
    const html = renderTemplateView('template-gallery.pug')
    expect(html).toContain(
      '<a class="skip-to-content" href="#main-content">skip_to_content</a>'
    )
  })
})
