import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'
import _ from 'lodash'

const MODULE_PATH = '../../../../app/src/Features/Compile/CompileManager.mjs'

describe('CompileManager', function () {
  beforeEach(async function (ctx) {
    ctx.rateLimiter = {
      consume: sinon.stub().resolves(),
    }
    ctx.timer = {
      done: sinon.stub(),
    }
    ctx.Metrics = {
      Timer: sinon.stub().returns(ctx.timer),
      inc: sinon.stub(),
      prom: { Gauge: sinon.stub() },
    }

    ctx.project = {
      _id: 'project-id',
      owner_ref: 'owner-id',
      compiler: 'latex',
      rootDoc_id: 'mock-doc-id-1',
      imageName: 'mock-image-name',
      overleaf: { history: { id: 42 } },
      fromV1TemplateId: 1337,
      rootFolder: [
        {
          docs: [],
          files: [],
          folders: [],
        },
      ],
    }

    ctx.user = {
      _id: 'owner-id',
      features: { compileTimeout: 42, compileGroup: 'standard' },
      analyticsId: 'abc',
    }

    ctx.ProjectGetter = {
      promises: {
        getProject: sinon.stub().callsFake((projectId, projection) => {
          const result = { _id: ctx.project._id }
          for (const [field, v] of Object.entries(projection)) {
            if (v) {
              _.set(result, field, _.get(ctx.project, field))
            } else {
              _.unset(result, field)
            }
          }
          return result
        }),
      },
    }

    vi.doMock('@overleaf/settings', () => ({
      default: (ctx.settings = {
        apis: {
          clsi: {
            submissionCompileBackendClass: 'free',
            standardCompileBackendClass: 'free',
            priorityCompileBackendClass: 'premium',
          },
        },
        redis: { web: { host: '127.0.0.1', port: 42 } },
        rateLimit: { autoCompile: {} },
        compileQueue: { slots: 1, maxWaitMs: 60_000 },
      }),
    }))

    vi.doMock('../../../../app/src/infrastructure/RedisWrapper', () => ({
      default: {
        client: () =>
          (ctx.rclient = {
            auth() {},
          }),
      },
    }))

    vi.doMock(
      '../../../../app/src/Features/Project/ProjectRootDocManager',
      () => ({
        default: (ctx.ProjectRootDocManager = {
          promises: {},
        }),
      })
    )

    vi.doMock('../../../../app/src/Features/Project/ProjectGetter', () => ({
      default: ctx.ProjectGetter,
    }))

    vi.doMock('../../../../app/src/Features/User/UserGetter', () => ({
      default: (ctx.UserGetter = {
        promises: {
          getUser: sinon.stub().resolves(ctx.user),
        },
      }),
    }))

    vi.doMock('../../../../app/src/Features/Compile/ClsiManager', () => ({
      default: (ctx.ClsiManager = { promises: {} }),
    }))

    vi.doMock('../../../../app/src/infrastructure/RateLimiter.mjs', () => ({
      RateLimiter: sinon.stub().returns(ctx.rateLimiter),
    }))

    vi.doMock('@overleaf/metrics', () => ({
      default: ctx.Metrics,
    }))

    vi.doMock(
      '../../../../app/src/Features/Analytics/UserAnalyticsDataCache',
      () => ({
        default: (ctx.UserAnalyticsDataCache = {
          getAnalyticsId: sinon.stub().resolves('abc'),
        }),
      })
    )

    vi.doMock(
      '../../../../app/src/Features/SplitTests/SplitTestHandler',
      () => ({
        default: (ctx.SplitTestHandler = {
          promises: {},
        }),
      })
    )

    ctx.CompileManager = (await import(MODULE_PATH)).default
    ctx.project_id = 'mock-project-id-123'
    ctx.user_id = 'mock-user-id-123'
    ctx.callback = sinon.stub()
    ctx.limits = {
      timeout: 42,
      compileGroup: 'standard',
    }
  })

  describe('compile', function () {
    beforeEach(function (ctx) {
      ctx.CompileManager._checkIfRecentlyCompiled = sinon.stub().resolves(false)
      ctx.ProjectRootDocManager.promises.ensureRootDocumentIsValid = sinon
        .stub()
        .resolves({
          rootDocId: 'mock-root-doc-id-123',
          rootResourcePath: '/main.tex',
        })
      ctx.ClsiManager.promises.sendRequest = sinon.stub().resolves({
        status: (ctx.status = 'mock-status'),
        outputFiles: (ctx.outputFiles = []),
        clsiServerId: (ctx.output = 'mock output'),
      })
    })

    describe('successfully', function () {
      let result
      beforeEach(async function (ctx) {
        ctx.CompileManager._checkIfAutoCompileLimitHasBeenHit = async (
          isAutoCompile,
          compileGroup
        ) => true
        result = await ctx.CompileManager.promises.compile(
          ctx.project_id,
          ctx.user_id,
          {}
        )
      })

      it('should check the project has not been recently compiled', function (ctx) {
        ctx.CompileManager._checkIfRecentlyCompiled
          .calledWith(ctx.project_id, ctx.user_id)
          .should.equal(true)
      })

      it('should ensure that the root document is set', function (ctx) {
        ctx.ProjectRootDocManager.promises.ensureRootDocumentIsValid
          .calledWith(ctx.project_id)
          .should.equal(true)
      })

      it('should get the project compile limits', function (ctx) {
        ctx.UserGetter.promises.getUser
          .calledWith(ctx.project.owner_ref)
          .should.equal(true)
      })

      it('should run the compile with the compile limits', function (ctx) {
        ctx.ClsiManager.promises.sendRequest.should.have.been.calledWith(
          {
            _id: 'project-id',
            compiler: 'latex',
            fromV1TemplateId: 1337,
            imageName: 'mock-image-name',
            overleaf: { history: { id: 42 } },
            owner_ref: 'owner-id',
            rootDoc_id: 'mock-doc-id-1',
            rootFolder: [{ docs: [], files: [], folders: [] }],
          },
          ctx.project_id,
          ctx.user_id,
          {
            timeout: ctx.limits.timeout,
            compileGroup: 'standard',
            buildId: sinon.match(/[a-f0-9]+-[a-f0-9]+/),
            rootResourcePath: 'main.tex',
            rootDoc_id: 'mock-root-doc-id-123',
            compileBackendClass: 'free',
            ownerAnalyticsId: 'abc',
          }
        )
      })

      it('should resolve with the output', function (ctx) {
        expect(result).to.haveOwnProperty('status', ctx.status)
        expect(result).to.haveOwnProperty('clsiServerId', ctx.output)
        expect(result).to.haveOwnProperty('outputFiles', ctx.outputFiles)
      })

      it('should time the compile', function (ctx) {
        ctx.timer.done.called.should.equal(true)
      })
    })

    describe('with rootResourcePath given', function () {
      it('should not check the root doc', async function (ctx) {
        const { status } = await ctx.CompileManager.promises.compile(
          ctx.project_id,
          ctx.user_id,
          { rootResourcePath: 'main.tex' }
        )
        ctx.ClsiManager.promises.sendRequest.should.have.been.called
        status.should.equal('mock-status')

        ctx.ProjectRootDocManager.promises.ensureRootDocumentIsValid.should.not
          .have.been.called
      })
    })

    describe('without a root doc', function () {
      it('should return early', async function (ctx) {
        ctx.ProjectRootDocManager.promises.ensureRootDocumentIsValid.resolves()
        const { status, validationProblems } =
          await ctx.CompileManager.promises.compile(
            ctx.project_id,
            ctx.user_id,
            {}
          )
        status.should.equal('validation-problems')
        validationProblems.should.deep.equal({
          mainFile: 'no main file specified',
        })
      })
    })

    describe('when the project has been recently compiled', function () {
      it('should return', async function (ctx) {
        ctx.CompileManager._checkIfAutoCompileLimitHasBeenHit = async (
          isAutoCompile,
          compileGroup
        ) => true
        ctx.CompileManager._checkIfRecentlyCompiled = sinon
          .stub()
          .resolves(true)
        const { status } = await ctx.CompileManager.promises.compile(
          ctx.project_id,
          ctx.user_id,
          {}
        )
        status.should.equal('too-recently-compiled')
      })
    })

    describe('should check the rate limit', function () {
      it('should return', async function (ctx) {
        ctx.CompileManager._checkIfAutoCompileLimitHasBeenHit = sinon
          .stub()
          .resolves(false)
        const { status } = await ctx.CompileManager.promises.compile(
          ctx.project_id,
          ctx.user_id,
          {}
        )

        expect(status).to.equal('autocompile-backoff')
      })

      it('should return status autocompile-backoff when the group rate limit throws', async function (ctx) {
        ctx.CompileManager._checkIfAutoCompileLimitHasBeenHit = sinon
          .stub()
          .resolves(true)
        ctx.CompileManager._checkCompileGroupAutoCompileLimit = sinon
          .stub()
          .rejects(new Error('redis down'))
        const result = await ctx.CompileManager.promises.compile(
          ctx.project_id,
          ctx.user_id,
          { isAutoCompile: true }
        )

        expect(result).to.deep.equal({
          status: 'autocompile-backoff',
          outputFiles: [],
        })
      })
    })
  })

  describe('compile queue', function () {
    let finishFirstCompile

    beforeEach(function (ctx) {
      ctx.CompileManager._checkIfRecentlyCompiled = sinon.stub().resolves(false)
      ctx.CompileManager._checkIfAutoCompileLimitHasBeenHit = sinon
        .stub()
        .resolves(true)
      ctx.ProjectRootDocManager.promises.ensureRootDocumentIsValid = sinon
        .stub()
        .resolves({
          rootDocId: 'mock-root-doc-id-123',
          rootResourcePath: '/main.tex',
        })
      ctx.ClsiManager.promises.stopCompile = sinon.stub().resolves()
      ctx.ClsiManager.promises.sendRequest = sinon
        .stub()
        .resolves({ status: 'success', outputFiles: [] })
      ctx.ClsiManager.promises.sendRequest.onFirstCall().returns(
        new Promise(resolve => {
          finishFirstCompile = (status = 'success') =>
            resolve({ status, outputFiles: [] })
        })
      )
    })

    afterEach(function () {
      vi.useRealTimers()
    })

    async function startTwoCompiles(ctx, secondOptions = {}) {
      const first = ctx.CompileManager.promises.compile(
        'project-1',
        'user-1',
        {}
      )
      await vi.waitFor(() =>
        expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(1)
      )
      const second = ctx.CompileManager.promises.compile(
        'project-2',
        'user-2',
        secondOptions
      )
      await vi.waitFor(() =>
        expect(
          ctx.CompileManager.getCompileQueueStatus('project-2', 'user-2').state
        ).to.equal('waiting')
      )
      return { first, second }
    }

    it('waits for a free slot and compiles once the server is free', async function (ctx) {
      const { first, second } = await startTwoCompiles(ctx)
      expect(
        ctx.CompileManager.getCompileQueueStatus('project-2', 'user-2')
      ).to.include({ state: 'waiting', position: 1 })
      expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(1)

      finishFirstCompile()
      expect((await first).status).to.equal('success')
      expect((await second).status).to.equal('success')
      expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(2)
      expect(
        ctx.CompileManager.getCompileQueueStatus('project-2', 'user-2').state
      ).to.equal('idle')
    })

    function longestWaitMetric(ctx) {
      expect(ctx.Metrics.prom.Gauge.callCount).to.equal(1)
      const [{ name, collect }] = ctx.Metrics.prom.Gauge.firstCall.args
      expect(name).to.equal('compile_queue_longest_wait_seconds')
      const gauge = { set: sinon.stub() }
      collect.call(gauge)
      return gauge.set.firstCall.args[0]
    }

    it('reports how long the first compile has waited for a slot', async function (ctx) {
      expect(longestWaitMetric(ctx)).to.equal(0)
      const { first, second } = await startTwoCompiles(ctx)
      const now = Date.now()
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 90_000)
      const waited = longestWaitMetric(ctx)
      clock.mockRestore()
      expect(waited).to.be.within(90, 95)

      finishFirstCompile()
      await Promise.all([first, second])
      expect(longestWaitMetric(ctx)).to.equal(0)
    })

    it('does not count a wait for the own earlier compile while a slot is free', async function (ctx) {
      ctx.settings.compileQueue = { slots: 2, maxWaitMs: 60_000 }
      vi.resetModules()
      ctx.Metrics.prom.Gauge.resetHistory()
      const { _checkIfRecentlyCompiled, _checkIfAutoCompileLimitHasBeenHit } =
        ctx.CompileManager
      ctx.CompileManager = (await import(MODULE_PATH)).default
      Object.assign(ctx.CompileManager, {
        _checkIfRecentlyCompiled,
        _checkIfAutoCompileLimitHasBeenHit,
      })
      const first = ctx.CompileManager.promises.compile('p-1', 'user-1', {})
      await vi.waitFor(() =>
        expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(1)
      )
      const second = ctx.CompileManager.promises.compile('p-2', 'user-1', {})
      await vi.waitFor(() =>
        expect(
          ctx.CompileManager.getCompileQueueStatus('p-2', 'user-1').state
        ).to.equal('waiting')
      )
      const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 90_000)
      expect(longestWaitMetric(ctx)).to.equal(0)
      clock.mockRestore()
      finishFirstCompile()
      await Promise.all([first, second])
    })

    it('forgets the wait of a compile that is stopped', async function (ctx) {
      const { first, second } = await startTwoCompiles(ctx)
      await ctx.CompileManager.promises.stopCompile('project-2', 'user-2')
      await second
      const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 90_000)
      expect(longestWaitMetric(ctx)).to.equal(0)
      clock.mockRestore()
      finishFirstCompile()
      await first
    })

    it('cancels a waiting compile when it is stopped', async function (ctx) {
      const { first, second } = await startTwoCompiles(ctx)

      await ctx.CompileManager.promises.stopCompile('project-2', 'user-2')
      expect((await second).status).to.equal('terminated')
      expect(ctx.ClsiManager.promises.stopCompile.called).to.equal(false)

      finishFirstCompile()
      await first
      expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(1)
    })

    it('stops the shared compile when per-user compiles are disabled', async function (ctx) {
      ctx.settings.disablePerUserCompiles = true
      const compile = ctx.CompileManager.promises.compile(
        'project-1',
        'user-1',
        {}
      )
      await vi.waitFor(() =>
        expect(ctx.ClsiManager.promises.sendRequest.calledOnce).to.equal(true)
      )

      await ctx.CompileManager.promises.stopCompile('project-1', 'user-1')
      finishFirstCompile()
      await compile

      const compileUser = ctx.ClsiManager.promises.sendRequest.firstCall.args[2]
      expect(compileUser).to.be.undefined
      expect(ctx.ClsiManager.promises.stopCompile.firstCall.args[1]).to.equal(
        compileUser
      )
    })

    it('stops the requested build on a shared compiler and ignores a stale stop', async function (ctx) {
      ctx.settings.disablePerUserCompiles = true
      const compileId = 'current-request'
      const options = { compileId }
      const compile = ctx.CompileManager.promises.compile(
        'project-1',
        'user-1',
        options
      )
      await vi.waitFor(() =>
        sinon.assert.calledOnce(ctx.ClsiManager.promises.sendRequest)
      )

      const stop = id =>
        ctx.CompileManager.promises.stopCompile('project-1', 'user-1', id)
      try {
        expect(await stop('previous-request')).to.equal(false)
        expect(
          await ctx.CompileManager.promises.stopCompile(
            'project-1',
            'user-2',
            compileId
          )
        ).to.equal(false)
        sinon.assert.notCalled(ctx.ClsiManager.promises.stopCompile)
        expect(await stop(compileId)).to.equal(true)
        sinon.assert.calledWith(
          ctx.ClsiManager.promises.stopCompile,
          'project-1',
          undefined,
          sinon.match.has('buildId', options.buildId)
        )
      } finally {
        finishFirstCompile()
        await compile
      }
      expect(await stop(compileId)).to.equal(false)
    })

    it('ends a running and a queued compile for a deleted project', async function (ctx) {
      ctx.ClsiManager.promises.stopCompile.callsFake(async () => {
        finishFirstCompile('terminated')
      })
      const first = ctx.CompileManager.promises.compile('project-1', 'user-1')
      await vi.waitFor(() =>
        sinon.assert.calledOnce(ctx.ClsiManager.promises.sendRequest)
      )
      const second = ctx.CompileManager.promises.compile('project-1', 'user-2')
      await vi.waitFor(() => {
        expect(
          ctx.CompileManager.getCompileQueueStatus('project-1', 'user-2').state
        ).to.equal('waiting')
      })

      try {
        ctx.CompileManager.stopProjectCompiles('project-1')
        expect((await second).status).to.equal('terminated')
        sinon.assert.calledOnce(ctx.ClsiManager.promises.stopCompile)
        expect((await first).status).to.equal('terminated')
        sinon.assert.calledOnce(ctx.ClsiManager.promises.sendRequest)
      } finally {
        finishFirstCompile()
        await first
      }
    })

    it('ends a compile when deletion removes the project during main file lookup', async function (ctx) {
      const lookup = Promise.withResolvers()
      const started = Promise.withResolvers()
      ctx.ProjectRootDocManager.promises.ensureRootDocumentIsValid.callsFake(
        () => {
          started.resolve()
          return lookup.promise
        }
      )

      const compile = ctx.CompileManager.promises.compile('project-1', 'user-1')
      await started.promise
      ctx.CompileManager.stopProjectCompiles('project-1')
      lookup.reject(new Error('project not found'))

      expect(await compile).to.deep.equal({
        status: 'terminated',
        outputFiles: [],
      })
      sinon.assert.notCalled(ctx.ClsiManager.promises.sendRequest)
    })

    it('does not use the compile rate limit after the connection has closed', async function (ctx) {
      const result = await ctx.CompileManager.promises.compile(
        'project-1',
        'user-1',
        {},
        { signal: AbortSignal.abort() }
      )

      expect(result.status).to.equal('terminated')
      sinon.assert.notCalled(ctx.CompileManager._checkIfRecentlyCompiled)
    })

    it('stops a queued compile by ID while another tab keeps compiling', async function (ctx) {
      const first = ctx.CompileManager.promises.compile('project-1', 'user-1', {
        compileId: 'running',
      })
      await vi.waitFor(() =>
        sinon.assert.calledOnce(ctx.ClsiManager.promises.sendRequest)
      )
      const second = ctx.CompileManager.promises.compile(
        'project-1',
        'user-1',
        {
          compileId: 'waiting',
        }
      )
      try {
        await vi.waitFor(() =>
          expect(
            ctx.CompileManager.getCompileQueueStatus('project-1', 'user-1')
              .state
          ).to.equal('waiting')
        )
        expect(
          await ctx.CompileManager.promises.stopCompile(
            'project-1',
            'user-1',
            'waiting'
          )
        ).to.equal(true)
        expect((await second).status).to.equal('terminated')
        sinon.assert.notCalled(ctx.ClsiManager.promises.stopCompile)
      } finally {
        finishFirstCompile()
        await Promise.all([first, second])
      }
    })

    it('leaves the queue when the request is aborted', async function (ctx) {
      const first = ctx.CompileManager.promises.compile(
        'project-1',
        'user-1',
        {}
      )
      await vi.waitFor(() =>
        expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(1)
      )
      const abortController = new AbortController()
      const second = ctx.CompileManager.promises.compile(
        'project-2',
        'user-2',
        {},
        { signal: abortController.signal }
      )
      await vi.waitFor(() =>
        expect(
          ctx.CompileManager.getCompileQueueStatus('project-2', 'user-2').state
        ).to.equal('waiting')
      )

      abortController.abort()
      expect((await second).status).to.equal('terminated')
      finishFirstCompile()
      await first
      expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(1)
    })

    describe('when the browser goes away while the compile runs', function () {
      let abortController

      async function startAndLeave(ctx) {
        abortController = new AbortController()
        const compile = ctx.CompileManager.promises.compile(
          'project-1',
          'user-1',
          {},
          { signal: abortController.signal }
        )
        await vi.waitFor(() =>
          expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(1)
        )
        abortController.abort()
        return compile
      }

      it('stops the compile, and the next one of the same user runs', async function (ctx) {
        ctx.ClsiManager.promises.stopCompile.callsFake(async () =>
          finishFirstCompile()
        )
        await startAndLeave(ctx)
        expect(
          ctx.ClsiManager.promises.stopCompile
        ).to.have.been.calledOnceWith('project-1', 'user-1')
        const next = await ctx.CompileManager.promises.compile(
          'project-2',
          'user-1',
          {}
        )
        expect(next.status).to.equal('success')
      })

      it('stops it again when it had not started yet', async function (ctx) {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        ctx.ClsiManager.promises.stopCompile
          .onSecondCall()
          .callsFake(async () => finishFirstCompile())
        ctx.ClsiManager.promises.stopCompile.onFirstCall().rejects(new Error())
        const compile = startAndLeave(ctx)
        await vi.waitFor(() => expect(vi.getTimerCount()).to.be.above(0))
        await vi.advanceTimersByTimeAsync(5000)
        await compile
        expect(ctx.ClsiManager.promises.stopCompile.callCount).to.equal(2)
      })

      it('leaves a finished compile alone', async function (ctx) {
        abortController = new AbortController()
        ctx.ClsiManager.promises.sendRequest
          .onFirstCall()
          .resolves({ status: 'success', outputFiles: [] })
        await ctx.CompileManager.promises.compile(
          'project-1',
          'user-1',
          {},
          { signal: abortController.signal }
        )
        abortController.abort()
        expect(ctx.ClsiManager.promises.stopCompile.called).to.equal(false)
      })

      it('waits for the stop of the abandoned build before starting the next compile before starting the next compile', async function (ctx) {
        let finishStop
        ctx.ClsiManager.promises.stopCompile.returns(
          new Promise(resolve => {
            finishStop = resolve
          })
        )
        const first = startAndLeave(ctx)
        await vi.waitFor(() =>
          expect(ctx.ClsiManager.promises.stopCompile.callCount).to.equal(1)
        )
        const second = ctx.CompileManager.promises.compile(
          'project-1',
          'user-1',
          {}
        )
        await vi.waitFor(() =>
          expect(
            ctx.CompileManager.getCompileQueueStatus('project-1', 'user-1')
              .state
          ).to.equal('waiting')
        )
        finishFirstCompile()
        await new Promise(resolve => setTimeout(resolve, 20))
        expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(1)
        sinon.assert.calledOnceWithExactly(
          ctx.ClsiManager.promises.stopCompile,
          'project-1',
          'user-1',
          sinon.match({
            buildId:
              ctx.ClsiManager.promises.sendRequest.firstCall.args[3].buildId,
          })
        )
        expect(
          ctx.ClsiManager.promises.sendRequest.firstCall.args[4]?.signal
            ?.aborted
        ).to.equal(true)
        finishStop()
        await first
        expect((await second).status).to.equal('success')
        expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(2)
      })
    })

    it('stops the running compile when a second tab waits with one', async function (ctx) {
      const first = ctx.CompileManager.promises.compile(
        'project-1',
        'user-1',
        {}
      )
      await vi.waitFor(() =>
        expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(1)
      )
      const second = ctx.CompileManager.promises.compile(
        'project-1',
        'user-1',
        {}
      )
      await vi.waitFor(() =>
        expect(
          ctx.CompileManager.getCompileQueueStatus('project-1', 'user-1').state
        ).to.equal('waiting')
      )
      await ctx.CompileManager.promises.stopCompile('project-1', 'user-1')
      expect((await second).status).to.equal('terminated')
      expect(ctx.ClsiManager.promises.stopCompile).to.have.been.calledWith(
        'project-1',
        'user-1'
      )
      finishFirstCompile()
      await first
    })

    it('reports a busy server when a requested compile waits too long', async function (ctx) {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { first, second } = await startTwoCompiles(ctx)

      vi.advanceTimersByTime(60_000)
      expect((await second).status).to.equal('unavailable')
      finishFirstCompile()
      await first
    })

    it('backs off an auto-compile that waits too long', async function (ctx) {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { first, second } = await startTwoCompiles(ctx, {
        isAutoCompile: true,
      })

      vi.advanceTimersByTime(60_000)
      expect((await second).status).to.equal('autocompile-backoff')
      finishFirstCompile()
      await first
    })

    it('lets the user promote their waiting auto-compile', async function (ctx) {
      const { first, second } = await startTwoCompiles(ctx, {
        isAutoCompile: true,
      })
      expect(
        ctx.CompileManager.getCompileQueueStatus('project-2', 'user-2')
          .isAutoCompile
      ).to.equal(true)

      expect(
        ctx.CompileManager.promoteQueuedCompile('project-2', 'user-2')
      ).to.equal(true)
      expect(
        ctx.CompileManager.getCompileQueueStatus('project-2', 'user-2')
          .isAutoCompile
      ).to.equal(false)

      finishFirstCompile()
      await first
      expect((await second).status).to.equal('success')
    })
  })

  describe('taking turns', function () {
    let finishFirstCompile

    beforeEach(async function (ctx) {
      // compiles are paused after 50 ms while someone waits
      ctx.settings.compileQueue = { slots: 1, maxWaitMs: 60_000, turnMs: 50 }
      vi.resetModules()
      ctx.CompileManager = (await import(MODULE_PATH)).default
      ctx.CompileManager._checkIfRecentlyCompiled = sinon.stub().resolves(false)
      ctx.CompileManager._checkIfAutoCompileLimitHasBeenHit = sinon
        .stub()
        .resolves(true)
      ctx.ProjectRootDocManager.promises.ensureRootDocumentIsValid = sinon
        .stub()
        .resolves({
          rootDocId: 'mock-root-doc-id-123',
          rootResourcePath: '/main.tex',
        })
      ctx.ClsiManager.promises.suspendCompile = sinon.stub().resolves()
      ctx.ClsiManager.promises.resumeCompile = sinon.stub().resolves()
      ctx.ClsiManager.promises.stopCompile = sinon.stub().resolves()
      ctx.ClsiManager.promises.sendRequest = sinon
        .stub()
        .resolves({ status: 'success', outputFiles: [] })
      ctx.ClsiManager.promises.sendRequest.onFirstCall().returns(
        new Promise(resolve => {
          finishFirstCompile = () =>
            resolve({ status: 'success', outputFiles: [] })
        })
      )
    })

    async function startCompileThatRuns(ctx) {
      const compile = ctx.CompileManager.promises.compile(
        'project-1',
        'user-1',
        {}
      )
      await vi.waitFor(() =>
        expect(ctx.ClsiManager.promises.sendRequest.callCount).to.equal(1)
      )
      return { compile }
    }

    it('pauses a running compile on the CLSI while another one waits', async function (ctx) {
      const { compile: first } = await startCompileThatRuns(ctx)
      const second = ctx.CompileManager.promises.compile(
        'project-2',
        'user-2',
        {}
      )

      expect((await second).status).to.equal('success')
      const { buildId } = ctx.ClsiManager.promises.sendRequest.firstCall.args[3]
      expect(buildId).to.be.a('string')
      expect(
        ctx.ClsiManager.promises.suspendCompile
      ).to.have.been.calledWithMatch('project-1', 'user-1', {
        compileGroup: 'standard',
        buildId,
      })

      // the free slot goes back to the paused compile
      await vi.waitFor(() =>
        expect(ctx.ClsiManager.promises.resumeCompile.callCount).to.equal(1)
      )
      expect(
        ctx.ClsiManager.promises.resumeCompile
      ).to.have.been.calledWithMatch('project-1', 'user-1', { buildId })
      expect(
        ctx.CompileManager.getCompileQueueStatus('project-1', 'user-1').state
      ).to.equal('running')
      finishFirstCompile()
      expect((await first).status).to.equal('success')
    })

    it('stops a paused compile on the CLSI', async function (ctx) {
      // only the first compile can be paused, so it stays paused while the
      // second one runs
      ctx.ClsiManager.promises.suspendCompile = sinon
        .stub()
        .callsFake(projectId =>
          projectId === 'project-1'
            ? Promise.resolve()
            : Promise.reject(new Error('not running'))
        )
      let finishSecondCompile
      ctx.ClsiManager.promises.sendRequest.onSecondCall().returns(
        new Promise(resolve => {
          finishSecondCompile = () =>
            resolve({ status: 'success', outputFiles: [] })
        })
      )
      const { compile: first } = await startCompileThatRuns(ctx)
      const second = ctx.CompileManager.promises.compile(
        'project-2',
        'user-2',
        {}
      )
      await vi.waitFor(() =>
        expect(
          ctx.CompileManager.getCompileQueueStatus('project-1', 'user-1').paused
        ).to.equal(true)
      )

      await ctx.CompileManager.promises.stopCompile('project-1', 'user-1')
      expect(ctx.ClsiManager.promises.stopCompile).to.have.been.calledWith(
        'project-1',
        'user-1'
      )

      finishFirstCompile()
      finishSecondCompile()
      await Promise.all([first, second])
    })
  })

  describe('getProjectCompileLimits', function () {
    beforeEach(async function (ctx) {
      ctx.features = {
        compileTimeout: (ctx.timeout = 42),
        compileGroup: (ctx.group = 'priority'),
      }
      ctx.ProjectGetter.promises.getProject = sinon
        .stub()
        .resolves(
          (ctx.project = { owner_ref: (ctx.owner_id = 'owner-id-123') })
        )
      ctx.UserGetter.promises.getUser = sinon
        .stub()
        .resolves((ctx.user = { features: ctx.features, analyticsId: 'abc' }))
      try {
        const result =
          await ctx.CompileManager.promises.getProjectCompileLimits(
            ctx.project_id
          )
        ctx.callback(null, result)
      } catch (error) {
        ctx.callback(error)
      }
    })

    it('should look up the owner of the project', function (ctx) {
      ctx.ProjectGetter.promises.getProject
        .calledWith(ctx.project_id, { owner_ref: 1, fromV1TemplateId: 1 })
        .should.equal(true)
    })

    it("should look up the owner's features", function (ctx) {
      ctx.UserGetter.promises.getUser
        .calledWith(ctx.project.owner_ref, {
          _id: 1,
          alphaProgram: 1,
          analyticsId: 1,
          betaProgram: 1,
          features: 1,
        })
        .should.equal(true)
    })

    it('should return the limits', function (ctx) {
      ctx.callback
        .calledWith(null, {
          timeout: ctx.timeout,
          compileGroup: ctx.group,
          compileBackendClass: 'premium',
          ownerAnalyticsId: 'abc',
        })
        .should.equal(true)
    })
  })

  describe('compileBackendClass', function () {
    beforeEach(function (ctx) {
      ctx.features = {
        compileTimeout: 42,
        compileGroup: 'standard',
      }
      ctx.ProjectGetter.promises.getProject = sinon
        .stub()
        .resolves({ owner_ref: 'owner-id-123' })
      ctx.UserGetter.promises.getUser = sinon
        .stub()
        .resolves({ features: ctx.features, analyticsId: 'abc' })
    })

    describe('with priority compile', function () {
      beforeEach(function (ctx) {
        ctx.features.compileGroup = 'priority'
      })
      it('should return the default class', async function (ctx) {
        const { compileBackendClass } =
          await ctx.CompileManager.promises.getProjectCompileLimits(
            ctx.project_id
          )
        expect(compileBackendClass).to.equal('premium')
      })
    })
  })

  describe('deleteAuxFiles', function () {
    let result

    beforeEach(async function (ctx) {
      ctx.CompileManager.promises.getProjectCompileLimits = sinon
        .stub()
        .resolves((ctx.limits = { compileGroup: 'mock-compile-group' }))
      ctx.ClsiManager.promises.deleteAuxFiles = sinon.stub().resolves('test')
      result = await ctx.CompileManager.promises.deleteAuxFiles(
        ctx.project_id,
        ctx.user_id
      )
    })

    it('should look up the compile group to use', function (ctx) {
      ctx.CompileManager.promises.getProjectCompileLimits
        .calledWith(ctx.project_id)
        .should.equal(true)
    })

    it('should delete the aux files', function (ctx) {
      ctx.ClsiManager.promises.deleteAuxFiles
        .calledWith(ctx.project_id, ctx.user_id, ctx.limits)
        .should.equal(true)
    })

    it('should resolve', function () {
      expect(result).not.to.be.undefined
    })
  })

  describe('_checkIfRecentlyCompiled', function () {
    describe('when the key exists in redis', function () {
      let result

      beforeEach(async function (ctx) {
        ctx.rclient.set = sinon.stub().resolves(null)
        result = await ctx.CompileManager._checkIfRecentlyCompiled(
          ctx.project_id,
          ctx.user_id
        )
      })

      it('should try to set the key', function (ctx) {
        ctx.rclient.set
          .calledWith(
            `compile:${ctx.project_id}:${ctx.user_id}`,
            true,
            'EX',
            ctx.CompileManager.COMPILE_DELAY,
            'NX'
          )
          .should.equal(true)
      })

      it('should resolve with true', function () {
        result.should.equal(true)
      })
    })

    describe('when the key does not exist in redis', function () {
      let result

      beforeEach(async function (ctx) {
        ctx.rclient.set = sinon.stub().resolves('OK')
        result = await ctx.CompileManager._checkIfRecentlyCompiled(
          ctx.project_id,
          ctx.user_id
        )
      })

      it('should try to set the key', function (ctx) {
        ctx.rclient.set
          .calledWith(
            `compile:${ctx.project_id}:${ctx.user_id}`,
            true,
            'EX',
            ctx.CompileManager.COMPILE_DELAY,
            'NX'
          )
          .should.equal(true)
      })

      it('should resolve with false', function () {
        result.should.equal(false)
      })
    })
  })

  describe('_checkIfAutoCompileLimitHasBeenHit', function () {
    it('should be able to compile if it is not an autocompile', async function (ctx) {
      const canCompile =
        await ctx.CompileManager._checkIfAutoCompileLimitHasBeenHit(
          false,
          'everyone'
        )
      expect(canCompile).to.equal(true)
    })

    it('should be able to compile if rate limit has remaining', async function (ctx) {
      const canCompile =
        await ctx.CompileManager._checkIfAutoCompileLimitHasBeenHit(
          true,
          'everyone'
        )

      expect(ctx.rateLimiter.consume).to.have.been.calledWith('global')
      expect(canCompile).to.equal(true)
    })

    it('should be not able to compile if rate limit has no remianing', async function (ctx) {
      ctx.rateLimiter.consume.rejects({ remainingPoints: 0 })
      const canCompile =
        await ctx.CompileManager._checkIfAutoCompileLimitHasBeenHit(
          true,
          'everyone'
        )

      expect(canCompile).to.equal(false)
    })

    it('should return false if there is an error in the rate limit', async function (ctx) {
      ctx.rateLimiter.consume.rejects(new Error('BOOM!'))
      const canCompile =
        await ctx.CompileManager._checkIfAutoCompileLimitHasBeenHit(
          true,
          'everyone'
        )

      expect(canCompile).to.equal(false)
    })
  })

  describe('wordCount', function () {
    let result
    const wordCount = 1

    beforeEach(async function (ctx) {
      ctx.CompileManager.promises.getProjectCompileLimits = sinon
        .stub()
        .resolves((ctx.limits = { compileGroup: 'mock-compile-group' }))
      ctx.ClsiManager.promises.wordCount = sinon.stub().resolves(wordCount)
      result = await ctx.CompileManager.promises.wordCount(
        ctx.project_id,
        ctx.user_id,
        false,
        undefined,
        'main.tex'
      )
    })

    it('should look up the compile group to use', function (ctx) {
      ctx.CompileManager.promises.getProjectCompileLimits
        .calledWith(ctx.project_id)
        .should.equal(true)
    })

    it('should call wordCount for project', function (ctx) {
      ctx.ClsiManager.promises.wordCount
        .calledWith(ctx.project_id, ctx.user_id, false, ctx.limits)
        .should.equal(true)
    })

    it('should pass the root doc path from the client through', function (ctx) {
      expect(ctx.ClsiManager.promises.wordCount.lastCall.args[5]).to.deep.equal(
        {
          rootResourcePath: 'main.tex',
        }
      )
    })

    it('should not look the root doc up itself', function (ctx) {
      expect(ctx.ProjectRootDocManager.promises.ensureRootDocumentIsValid).not
        .to.exist
    })

    it('should resolve with the wordCount from the ClsiManager', function () {
      expect(result).to.equal(wordCount)
    })
  })
})
