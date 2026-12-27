import { existsSync } from 'node:fs'
import Path from 'node:path'
import sinon from 'sinon'
import { vi, describe, beforeEach, afterEach, it, expect } from 'vitest'
const MODULE_PATH = Path.join(
  import.meta.dirname,
  '../../../app/js/ConversionManager'
)

const CONVERT_TO_LATEX_CASES = [
  {
    type: 'docx',
    inputFilename: 'input.docx',
    pandocArgs: [
      'pandoc',
      'input.docx',
      '--output',
      'main.tex',
      '--to',
      'latex',
      '--standalone',
      '--extract-media=.',
      '--from',
      'docx+citations',
      '--citeproc',
    ],
  },
  {
    type: 'markdown',
    inputFilename: 'input.md',
    pandocArgs: [
      'pandoc',
      'input.md',
      '--output',
      'main.tex',
      '--to',
      'latex',
      '--standalone',
      '--from',
      'markdown',
    ],
  },
]

const LATEX_TO_DOCUMENT_CASES = [
  {
    type: 'docx',
    extension: 'docx',
    compressOutput: false,
    pandocArgs: outputId => [
      'pandoc',
      'main.tex',
      '--output',
      `${outputId}.docx`,
      '--from',
      `${outputId}-reader/export.lua`,
      '--to',
      'docx',
      '--number-sections',
      '--resource-path=.',
    ],
  },
  {
    type: 'markdown',
    extension: 'md',
    compressOutput: true,
    pandocArgs: outputId => [
      'pandoc',
      Path.join('..', 'main.tex'),
      '--output',
      'main.md',
      '--from',
      `../${outputId}-reader/export.lua`,
      '--to',
      'gfm',
      '--standalone',
      '--number-sections',
      '--resource-path=..',
      '--extract-media=.',
    ],
  },
  {
    type: 'html',
    extension: 'html',
    compressOutput: true,
    pandocArgs: outputId => [
      'pandoc',
      Path.join('..', 'main.tex'),
      '--output',
      'main.html',
      '--from',
      `../${outputId}-reader/export.lua`,
      '--to',
      'html',
      '--standalone',
      '--mathml',
      '--number-sections',
      '--resource-path=..',
      '--extract-media=.',
    ],
  },
]

