import { vi, expect, describe, beforeEach, it } from 'vitest'
import fs from 'node:fs'
import Path from 'node:path'
import sinon from 'sinon'
import Metrics from '../../../app/js/Metrics.js'

const MODULE_PATH = Path.join(
  import.meta.dirname,
  '../../../app/js/CompileManager'
)

describe('CompileManager', () => {
  beforeEach(async ctx => {
    ctx.projectId = 'project-id-123'
    ctx.userId = '1234'
    ctx.resources = 'mock-resources'
    ctx.outputFiles = [
      {
        path: 'output.log',
        type: 'log',
      },
      {
        path: 'output.pdf',
        type: 'pdf',
      },
    ]
    ctx.buildFiles = [
      {
        path: 'output.log',
        type: 'log',
        build: '1234-5678',
      },
      {
        path: 'output.pdf',
        type: 'pdf',
        build: '1234-5678',
      },
    ]
    ctx.buildId = '00000000000-0000000000000000'
    ctx.commandOutput = 'Dummy output'
    ctx.compileBaseDir = '/compile/dir'
    ctx.outputBaseDir = '/output/dir'
    ctx.compileDir = `${ctx.compileBaseDir}/${ctx.projectId}-${ctx.userId}`
    ctx.outputDir = `${ctx.outputBaseDir}/${ctx.projectId}-${ctx.userId}`

    ctx.LatexRunner = {
      isRunning: sinon.stub().returns(false),
      promises: {
        runLatex: sinon.stub().resolves({}),
        killLatex: sinon.stub().resolves(),
        killLatexNow: sinon.stub().resolves(),
        suspendLatex: sinon.stub().resolves(),
        resumeLatex: sinon.stub().resolves(),
      },
    }
    ctx.ResourceWriter = {
      promises: {
        syncResourcesToDisk: sinon.stub().resolves(ctx.resources),
      },
    }
    ctx.OutputFileFinder = {
      promises: {
        findOutputFiles: sinon.stub().resolves({
          outputFiles: ctx.outputFiles,
          allEntries: ctx.outputFiles.map(f => f.path).concat(['main.tex']),
        }),
      },
    }
    ctx.OutputCacheManager = {
      BUILD_REGEX: /^[0-9a-f]+-[0-9a-f]+$/,
      CACHE_SUBDIR: 'generated-files',
      promises: {
        queueDirOperation: sinon.stub().callsArg(1),
        saveOutputFiles: sinon
          .stub()
          .resolves({ outputFiles: ctx.buildFiles, buildId: ctx.buildId }),
      },
    }
    ctx.Settings = {
      path: {
        compilesDir: ctx.compileBaseDir,
        outputDir: ctx.outputBaseDir,
        synctexBaseDir: sinon.stub(),
      },
      clsi: {
        docker: {
          image: 'SOMEIMAGE',
        },
      },
    }
    ctx.Settings.path.synctexBaseDir
      .withArgs(`${ctx.projectId}-${ctx.userId}`)
      .returns(ctx.compileDir)
    ctx.child_process = {
      exec: sinon.stub(),
      execFile: sinon.stub().yields(),
    }
    ctx.CommandRunner = {
      canRunSyncTeXInOutputDir: sinon.stub().returns(false),
      promises: {
        run: sinon.stub().callsFake((_1, _2, _3, _4, _5, _6, compileGroup) => {
          if (compileGroup === 'synctex' || compileGroup === 'synctex-output') {
            return Promise.resolve({ stdout: ctx.commandOutput })
          } else {
            return Promise.resolve({
              stdout: 'Encoding: ascii\nWords in text: 2',
            })
          }
        }),
      },
    }
    ctx.DraftModeManager = {
      promises: {
        injectDraftMode: sinon.stub().resolves(),
      },
    }
    ctx.TikzManager = {
      promises: {
        checkMainFile: sinon.stub().resolves(false),
      },
    }
    ctx.BblManager = {
      promises: {
        copyReadyMadeBbl: sinon.stub().resolves(),
      },
    }
    ctx.lock = {
      release: sinon.stub(),
      waitForRelease: sinon.stub().resolves(),
    }
    ctx.LockManager = {
      acquire: sinon.stub().returns(ctx.lock),
      getExistingLock: sinon.stub().returns(ctx.lock),
    }
    ctx.SynctexOutputParser = {
      parseViewOutput: sinon.stub(),
      parseEditOutput: sinon.stub(),
    }

    ctx.dirStats = {
      isDirectory: sinon.stub().returns(true),
    }
    ctx.fileStats = {
      isFile: sinon.stub().returns(true),
    }
    ctx.fsPromises = {
      lstat: sinon.stub(),
      stat: sinon.stub(),
      readFile: sinon.stub(),
      mkdir: sinon.stub().resolves(),
      rm: sinon.stub().resolves(),
      unlink: sinon.stub().resolves(),
      rmdir: sinon.stub().resolves(),
      open: sinon
        .stub()
        .rejects(Object.assign(new Error('not found'), { code: 'ENOENT' })),
    }
    ctx.fsPromises.lstat.withArgs(ctx.compileDir).resolves(ctx.dirStats)
    // no chapter compile came before
    ctx.fsPromises.readFile
      .withArgs(Path.join(ctx.compileDir, 'output.chapter'), 'utf8')
      .rejects(Object.assign(new Error('not found'), { code: 'ENOENT' }))
    ctx.fsPromises.stat
      .withArgs(Path.join(ctx.compileDir, 'output.synctex.gz'))
      .resolves(ctx.fileStats)

    ctx.CLSICacheHandler = {
      notifyCLSICacheAboutBuild: sinon.stub(),
      downloadLatestCompileCache: sinon.stub().resolves(),
      downloadOutputDotSynctexFromCompileCache: sinon.stub().resolves(),
    }

    ctx.HistoryResourceWriter = {
      syncResourcesToDisk: sinon.stub().resolves({
        resourceList: ctx.resources,
        baseHistoryVersion: undefined,
      }),
      saveSlowPngList: sinon.stub().resolves(),
    }

    ctx.Png2Pdf = {
      isEnabled: sinon.stub().returns(true),
    }

    ctx.LatexMetrics = { enableLatexMkMetrics: sinon.stub() }

    ctx.StatsManager = { sampleRequest: sinon.stub().returns(false) }

    vi.doMock('../../../app/js/LatexRunner', () => ({
      default: ctx.LatexRunner,
    }))

    ctx.sizeWatch = { exceeded: false, stop: sinon.stub() }
    ctx.CompileDirGuard = {
      promises: {
        removeSpecialFiles: sinon.stub().resolves(0),
        resetOversized: sinon.stub().resolves(),
        explainInLog: sinon.stub().resolves(),
      },
      watchSize: sinon.stub().returns(ctx.sizeWatch),
    }
    vi.doMock('../../../app/js/CompileDirGuard', () => ({
      default: ctx.CompileDirGuard,
    }))

    vi.doMock('../../../app/js/ResourceWriter', () => ({
      default: ctx.ResourceWriter,
    }))

    vi.doMock('../../../app/js/OutputFileFinder', () => ({
      default: ctx.OutputFileFinder,
    }))

    vi.doMock('../../../app/js/OutputCacheManager', () => ({
      default: ctx.OutputCacheManager,
    }))

    vi.doMock('@overleaf/settings', () => ({
      default: ctx.Settings,
    }))

    ctx.logger = {
      debug: sinon.stub(),
      info: sinon.stub(),
      warn: sinon.stub(),
      error: sinon.stub(),
    }
    vi.doMock('@overleaf/logger', () => ({
      default: ctx.logger,
    }))

    vi.doMock('@overleaf/metrics', () => ({
      default: {
        inc: sinon.stub(),
        timing: sinon.stub(),
        gauge: sinon.stub(),
        Timer: sinon.stub().returns({ done: sinon.stub() }),
      },
    }))

    vi.doMock('child_process', () => ({
      default: ctx.child_process,
    }))

    vi.doMock('../../../app/js/CommandRunner', () => ({
      default: ctx.CommandRunner,
    }))

    vi.doMock('../../../app/js/DraftModeManager', () => ({
      default: ctx.DraftModeManager,
    }))

    vi.doMock('../../../app/js/TikzManager', () => ({
      default: ctx.TikzManager,
    }))

    vi.doMock('../../../app/js/BblManager', () => ({
      default: ctx.BblManager,
    }))

    vi.doMock('../../../app/js/LockManager', () => ({
      default: ctx.LockManager,
    }))

    vi.doMock('../../../app/js/SynctexOutputParser', () => ({
      default: ctx.SynctexOutputParser,
    }))

    vi.doMock('fs/promises', () => ({
      default: ctx.fsPromises,
    }))

    vi.doMock('../../../app/js/CLSICacheHandler', () => ({
      default: ctx.CLSICacheHandler,
    }))

    vi.doMock(
      '../../../app/js/HistoryResourceWriter',
      () => ctx.HistoryResourceWriter
    )

    vi.doMock('../../../app/js/Png2Pdf', () => ({
      default: ctx.Png2Pdf,
    }))

    vi.doMock('../../../app/js/LatexMetrics', () => ({
      default: ctx.LatexMetrics,
    }))

    vi.doMock('../../../app/js/StatsManager', () => ({
      default: ctx.StatsManager,
    }))

    vi.doMock('../../../app/js/Metrics', () => ({
      default: Metrics,
    }))

    ctx.CompileManager = (await import(MODULE_PATH)).default
  })

  describe('doCompileWithLock', () => {
    beforeEach(ctx => {
      ctx.request = {
        resources: ctx.resources,
        rootResourcePath: (ctx.rootResourcePath = 'main.tex'),
        project_id: ctx.projectId,
        user_id: ctx.userId,
        compiler: (ctx.compiler = 'pdflatex'),
        timeout: (ctx.timeout = 42000),
        imageName: (ctx.image = 'example.com/image'),
        flags: (ctx.flags = ['-file-line-error']),
        compileGroup: (ctx.compileGroup = 'compile-group'),
        stopOnFirstError: false,
        metricsOpts: {
          path: 'clsi-perf',
          method: 'minimal',
          compile: 'initial',
        },
      }
      ctx.env = {
        OVERLEAF_PROJECT_ID: ctx.projectId,
      }
    })

    it('ignores a delayed stop for an earlier build while a new build runs', async ctx => {
      const { promise: running, resolve: finish } = Promise.withResolvers()
      ctx.request.buildId = ctx.buildId
      ctx.LatexRunner.promises.runLatex.returns(running)
      const compile = ctx.CompileManager.promises.doCompileWithLock(
        ctx.request,
        {},
        {}
      )
      try {
        await vi.waitFor(() =>
          sinon.assert.calledOnce(ctx.LatexRunner.promises.runLatex)
        )
        ctx.LatexRunner.isRunning.returns(true)
        await ctx.CompileManager.promises.stopCompile(
          ctx.projectId,
          ctx.userId,
          '00000000000-0000000000000001'
        )
        sinon.assert.notCalled(ctx.LatexRunner.promises.killLatex)
        await ctx.CompileManager.promises.stopCompile(
          ctx.projectId,
          ctx.userId,
          ctx.buildId
        )
        sinon.assert.calledOnceWithExactly(
          ctx.LatexRunner.promises.killLatex,
          `${ctx.projectId}-${ctx.userId}`
        )
      } finally {
        finish({})
        await compile
      }
    })

    it('stops the build before starting LaTeX if resource sync is in progress', async ctx => {
      const syncing = Promise.withResolvers()
      const synced = Promise.withResolvers()
      const released = Promise.withResolvers()
      ctx.lock.release.callsFake(released.resolve)
      ctx.lock.waitForRelease.returns(released.promise)
      ctx.request.buildId = ctx.buildId
      ctx.ResourceWriter.promises.syncResourcesToDisk.callsFake(() => {
        syncing.resolve()
        return synced.promise
      })
      const compile = ctx.CompileManager.promises.doCompileWithLock(
        ctx.request,
        {},
        {}
      )
      const result = compile.catch(err => err)

      await syncing.promise
      const stopped = ctx.CompileManager.promises.stopCompile(
        ctx.projectId,
        ctx.userId,
        ctx.buildId
      )
      synced.resolve(ctx.resources)
      await stopped

      expect(await result).to.have.property('terminated', true)
      sinon.assert.notCalled(ctx.LatexRunner.promises.runLatex)
      sinon.assert.calledOnce(ctx.lock.release)
    })

    describe('when the project is locked', () => {
      beforeEach(async ctx => {
        const error = new Error('locked')
        ctx.LockManager.acquire.throws(error)
        await expect(
          ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        ).to.be.rejectedWith(error)
      })

      it('leaves the compile directory alone', ctx => {
        expect(ctx.fsPromises.mkdir).not.to.have.been.called
      })

      it('should not run LaTeX', ctx => {
        expect(ctx.LatexRunner.promises.runLatex).not.to.have.been.called
      })
    })

    describe('normally', () => {
      beforeEach(async ctx => {
        ctx.result = await ctx.CompileManager.promises.doCompileWithLock(
          ctx.request,
          {},
          {}
        )
      })

      it('should ensure that the compile directory exists', ctx => {
        expect(ctx.fsPromises.mkdir).to.have.been.calledWith(ctx.compileDir, {
          recursive: true,
        })
      })

      it('should write the resources to disk', ctx => {
        expect(
          ctx.ResourceWriter.promises.syncResourcesToDisk
        ).to.have.been.calledWith(ctx.request, ctx.compileDir)
      })

      it('should run LaTeX', ctx => {
        expect(ctx.LatexRunner.promises.runLatex).to.have.been.calledWith(
          `${ctx.projectId}-${ctx.userId}`,
          {
            directory: ctx.compileDir,
            mainFile: ctx.rootResourcePath,
            compiler: ctx.compiler,
            timeout: ctx.timeout,
            image: ctx.image,
            flags: ctx.flags,
            environment: ctx.env,
            compileGroup: ctx.compileGroup,
            stopOnFirstError: ctx.request.stopOnFirstError,
            includeOnly: ctx.request.includeOnly,
            forceRebuild: false,
            stats: sinon.match.object,
            timings: sinon.match.object,
          }
        )
      })

      it('should find the output files', ctx => {
        expect(
          ctx.OutputFileFinder.promises.findOutputFiles
        ).to.have.been.calledWith(ctx.resources, ctx.compileDir)
      })

      it('should return the output files', ctx => {
        expect(ctx.result.outputFiles).to.equal(ctx.buildFiles)
      })

      it('should not inject draft mode by default', ctx => {
        expect(ctx.DraftModeManager.promises.injectDraftMode).not.to.have.been
          .called
      })
    })

    describe('with performance metric collection', () => {
      it('should enable latexmk metrics when sampleRequest returns true', async ctx => {
        ctx.StatsManager.sampleRequest.returns(true)
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(ctx.LatexMetrics.enableLatexMkMetrics).to.have.been.calledWith(
          sinon.match.object
        )
      })

      it('should enable latexmk metrics when sampleRequest returns false', async ctx => {
        ctx.StatsManager.sampleRequest.returns(false)
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(ctx.LatexMetrics.enableLatexMkMetrics).to.have.been.calledWith(
          sinon.match.object
        )
      })

      it('should enable latexmk metrics when sampleRequest returns undefined', async ctx => {
        ctx.StatsManager.sampleRequest.returns(undefined)
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(ctx.LatexMetrics.enableLatexMkMetrics).to.have.been.calledWith(
          sinon.match.object
        )
      })
    })

    describe('chapter compiles', () => {
      beforeEach(ctx => {
        ctx.marker = Path.join(ctx.compileDir, 'output.chapter')
        ctx.fsPromises.writeFile = sinon.stub().resolves()
      })

      const forceRebuild = ctx =>
        ctx.LatexRunner.promises.runLatex.firstCall.args[1].forceRebuild

      // what LatexRunner records when latexmk reports errors
      const failLatex = ctx =>
        ctx.LatexRunner.promises.runLatex.callsFake(async (name, opts) => {
          opts.stats['latexmk-errors'] = 1
          return {}
        })

      it('should not rebuild a whole-document compile after another', async ctx => {
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(forceRebuild(ctx)).to.equal(false)
        expect(ctx.fsPromises.writeFile).not.to.have.been.called
        expect(ctx.fsPromises.unlink).not.to.have.been.calledWith(ctx.marker)
      })

      it('should rebuild and write the marker after a whole-document compile', async ctx => {
        ctx.request.includeOnly = 'chapters/two'
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(forceRebuild(ctx)).to.equal(true)
        expect(ctx.fsPromises.writeFile).to.have.been.calledWith(
          ctx.marker,
          'chapters/two'
        )
      })

      it('should not rebuild when the chapter is the same as last time', async ctx => {
        ctx.request.includeOnly = 'chapters/two'
        ctx.fsPromises.readFile
          .withArgs(ctx.marker, 'utf8')
          .resolves('chapters/two')
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(forceRebuild(ctx)).to.equal(false)
        expect(ctx.fsPromises.writeFile).not.to.have.been.called
      })

      it('should rebuild when the chapter changes', async ctx => {
        ctx.request.includeOnly = 'chapters/three'
        ctx.fsPromises.readFile
          .withArgs(ctx.marker, 'utf8')
          .resolves('chapters/two')
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(forceRebuild(ctx)).to.equal(true)
        expect(ctx.fsPromises.writeFile).to.have.been.calledWith(
          ctx.marker,
          'chapters/three'
        )
      })

      it('should rebuild and remove the marker when going back to the whole document', async ctx => {
        ctx.fsPromises.readFile
          .withArgs(ctx.marker, 'utf8')
          .resolves('chapters/two')
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(forceRebuild(ctx)).to.equal(true)
        expect(ctx.fsPromises.unlink).to.have.been.calledWith(ctx.marker)
      })

      it('should keep the marker when the whole-document compile fails, so the next one rebuilds', async ctx => {
        ctx.fsPromises.readFile
          .withArgs(ctx.marker, 'utf8')
          .resolves('chapters/two')
        failLatex(ctx)
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(forceRebuild(ctx)).to.equal(true)
        expect(ctx.fsPromises.unlink).not.to.have.been.calledWith(ctx.marker)
      })

      it('should keep the old marker when a chapter compile fails, so the next one rebuilds', async ctx => {
        ctx.request.includeOnly = 'chapters/three'
        ctx.fsPromises.readFile
          .withArgs(ctx.marker, 'utf8')
          .resolves('chapters/two')
        failLatex(ctx)
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(forceRebuild(ctx)).to.equal(true)
        expect(ctx.fsPromises.writeFile).not.to.have.been.called
      })
    })

    describe('with draft mode', () => {
      beforeEach(async ctx => {
        ctx.request.draft = true
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
      })

      it('should inject the draft mode header', ctx => {
        expect(
          ctx.DraftModeManager.promises.injectDraftMode
        ).to.have.been.calledWith(ctx.compileDir + '/' + ctx.rootResourcePath)
      })
    })

    describe('with the enableCheckpoint option', () => {
      beforeEach(ctx => {
        ctx.baseImage = 'example.com/texlive-full:2025.1'
        ctx.checkpointingImage = `${ctx.baseImage}.checkpointing`
        ctx.request.imageName = ctx.baseImage
        ctx.request.enableCheckpoint = true
        ctx.Settings.clsi.docker.allowedImages = [
          ctx.baseImage,
          ctx.checkpointingImage,
        ]
      })

      it('should compile on the checkpointing variant of the image', async ctx => {
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        const { image, environment } =
          ctx.LatexRunner.promises.runLatex.args[0][1]
        expect(image).to.equal(ctx.checkpointingImage)
        expect(environment).to.have.property('ENABLE_CHECKPOINT', '1')
      })

      it('should log an error and compile on the base image when there is no checkpointing variant', async ctx => {
        ctx.Settings.clsi.docker.allowedImages = [ctx.baseImage]
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        const { image, environment } =
          ctx.LatexRunner.promises.runLatex.args[0][1]
        expect(image).to.equal(ctx.baseImage)
        expect(environment).to.not.have.property('ENABLE_CHECKPOINT')
        expect(ctx.logger.error).to.have.been.calledWith(
          sinon.match({ imageName: ctx.baseImage })
        )
      })

      it('should log an error and compile on the base image when there is no allow list', async ctx => {
        delete ctx.Settings.clsi.docker.allowedImages
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        const { image, environment } =
          ctx.LatexRunner.promises.runLatex.args[0][1]
        expect(image).to.equal(ctx.baseImage)
        expect(environment).to.not.have.property('ENABLE_CHECKPOINT')
        expect(ctx.logger.error).to.have.been.called
      })

      it('should log an error and compile without an image when none is requested', async ctx => {
        delete ctx.request.imageName
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        const { image, environment } =
          ctx.LatexRunner.promises.runLatex.args[0][1]
        expect(image).to.be.undefined
        expect(environment).to.not.have.property('ENABLE_CHECKPOINT')
        expect(ctx.logger.error).to.have.been.called
      })
    })

    describe('without the enableCheckpoint option', () => {
      beforeEach(async ctx => {
        ctx.request.imageName = 'example.com/texlive-full:2025.1'
        ctx.Settings.clsi.docker.allowedImages = [
          'example.com/texlive-full:2025.1',
          'example.com/texlive-full:2025.1.checkpointing',
        ]
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
      })

      it('should not enable checkpointing or change the image', ctx => {
        const { image, environment } =
          ctx.LatexRunner.promises.runLatex.args[0][1]
        expect(image).to.equal('example.com/texlive-full:2025.1')
        expect(environment).to.not.have.property('ENABLE_CHECKPOINT')
      })
    })

    describe('with a check option', () => {
      beforeEach(async ctx => {
        ctx.request.check = 'error'
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
      })

      it('should run chktex', ctx => {
        expect(ctx.LatexRunner.promises.runLatex).to.have.been.calledWith(
          `${ctx.projectId}-${ctx.userId}`,
          {
            directory: ctx.compileDir,
            mainFile: ctx.rootResourcePath,
            compiler: ctx.compiler,
            timeout: ctx.timeout,
            image: ctx.image,
            flags: ctx.flags,
            environment: {
              CHKTEX_OPTIONS: '-nall -e9 -e10 -w15 -w16',
              CHKTEX_EXIT_ON_ERROR: 1,
              CHKTEX_ULIMIT_OPTIONS: '-t 5 -v 64000',
              OVERLEAF_PROJECT_ID: ctx.projectId,
            },
            compileGroup: ctx.compileGroup,
            stopOnFirstError: ctx.request.stopOnFirstError,
            includeOnly: ctx.request.includeOnly,
            forceRebuild: false,
            stats: sinon.match.object,
            timings: sinon.match.object,
          }
        )
      })
    })

    describe('with a knitr file and check options', () => {
      beforeEach(async ctx => {
        ctx.request.rootResourcePath = 'main.Rtex'
        ctx.request.check = 'error'
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
      })

      it('should not run chktex', ctx => {
        expect(ctx.LatexRunner.promises.runLatex).to.have.been.calledWith(
          `${ctx.projectId}-${ctx.userId}`,
          {
            directory: ctx.compileDir,
            mainFile: 'main.Rtex',
            compiler: ctx.compiler,
            timeout: ctx.timeout,
            image: ctx.image,
            flags: ctx.flags,
            environment: ctx.env,
            compileGroup: ctx.compileGroup,
            stopOnFirstError: ctx.request.stopOnFirstError,
            includeOnly: ctx.request.includeOnly,
            forceRebuild: false,
            stats: sinon.match.object,
            timings: sinon.match.object,
          }
        )
      })
    })

    describe('what a document leaves in its directory', () => {
      const lastCallBefore = (first, second) =>
        first.lastCall.calledBefore(second.firstCall)

      it('is checked before the resources are written, and after the run', async ctx => {
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        const { removeSpecialFiles } = ctx.CompileDirGuard.promises
        sinon.assert.calledTwice(removeSpecialFiles)
        sinon.assert.alwaysCalledWithExactly(removeSpecialFiles, ctx.compileDir)
        sinon.assert.callOrder(
          removeSpecialFiles,
          ctx.ResourceWriter.promises.syncResourcesToDisk,
          ctx.LatexRunner.promises.runLatex,
          removeSpecialFiles,
          ctx.OutputFileFinder.promises.findOutputFiles
        )
      })

      it('is checked before files from the history are written', async ctx => {
        ctx.request.isCompileFromHistory = true
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        sinon.assert.callOrder(
          ctx.CompileDirGuard.promises.removeSpecialFiles,
          ctx.HistoryResourceWriter.syncResourcesToDisk
        )
      })

      it('copies a ready-made .bbl file on history compiles too', async ctx => {
        ctx.request.isCompileFromHistory = true
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        sinon.assert.calledOnceWithExactly(
          ctx.BblManager.promises.copyReadyMadeBbl,
          ctx.compileDir,
          ctx.request.rootResourcePath,
          ctx.resources
        )
        sinon.assert.callOrder(
          ctx.HistoryResourceWriter.syncResourcesToDisk,
          ctx.BblManager.promises.copyReadyMadeBbl,
          ctx.LatexRunner.promises.runLatex
        )
      })

      it('is checked after a compile that failed', async ctx => {
        const error = Object.assign(new Error('timeout'), { timedout: true })
        ctx.LatexRunner.promises.runLatex.rejects(error)
        await expect(
          ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        ).to.be.rejectedWith(error)
        const { removeSpecialFiles } = ctx.CompileDirGuard.promises
        sinon.assert.calledTwice(removeSpecialFiles)
        sinon.assert.calledOnce(ctx.sizeWatch.stop)
        expect(
          lastCallBefore(
            removeSpecialFiles,
            ctx.OutputFileFinder.promises.findOutputFiles
          )
        ).to.equal(true)
      })

      it('stops the compile if the check fails', async ctx => {
        const error = new Error('EACCES')
        ctx.CompileDirGuard.promises.removeSpecialFiles.rejects(error)
        await expect(
          ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        ).to.be.rejectedWith(error)
        sinon.assert.notCalled(ctx.ResourceWriter.promises.syncResourcesToDisk)
      })
    })

    describe('when the compile takes too much disk space', () => {
      beforeEach(ctx => {
        ctx.Settings.maxCompileDirMB = 1024
        ctx.LatexRunner.promises.runLatex.callsFake(async () => {
          ctx.sizeWatch.exceeded = true
          const [, , stopCompile] = ctx.CompileDirGuard.watchSize.firstCall.args
          await stopCompile()
          throw Object.assign(new Error('terminated'), { terminated: true })
        })
      })

      it('ends like a compile with an error, with only the log left', async ctx => {
        const stats = {}
        const result = await ctx.CompileManager.promises.doCompileWithLock(
          ctx.request,
          stats,
          {}
        )
        const maxBytes = 1024 * 1024 * 1024
        sinon.assert.calledOnceWithExactly(
          ctx.CompileDirGuard.watchSize,
          ctx.compileDir,
          maxBytes,
          sinon.match.func
        )
        sinon.assert.calledOnceWithExactly(
          ctx.LatexRunner.promises.killLatexNow,
          `${ctx.projectId}-${ctx.userId}`
        )
        sinon.assert.calledOnceWithExactly(
          ctx.CompileDirGuard.promises.resetOversized,
          ctx.compileDir,
          maxBytes
        )
        expect(stats['latexmk-errors']).to.equal(1)
        expect(result.outputFiles).to.equal(ctx.buildFiles)
      })
    })

    describe('when the compile runs out of memory', () => {
      const memoryLimitReached = 1536 * 1024 * 1024
      const reason =
        'Compile stopped, it ran out of memory (it may use 1536 MB).'

      it('says so in the log when TeX was ended', async ctx => {
        ctx.LatexRunner.promises.runLatex.resolves({ memoryLimitReached })
        const stats = {}
        const result = await ctx.CompileManager.promises.doCompileWithLock(
          ctx.request,
          stats,
          {}
        )
        sinon.assert.calledOnceWithExactly(
          ctx.CompileDirGuard.promises.explainInLog,
          ctx.compileDir,
          reason
        )
        expect(stats['latexmk-errors']).to.equal(1)
        expect(result.outputFiles).to.equal(ctx.buildFiles)
      })

      it('does not say that the user stopped it when latexmk was ended', async ctx => {
        ctx.LatexRunner.promises.runLatex.rejects(
          Object.assign(new Error('terminated'), {
            terminated: true,
            memoryLimitReached,
          })
        )
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        sinon.assert.calledOnceWithExactly(
          ctx.CompileDirGuard.promises.explainInLog,
          ctx.compileDir,
          reason
        )
      })

      it('clears the compile directory when a compile was killed for its memory', async ctx => {
        ctx.LatexRunner.promises.runLatex.rejects(
          Object.assign(new Error('terminated'), {
            terminated: true,
            memoryLimitReached,
          })
        )
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        for (const { path } of ctx.buildFiles) {
          expect(ctx.fsPromises.unlink).to.have.been.calledWith(
            ctx.compileDir + '/' + path
          )
        }
        expect(ctx.fsPromises.unlink).to.have.been.calledWith(
          ctx.compileDir + '/main.tex'
        )
        expect(ctx.fsPromises.rmdir).to.have.been.calledWith(ctx.compileDir)
      })

      it('clears the compile directory when TeX was ended for its memory without exit 137', async ctx => {
        ctx.LatexRunner.promises.runLatex.resolves({ memoryLimitReached })
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        for (const { path } of ctx.buildFiles) {
          expect(ctx.fsPromises.unlink).to.have.been.calledWith(
            ctx.compileDir + '/' + path
          )
        }
        expect(ctx.fsPromises.unlink).to.have.been.calledWith(
          ctx.compileDir + '/main.tex'
        )
        expect(ctx.fsPromises.rmdir).to.have.been.calledWith(ctx.compileDir)
      })
    })

    describe('when the main file has a name that TeX cannot read', () => {
      const stat = ctx =>
        ctx.fsPromises.stat.withArgs(Path.join(ctx.compileDir, 'output.pdf'))

      for (const name of ['a$b.tex', '100%.tex', 'a~b.tex', 'a"b.tex']) {
        it(`gives the reason in the log for ${name}`, async ctx => {
          stat(ctx).rejects(
            Object.assign(new Error('not found'), { code: 'ENOENT' })
          )
          ctx.request.rootResourcePath = `chapters/${name}`
          await ctx.CompileManager.promises.doCompileWithLock(
            ctx.request,
            {},
            {}
          )
          sinon.assert.calledOnceWithExactly(
            ctx.CompileDirGuard.promises.explainInLog,
            ctx.compileDir,
            sinon.match(`a main file with the name ${name}. Rename it`)
          )
        })
      }

      it('adds nothing when there is a PDF', async ctx => {
        stat(ctx).resolves({})
        ctx.request.rootResourcePath = 'a~b.tex'
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        sinon.assert.notCalled(ctx.CompileDirGuard.promises.explainInLog)
      })

      it('adds nothing for a folder with such a name', async ctx => {
        stat(ctx).rejects(
          Object.assign(new Error('not found'), { code: 'ENOENT' })
        )
        ctx.request.rootResourcePath = '100% done/main.tex'
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        sinon.assert.notCalled(ctx.CompileDirGuard.promises.explainInLog)
      })
    })

    describe('when the compile times out', () => {
      beforeEach(async ctx => {
        const error = new Error('timed out!')
        error.timedout = true
        ctx.LatexRunner.promises.runLatex.rejects(error)
        await expect(
          ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        ).to.be.rejected
      })

      it('should clear the compile directory', ctx => {
        for (const { path } of ctx.buildFiles) {
          expect(ctx.fsPromises.unlink).to.have.been.calledWith(
            ctx.compileDir + '/' + path
          )
        }
        expect(ctx.fsPromises.unlink).to.have.been.calledWith(
          ctx.compileDir + '/main.tex'
        )
        expect(ctx.fsPromises.rmdir).to.have.been.calledWith(ctx.compileDir)
      })
    })

    describe('when the compile is manually stopped', () => {
      beforeEach(async ctx => {
        const error = new Error('terminated!')
        error.terminated = true
        ctx.LatexRunner.promises.runLatex.rejects(error)
        await expect(
          ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        ).to.be.rejected
      })

      it('should clear the compile directory', ctx => {
        for (const { path } of ctx.buildFiles) {
          expect(ctx.fsPromises.unlink).to.have.been.calledWith(
            ctx.compileDir + '/' + path
          )
        }
        expect(ctx.fsPromises.unlink).to.have.been.calledWith(
          ctx.compileDir + '/main.tex'
        )
        expect(ctx.fsPromises.rmdir).to.have.been.calledWith(ctx.compileDir)
      })
    })

    describe('when the compile was stopped gracefully', () => {
      beforeEach(async ctx => {
        const error = new Error('timed out!')
        error.timedout = true
        error.stoppedCleanly = true
        ctx.LatexRunner.promises.runLatex.rejects(error)
        await expect(
          ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        ).to.be.rejected
      })

      it('should keep the compile directory for the next compile', ctx => {
        expect(ctx.fsPromises.rmdir).not.to.have.been.calledWith(ctx.compileDir)
        expect(ctx.fsPromises.unlink).not.to.have.been.calledWith(
          ctx.compileDir + '/main.tex'
        )
      })
    })

    describe('when a compile left a PDF', () => {
      function pdfEnding(ctx, text) {
        const tail = Buffer.from(text)
        ctx.fsPromises.open.resolves({
          stat: sinon.stub().resolves({ size: 5000 }),
          read: sinon.stub().callsFake(({ buffer }) => {
            tail.copy(buffer, buffer.length - tail.length)
            return { buffer }
          }),
          close: sinon.stub().resolves(),
        })
      }

      async function stopCompile(ctx) {
        const error = new Error('terminated!')
        error.terminated = true
        error.stoppedCleanly = true
        ctx.LatexRunner.promises.runLatex.rejects(error)
        await expect(
          ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        ).to.be.rejected
      }

      it('keeps a finished PDF', async ctx => {
        pdfEnding(ctx, 'startxref\n12345\n%%EOF\n')
        await stopCompile(ctx)
        expect(ctx.fsPromises.rm).not.to.have.been.calledWith(
          ctx.compileDir + '/output.pdf'
        )
      })

      it('removes a PDF that TeX did not finish', async ctx => {
        pdfEnding(ctx, '/Length 42 >>\nstream\n')
        await stopCompile(ctx)
        expect(ctx.fsPromises.rm).to.have.been.calledWith(
          ctx.compileDir + '/output.pdf',
          { force: true }
        )
      })

      it('removes a stub PDF left by a compile that exited normally', async ctx => {
        pdfEnding(ctx, '%PDF-1.7\n')
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(ctx.fsPromises.rm).to.have.been.calledWith(
          ctx.compileDir + '/output.pdf',
          { force: true }
        )
      })

      it('keeps a finished PDF after a compile that exited normally', async ctx => {
        pdfEnding(ctx, 'startxref\n12345\n%%EOF\n')
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(ctx.fsPromises.rm).not.to.have.been.calledWith(
          ctx.compileDir + '/output.pdf'
        )
      })

      it('keeps a PDF it could not read', async ctx => {
        ctx.fsPromises.open.rejects(
          Object.assign(new Error('EACCES'), { code: 'EACCES' })
        )
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(ctx.fsPromises.rm).not.to.have.been.calledWith(
          ctx.compileDir + '/output.pdf'
        )
      })

      it('removes an empty PDF', async ctx => {
        ctx.fsPromises.open.resolves({
          stat: sinon.stub().resolves({ size: 0 }),
          read: sinon.stub().callsFake(({ buffer }) => ({ buffer })),
          close: sinon.stub().resolves(),
        })
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(ctx.fsPromises.rm).to.have.been.calledWith(
          ctx.compileDir + '/output.pdf',
          { force: true }
        )
      })

      it('removes nothing when the compile wrote no PDF', async ctx => {
        // fsPromises.open rejects with ENOENT unless a test gives it a PDF
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(ctx.fsPromises.rm).not.to.have.been.calledWith(
          ctx.compileDir + '/output.pdf'
        )
        expect(ctx.OutputFileFinder.promises.findOutputFiles).to.have.been
          .called
      })

      it('removes an unfinished PDF before it collects the output files', async ctx => {
        const removePdf = ctx.fsPromises.rm.withArgs(
          ctx.compileDir + '/output.pdf',
          { force: true }
        )
        pdfEnding(ctx, '%PDF-1.7\n')
        await ctx.CompileManager.promises.doCompileWithLock(ctx.request, {}, {})
        expect(removePdf).to.have.been.calledBefore(
          ctx.OutputFileFinder.promises.findOutputFiles
        )
      })

      it('removes an unfinished PDF of a stopped compile before it collects the output files', async ctx => {
        const removePdf = ctx.fsPromises.rm.withArgs(
          ctx.compileDir + '/output.pdf',
          { force: true }
        )
        pdfEnding(ctx, '/Length 42 >>\nstream\n')
        await stopCompile(ctx)
        expect(removePdf).to.have.been.calledBefore(
          ctx.OutputFileFinder.promises.findOutputFiles
        )
      })

      describe('with the bytes of a real four-page PDF', () => {
        const pdf = fs.readFileSync(
          Path.join(
            import.meta.dirname,
            '../../acceptance/fixtures/examples/multibib_bibliography/output.pdf'
          )
        )

        function pdfBytes(ctx, bytes) {
          ctx.fsPromises.open.resolves({
            stat: sinon.stub().resolves({ size: bytes.length }),
            read: sinon.stub().callsFake(({ buffer, position }) => {
              bytes.copy(buffer, 0, position, position + buffer.length)
              return { buffer }
            }),
            close: sinon.stub().resolves(),
          })
        }

        async function compile(ctx) {
          await ctx.CompileManager.promises.doCompileWithLock(
            ctx.request,
            {},
            {}
          )
        }

        it('keeps the whole PDF', async ctx => {
          pdfBytes(ctx, pdf)
          await compile(ctx)
          expect(ctx.fsPromises.rm).not.to.have.been.calledWith(
            ctx.compileDir + '/output.pdf'
          )
        })

        it('removes the PDF cut off halfway', async ctx => {
          pdfBytes(ctx, pdf.subarray(0, pdf.length / 2))
          await compile(ctx)
          expect(ctx.fsPromises.rm).to.have.been.calledWith(
            ctx.compileDir + '/output.pdf',
            { force: true }
          )
        })

        it('removes the PDF cut off just before its end marker', async ctx => {
          pdfBytes(ctx, pdf.subarray(0, pdf.lastIndexOf('%%EOF')))
          await compile(ctx)
          expect(ctx.fsPromises.rm).to.have.been.calledWith(
            ctx.compileDir + '/output.pdf',
            { force: true }
          )
        })

        it('keeps the PDF of a stopped compile that TeX finished', async ctx => {
          pdfBytes(ctx, pdf)
          await stopCompile(ctx)
          expect(ctx.fsPromises.rm).not.to.have.been.calledWith(
            ctx.compileDir + '/output.pdf'
          )
        })
      })
    })

    describe('with slow pngs from latexmk metrics', () => {
      beforeEach(ctx => {
        ctx.request.isCompileFromHistory = true
        ctx.request.png2pdf = true
      })

      it('should save the slow png list for the next compile', async ctx => {
        const stats = {
          latexmk: {
            'latexmk-png-slow': ['images/alpha.png', 'images/palette.png'],
          },
        }

        await ctx.CompileManager.promises.doCompileWithLock(
          ctx.request,
          stats,
          {}
        )

        expect(
          ctx.HistoryResourceWriter.saveSlowPngList
        ).to.have.been.calledWith(`${ctx.projectId}-${ctx.userId}`, [
          'images/alpha.png',
          'images/palette.png',
        ])
      })

      it('should not fail compile when saving the slow png list fails', async ctx => {
        ctx.HistoryResourceWriter.saveSlowPngList.rejects(
          new Error('save failed')
        )

        await expect(
          ctx.CompileManager.promises.doCompileWithLock(
            ctx.request,
            { latexmk: { 'latexmk-png-slow': ['images/alpha.png'] } },
            {}
          )
        ).to.be.fulfilled
      })
    })
  })

  describe('suspendCompile and resumeCompile', () => {
    for (const method of ['suspendCompile', 'resumeCompile']) {
      it(`${method} refuses a request for an earlier build`, async ctx => {
        ctx.lock.buildId = ctx.buildId
        await expect(
          ctx.CompileManager.promises[method](
            ctx.projectId,
            ctx.userId,
            '00000000000-0000000000000001'
          )
        ).to.be.rejectedWith('no running compile')
        sinon.assert.notCalled(ctx.LatexRunner.promises.suspendLatex)
        sinon.assert.notCalled(ctx.LatexRunner.promises.resumeLatex)
      })
    }

    it('pause and resume the running compile', async ctx => {
      await ctx.CompileManager.promises.suspendCompile(
        ctx.projectId,
        ctx.userId
      )
      expect(ctx.LatexRunner.promises.suspendLatex).to.have.been.calledWith(
        `${ctx.projectId}-${ctx.userId}`
      )
      await ctx.CompileManager.promises.resumeCompile(ctx.projectId, ctx.userId)
      expect(ctx.LatexRunner.promises.resumeLatex).to.have.been.calledWith(
        `${ctx.projectId}-${ctx.userId}`
      )
    })
  })

  describe('clearProject', () => {
    it('should clear the compile directory', async ctx => {
      await ctx.CompileManager.promises.clearProject(ctx.projectId, ctx.userId)

      expect(ctx.fsPromises.rm).to.have.been.calledWith(ctx.compileDir, {
        force: true,
        recursive: true,
      })
    })
  })

  describe('syncing', () => {
    beforeEach(ctx => {
      ctx.page = 1
      ctx.h = 42.23
      ctx.v = 87.56
      ctx.width = 100.01
      ctx.height = 234.56
      ctx.line = 5
      ctx.column = 3
      ctx.filename = 'main.tex'
    })

    describe('syncFromCode', () => {
      beforeEach(ctx => {
        ctx.records = [{ page: 1, h: 2, v: 3, width: 4, height: 5 }]
        ctx.SynctexOutputParser.parseViewOutput
          .withArgs(ctx.commandOutput)
          .returns(ctx.records)
      })

      describe('normal case', () => {
        beforeEach(async ctx => {
          ctx.result = await ctx.CompileManager.promises.syncFromCode(
            ctx.projectId,
            ctx.userId,
            ctx.filename,
            ctx.line,
            ctx.column,
            ''
          )
        })

        it('should execute the synctex binary', ctx => {
          const outputFilePath = `${ctx.compileDir}/output.pdf`
          const inputFilePath = `${ctx.compileDir}/${ctx.filename}`
          expect(ctx.CommandRunner.promises.run).to.have.been.calledWith(
            `${ctx.projectId}-${ctx.userId}`,
            [
              'synctex',
              'view',
              '-i',
              `${ctx.line}:${ctx.column}:${inputFilePath}`,
              '-o',
              outputFilePath,
            ],
            ctx.compileDir,
            ctx.Settings.clsi.docker.image,
            60000,
            {},
            'synctex'
          )
        })

        it('should return the parsed output', ctx => {
          expect(ctx.result).to.deep.equal({
            codePositions: ctx.records,
            downloadedFromCache: false,
          })
        })
      })

      describe('from cache in docker', () => {
        beforeEach(async ctx => {
          ctx.CommandRunner.canRunSyncTeXInOutputDir.returns(true)
          ctx.Settings.path.synctexBaseDir
            .withArgs(`${ctx.projectId}-${ctx.userId}`)
            .returns('/compile')

          const errNotFound = new Error()
          errNotFound.code = 'ENOENT'
          ctx.outputDir = `${ctx.outputBaseDir}/${ctx.projectId}-${ctx.userId}/${ctx.OutputCacheManager.CACHE_SUBDIR}/${ctx.buildId}`
          const filename = Path.join(ctx.outputDir, 'output.synctex.gz')
          ctx.fsPromises.stat
            .withArgs(ctx.outputDir)
            .onFirstCall()
            .rejects(errNotFound)
          ctx.fsPromises.stat
            .withArgs(ctx.outputDir)
            .onSecondCall()
            .resolves(ctx.dirStats)
          ctx.fsPromises.stat.withArgs(filename).resolves(ctx.fileStats)
          ctx.CLSICacheHandler.downloadOutputDotSynctexFromCompileCache.resolves(
            true
          )
          ctx.result = await ctx.CompileManager.promises.syncFromCode(
            ctx.projectId,
            ctx.userId,
            ctx.filename,
            ctx.line,
            ctx.column,
            {
              imageName: 'image',
              editorId: '00000000-0000-0000-0000-000000000000',
              buildId: ctx.buildId,
              compileFromClsiCache: true,
            }
          )
        })

        it('should run in output dir', ctx => {
          const outputFilePath = '/compile/output.pdf'
          const inputFilePath = `/compile/${ctx.filename}`
          expect(ctx.CommandRunner.promises.run).to.have.been.calledWith(
            `${ctx.projectId}-${ctx.userId}`,
            [
              'synctex',
              'view',
              '-i',
              `${ctx.line}:${ctx.column}:${inputFilePath}`,
              '-o',
              outputFilePath,
            ],
            ctx.outputDir,
            'image',
            60000,
            {},
            'synctex-output'
          )
        })

        it('should return the parsed output', ctx => {
          expect(ctx.result).to.deep.equal({
            codePositions: ctx.records,
            downloadedFromCache: true,
          })
        })
      })

      describe('with a custom imageName', () => {
        const customImageName = 'foo/bar:tag-0'
        beforeEach(async ctx => {
          await ctx.CompileManager.promises.syncFromCode(
            ctx.projectId,
            ctx.userId,
            ctx.filename,
            ctx.line,
            ctx.column,
            { imageName: customImageName }
          )
        })

        it('should execute the synctex binary in a custom docker image', ctx => {
          const outputFilePath = `${ctx.compileDir}/output.pdf`
          const inputFilePath = `${ctx.compileDir}/${ctx.filename}`
          expect(ctx.CommandRunner.promises.run).to.have.been.calledWith(
            `${ctx.projectId}-${ctx.userId}`,
            [
              'synctex',
              'view',
              '-i',
              `${ctx.line}:${ctx.column}:${inputFilePath}`,
              '-o',
              outputFilePath,
            ],
            ctx.compileDir,
            customImageName,
            60000,
            {},
            'synctex'
          )
        })
      })
    })

    describe('syncFromPdf', () => {
      beforeEach(ctx => {
        ctx.records = [{ file: 'main.tex', line: 1, column: 1 }]
        ctx.SynctexOutputParser.parseEditOutput
          .withArgs(ctx.commandOutput, ctx.compileDir)
          .returns(ctx.records)
      })

      describe('normal case', () => {
        beforeEach(async ctx => {
          ctx.result = await ctx.CompileManager.promises.syncFromPdf(
            ctx.projectId,
            ctx.userId,
            ctx.page,
            ctx.h,
            ctx.v,
            { imageName: '' }
          )
        })

        it('should execute the synctex binary', ctx => {
          const outputFilePath = `${ctx.compileDir}/output.pdf`
          expect(ctx.CommandRunner.promises.run).to.have.been.calledWith(
            `${ctx.projectId}-${ctx.userId}`,
            [
              'synctex',
              'edit',
              '-o',
              `${ctx.page}:${ctx.h}:${ctx.v}:${outputFilePath}`,
            ],
            ctx.compileDir,
            ctx.Settings.clsi.docker.image,
            60000,
            {}
          )
        })

        it('should return the parsed output', ctx => {
          expect(ctx.result).to.deep.equal({
            pdfPositions: ctx.records,
            downloadedFromCache: false,
          })
        })
      })

      describe('with a custom imageName', () => {
        const customImageName = 'foo/bar:tag-1'
        beforeEach(async ctx => {
          await ctx.CompileManager.promises.syncFromPdf(
            ctx.projectId,
            ctx.userId,
            ctx.page,
            ctx.h,
            ctx.v,
            { imageName: customImageName }
          )
        })

        it('should execute the synctex binary in a custom docker image', ctx => {
          const outputFilePath = `${ctx.compileDir}/output.pdf`
          expect(ctx.CommandRunner.promises.run).to.have.been.calledWith(
            `${ctx.projectId}-${ctx.userId}`,
            [
              'synctex',
              'edit',
              '-o',
              `${ctx.page}:${ctx.h}:${ctx.v}:${outputFilePath}`,
            ],
            ctx.compileDir,
            customImageName,
            60000,
            {}
          )
        })
      })
    })
  })

  describe('wordcount', () => {
    beforeEach(async ctx => {
      ctx.timeout = 60 * 1000
      ctx.filename = 'main.tex'
      ctx.image = 'example.com/image'

      ctx.result = await ctx.CompileManager.promises.wordcount(
        ctx.projectId,
        ctx.userId,
        ctx.filename,
        ctx.image
      )
    })

    it('should run the texcount command', ctx => {
      ctx.filePath = `$COMPILE_DIR/${ctx.filename}`
      ctx.command = ['texcount', '-nocol', '-inc', ctx.filePath]

      expect(ctx.CommandRunner.promises.run).to.have.been.calledWith(
        `${ctx.projectId}-${ctx.userId}`,
        ctx.command,
        ctx.compileDir,
        ctx.image,
        ctx.timeout,
        {}
      )
    })

    it('should return the parsed output', ctx => {
      expect(ctx.result).to.deep.equal({
        encode: 'ascii',
        textWords: 2,
        headWords: 0,
        outside: 0,
        headers: 0,
        elements: 0,
        mathInline: 0,
        mathDisplay: 0,
        errors: 0,
        messages: '',
      })
    })

    it('should not sync resources without a request', async ctx => {
      expect(ctx.ResourceWriter.promises.syncResourcesToDisk).not.to.have.been
        .called
      expect(ctx.LockManager.acquire).not.to.have.been.called
    })
  })

  describe('wordcount with a request', () => {
    beforeEach(ctx => {
      ctx.filename = 'main.tex'
      ctx.image = 'example.com/image'
      ctx.filePath = Path.join(ctx.compileDir, ctx.filename)
      ctx.request = { project_id: ctx.projectId, resources: ctx.resources }
    })

    describe('normally', () => {
      beforeEach(async ctx => {
        await ctx.CompileManager.promises.wordcount(
          ctx.projectId,
          ctx.userId,
          ctx.filename,
          ctx.image,
          ctx.request
        )
      })

      it('should sync the resources to the compile dir', ctx => {
        expect(
          ctx.ResourceWriter.promises.syncResourcesToDisk
        ).to.have.been.calledWith(ctx.request, ctx.compileDir)
      })

      it('should hold the compile dir lock while syncing', ctx => {
        expect(ctx.LockManager.acquire).to.have.been.calledWith(ctx.compileDir)
        expect(ctx.lock.release).to.have.been.called
      })

      it('should run the texcount command afterwards', ctx => {
        expect(ctx.CommandRunner.promises.run).to.have.been.called
      })

      it('should not restore the clsi cache for an existing compile dir', ctx => {
        expect(ctx.CLSICacheHandler.downloadLatestCompileCache).not.to.have.been
          .called
      })
    })

    describe('when this request creates the compile dir', () => {
      beforeEach(async ctx => {
        // fsPromises.mkdir resolves the path only when it created the directory
        ctx.fsPromises.mkdir.withArgs(ctx.compileDir).resolves(ctx.compileDir)
        ctx.request.compileFromClsiCache = true

        await ctx.CompileManager.promises.wordcount(
          ctx.projectId,
          ctx.userId,
          ctx.filename,
          ctx.image,
          ctx.request
        )
      })

      it('should restore the cached outputs before syncing', ctx => {
        expect(
          ctx.CLSICacheHandler.downloadLatestCompileCache
        ).to.have.been.calledWith(ctx.projectId, ctx.userId, ctx.compileDir)
        expect(
          ctx.CLSICacheHandler.downloadLatestCompileCache
        ).to.have.been.calledBefore(
          ctx.ResourceWriter.promises.syncResourcesToDisk
        )
      })

      it('should still count when the cache restore fails', async ctx => {
        ctx.CLSICacheHandler.downloadLatestCompileCache.rejects(
          new Error('clsi-cache is down')
        )
        await ctx.CompileManager.promises.wordcount(
          ctx.projectId,
          ctx.userId,
          ctx.filename,
          ctx.image,
          ctx.request
        )
        expect(ctx.CommandRunner.promises.run).to.have.been.called
      })
    })

    describe('when the request is a compile from history', () => {
      beforeEach(async ctx => {
        ctx.request.isCompileFromHistory = true

        await ctx.CompileManager.promises.wordcount(
          ctx.projectId,
          ctx.userId,
          ctx.filename,
          ctx.image,
          ctx.request
        )
      })

      it('should sync via the history resource writer', ctx => {
        expect(
          ctx.HistoryResourceWriter.syncResourcesToDisk
        ).to.have.been.calledWith(
          ctx.projectId,
          ctx.userId,
          ctx.request,
          ctx.compileDir
        )
        expect(ctx.ResourceWriter.promises.syncResourcesToDisk).not.to.have.been
          .called
      })
    })

    describe('when a compile is in progress', () => {
      beforeEach(ctx => {
        ctx.LockManager.acquire.throws(new Error('compile in progress'))
      })

      it('should not run the texcount command', async ctx => {
        await expect(
          ctx.CompileManager.promises.wordcount(
            ctx.projectId,
            ctx.userId,
            ctx.filename,
            ctx.image,
            ctx.request
          )
        ).to.be.rejectedWith('compile in progress')
        expect(ctx.CommandRunner.promises.run).not.to.have.been.called
      })
    })
  })
})
