import crypto from 'node:crypto'
import { constants } from 'node:fs'
import fs from 'node:fs/promises'
import Path from 'node:path'
import logger from '@overleaf/logger'
import Metrics from '@overleaf/metrics'
import Settings from '@overleaf/settings'
import { z } from '@overleaf/validation-tools'
import CommandRunner from './CommandRunner.js'
import CompileDirGuard from './CompileDirGuard.js'

// Turns an uploaded Word file into a LaTeX project (word-import/README.md).
//
// The file is not to be trusted, so it is only ever opened by a program in a
// container of its own: the image that compiles documents, without network,
// with little memory, for a short time. That program is copied into the
// directory of the conversion, so the image needs nothing new. What it leaves
// there is not trusted either.

const WORKER_DIR = Path.join(import.meta.dirname, '../../word-import')
const COMPILE_GROUP = 'word-import'
const MAX_REPORT_BYTES = 256 * 1024
const MAX_PROJECT_BYTES = 50 * 1024 * 1024
const MAX_DIR_BYTES = 200 * 1024 * 1024
// Most files take a second or two, so a class that imports at the same time
// waits its turn instead of being sent away
const MAX_WAITING = 40

const refusalSchema = z.object({
  ok: z.literal(false),
  code: z.string().regex(/^[a-z-]{1,40}$/),
  message: z.string().min(1).max(600),
})

const reportSchema = z.object({
  ok: z.literal(true),
  engine: z.enum(['pdflatex', 'lualatex']),
  files: z.array(z.string().max(300)).max(5000),
  counts: z.record(z.string().max(60), z.number().int().nonnegative()),
  items: z
    .array(
      z.object({
        kind: z.enum(['left-out', 'check', 'changed']),
        text: z.string().max(600),
        details: z.array(z.string().max(120)).max(20),
      })
    )
    .max(200),
})

const resultSchema = z.discriminatedUnion('ok', [refusalSchema, reportSchema])

const MESSAGES = {
  busy: 'Other Word files are being imported right now. Please try again in a minute.',
  'too-complex':
    'This Word file took too long to import. Split it into smaller files, for example one for each chapter, and import them one by one.',
  failed:
    'This Word file could not be imported. Open it in Word, save it as a new .docx file and try again.',
}

let running = 0
const waiting = []

/** @return {Promise<boolean>} false when it took too long to get a turn */
async function takeTurn() {
  if (running < Settings.wordImport.maxConcurrent) {
    running++
    return true
  }
  if (waiting.length >= MAX_WAITING) return false
  return await new Promise(resolve => {
    const timer = setTimeout(() => {
      waiting.splice(waiting.indexOf(start), 1)
      resolve(false)
    }, Settings.wordImport.maxWaitSeconds * 1000)
    const start = () => {
      clearTimeout(timer)
      resolve(true)
    }
    waiting.push(start)
  })
}

function endTurn() {
  // Whoever is next takes this turn over
  const next = waiting.shift()
  if (next) next()
  else running--
}

function isEnabled() {
  // Never without the container: the file would be opened next to this service
  return Boolean(
    Settings.wordImport?.enabled && Settings.clsi?.dockerRunner === true
  )
}

function refusal(code) {
  return { ok: false, code, message: MESSAGES[code] }
}

/**
 * @param {string} inputPath the uploaded file
 * @param {string} name what the user calls it, for the text of the report
 * @return {Promise<{ result: object, directory: string|null, projectPath?: string }>}
 *   the caller removes the directory
 */
async function convert(inputPath, name) {
  if (!(await takeTurn())) {
    Metrics.inc('word-import', 1, { status: 'busy' })
    return { result: refusal('busy'), directory: null }
  }
  const conversionId = crypto.randomUUID()
  const directory = Path.join(Settings.path.compilesDir, conversionId)
  try {
    await fs.mkdir(directory, { recursive: true })
    await copyWorker(Path.join(directory, 'worker'))
    await fs.copyFile(inputPath, Path.join(directory, 'input.docx'))
    let result = await run(conversionId, directory, name)
    const projectPath = Path.join(directory, 'output.zip')
    if (result.ok && !(await isPlainFile(projectPath, MAX_PROJECT_BYTES))) {
      logger.warn({ conversionId }, 'Word import left no usable project')
      result = refusal('failed')
    }
    Metrics.inc('word-import', 1, { status: result.ok ? 'ok' : result.code })
    return { result, directory, projectPath }
  } catch (err) {
    await cleanup(directory)
    throw err
  } finally {
    endTurn()
  }
}

async function run(conversionId, directory, name) {
  let container
  const watch = CompileDirGuard.watchSize(directory, MAX_DIR_BYTES, () =>
    container ? CommandRunner.promises.kill(container) : undefined
  )
  try {
    const { stderr, exitCode } = await new Promise((resolve, reject) => {
      container = CommandRunner.run(
        conversionId,
        [
          'python3',
          '-I',
          '-B',
          'worker/convert.py',
          'input.docx',
          'output.zip',
          'report.json',
          name,
        ],
        directory,
        null,
        Settings.wordImport.timeoutSeconds * 1000,
        {},
        COMPILE_GROUP,
        null,
        (err, output) => (err ? reject(err) : resolve(output))
      )
    })
    logger.debug({ conversionId, exitCode, stderr }, 'Word import ended')
  } catch (err) {
    if (err.timedout || err.terminated) {
      logger.info({ err, conversionId }, 'Word import was stopped')
      return refusal('too-complex')
    }
    if (err.message !== 'exited') throw err
    logger.warn({ err, conversionId }, 'Word import failed')
    return refusal('failed')
  } finally {
    watch.stop()
    await CompileDirGuard.promises.removeSpecialFiles(directory)
  }
  return await readReport(Path.join(directory, 'report.json'), conversionId)
}

async function copyWorker(target) {
  const packageDir = 'wordimport'
  await fs.mkdir(Path.join(target, packageDir), { recursive: true })
  await fs.copyFile(
    Path.join(WORKER_DIR, 'convert.py'),
    Path.join(target, 'convert.py')
  )
  for (const name of await fs.readdir(Path.join(WORKER_DIR, packageDir))) {
    if (name.endsWith('.py')) {
      await fs.copyFile(
        Path.join(WORKER_DIR, packageDir, name),
        Path.join(target, packageDir, name)
      )
    }
  }
}

async function isPlainFile(path, maxBytes) {
  try {
    const stat = await fs.lstat(path)
    return stat.isFile() && stat.size > 0 && stat.size <= maxBytes
  } catch (err) {
    if (err.code === 'ENOENT') return false
    throw err
  }
}

async function readReport(path, conversionId) {
  if (!(await isPlainFile(path, MAX_REPORT_BYTES))) {
    logger.warn({ conversionId }, 'Word import left no report')
    return refusal('failed')
  }
  const handle = await fs.open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  )
  let text
  try {
    text = await handle.readFile('utf8')
  } finally {
    await handle.close()
  }
  try {
    return resultSchema.parse(JSON.parse(text))
  } catch (err) {
    logger.warn({ err, conversionId }, 'Word import left a wrong report')
    return refusal('failed')
  }
}

async function cleanup(directory) {
  if (!directory) return
  await fs
    .rm(directory, { recursive: true, force: true })
    .catch(err =>
      logger.warn({ err, directory }, 'could not remove a Word import')
    )
}

export default { isEnabled, promises: { convert, cleanup } }