describe('ConversionManager', function () {
  beforeEach(async function (ctx) {
    ctx.CommandRunner = {
      promises: {
        run: sinon.stub().resolves({ stdout: '', stderr: '', exitCode: 0 }),
      },
    }

    ctx.lock = {
      release: sinon.stub(),
    }

    ctx.LockManager = {
      acquire: sinon.stub().returns(ctx.lock),
    }

    ctx.Settings = {
      pandocImage: 'mock-pandoc-image',
      conversionTimeoutSeconds: 60,
      path: { compilesDir: '/compiles' },
    }

    ctx.fs = {
      stat: sinon.stub().resolves({ isFile: () => true }),
      mkdir: sinon.stub().resolves(),
      copyFile: sinon.stub().resolves(),
      rm: sinon.stub().resolves(),
      unlink: sinon.stub().resolves(),
    }

    ctx.conversionId = 'test-conversion-id'
    ctx.conversionDir = '/compiles/test-conversion-id'
    ctx.outputPath = '/compiles/test-conversion-id/output-uuid.zip'

    ctx.uuidStub = sinon
      .stub(globalThis.crypto, 'randomUUID')
      .returns('output-uuid')

    vi.doMock('../../../app/js/LockManager', () => ({
      default: ctx.LockManager,
    }))

    vi.doMock('@overleaf/settings', () => ({
      default: ctx.Settings,
    }))

    vi.doMock('../../../app/js/CommandRunner', () => ({
      default: ctx.CommandRunner,
    }))

    vi.doMock('node:fs/promises', () => ({ default: ctx.fs }))

    ctx.ConversionManager = (await import(MODULE_PATH)).default
  })

  afterEach(function (ctx) {
    ctx.uuidStub.restore()
  })

  describe('convertToLaTeXWithLock', function () {
    describe('per conversion type', function () {
      CONVERT_TO_LATEX_CASES.forEach(({ type, inputFilename, pandocArgs }) => {
        describe(`type=${type}`, function () {
          beforeEach(async function (ctx) {
            ctx.inputPath = `/path/to/${inputFilename}`
            await ctx.ConversionManager.promises.convertToLaTeXWithLock(
              ctx.conversionId,
              ctx.inputPath,
              type
            )
          })

          it('should copy the input file to the conversion directory under the type-specific filename', function (ctx) {
            sinon.assert.calledWith(
              ctx.fs.copyFile,
              ctx.inputPath,
              Path.join(ctx.conversionDir, inputFilename)
            )
          })

          it('should run pandoc with the type-specific args', function (ctx) {
            expect(ctx.CommandRunner.promises.run.firstCall.args[1]).toEqual(
              pandocArgs
            )
          })
        })
      })
    })

    describe('with conversionType=docx (representative)', function () {
      beforeEach(function (ctx) {
        ctx.inputPath = '/path/to/input.docx'
      })

      describe('successful conversion', function () {
        beforeEach(async function (ctx) {
          ctx.result =
            await ctx.ConversionManager.promises.convertToLaTeXWithLock(
              ctx.conversionId,
              ctx.inputPath,
              'docx'
            )
        })

        it('should acquire a lock on the conversion directory', function (ctx) {
          sinon.assert.calledWith(ctx.LockManager.acquire, ctx.conversionDir)
        })

        it('should create the conversion directory', function (ctx) {
          sinon.assert.calledWith(ctx.fs.mkdir, ctx.conversionDir, {
            recursive: true,
          })
        })

        it('should run pandoc then zip with the conversion timeout in milliseconds', function (ctx) {
          expect(ctx.CommandRunner.promises.run.callCount).toBe(2)
          expect(ctx.CommandRunner.promises.run.secondCall.args[1]).toEqual([
            'zip',
            '-r',
            'output-uuid.zip',
            '.',
          ])
          expect(ctx.CommandRunner.promises.run.firstCall.args[4]).toBe(60_000)
          expect(ctx.CommandRunner.promises.run.secondCall.args[4]).toBe(60_000)
        })

        it('should remove the source document after conversion', function (ctx) {
          sinon.assert.calledWith(
            ctx.fs.unlink,
            Path.join(ctx.conversionDir, 'input.docx')
          )
        })

        it('should return the output zip path', function (ctx) {
          expect(ctx.result).toBe(ctx.outputPath)
        })

        it('should release the lock', function (ctx) {
          sinon.assert.called(ctx.lock.release)
        })
      })

      describe('unsuccessful conversion (pandoc exit code)', function () {
        beforeEach(async function (ctx) {
          ctx.CommandRunner.promises.run.resolves({
            stdout: '',
            stderr: '',
            exitCode: 63,
          })
          await expect(
            ctx.ConversionManager.promises.convertToLaTeXWithLock(
              ctx.conversionId,
              ctx.inputPath,
              'docx'
            )
          ).to.be.rejectedWith('Non-zero exit code from pandoc')
        })

        it('should remove the entire conversion directory', function (ctx) {
          sinon.assert.calledWith(ctx.fs.rm, ctx.conversionDir, {
            force: true,
            recursive: true,
          })
        })

        it('should release the lock', function (ctx) {
          sinon.assert.called(ctx.lock.release)
        })
      })

      describe('unsuccessful compression (zip exit code)', function () {
        beforeEach(async function (ctx) {
          ctx.CommandRunner.promises.run
            .onFirstCall()
            .resolves({ stdout: '', stderr: '', exitCode: 0 })
            .onSecondCall()
            .resolves({ stdout: '', stderr: '', exitCode: 12 })
          await expect(
            ctx.ConversionManager.promises.convertToLaTeXWithLock(
              ctx.conversionId,
              ctx.inputPath,
              'docx'
            )
          ).to.be.rejectedWith('pandoc conversion failed')
        })

        it('should remove the entire conversion directory', function (ctx) {
          sinon.assert.calledWith(ctx.fs.rm, ctx.conversionDir, {
            force: true,
            recursive: true,
          })
        })

        it('should release the lock', function (ctx) {
          sinon.assert.called(ctx.lock.release)
        })
      })

      describe('unsuccessful conversion (throws)', function () {
        beforeEach(async function (ctx) {
          ctx.CommandRunner.promises.run.rejects(
            new Error('mock conversion error')
          )
          await expect(
            ctx.ConversionManager.promises.convertToLaTeXWithLock(
              ctx.conversionId,
              ctx.inputPath,
              'docx'
            )
          ).to.be.rejectedWith('pandoc conversion failed')
        })

        it('should remove the entire conversion directory', function (ctx) {
          sinon.assert.calledWith(ctx.fs.rm, ctx.conversionDir, {
            force: true,
            recursive: true,
          })
        })

        it('should release the lock', function (ctx) {
          sinon.assert.called(ctx.lock.release)
        })
      })
    })

    describe('with an unsupported conversion type', function () {
      it('should reject with an unsupported conversion type error', async function (ctx) {
        await expect(
          ctx.ConversionManager.promises.convertToLaTeXWithLock(
            ctx.conversionId,
            '/path/to/input.txt',
            'not-a-real-type'
          )
        ).to.be.rejectedWith('unsupported conversion type')
      })
    })
  })

  describe('conversion failure regressions', function () {
    it('cleans the directory and releases the lock when source copy fails', async function (ctx) {
      ctx.fs.copyFile.rejects(new Error('copy failed'))
      await expect(
        ctx.ConversionManager.promises.convertToLaTeXWithLock(
          ctx.conversionId,
          '/missing.md',
          'markdown'
        )
      ).to.be.rejected
      sinon.assert.calledWith(ctx.fs.rm, ctx.conversionDir, {
        force: true,
        recursive: true,
      })
      sinon.assert.calledOnce(ctx.lock.release)
      sinon.assert.notCalled(ctx.CommandRunner.promises.run)
    })

    it('classifies a missing primary source safely before starting Pandoc', async function (ctx) {
      ctx.fs.stat.rejects(
        Object.assign(new Error('/private/path absent'), { code: 'ENOENT' })
      )
      try {
        await ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
          ctx.conversionId,
          '/private/path',
          'absent.tex',
          'markdown'
        )
        expect.fail('expected a conversion error')
      } catch (error) {
        expect(error.exitCode).toBe(99)
        expect(error.isUserFacing).toBe(true)
        expect(error.stderr).toBe(
          'The primary source document is missing. Select an existing root document and try again.'
        )
      }
      sinon.assert.notCalled(ctx.CommandRunner.promises.run)
      sinon.assert.calledOnce(ctx.lock.release)
    })

    for (const [type, warning] of ['markdown', 'docx'].flatMap(type =>
      [
        '[WARNING] Could not load include file /private/absent.tex at source line 2',
        '[WARNING] Could not fetch resource /private/image.png: replacing image with description',
      ].map(warning => [type, warning])
    )) {
      it(`rejects lossy ${type} export: ${warning.split(':')[0]}`, async function (ctx) {
        ctx.CommandRunner.promises.run.resolves({
          exitCode: 0,
          stdout: '',
          stderr: warning,
        })
        try {
          await ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
            ctx.conversionId,
            '/compiles/project',
            'main.tex',
            type
          )
          expect.fail('expected a conversion error')
        } catch (error) {
          expect(error.exitCode).toBe(99)
          expect(error.stderr).toBe(
            'A required included file or image could not be read. Check the project files and relative paths before exporting.'
          )
          expect(error.stderr).not.toContain('/private')
        }
        sinon.assert.calledOnce(ctx.CommandRunner.promises.run)
        sinon.assert.calledOnce(ctx.lock.release)
      })
    }

    it('tells the user that an export took too long', async function (ctx) {
      ctx.CommandRunner.promises.run.rejects(
        Object.assign(new Error('container timed out'), { timedout: true })
      )
      const error = await ctx.ConversionManager.promises
        .convertLaTeXToDocumentInDirWithLock(
          ctx.conversionId,
          '/compiles/project',
          'main.tex',
          'docx'
        )
        .then(
          () => expect.fail('expected a conversion error'),
          error => error
        )
      expect(error.isUserFacing).toBe(true)
      expect(error.stderr).toBe(
        'The export took longer than 60 seconds and was stopped.'
      )
      sinon.assert.calledOnce(ctx.lock.release)
    })

    it('tells the user when an export is terminated before finishing', async function (ctx) {
      ctx.CommandRunner.promises.run.rejects(
        Object.assign(new Error('terminated'), { terminated: true })
      )
      const error = await ctx.ConversionManager.promises
        .convertLaTeXToDocumentInDirWithLock(
          ctx.conversionId,
          '/compiles/project',
          'main.tex',
          'docx'
        )
        .then(
          () => expect.fail('expected a conversion error'),
          error => error
        )
      expect(error.isUserFacing).toBe(true)
      expect(error.exitCode).toBe(99)
      expect(error.stderr).toBe(
        'The export was stopped before it finished. It may have used too much memory for this project.'
      )
      sinon.assert.calledOnce(ctx.lock.release)
    })

    it('cleans up reader files, staging dir and partial output when export fails', async function (ctx) {
      ctx.CommandRunner.promises.run
        .onFirstCall()
        .resolves({ stdout: '', stderr: '', exitCode: 0 })
        .onSecondCall()
        .resolves({ stdout: '', stderr: 'zip failed', exitCode: 12 })

      await expect(
        ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
          ctx.conversionId,
          '/compiles/project',
          'main.tex',
          'markdown'
        )
      ).to.be.rejectedWith('zip compression of export failed')

      sinon.assert.calledWith(
        ctx.fs.rm,
        Path.join('/compiles/project', 'output-uuid-reader'),
        { recursive: true, force: true }
      )
      sinon.assert.calledWith(
        ctx.fs.rm,
        Path.join('/compiles/project', 'output-uuid'),
        { recursive: true, force: true }
      )
      sinon.assert.calledWith(
        ctx.fs.rm,
        Path.join('/compiles/project', 'output-uuid.zip'),
        { force: true }
      )
    })

    it('cleans up reader files and staging dir after a successful compressed export', async function (ctx) {
      await ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
        ctx.conversionId,
        '/compiles/project',
        'main.tex',
        'html'
      )

      sinon.assert.calledWith(
        ctx.fs.rm,
        Path.join('/compiles/project', 'output-uuid-reader'),
        { recursive: true, force: true }
      )
      sinon.assert.calledWith(
        ctx.fs.rm,
        Path.join('/compiles/project', 'output-uuid'),
        { recursive: true, force: true }
      )
      sinon.assert.neverCalledWith(
        ctx.fs.rm,
        Path.join('/compiles/project', 'output-uuid.zip'),
        { force: true }
      )
    })

    it('shares the conversion timeout budget across pandoc and zip', async function (ctx) {
      const clock = sinon.useFakeTimers({ now: 1_000_000 })
      try {
        ctx.CommandRunner.promises.run
          .onFirstCall()
          .callsFake(async () => {
            clock.tick(45_000)
            return { stdout: '', stderr: '', exitCode: 0 }
          })
          .onSecondCall()
          .resolves({ stdout: '', stderr: '', exitCode: 0 })

        await ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
          ctx.conversionId,
          '/compiles/project',
          'main.tex',
          'markdown'
        )

        expect(ctx.CommandRunner.promises.run.secondCall.args[4]).toBe(15_000)
      } finally {
        clock.restore()
      }
    })

    it('does not start zip when pandoc consumed the full timeout budget', async function (ctx) {
      const clock = sinon.useFakeTimers({ now: 1_000_000 })
      try {
        ctx.CommandRunner.promises.run.onFirstCall().callsFake(async () => {
          clock.tick(60_000)
          return { stdout: '', stderr: '', exitCode: 0 }
        })

        const error = await ctx.ConversionManager.promises
          .convertLaTeXToDocumentInDirWithLock(
            ctx.conversionId,
            '/compiles/project',
            'main.tex',
            'markdown'
          )
          .then(
            () => expect.fail('expected a timeout error'),
            error => error
          )

        expect(error.isUserFacing).toBe(true)
        expect(error.stderr).toBe(
          'The export took longer than 60 seconds and was stopped.'
        )
        sinon.assert.calledOnce(ctx.CommandRunner.promises.run)
      } finally {
        clock.restore()
      }
    })

    it('allows unrelated Pandoc warnings', async function (ctx) {
      ctx.CommandRunner.promises.run.resolves({
        exitCode: 0,
        stdout: '',
        stderr: '[WARNING] No title metadata supplied',
      })
      await ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
        ctx.conversionId,
        '/compiles/project',
        'main.tex',
        'html'
      )
      expect(ctx.CommandRunner.promises.run.callCount).toBe(2)
    })
  })

  describe('convertLaTeXToDocumentInDirWithLock', function () {
    beforeEach(function (ctx) {
      ctx.compileDir = '/compiles/test-compile-dir'
      ctx.rootDocPath = 'main.tex'
    })

    describe('pandoc args per conversion type', function () {
      LATEX_TO_DOCUMENT_CASES.forEach(({ type, pandocArgs }) => {
        it(`should run pandoc with the type-specific args for type=${type}`, async function (ctx) {
          await ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
            ctx.conversionId,
            ctx.compileDir,
            ctx.rootDocPath,
            type
          )
          expect(ctx.CommandRunner.promises.run.firstCall.args[1]).toEqual(
            pandocArgs('output-uuid')
          )
        })
      })
    })

    describe('with type=docx (representative non-compressing type)', function () {
      describe('successful conversion', function () {
        beforeEach(async function (ctx) {
          ctx.result =
            await ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
              ctx.conversionId,
              ctx.compileDir,
              ctx.rootDocPath,
              'docx'
            )
        })

        it('should acquire a lock on the compile dir', function (ctx) {
          sinon.assert.calledWith(ctx.LockManager.acquire, ctx.compileDir)
        })

        it('should release the lock', function (ctx) {
          sinon.assert.called(ctx.lock.release)
        })

        it('should pass the conversion timeout in milliseconds', function (ctx) {
          expect(ctx.CommandRunner.promises.run.firstCall.args[4]).toBe(60_000)
        })

        it('should run fix-docx-math.py after pandoc and return the document path', function (ctx) {
          expect(ctx.CommandRunner.promises.run.callCount).toBe(2)
          expect(ctx.CommandRunner.promises.run.secondCall.args[1]).toEqual([
            'python3',
            '-I',
            '-B',
            Path.join('output-uuid-reader', 'fix-docx-math.py'),
            'output-uuid.docx',
          ])
          expect(ctx.CommandRunner.promises.run.secondCall.args[3]).toBe(
            'mock-pandoc-image'
          )
          expect(ctx.result).toBe(Path.join(ctx.compileDir, 'output-uuid.docx'))
        })
      })

      describe('when fix-docx-math.py fails', function () {
        it('cleans up reader files and partial docx and releases the lock', async function (ctx) {
          ctx.CommandRunner.promises.run
            .onFirstCall()
            .resolves({ stdout: '', stderr: '', exitCode: 0 })
            .onSecondCall()
            .resolves({ stdout: '', stderr: 'bad zip', exitCode: 1 })
          await expect(
            ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
              ctx.conversionId,
              ctx.compileDir,
              ctx.rootDocPath,
              'docx'
            )
          ).to.be.rejectedWith('docx math fix failed')
          sinon.assert.calledWith(
            ctx.fs.rm,
            Path.join(ctx.compileDir, 'output-uuid-reader'),
            { recursive: true, force: true }
          )
          sinon.assert.calledWith(
            ctx.fs.rm,
            Path.join(ctx.compileDir, 'output-uuid.docx'),
            { force: true }
          )
          sinon.assert.calledOnce(ctx.lock.release)
        })

        it('shares the timeout budget across pandoc and fix-docx-math.py', async function (ctx) {
          const clock = sinon.useFakeTimers({ now: 1_000_000 })
          try {
            ctx.CommandRunner.promises.run
              .onFirstCall()
              .callsFake(async () => {
                clock.tick(45_000)
                return { stdout: '', stderr: '', exitCode: 0 }
              })
              .onSecondCall()
              .resolves({ stdout: '', stderr: '', exitCode: 0 })
            await ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
              ctx.conversionId,
              ctx.compileDir,
              ctx.rootDocPath,
              'docx'
            )
            expect(ctx.CommandRunner.promises.run.secondCall.args[4]).toBe(
              15_000
            )
          } finally {
            clock.restore()
          }
        })

        it('does not start fix-docx-math.py when pandoc consumed the full timeout budget', async function (ctx) {
          const clock = sinon.useFakeTimers({ now: 1_000_000 })
          try {
            ctx.CommandRunner.promises.run.onFirstCall().callsFake(async () => {
              clock.tick(60_000)
              return { stdout: '', stderr: '', exitCode: 0 }
            })
            const error = await ctx.ConversionManager.promises
              .convertLaTeXToDocumentInDirWithLock(
                ctx.conversionId,
                ctx.compileDir,
                ctx.rootDocPath,
                'docx'
              )
              .then(
                () => expect.fail('expected a timeout error'),
                error => error
              )
            expect(error.isUserFacing).toBe(true)
            sinon.assert.calledOnce(ctx.CommandRunner.promises.run)
          } finally {
            clock.restore()
          }
        })
      })

      describe('when pandoc fails (non-zero exit code)', function () {
        it('should reject with an error and release the lock', async function (ctx) {
          ctx.CommandRunner.promises.run.resolves({
            stdout: '',
            stderr: '',
            exitCode: 1,
          })
          await expect(
            ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
              ctx.conversionId,
              ctx.compileDir,
              ctx.rootDocPath,
              'docx'
            )
          ).to.be.rejectedWith('pandoc latex-to-document conversion failed')
          sinon.assert.called(ctx.lock.release)
        })
      })
    })

    describe('what the sandbox is given', function () {
      it('should put the reader and its reference styles beside the project', async function (ctx) {
        await ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
          ctx.conversionId,
          ctx.compileDir,
          ctx.rootDocPath,
          'docx'
        )
        const readerDir = Path.join(ctx.compileDir, 'output-uuid-reader')
        sinon.assert.calledWith(ctx.fs.mkdir, readerDir, { recursive: true })
        for (const file of [
          'export.lua',
          'numeric.csl',
          'numeric-sorted.csl',
          'fix-docx-math.py',
        ]) {
          const from = ctx.fs.copyFile
            .getCalls()
            .find(call => call.args[1] === Path.join(readerDir, file)).args[0]
          expect(existsSync(from)).toBe(true)
        }
      })

      for (const [type, resourcePath, texInputs] of [
        ['docx', 'thesis:.', 'thesis:.:'],
        ['html', '../thesis:..', '../thesis:..:'],
      ]) {
        it(`should look for files from the folder of the main document for type=${type}`, async function (ctx) {
          await ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
            ctx.conversionId,
            ctx.compileDir,
            'thesis/main.tex',
            type
          )
          const { args } = ctx.CommandRunner.promises.run.firstCall
          expect(args[1]).toContain(`--resource-path=${resourcePath}`)
          expect(args[5]).toEqual({ TEXINPUTS: texInputs })
        })
      }
    })

    describe('with type=markdown (representative compressing type)', function () {
      describe('successful conversion', function () {
        beforeEach(async function (ctx) {
          ctx.result =
            await ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
              ctx.conversionId,
              ctx.compileDir,
              ctx.rootDocPath,
              'markdown'
            )
        })

        it('should create a UUID-named subdirectory for the output', function (ctx) {
          sinon.assert.calledWith(
            ctx.fs.mkdir,
            Path.join(ctx.compileDir, 'output-uuid'),
            { recursive: true }
          )
        })

        it('should run the conversion in the uuid-named subdirectory', function (ctx) {
          expect(ctx.CommandRunner.promises.run.firstCall.args[7]).toBe(
            'output-uuid'
          )
        })

        it('should run the conversion and set the TEXINPUTS environment variable', function (ctx) {
          expect(
            ctx.CommandRunner.promises.run.firstCall.args[5]
          ).toMatchObject({ TEXINPUTS: '..:' })
        })

        it('should run pandoc then zip the subdirectory and return the zip path', function (ctx) {
          expect(ctx.CommandRunner.promises.run.callCount).toBe(2)
          expect(ctx.CommandRunner.promises.run.secondCall.args[1]).toEqual([
            'zip',
            '-r',
            Path.join('..', 'output-uuid.zip'),
            '.',
          ])
          expect(ctx.CommandRunner.promises.run.secondCall.args[7]).toBe(
            'output-uuid'
          )
          expect(ctx.result).toBe(Path.join(ctx.compileDir, 'output-uuid.zip'))
        })
      })

      describe('when zip fails (non-zero exit code)', function () {
        it('should reject with an error and release the lock', async function (ctx) {
          ctx.CommandRunner.promises.run
            .onFirstCall()
            .resolves({ stdout: '', stderr: '', exitCode: 0 })
            .onSecondCall()
            .resolves({ stdout: '', stderr: 'zip error', exitCode: 1 })
          await expect(
            ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
              ctx.conversionId,
              ctx.compileDir,
              ctx.rootDocPath,
              'markdown'
            )
          ).to.be.rejectedWith('zip compression of export failed')
          sinon.assert.called(ctx.lock.release)
        })
      })
    })

    describe('with an unsupported conversion type', function () {
      it('should reject with an unsupported conversion type error', async function (ctx) {
        await expect(
          ctx.ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
            ctx.conversionId,
            ctx.compileDir,
            ctx.rootDocPath,
            'not-a-real-type'
          )
        ).to.be.rejectedWith('unsupported conversion type')
      })
    })
  })

  describe('convertPDFToJPEGWithLock', function () {
    it('removes conversionDir when copyFile fails', async function (ctx) {
      const err = Object.assign(new Error('no space left on device'), {
        code: 'ENOSPC',
      })
      ctx.fs.copyFile.rejects(err)
      ctx.Settings.pdftocairoImage = 'mock-pdftocairo-image'

      let caught
      await ctx.ConversionManager.promises
        .convertPDFToJPEGWithLock(
          ctx.conversionId,
          '/path/to/input.pdf',
          'thumbnail'
        )
        .catch(e => {
          caught = e
        })

      expect(caught).to.exist
      expect(caught.message).to.equal('pdf-to-jpeg conversion failed')
      expect(caught.cause).to.equal(err)
      sinon.assert.calledWith(ctx.fs.rm, ctx.conversionDir, {
        recursive: true,
        force: true,
      })
      sinon.assert.called(ctx.lock.release)
    })
  })
})
