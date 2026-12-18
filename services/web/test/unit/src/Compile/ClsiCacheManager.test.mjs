import { beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'
import { RequestFailedError } from '@overleaf/fetch-utils'

const MODULE_PATH = '../../../../app/src/Features/Compile/ClsiCacheManager.mjs'

describe('ClsiCacheManager', function () {
  beforeEach(async function (ctx) {
    ctx.projectId = '507f191e810c19729de860ea'
    ctx.userId = '507f191e810c19729de860eb'
    ctx.editorId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    ctx.buildId = '18fbe9e7564-30dcb2f71250c690'
    ctx.clsiCacheShard = 'cache-shard-1'

    ctx.ClsiCacheHandler = {
      TIMEOUT: 4000,
      getLatestOutputFile: sinon.stub(),
      getEgressLabel: sinon.stub().returns('output.overleaf.json'),
    }
    ctx.DocumentUpdaterHandler = {
      promises: {
        getProjectLastUpdatedAt: sinon.stub().resolves(new Date(1000)),
      },
    }
    ctx.ProjectGetter = {
      promises: {
        getProject: sinon.stub().resolves({
          lastUpdated: new Date(1000),
          imageName: 'texlive:2025.1',
          compiler: 'pdflatex',
        }),
      },
    }
    ctx.UserGetter = { promises: { getUserFeatures: sinon.stub() } }
    ctx.ClsiManager = {
      collectGlobalBlobsFromRawSnapshot: sinon.stub(),
      _finaliseRequest: sinon.stub(),
      promises: {
        sendExternalRequest: sinon.stub(),
        deleteAuxFiles: sinon.stub(),
      },
    }
    ctx.ClsiCookieManager = {
      promises: { getServerId: sinon.stub() },
    }
    ctx.FetchUtils = {
      fetchJson: sinon.stub(),
      RequestFailedError,
    }
    ctx.Settings = {
      apis: {
        clsi: { backendGroupName: 'clsi' },
        clsiCache: {
          instances: [{ url: 'http://cache', shard: 'cache-shard-1' }],
        },
      },
    }

    vi.doMock('@overleaf/settings', () => ({ default: ctx.Settings }))
    vi.doMock('@overleaf/fetch-utils', () => ctx.FetchUtils)
    vi.doMock(
      '../../../../app/src/Features/Compile/ClsiCacheHandler.mjs',
      () => ({
        default: ctx.ClsiCacheHandler,
      })
    )
    vi.doMock(
      '../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler.mjs',
      () => ({
        default: ctx.DocumentUpdaterHandler,
      })
    )
    vi.doMock('../../../../app/src/Features/Project/ProjectGetter.mjs', () => ({
      default: ctx.ProjectGetter,
    }))
    vi.doMock('../../../../app/src/Features/User/UserGetter.mjs', () => ({
      default: ctx.UserGetter,
    }))
    vi.doMock('../../../../app/src/Features/Compile/ClsiManager.mjs', () => ({
      default: ctx.ClsiManager,
    }))
    vi.doMock(
      '../../../../app/src/Features/Compile/ClsiCookieManager.mjs',
      () => ({
        default: () => ctx.ClsiCookieManager,
      })
    )
    vi.doMock('../../../../app/src/infrastructure/Features.mjs', () => ({
      default: { hasFeature: sinon.stub().returns(true) },
    }))
    vi.doMock('../../../../app/src/infrastructure/mongodb.mjs', () => ({
      ObjectId: sinon.stub(),
    }))

    ctx.ClsiCacheManager = (await import(MODULE_PATH)).default
  })

  describe('buildCachedOutputFiles', function () {
    it('rewrites output.log to compile-log URLs while keeping PDF and other files unchanged', function (ctx) {
      const ranges = [{ start: 0, end: 100, hash: 'abc' }]
      const outputFiles = ctx.ClsiCacheManager.buildCachedOutputFiles({
        projectId: ctx.projectId,
        userId: ctx.userId,
        editorId: ctx.editorId,
        buildId: ctx.buildId,
        allFiles: [
          'output.overleaf.json',
          'output.tar.gz',
          'output.pdf',
          'output.log',
          'some.blg',
        ],
        clsiServerId: ctx.clsiCacheShard,
        clsiCacheShard: ctx.clsiCacheShard,
        size: 1234,
        ranges,
        contentId: 'content-1',
      })

      expect(outputFiles).to.deep.equal([
        {
          url: `/project/${ctx.projectId}/user/${ctx.userId}/build/${ctx.editorId}-${ctx.buildId}/output/output.pdf`,
          downloadURL: `/download/project/${ctx.projectId}/build/${ctx.editorId}-${ctx.buildId}/output/cached/output.pdf`,
          build: ctx.buildId,
          path: 'output.pdf',
          type: 'pdf',
          size: 1234,
          editorId: ctx.editorId,
        },
        {
          url: `/project/${ctx.projectId}/user/${ctx.userId}/build/${ctx.editorId}-${ctx.buildId}/compile-log`,
          downloadURL: `/download/project/${ctx.projectId}/build/${ctx.editorId}-${ctx.buildId}/output/cached/compile-log`,
          build: ctx.buildId,
          path: 'output.log',
          type: 'log',
        },
        {
          url: `/project/${ctx.projectId}/user/${ctx.userId}/build/${ctx.editorId}-${ctx.buildId}/output/some.blg`,
          downloadURL: `/download/project/${ctx.projectId}/build/${ctx.editorId}-${ctx.buildId}/output/cached/some.blg`,
          build: ctx.buildId,
          path: 'some.blg',
          type: 'blg',
        },
      ])
    })

    it('preserves the PDF caching URL when clsiServerId differs from clsiCacheShard and omits userId when absent', function (ctx) {
      const ranges = [{ start: 0, end: 100, hash: 'abc' }]
      const outputFiles = ctx.ClsiCacheManager.buildCachedOutputFiles({
        projectId: ctx.projectId,
        userId: null,
        editorId: ctx.editorId,
        buildId: ctx.buildId,
        allFiles: ['output.pdf', 'output.log', 'output.aux'],
        clsiServerId: 'clsi-vm-1',
        clsiCacheShard: ctx.clsiCacheShard,
        size: 1234,
        ranges,
        contentId: 'content-1',
      })

      expect(outputFiles).to.deep.equal([
        {
          url: `/project/${ctx.projectId}/build/${ctx.buildId}/output/output.pdf`,
          downloadURL: `/download/project/${ctx.projectId}/build/${ctx.editorId}-${ctx.buildId}/output/cached/output.pdf`,
          build: ctx.buildId,
          path: 'output.pdf',
          type: 'pdf',
          size: 1234,
          editorId: ctx.editorId,
          ranges,
          contentId: 'content-1',
        },
        {
          url: `/project/${ctx.projectId}/build/${ctx.editorId}-${ctx.buildId}/compile-log`,
          downloadURL: `/download/project/${ctx.projectId}/build/${ctx.editorId}-${ctx.buildId}/output/cached/compile-log`,
          build: ctx.buildId,
          path: 'output.log',
          type: 'log',
        },
        {
          url: `/project/${ctx.projectId}/build/${ctx.editorId}-${ctx.buildId}/output/output.aux`,
          downloadURL: `/download/project/${ctx.projectId}/build/${ctx.editorId}-${ctx.buildId}/output/cached/output.aux`,
          build: ctx.buildId,
          path: 'output.aux',
          type: 'aux',
        },
      ])
    })
  })

  describe('getLatestCompileResult', function () {
    it('returns cached outputFiles with compile-log alias URLs for output.log', async function (ctx) {
      ctx.ClsiCacheHandler.getLatestOutputFile.resolves({
        location: `http://cache/project/${ctx.projectId}/user/${ctx.userId}/build/${ctx.editorId}-${ctx.buildId}/output/output.overleaf.json`,
        lastModified: new Date(2000),
        zone: 'a',
        shard: ctx.clsiCacheShard,
        size: 50,
        allFiles: ['output.overleaf.json', 'output.pdf', 'output.log'],
      })
      ctx.FetchUtils.fetchJson.resolves({
        ranges: [],
        contentId: 'content-1',
        clsiServerId: ctx.clsiCacheShard,
        compileGroup: 'priority',
        size: 999,
        options: { imageName: 'texlive:2025.1', compiler: 'pdflatex' },
        stats: {},
        timings: {},
      })

      const result = await ctx.ClsiCacheManager.getLatestCompileResult(
        ctx.projectId,
        ctx.userId
      )

      expect(
        result.outputFiles.find(f => f.path === 'output.log')
      ).to.deep.equal({
        url: `/project/${ctx.projectId}/user/${ctx.userId}/build/${ctx.editorId}-${ctx.buildId}/compile-log`,
        downloadURL: `/download/project/${ctx.projectId}/build/${ctx.editorId}-${ctx.buildId}/output/cached/compile-log`,
        build: ctx.buildId,
        path: 'output.log',
        type: 'log',
      })
      expect(
        result.outputFiles.find(f => f.path === 'output.pdf')
      ).to.deep.include({
        url: `/project/${ctx.projectId}/user/${ctx.userId}/build/${ctx.editorId}-${ctx.buildId}/output/output.pdf`,
        downloadURL: `/download/project/${ctx.projectId}/build/${ctx.editorId}-${ctx.buildId}/output/cached/output.pdf`,
      })
    })
  })
})
