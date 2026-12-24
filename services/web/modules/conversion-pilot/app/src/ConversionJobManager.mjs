// Conversion jobs (#143): each uploaded file is sent to CLSI, which converts it
// in a container of its own (SandboxClient.mjs), and the draft made from the
// answer is kept while the user reviews it.
//
// - A user has at most one running job; a second upload is refused while it
//   runs. Starting a new job discards that user's finished one.
// - At most `maxJobs` jobs run on the server at once.
// - Cancelling, the timeout and shutdown close the request, which makes CLSI
//   remove the container.
// - A job has a scratch directory with the original and the page previews. It
//   is kept only while the user reviews a finished job, for `reviewMinutes`.
//   Refused, failed and unavailable jobs keep nothing.
// - Nothing here reads the uploaded file, and what the container answers is
//   checked before it is used (WorkerOutput.mjs, ConversionDraft.mjs).
// - Nothing here creates a project. An accepted draft becomes a project only
//   through the browser's ZIP upload to /project/new/upload.
//
// Jobs live in this process's memory, as Server CE runs one web process.

import crypto from 'node:crypto'
import fs from 'node:fs'
import Path from 'node:path'
import { buildDraft } from './ConversionDraft.mjs'
import { SandboxError } from './SandboxClient.mjs'
import { createOutputReader } from './WorkerOutput.mjs'

// CLSI stops the container at the timeout and says so; this is for when it
// does not answer. Starting and removing a container takes a few seconds.
const TIMEOUT_MARGIN_MS = 20_000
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
  'timeout',
])

export class ConversionError extends Error {
  /** @param {'in-progress' | 'busy'} code */
  constructor(code) {
    super(code)
    this.code = code
  }
}

export class ConversionJobManager {
  /**
   * @param {object} options
   * @param {ReturnType<import('./ConversionPilotSettings.mjs').readConversionPilotSettings>} options.settings
   * @param {string} options.scratchRoot
   * @param {string} options.appName
   * @param {ReturnType<import('./SandboxClient.mjs').createSandboxClient>} options.convert
   * @param {{ info: Function, warn: Function, error: Function }} [options.logger]
   * @param {() => number} [options.now]
   */
  constructor({ settings, scratchRoot, appName, convert, logger, now }) {
    this.settings = settings
    this.scratchRoot = scratchRoot
    this.appName = appName
    this.convert = convert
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
      abort: null,
      progress: null,
      previews: new Map(),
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
      if (job.discarded) throw new Error('cancelled before the conversion started')
      const { size } = await fs.promises.stat(input)
      if (size === 0) {
        await this.#cleanup(job)
        Object.assign(job, { status: 'refused', failure: 'malformed', finishedAt: this.now() })
        job.resolveSettled()
        return job
      }
      this.#run(job, input, size)
    } catch (error) {
      await fs.promises.rm(uploadPath, { force: true })
      this.#forget(job)
      await this.#cleanup(job)
      job.resolveSettled()
      throw error
    }
    return job
  }

  #run(job, input, bytes) {
    job.abort = new AbortController()
    job.timer = setTimeout(
      () => this.#stop(job, 'timeout'),
      this.settings.timeoutSeconds * 1000 + TIMEOUT_MARGIN_MS
    )
    this.#convert(job, input, bytes)
      .catch(error => {
        this.logger.error({ err: error, jobId: job.id }, 'conversion job failed')
        return { status: 'failed', failure: 'worker-error' }
      })
      .then(async outcome => {
        clearTimeout(job.timer)
        job.abort = null
        job.finishedAt = this.now()
        if (job.discarded || outcome.status !== 'done') await this.#cleanup(job)
        // Last, so that whoever sees the new status finds the files gone or complete
        Object.assign(job, outcome)
      })
      .catch(error =>
        this.logger.error({ err: error, jobId: job.id }, 'conversion job cleanup failed')
      )
      .finally(() => job.resolveSettled())
  }

  #stop(job, reason) {
    if (!job.abort || job.stopReason) return
    job.stopReason = reason
    job.abort.abort()
  }

  /** Convert the file. Returns what to set on the job. */
  async #convert(job, input, bytes) {
    const failed = failure => ({ status: 'failed', failure })
    const previewDir = Path.join(job.dir, 'previews')
    await fs.promises.mkdir(previewDir)
    const writes = []
    const reader = createOutputReader({
      maxPages: this.settings.maxPages,
      onProgress: progress => (job.progress = progress),
      onPreview: ({ page, width, height, data }) => {
        job.previews.set(page, { width, height })
        const write = fs.promises.writeFile(Path.join(previewDir, `page-${page}.png`), data)
        write.catch(() => {}) // reported below
        writes.push(write)
      },
    })

    let end
    try {
      end = await this.convert({
        path: input,
        bytes,
        settings: this.settings,
        signal: job.abort.signal,
        onOutput: chunk => reader.write(chunk),
      })
    } catch (error) {
      await Promise.allSettled(writes)
      if (job.discarded) return failed('cancelled')
      if (job.stopReason) {
        this.logger.warn({ jobId: job.id }, 'conversion job got no answer in time')
        return failed(job.stopReason)
      }
      this.logger.error({ err: error, jobId: job.id }, 'conversion job failed')
      return failed(error instanceof SandboxError && error.code !== 'incomplete' ? error.code : 'worker-error')
    }
    await Promise.all(writes)
    if (job.discarded) return failed('cancelled')
    if (end.outcome !== 'exited') {
      this.logger.warn({ jobId: job.id, outcome: end.outcome }, 'conversion job stopped')
      return failed(['timeout', 'memory', 'output-too-large'].includes(end.outcome) ? end.outcome : 'worker-error')
    }
    const result = reader.result()
    if (!result) {
      this.logger.warn({ jobId: job.id, exitCode: end.exitCode }, 'conversion worker gave no result')
      return failed('worker-error')
    }
    if (result.ok !== true && result.code === 'unexpected') {
      this.logger.warn({ jobId: job.id }, 'conversion worker met something unexpected')
      return failed('worker-error')
    }
    if (result.ok !== true) {
      return {
        status: 'refused',
        failure: REFUSALS.has(result.code) ? result.code : 'malformed',
      }
    }
    const built = buildDraft(result, { fileName: job.fileName, appName: this.appName })
    const pages = built.pages.map(page => ({
      ...page,
      preview: job.previews.get(page.page) ?? null,
    }))
    const kind = result.kind === 'image' ? 'image' : 'pdf'
    if (!built.available) {
      return { status: 'unavailable', failure: built.reason, kind, pages }
    }
    return {
      status: 'done',
      kind,
      format: kind === 'pdf' ? 'pdf' : result.format === 'jpeg' ? 'jpeg' : 'png',
      pages,
      draft: built.draft,
      original: built.original,
    }
  }

  /** The job if it belongs to this user and has not expired */
  get(userId, jobId) {
    this.sweep()
    const job = this.jobs.get(jobId)
    return job && job.userId === userId ? job : null
  }

  /** Cancel or discard a job. Resolves once its container is told to stop and its scratch is gone. */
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
    if (job.abort) {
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
  if (job.status === 'running' && job.progress) view.progress = job.progress
  if (job.failure) view.code = job.failure
  if (job.kind) view.kind = job.kind
  if (job.status === 'done' || job.status === 'unavailable') {
    view.pages = job.pages
  }
  if (job.status === 'done') {
    view.draft = job.draft
    view.original = job.original
  }
  return view
}
