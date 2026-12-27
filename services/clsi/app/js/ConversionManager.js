import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import fs from 'node:fs/promises'
import Path from 'node:path'
import CommandRunner from './CommandRunner.js'
import LockManager from './LockManager.js'
import OError from '@overleaf/o-error'
import { ConversionError } from './Errors.js'

const CONVERSION_CONFIGS = {
  docx: {
    inputFilename: 'input.docx',
    pandocArgs: ['--extract-media=.', '--from', 'docx+citations', '--citeproc'],
  },
  markdown: {
    inputFilename: 'input.md',
    pandocArgs: ['--from', 'markdown'],
  },
}

const PDF_TO_JPEG_CONFIGS = {
  preview: { width: 794, quality: 90 },
  thumbnail: { width: 190, quality: 50 },
}

const PDF_TO_JPEG_INPUT_FILENAME = 'input.pdf'
const PDF_TO_JPEG_OUTPUT_FILENAME = 'output.jpg'
const PDF_TO_JPEG_OUTPUT_BASENAME = Path.basename(
  PDF_TO_JPEG_OUTPUT_FILENAME,
  '.jpg'
)

async function convertToLaTeXWithLock(conversionId, inputPath, conversionType) {
  const conversionDir = Path.join(Settings.path.compilesDir, conversionId)
  const lock = LockManager.acquire(conversionDir)
  try {
    return await convertToLaTeX(
      conversionId,
      conversionDir,
      inputPath,
      conversionType
    )
  } finally {
    lock.release()
  }
}

async function convertToLaTeX(
  conversionId,
  conversionDir,
  inputPath,
  conversionType
) {
  const config = CONVERSION_CONFIGS[conversionType]
  if (!config) {
    throw new OError('unsupported conversion type', { conversionType })
  }
  const newSourcePath = Path.join(conversionDir, config.inputFilename)
  const outputName = crypto.randomUUID() + '.zip'

  try {
    await fs.mkdir(conversionDir, { recursive: true })
    await fs.copyFile(inputPath, newSourcePath)
    const {
      stdout: stdoutPandoc,
      stderr: stderrPandoc,
      exitCode: exitCodePandoc,
    } = await CommandRunner.promises.run(
      conversionId,
      [
        'pandoc',
        config.inputFilename,
        '--output',
        'main.tex',
        '--to',
        'latex',
        '--standalone',
        ...config.pandocArgs,
      ],
      conversionDir,
      Settings.pandocImage,
      Settings.conversionTimeoutSeconds * 1000,
      {},
      'conversions',
      null
    )
    if (exitCodePandoc !== 0) {
      throw new ConversionError('Non-zero exit code from pandoc', {
        type: conversionType,
        exitCode: exitCodePandoc,
        stderr: stderrPandoc,
      })
    }
    logger.debug(
      { stdout: stdoutPandoc, stderr: stderrPandoc, exitCode: exitCodePandoc },
      'conversion command completed'
    )

    // Clean up the source document to leave only the conversion result
    await fs.unlink(newSourcePath).catch(() => {})

    const {
      stdout: stdoutZip,
      stderr: stderrZip,
      exitCode: exitCodeZip,
    } = await CommandRunner.promises.run(
      conversionId,
      ['zip', '-r', outputName, '.'],
      conversionDir,
      Settings.pandocImage,
      Settings.conversionTimeoutSeconds * 1000,
      {},
      'conversions',
      null
    )
    if (exitCodeZip !== 0) {
      throw new OError('Non-zero exit code from pandoc', {
        exitCode: exitCodeZip,
        stderr: stderrZip,
      })
    }
    logger.debug(
      { stdout: stdoutZip, stderr: stderrZip, exitCode: exitCodeZip },
      'conversion output compressed'
    )
  } catch (error) {
    // Clean up the conversion directory on error to avoid leaving failed conversions around
    await fs.rm(conversionDir, { force: true, recursive: true }).catch(() => {})
    if (error instanceof ConversionError) {
      throw error
    }
    throw new OError('pandoc conversion failed').withCause(error)
  }

  return Path.join(conversionDir, outputName)
}

