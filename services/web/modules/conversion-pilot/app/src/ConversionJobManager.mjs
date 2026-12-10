// Runs conversion jobs (#143): one worker process per job, in a scratch
// directory of its own that is deleted whatever happens.
//
// - A user has at most one running job; a second upload is refused while it
//   runs. Starting a new job discards that user's finished one.
// - At most `maxJobs` jobs run on the server at once.
// - The worker runs in its own process group. At the timeout, on cancel and on
//   shutdown it gets SIGTERM, which stops the Poppler tool it is waiting for,
//   then SIGKILL two seconds later.
// - A finished job keeps its scratch (the original and page previews) only
//   while the user reviews it, for `reviewMinutes`. Refused, failed and
//   unavailable jobs keep nothing.
// - Nothing here creates a project. An accepted draft becomes a project only
//   through the browser's ZIP upload to /project/new/upload.
//
// Jobs live in this process's memory, as Server CE runs one web process.

import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import Path from 'node:path'
import { buildDraft } from './ConversionDraft.mjs'

const WORKER = Path.join(import.meta.dirname, '../../worker/convert.py')
const MAX_OUTPUT = 8 * 1024 * 1024
const KILL_GRACE_MS = 2000
const STALE_SCRATCH_MS = 60 * 60 * 1000

// Refusal codes the worker sends; anything else is reported as malformed
export const REFUSALS = new Set([
  'unsupported-type',
  'too-large',
  'too-many-pages',
  'page-too-large',
  'too-many-pixels',
  'encrypted',
  'malformed',
  'memory',
  'tool-timeout',
])

export class ConversionError extends Error {
  /** @param {'in-progress' | 'busy'} code */
  constructor(code) {
    super(code)
    this.code = code
  }
}

/** The worker's command line for one job */
export function workerCommand(settings, input, scratch) {
  const args = [
    '-I',
    '-B',
    WORKER,
    input,
    scratch,
    '--max-bytes',
    String(settings.maxBytes),
    '--max-pages',
    String(settings.maxPages),
    '--max-pixels',
    String(settings.maxPixels),
    '--memory-mb',
    String(settings.memoryMb),
    '--cpu-seconds',
    String(Math.ceil(settings.timeoutSeconds) + 30),
  ]
  if (settings.recognizer) {
    args.push(
      '--recognizer',
      JSON.stringify(settings.recognizer),
      '--recognizer-memory-mb',
      String(settings.recognizerMemoryMb)
    )
  }
  return [settings.python, args]
}

export class ConversionJobManager {
  /**
   * @param {object} options
   * @param {ReturnType<import('./ConversionPilotSettings.mjs').readConversionPilotSettings>} options.settings
   * @param {string} options.scratchRoot
   * @param {string} options.appName
   * @param {(settings: object, input: string, scratch: string) => [string, string[]]} [options.command]
   * @param {{ info: Function, warn: Function, error: Function }} [options.logger]
   * @param {() => number} [options.now]
   */
  constructor({ settings, scratchRoot, appName, command, logger, now }) {
    this.settings = settings
    this.scratchRoot = scratchRoot
    this.appName = appName
    this.command = command || workerCommand
    this.logger = logger || { info() {}, warn() {}, error() {} }
    this.now = now || Date.now
    /** @type {Map<string, any>} */
    this.jobs = new Map()
    /** @type {Map<string, any>} */
    this.byUser = new Map()
  }

  /** Create the scratch root and remove what a crashed process left behind */
  async prepare() {
    await fs.promises.mkdir(this.scratchRoot, { recursive: true, mode: 0o700 })
    for (const entry of await fs.promises.readdir(this.scratchRoot)) {
      const path = Path.join(this.scratchRoot, entry)
      try {
        const stat = await fs.promises.stat(path)
        if (this.now() - stat.mtimeMs > STALE_SCRATCH_MS) {
          await fs.promises.rm(path, { recursive: true, force: true })
        }
      } catch {}
    }
    this.sweeper = setInterval(() => this.sweep(), 60_000)
    this.sweeper.unref()
  }

