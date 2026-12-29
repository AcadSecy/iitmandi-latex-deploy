import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pug from 'pug'
import sinon from 'sinon'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const modulePath = '../../../app/src/RegistrationPageController.mjs'
const viewsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../app/views'
)
const registerView = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../app/views/register.pug'
)

function renderRegister({ emailEnabled } = {}) {
  return pug.renderFile(registerView, {
    basedir: viewsDir,
    settings: {
      appName: 'IIT Mandi LaTeX',
      i18n: { subdomainLang: {} },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
      devToolbar: { enabled: false },
    },
    nav: { left_footer: [], right_footer: [], header_extras: [] },
    suppressNavbar: true,
    suppressFooter: true,
    suppressPugCookieBanner: true,
    suppressAnalytics: true,
    csrfToken: 'csrf',
    scriptNonce: 'nonce',
    currentLngCode: 'en',
    currentUrl: '/register',
    sharedProjectData: {},
    newTemplateData: {},
    displayDomains: [],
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

describe('RegistrationPageController', function () {
  beforeEach(async function (ctx) {
    ctx.settings = {
      email: { parameters: { host: 'smtp.example.com' } },
    }
    ctx.registerNewUserAndSendActivationEmail = sinon.stub().resolves(true)

    vi.doMock('@overleaf/settings', () => ({ default: ctx.settings }))
    vi.doMock('../../../app/src/UserRegistrationHandler.mjs', () => ({
      default: ctx.registerNewUserAndSendActivationEmail,
    }))

    ctx.RegistrationPageController = (await import(modulePath)).default
    ctx.req = {
      body: {
        email: 'student@example.com',
        first_name: 'Asha',
        last_name: 'Rao',
      },
      i18n: { translate: key => key },
    }
    ctx.res = new MockResponse(vi)
    ctx.next = sinon.stub()
  })

  it('refuses registration with 503 when email is off', async function (ctx) {
    ctx.settings.email = {}

    await ctx.RegistrationPageController.registerNewUser(
      ctx.req,
      ctx.res,
      ctx.next
    )

    expect(ctx.res.statusCode).to.equal(503)
    expect(ctx.res.json).toHaveBeenCalledWith({
      message: { type: 'error', text: 'registration_no_email' },
    })
    expect(ctx.registerNewUserAndSendActivationEmail.called).to.equal(false)
  })

  it('registers the user when email is on', async function (ctx) {
    await ctx.RegistrationPageController.registerNewUser(
      ctx.req,
      ctx.res,
      ctx.next
    )

    expect(ctx.res.statusCode).to.equal(200)
    expect(ctx.res.json).toHaveBeenCalledWith({ message: 'register_success' })
    expect(ctx.registerNewUserAndSendActivationEmail.calledOnce).to.equal(true)
  })
})

describe('register view', function () {
  it('hides the form and explains why when email is off', function () {
    const html = renderRegister({ emailEnabled: false })
    expect(html).not.toContain('<form')
    expect(html).toContain('registration_no_email')
  })

  it('keeps the form when email is on', function () {
    const html = renderRegister({ emailEnabled: true })
    expect(html).toContain('<form')
    expect(html).not.toContain('registration_no_email')
  })
})
