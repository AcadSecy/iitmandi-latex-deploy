import { beforeEach, describe, expect, it, vi } from 'vitest'

const MODULE_PATH = '../../../../app/src/infrastructure/ExpressLocals.mjs'

describe('ExpressLocals emailEnabled', function () {
  async function loadExposedSettings(emailSettings) {
    const settings = {
      env: 'server-ce',
      appName: 'TestTeX',
      adminEmail: 'admin@example.com',
      siteUrl: 'https://latex.example.com',
      apis: { thirdPartyDataStore: {} },
      sentry: {},
      email: emailSettings,
    }
    vi.doMock('@overleaf/settings', () => ({ default: settings }))
    vi.doMock('../../../../app/src/infrastructure/Features.mjs', () => ({
      default: { hasFeature: () => false },
    }))
    vi.doMock('../../../../app/src/infrastructure/Modules.mjs', () => ({
      default: {
        moduleIncludes: {},
        moduleIncludesAvailable: {},
        loadViewIncludes: vi.fn(),
      },
    }))
    vi.doMock(
      '../../../../app/src/Features/Authentication/SessionManager.mjs',
      () => ({
        default: {
          getLoggedInUserId: () => null,
          getSessionUser: () => null,
        },
      })
    )
    vi.doMock(
      '../../../../app/src/Features/Helpers/AdminAuthorizationHelper.mjs',
      () => ({
        default: {
          canRedirectToAdminDomain: () => false,
          hasAdminAccess: () => false,
          useAdminCapabilities: (_req, _res, next) => next(),
          useHasAdminCapability: (_req, _res, next) => next(),
          useNonAdminDomainCapabilities: (_req, _res, next) => next(),
          useHasNonAdminDomainCapability: (_req, _res, next) => next(),
        },
      })
    )

    const applyExpressLocals = (await import(MODULE_PATH)).default
    const middlewares = []
    const router = { use: fn => middlewares.push(fn) }
    await applyExpressLocals(router, router, router)

    const req = { session: {}, cookies: {} }
    const res = { locals: {} }
    const exposedMiddleware = middlewares.at(-1)
    await new Promise((resolve, reject) => {
      try {
        exposedMiddleware(req, res, resolve)
      } catch (err) {
        reject(err)
      }
    })
    return res.locals.ExposedSettings
  }

  beforeEach(() => {
    vi.resetModules()
  })

  it('sets emailEnabled to false when no email transport is configured', async function () {
    const exposed = await loadExposedSettings(undefined)
    expect(exposed.emailEnabled).to.equal(false)

    vi.resetModules()
    const blankHost = await loadExposedSettings({ parameters: { host: '  ' } })
    expect(blankHost.emailEnabled).to.equal(false)
  })

  it('sets emailEnabled to true when SMTP host or SES keys are configured', async function () {
    const smtp = await loadExposedSettings({
      parameters: { host: 'smtp.example.com' },
    })
    expect(smtp.emailEnabled).to.equal(true)

    vi.resetModules()
    const ses = await loadExposedSettings({
      driver: 'ses',
      parameters: { AWSAccessKeyID: 'key', AWSSecretKey: 'secret' },
    })
    expect(ses.emailEnabled).to.equal(true)
  })
})
