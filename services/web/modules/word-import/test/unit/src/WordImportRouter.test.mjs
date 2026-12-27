import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import Path from 'node:path'
import express from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WordImportStore } from '../../../app/src/WordImportStore.mjs'

const MB = 1024 * 1024
const USER = '0123456789abcdef01234567'

describe('WordImportRouter storage quota', function () {
  beforeEach(async function (ctx) {
    ctx.root = await fs.mkdtemp(Path.join(os.tmpdir(), 'word-import-router-'))
    ctx.store = new WordImportStore(ctx.root)
    const { id, archive } = await ctx.store.reserve(USER)
    ctx.importId = id
    ctx.archiveSize = 2 * MB
    await fs.writeFile(archive, Buffer.alloc(ctx.archiveSize))
    await ctx.store.save(USER, id, {
      engine: 'lualatex',
      fileName: 'Big.docx',
    })

    ctx.StorageQuota = {
      enabled: vi.fn(() => true),
      getStatus: vi.fn(async () => ({
        usedBytes: 49 * MB,
        limitBytes: 50 * MB,
      })),
      addToUsage: vi.fn(async () => false),
      settleUsage: vi.fn(async () => {}),
    }
    ctx.createProject = vi.fn(async () => ({ project: { _id: 'project-1' } }))
    ctx.setCompiler = vi.fn(async () => {})
    ctx.normalizeCompiler = vi.fn(compiler => compiler)

    const appSrc = '../../../../../app/src'
    vi.doMock(`${appSrc}/Features/Authentication/AuthenticationController.mjs`, () => ({
      default: { requireLogin: () => (req, res, next) => next() },
    }))
    vi.doMock(`${appSrc}/Features/Authentication/SessionManager.mjs`, () => ({
      default: { getLoggedInUserId: () => USER },
    }))
    vi.doMock(`${appSrc}/Features/Security/RateLimiterMiddleware.mjs`, () => ({
      default: { rateLimit: () => (req, res, next) => next() },
    }))
    vi.doMock(`${appSrc}/Features/Uploads/ProjectUploadController.mjs`, () => ({
      default: { multerMiddleware: (req, res, next) => next() },
    }))
    vi.doMock(`${appSrc}/infrastructure/RateLimiter.mjs`, () => ({
      RateLimiter: class {},
    }))
    vi.doMock(`${appSrc}/infrastructure/Multer.mjs`, () => ({
      decodeEncodedUpload: (req, res, next) => next(),
      multerErrorHandler: (err, req, res, next) => next(err),
    }))
    vi.doMock(`${appSrc}/infrastructure/UploadBypass.mjs`, () => ({
      decodeEncodedUploadMetadata: (req, res, next) => next(),
      finalizeChunkedUpload: (req, res, next) => next(),
    }))
    vi.doMock(`${appSrc}/Features/Analytics/AnalyticsManager.mjs`, () => ({
      default: { recordEventForSession: vi.fn() },
    }))
    vi.doMock(`${appSrc}/Features/Project/ProjectGetter.mjs`, () => ({
      default: { promises: { getProject: vi.fn() } },
    }))
    vi.doMock(`${appSrc}/Features/Project/ProjectOptionsHandler.mjs`, () => ({
      default: {
        promises: {
          setCompiler: ctx.setCompiler,
          normalizeCompiler: ctx.normalizeCompiler,
        },
      },
    }))
    vi.doMock(`${appSrc}/Features/Uploads/ProjectUploadManager.mjs`, () => ({
      default: {
        promises: { createProjectFromZipArchiveWithName: ctx.createProject },
      },
    }))
    vi.doMock('../../../../storage-quota/app/src/StorageQuota.mjs', () => ({
      default: ctx.StorageQuota,
    }))

    const { createController } =
      await import('../../../app/src/WordImportController.mjs')
    const { createRouter } =
      await import('../../../app/src/WordImportRouter.mjs')
    const app = express()
    app.use(express.json())
    app.use((req, res, next) => {
      req.i18n = { translate: key => `translated:${key}` }
      next()
    })
    const router = createRouter(createController(ctx.store), ctx.store)
    ctx.store.startExpiry = vi.fn()
    router.apply(app)
    ctx.server = http.createServer(app)
    await new Promise(resolve => ctx.server.listen(0, '127.0.0.1', resolve))
    ctx.post = async (path, body) => {
      const response = await fetch(
        `http://127.0.0.1:${ctx.server.address().port}${path}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      )
      return { status: response.status, body: await response.json() }
    }
  })

  afterEach(async function (ctx) {
    vi.resetModules()
    vi.doUnmock('../../../../storage-quota/app/src/StorageQuota.mjs')
    await new Promise(resolve => ctx.server.close(resolve))
    await fs.rm(ctx.root, { recursive: true, force: true })
  })

  it('checks quota against the converted archive size, not the JSON body', async function (ctx) {
    const result = await ctx.post(`/word-import/${ctx.importId}/project`, {
      name: 'Thesis',
    })
    expect(result).to.deep.equal({
      status: 422,
      body: { success: false, error: 'translated:storage_quota_exceeded' },
    })
    expect(ctx.createProject).not.toHaveBeenCalled()
    expect(ctx.StorageQuota.addToUsage).not.toHaveBeenCalled()

    // Import stays available if the user frees space and tries again
    ctx.StorageQuota.getStatus.mockResolvedValue({
      usedBytes: 40 * MB,
      limitBytes: 50 * MB,
    })
    const retry = await ctx.post(`/word-import/${ctx.importId}/project`, {
      name: 'Thesis',
    })
    expect(retry).to.deep.equal({
      status: 200,
      body: { project_id: 'project-1' },
    })
    expect(ctx.StorageQuota.addToUsage).toHaveBeenCalledWith(
      USER,
      ctx.archiveSize,
      50 * MB,
      expect.any(String)
    )
  })
})