// Reads the project for an export. It adds to pandoc's LaTeX reader what a
// report or paper needs, and is given to the sandbox with each export.
const EXPORT_READER_DIR = Path.join(import.meta.dirname, '../../pandoc')
const EXPORT_READER = 'export.lua'
const EXPORT_DOCX_FIX = 'fix-docx-math.py'
const EXPORT_READER_FILES = [
  EXPORT_READER,
  'numeric.csl',
  'numeric-sorted.csl',
  EXPORT_DOCX_FIX,
]

const LATEX_EXPORT_CONFIGS = {
  docx: {
    fileExtension: 'docx',
    compressOutput: false,
    getPandocArgs: ({ outputPath, reader }) => [
      '--output',
      outputPath,
      '--from',
      reader,
      '--to',
      'docx',
      '--number-sections',
    ],
  },
  markdown: {
    fileExtension: 'md',
    compressOutput: true,
    getPandocArgs: ({ outputPath, reader }) => [
      '--output',
      outputPath,
      '--from',
      reader,
      '--to',
      // the kind that GitHub and most editors show; pandoc's own is full of
      // attributes such as {reference-type="ref"}
      'gfm',
      '--standalone',
      '--number-sections',
    ],
  },
  html: {
    fileExtension: 'html',
    compressOutput: true,
    getPandocArgs: ({ outputPath, reader }) => [
      '--output',
      outputPath,
      '--from',
      reader,
      '--to',
      'html',
      '--standalone',
      '--mathml',
      '--number-sections',
    ],
  },
}

// The folders to look in, seen from `base`, which leads to the project's folder
function searchPath(base, rootDir) {
  return rootDir === '.' ? base : `${Path.join(base, rootDir)}:${base}`
}

// Pandoc can return success after omitting includes or replacing media.
// Reject only those demonstrated loss warnings, without forwarding paths.
function checkNothingIsMissing(stderr, type) {
  if (
    /\[WARNING\] Could not load include file\b/.test(stderr) ||
    /\[WARNING\] Could not fetch resource[^\n]*replacing image with description/.test(
      stderr
    )
  ) {
    throw new ConversionError('required conversion resource missing', {
      type,
      exitCode: 99,
      stderr:
        'A required included file or image could not be read. Check the project files and relative paths before exporting.',
    })
  }
}

async function convertLaTeXToDocumentInDirWithLock(
  conversionId,
  compileDir,
  rootDocPath,
  type
) {
  const lock = LockManager.acquire(compileDir)
  try {
    return await convertLaTeXToDocumentInDir(
      conversionId,
      compileDir,
      rootDocPath,
      type
    )
  } catch (error) {
    if (error.timedout) {
      throw new ConversionError('latex-to-document conversion timed out', {
        type,
        exitCode: 99,
        stderr: `The export took longer than ${Settings.conversionTimeoutSeconds} seconds and was stopped.`,
      }).withCause(error)
    }
    if (error.terminated) {
      throw new ConversionError('latex-to-document conversion terminated', {
        type,
        exitCode: 99,
        stderr:
          'The export was stopped before it finished. It may have used too much memory for this project.',
      }).withCause(error)
    }
    throw error
  } finally {
    lock.release()
  }
}

