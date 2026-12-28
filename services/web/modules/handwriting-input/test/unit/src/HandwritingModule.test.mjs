import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'

const modulePath = path.join(import.meta.dirname, '../../../index.mjs')

describe('handwriting-input module', function () {
  beforeEach(function (ctx) {
    vi.resetModules()
    ctx.Settings = {
      handwriting: {
        enabled: false,
        recognizerUrl: 'http://127.0.0.1:3067/',
      },
    }
    ctx.rateLimiterCalls = []
    ctx.routes = []
    vi.doMock('@overleaf/settings', () => ({ default: ctx.Settings }))
    vi.doMock('@overleaf/logger', () => ({
      default: { debug: vi.fn(), warn: vi.fn() },
    }))
    vi.doMock(
      '../../../../../app/src/Features/Authentication/AuthenticationController.mjs',
      () => ({
        default: { requireLogin: () => 'requireLogin' },
      })
    )
    vi.doMock(
      '../../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs',
      () => ({
        default: {
          ensureUserCanWriteProjectContent: 'ensureUserCanWriteProjectContent',
        },
      })
    )
    vi.doMock(
      '../../../../../app/src/infrastructure/AsyncLocalStorage.mjs',
      () => ({
        default: { middleware: 'alsMiddleware' },
      })
    )
    vi.doMock('../../../../../app/src/infrastructure/RateLimiter.mjs', () => ({
      RateLimiter: class {
        constructor(name, opts) {
          ctx.rateLimiterCalls.push({ name, opts })
        }
      },
    }))
    vi.doMock(
      '../../../../../app/src/Features/Security/RateLimiterMiddleware.mjs',
      () => ({
        default: {
          rateLimit: () => 'rateLimit',
        },
      })
    )
    vi.doMock('../../../app/src/HandwritingController.mjs', () => ({
      default: { receiveInk: 'receiveInk', recognize: 'recognize' },
    }))
    ctx.webRouter = {
      post: (...args) => ctx.routes.push(args),
    }
  })

  it('registers no route and creates no rate limiter when switched off', async function (ctx) {
    const mod = (await import(modulePath)).default
    expect(mod.router).toBeUndefined()
    expect(ctx.rateLimiterCalls).toEqual([])
    expect(ctx.routes).toEqual([])
  })

  it('registers no route when recognizerUrl is blank', async function (ctx) {
    ctx.Settings.handwriting.enabled = true
    ctx.Settings.handwriting.recognizerUrl = ''
    const mod = (await import(modulePath)).default
    expect(mod.router).toBeUndefined()
    expect(ctx.rateLimiterCalls).toEqual([])
  })

  it('registers the guarded route once when enabled with a recognizer URL', async function (ctx) {
    ctx.Settings.handwriting.enabled = true
    const mod = (await import(modulePath)).default
    expect(mod.router).toBeDefined()
    expect(ctx.rateLimiterCalls).toEqual([
      { name: 'handwriting-recognize', opts: { points: 100, duration: 60 } },
    ])
    mod.router.apply(ctx.webRouter)
    mod.router.apply(ctx.webRouter)
    expect(ctx.routes).toEqual([
      [
        '/project/:Project_id/handwriting/recognize',
        'requireLogin',
        'alsMiddleware',
        'rateLimit',
        'ensureUserCanWriteProjectContent',
        'receiveInk',
        'recognize',
      ],
    ])
  })
})