  running() {
    let count = 0
    for (const job of this.jobs.values()) if (job.status === 'running') count++
    return count
  }

  /**
   * Start converting an uploaded file. The upload is moved into the job's
   * scratch directory, or deleted if the job cannot start.
   */
  async start({ userId, uploadPath, fileName }) {
    this.sweep()
    const previous = this.byUser.get(userId)
    if (previous?.status === 'running') {
      await fs.promises.rm(uploadPath, { force: true })
      throw new ConversionError('in-progress')
    }
    if (this.running() >= this.settings.maxJobs) {
      await fs.promises.rm(uploadPath, { force: true })
      throw new ConversionError('busy')
    }
    // Registered before the first await, so two uploads at once cannot both start
    const job = {
      id: crypto.randomUUID(),
      userId,
      fileName,
      status: 'running',
      createdAt: this.now(),
      dir: null,
      process: null,
    }
    job.settled = new Promise(resolve => (job.resolveSettled = resolve))
    if (previous) this.#forget(previous)
    this.jobs.set(job.id, job)
    this.byUser.set(userId, job)
    if (previous) await this.#remove(previous)

    try {
      job.dir = await fs.promises.mkdtemp(Path.join(this.scratchRoot, 'job-'))
      const input = Path.join(job.dir, 'input')
      await fs.promises.rename(uploadPath, input).catch(async error => {
        if (error.code !== 'EXDEV') throw error
        await fs.promises.copyFile(uploadPath, input)
        await fs.promises.rm(uploadPath, { force: true })
      })
      if (job.discarded) throw new Error('cancelled before the worker started')
      this.#run(job, input)
    } catch (error) {
      await fs.promises.rm(uploadPath, { force: true })
      this.#forget(job)
      await this.#cleanup(job)
      job.resolveSettled()
      throw error
    }
    return job
  }