async function convertLaTeXToDocumentInDir(
  conversionId,
  compileDir,
  rootDocPath = 'main.tex',
  type
) {
  if (!Object.hasOwn(LATEX_EXPORT_CONFIGS, type)) {
    throw new OError('unsupported conversion type', { type })
  }
  const config = LATEX_EXPORT_CONFIGS[type]

  // Check the requested root before handing it to Pandoc, whose IO failures
  // otherwise lose their classification in the shared command runner.
  try {
    const root = await fs.stat(Path.join(compileDir, rootDocPath))
    if (!root.isFile()) {
      throw Object.assign(new Error('not a file'), { code: 'ENOENT' })
    }
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
    throw new ConversionError('missing primary source document', {
      type,
      exitCode: 99,
      stderr:
        'The primary source document is missing. Select an existing root document and try again.',
    })
  }

  const timeoutMs = Settings.conversionTimeoutSeconds * 1000
  const deadline = Date.now() + timeoutMs
  const outputId = crypto.randomUUID()

  const readerDir = `${outputId}-reader`
  const readerDirPath = Path.join(compileDir, readerDir)
  const outputDirPath = config.compressOutput
    ? Path.join(compileDir, outputId)
    : null
  const finalOutputName = config.compressOutput
    ? `${outputId}.zip`
    : `${outputId}.${config.fileExtension}`
  const finalOutputPath = Path.join(compileDir, finalOutputName)
  const reader = Path.join(readerDir, EXPORT_READER)
  // As in a compile, \input and \includegraphics start from the folder of the
  // main document. The project's own folder comes second.
  const rootDir = Path.dirname(rootDocPath)
  let succeeded = false

  try {
    await fs.mkdir(readerDirPath, { recursive: true })
    for (const file of EXPORT_READER_FILES) {
      await fs.copyFile(
        Path.join(EXPORT_READER_DIR, file),
        Path.join(readerDirPath, file)
      )
    }

    logger.debug(
      { compileDir, rootDocPath, type },
      'running pandoc latex-to-document in compile dir'
    )

    if (!config.compressOutput) {
      const { exitCode, stdout, stderr } = await CommandRunner.promises.run(
        conversionId,
        [
          'pandoc',
          rootDocPath,
          ...config.getPandocArgs({ outputPath: finalOutputName, reader }),
          `--resource-path=${searchPath('.', rootDir)}`,
        ],
        compileDir,
        Settings.pandocImage,
        timeoutMs,
        { TEXINPUTS: `${searchPath('.', rootDir)}:` },
        'conversions',
        null
      )

      if (exitCode !== 0) {
        throw new ConversionError(
          'pandoc latex-to-document conversion failed',
          {
            type,
            exitCode,
            stderr,
          }
        )
      }
      checkNothingIsMissing(stderr, type)

      if (type === 'docx') {
        const remainingMs = deadline - Date.now()
        if (remainingMs <= 0) {
          throw Object.assign(new Error('container timed out'), {
            timedout: true,
          })
        }
        const {
          exitCode: fixExitCode,
          stdout: fixStdout,
          stderr: fixStderr,
        } = await CommandRunner.promises.run(
          conversionId,
          [
            'python3',
            '-I',
            '-B',
            Path.join(readerDir, EXPORT_DOCX_FIX),
            finalOutputName,
          ],
          compileDir,
          Settings.pandocImage,
          remainingMs,
          {},
          'conversions',
          null
        )
        if (fixExitCode !== 0) {
          throw new OError('docx math fix failed', {
            exitCode: fixExitCode,
            stdout: fixStdout,
            stderr: fixStderr,
          })
        }
      }

      logger.debug(
        { stdout, stderr, exitCode },
        'pandoc latex-to-document conversion completed'
      )

      succeeded = true
      return finalOutputPath
    }

    // For compressed outputs  we stage everything inside a uuid subdir so
    // the archive root ends up flat:
    //   - pandoc runs with cwd=<outputId>, --extract-media=. drops images flat
    //     alongside main.<ext>, and --resource-path=.. lets it find originals
    //     in the parent compile dir.
    //   - zip runs with the same cwd, so `zip -r ../<id>.zip .` produces an
    //     archive whose root is main.<ext> + the media files (no uuid leak,
    //     no collision with anything already in compileDir).
    await fs.mkdir(outputDirPath, { recursive: true })

    const outputName = `main.${config.fileExtension}`

    const { exitCode, stdout, stderr } = await CommandRunner.promises.run(
      conversionId,
      [
        'pandoc',
        Path.join('..', rootDocPath),
        ...config.getPandocArgs({
          outputPath: outputName,
          reader: Path.join('..', reader),
        }),
        `--resource-path=${searchPath('..', rootDir)}`,
        '--extract-media=.',
      ],
      compileDir,
      Settings.pandocImage,
      timeoutMs,
      {
        // By default pandoc uses cwd for resolving \input, \include, etc.
        // Setting TEXINPUTS allows us to override that to look in the actual
        // compileDir rather than the output directory.
        TEXINPUTS: `${searchPath('..', rootDir)}:`,
      },
      'conversions',
      outputId
    )

    if (exitCode !== 0) {
      throw new ConversionError('pandoc latex-to-document conversion failed', {
        type,
        exitCode,
        stderr,
      })
    }

    checkNothingIsMissing(stderr, type)

    logger.debug(
      { stdout, stderr, exitCode },
      'pandoc latex-to-document conversion completed'
    )

    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) {
      throw Object.assign(new Error('container timed out'), { timedout: true })
    }

    const {
      exitCode: zipExitCode,
      stdout: zipStdout,
      stderr: zipStderr,
    } = await CommandRunner.promises.run(
      conversionId,
      ['zip', '-r', Path.join('..', finalOutputName), '.'],
      compileDir,
      Settings.pandocImage,
      remainingMs,
      {},
      'conversions',
      outputId
    )

    if (zipExitCode !== 0) {
      throw new OError('zip compression of export failed', {
        exitCode: zipExitCode,
        stdout: zipStdout,
        stderr: zipStderr,
      })
    }

    logger.debug(
      { stdout: zipStdout, stderr: zipStderr, exitCode: zipExitCode },
      'export compressed'
    )

    succeeded = true
    return finalOutputPath
  } finally {
    await fs.rm(readerDirPath, { recursive: true, force: true }).catch(() => {})
    if (outputDirPath) {
      await fs
        .rm(outputDirPath, { recursive: true, force: true })
        .catch(() => {})
    }
    if (!succeeded) {
      await fs.rm(finalOutputPath, { force: true }).catch(() => {})
    }
  }
}