  #run(job, input) {
    const [file, args] = this.command(this.settings, input, job.dir)
    const child = spawn(file, args, {
      cwd: job.dir,
      detached: true, // its own process group, so the whole group can be stopped
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
        LANG: 'C.UTF-8',
        HOME: job.dir,
        TMPDIR: job.dir,
      },
    })
    job.process = child
    const output = []
    let outputBytes = 0
    let errors = ''
    child.stdout.on('data', chunk => {
      outputBytes += chunk.length
      if (outputBytes > MAX_OUTPUT) {
        this.#stop(job, 'output-too-large')
      } else {
        output.push(chunk)
      }
    })
    child.stderr.on('data', chunk => {
      errors = (errors + chunk.toString('utf8')).slice(-4000)
    })
    job.timer = setTimeout(
      () => this.#stop(job, 'timeout'),
      this.settings.timeoutSeconds * 1000
    )
    child.on('error', error => {
      // spawn failed (no Python): 'close' follows
      errors += String(error)
    })
    child.on('close', (code, signal) => {
      clearTimeout(job.timer)
      clearTimeout(job.killTimer)
      job.process = null
      this.#finish(job, { code, signal, stdout: Buffer.concat(output), stderr: errors })
        .catch(error => this.logger.error({ err: error, jobId: job.id }, 'conversion job cleanup failed'))
        .finally(() => job.resolveSettled())
    })
  }

  #stop(job, reason) {
    if (!job.process || job.stopReason) return
    job.stopReason = reason
    const signalGroup = signal => {
      try {
        process.kill(-job.process.pid, signal)
      } catch {}
    }
    signalGroup('SIGTERM')
    job.killTimer = setTimeout(() => job.process && signalGroup('SIGKILL'), KILL_GRACE_MS)
  }

  async #finish(job, { code, signal, stdout, stderr }) {
    job.finishedAt = this.now()
    if (job.discarded) {
      await this.#cleanup(job)
      return
    }
    const fail = async (status, failure) => {
      Object.assign(job, { status, failure })
      await this.#cleanup(job)
    }
    if (job.stopReason === 'timeout') {
      this.logger.warn({ jobId: job.id }, 'conversion job timed out')
      return fail('failed', 'timeout')
    }
    if (job.stopReason) {
      return fail('failed', job.stopReason)
    }
    let result
    try {
      result = JSON.parse(stdout.toString('utf8'))
    } catch {
      this.logger.warn({ jobId: job.id, code, signal, stderr }, 'conversion worker failed')
      return fail('failed', signal === 'SIGKILL' || signal === 'SIGXCPU' ? 'timeout' : 'worker-error')
    }
    if (result.ok !== true) {
      return fail('refused', REFUSALS.has(result.code) ? result.code : 'malformed')
    }
    const built = buildDraft(result, { fileName: job.fileName, appName: this.appName })
    job.kind = result.kind
    job.format = result.kind === 'pdf' ? 'pdf' : result.format
    job.recognizer = Boolean(result.recognizer && !result.recognizer.failed)
    job.pages = built.pages
    if (!built.available) {
      return fail('unavailable', built.reason)
    }
    job.draft = built.draft
    job.original = built.original
    job.status = 'done'
  }

  /** The job if it belongs to this user and has not expired */
  get(userId, jobId) {
    this.sweep()
    const job = this.jobs.get(jobId)
    return job && job.userId === userId ? job : null
  }

  /** Cancel or discard a job. Resolves once its process has stopped and its scratch is gone. */
  async cancel(userId, jobId) {
    const job = this.get(userId, jobId)
    if (!job) return false
    this.#forget(job)
    await this.#remove(job)
    return true
  }

  /** Discard finished jobs whose review time is over */
  sweep() {
    const limit = this.settings.reviewMinutes * 60 * 1000
    for (const job of this.jobs.values()) {
      if (job.finishedAt && this.now() - job.finishedAt > limit) {
        this.#forget(job)
        this.#remove(job).catch(error =>
          this.logger.error({ err: error, jobId: job.id }, 'conversion job cleanup failed')
        )
      }
    }
  }

  /** Stop every job and delete every scratch directory */
  async shutdown() {
    clearInterval(this.sweeper)
    const jobs = [...this.jobs.values()]
    jobs.forEach(job => this.#forget(job))
    await Promise.all(jobs.map(job => this.#remove(job)))
  }

  /** Path of a page preview of a finished job, or null */
  previewPath(job, page) {
    if (job.status !== 'done') return null
    const entry = job.pages.find(item => item.page === page)
    if (!entry?.preview || job.kind !== 'pdf') return null
    return Path.join(job.dir, 'previews', `page-${entry.page}.png`)
  }

  /** Path of the uploaded original of a finished job, or null */
  originalPath(job) {
    return job.status === 'done' ? Path.join(job.dir, 'input') : null
  }

  #forget(job) {
    job.discarded = true
    this.jobs.delete(job.id)
    if (this.byUser.get(job.userId) === job) this.byUser.delete(job.userId)
  }

  async #remove(job) {
    if (job.process) {
      this.#stop(job, 'cancelled')
      await job.settled
    } else {
      await this.#cleanup(job)
    }
  }

  async #cleanup(job) {
    if (job.dir) {
      await fs.promises.rm(job.dir, { recursive: true, force: true })
      job.dir = null
    }
  }
}

/** What the browser sees of a job */
export function jobView(job) {
  const view = {
    id: job.id,
    status: job.status,
    fileName: job.fileName,
  }
  if (job.failure) view.code = job.failure
  if (job.kind) view.kind = job.kind
  if (job.status === 'done' || job.status === 'unavailable') {
    view.pages = job.pages
    view.recognizer = job.recognizer
  }
  if (job.status === 'done') {
    view.draft = job.draft
    view.original = job.original
  }
  return view
}