async function convertPDFToJPEGWithLock(conversionId, inputPath, mode) {
  const conversionDir = Path.join(Settings.path.compilesDir, conversionId)
  const lock = LockManager.acquire(conversionDir)
  try {
    return await convertPDFToJPEG(conversionId, conversionDir, inputPath, mode)
  } finally {
    lock.release()
  }
}

async function convertPDFToJPEG(conversionId, conversionDir, inputPath, mode) {
  const config = PDF_TO_JPEG_CONFIGS[mode]
  const newSourcePath = Path.join(conversionDir, PDF_TO_JPEG_INPUT_FILENAME)
  const dstPath = Path.join(conversionDir, PDF_TO_JPEG_OUTPUT_FILENAME)

  try {
    await fs.mkdir(conversionDir, { recursive: true })
    await fs.copyFile(inputPath, newSourcePath)
    const { stdout, stderr, exitCode } = await CommandRunner.promises.run(
      conversionId,
      [
        'pdftocairo',
        '-jpeg',
        '-jpegopt',
        `quality=${config.quality}`,
        '-singlefile',
        '-scale-to-x',
        config.width.toString(),
        '-scale-to-y',
        '-1', // maintain aspect ratio
        PDF_TO_JPEG_INPUT_FILENAME,
        PDF_TO_JPEG_OUTPUT_BASENAME,
      ],
      conversionDir,
      Settings.pdftocairoImage,
      Settings.conversionTimeoutSeconds * 1000,
      {},
      'conversions',
      null
    )
    if (exitCode !== 0) {
      throw new OError('Non-zero exit code from pdftocairo', {
        exitCode,
        stderr,
      })
    }
    logger.debug(
      { stdout, stderr, exitCode },
      'pdf-to-jpeg conversion completed'
    )

    const stat = await fs.lstat(dstPath)
    if (!stat.isFile()) {
      throw new OError('output.jpg is not a regular file', { stat })
    }

    // Clean up the source PDF to leave only the conversion result
    await fs.unlink(newSourcePath).catch(() => {})
  } catch (error) {
    await fs.rm(conversionDir, { force: true, recursive: true }).catch(() => {})
    throw new OError('pdf-to-jpeg conversion failed').withCause(error)
  }

  return dstPath
}

export default {
  promises: {
    convertToLaTeXWithLock,
    convertLaTeXToDocumentInDirWithLock,
    convertPDFToJPEGWithLock,
  },
}
