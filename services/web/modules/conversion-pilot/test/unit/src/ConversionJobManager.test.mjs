import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import {
  ConversionError,
  ConversionJobManager,
  jobView,
} from '../../../app/src/ConversionJobManager.mjs'
import { readConversionPilotSettings } from '../../../app/src/ConversionPilotSettings.mjs'
import { createSandboxClient } from '../../../app/src/SandboxClient.mjs'
import { WordError } from '../../../app/src/WordClient.mjs'
import { startFakeClsi } from '../fixtures/fake-clsi.mjs'

async function waitFor(check, ms = 5000) {
  const deadline = Date.now() + ms
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out waiting')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

describe('ConversionJobManager', function () {
  let work, scratchRoot, uploads, manager, clsi, now, logged

  async function makeManager(mode, overrides = {}) {
    clsi = await startFakeClsi(mode)
    logged = []
    const log = (fields, message) => logged.push({ ...fields, message })
    manager = new ConversionJobManager({
      settings: { ...readConversionPilotSettings({}), ...overrides },
      scratchRoot,
      appName: 'IIT Mandi LaTeX',
      now: () => now,
      convert: createSandboxClient(clsi.url),
      logger: { info: log, warn: log, error: log },
    })
    await manager.prepare()
    return manager
  }

  let uploadCount = 0
  function upload(content = '%PDF-1.4 synthetic') {
    const path = Path.join(uploads, `upload-${++uploadCount}`)
    fs.writeFileSync(path, content)
    return path
  }

  function start(userId = 'user-a', path = upload()) {
    return manager.start({ userId, uploadPath: path, fileName: 'notes.pdf' })
  }

  function scratchEntries() {
    return fs.readdirSync(scratchRoot)
  }

  beforeEach(async function () {
    now = Date.now()
    work = fs.mkdtempSync(Path.join(os.tmpdir(), 'conversion-jobs-'))
    scratchRoot = Path.join(work, 'scratch')
    uploads = Path.join(work, 'uploads')
    fs.mkdirSync(uploads)
  })

  afterEach(async function () {
    await manager?.shutdown()
    await clsi?.close()
    manager = clsi = null
    fs.rmSync(work, { recursive: true, force: true })
  })

  it('converts a file and keeps its scratch only until the draft is discarded', async function () {
    await makeManager('text')
    const path = upload('synthetic input')
    const job = await start('user-a', path)
    expect(job.status).to.equal('running')
    expect(fs.existsSync(path)).to.equal(false) // moved into the job's scratch
    await job.settled

    expect(job.status).to.equal('done')
    expect(clsi.requests[0].body.toString()).to.equal('synthetic input')
    expect(job.draft).to.contain('50\\% of x\\_1 \\& \\{y\\}.')
    expect(job.original).to.equal('original.pdf')
    expect(
      fs.readFileSync(manager.previewPath(job, 1)).subarray(1, 4).toString()
    ).to.equal('PNG')
    expect(manager.previewPath(job, 2)).to.equal(null)
    const view = jobView(job)
    expect(view).to.include({
      status: 'done',
      fileName: 'notes.pdf',
      kind: 'pdf',
    })
    expect(view.pages[0].preview).to.deep.equal({ width: 77, height: 110 })
    expect(view.pages[0].notices.map(notice => notice.code)).to.deep.equal([
      'columns',
    ])
    expect(view).not.to.have.any.keys('dir', 'progress', 'abort')

    expect(await manager.cancel('user-a', job.id)).to.equal(true)
    expect(scratchEntries()).to.deep.equal([])
    expect(manager.get('user-a', job.id)).to.equal(null)
  })

  it('sends the size and every limit to CLSI', async function () {
    await makeManager('text', { timeoutSeconds: 60, maxPages: 7 })
    await (
      await start('user-a', upload('12345'))
    ).settled
    const [{ url, headers, method }] = clsi.requests
    expect(method).to.equal('POST')
    expect(url.pathname).to.equal('/convert/pdf-to-latex')
    expect(headers['content-length']).to.equal('5')
    expect(Object.fromEntries(url.searchParams)).to.deep.equal({
      timeoutSeconds: '60',
      memoryMb: '1536',
      cpus: '2',
      maxPages: '7',
      maxPixels: '500000000',
      maxOutputMb: '256',
    })
  })

  it('keeps each job to its owner', async function () {
    await makeManager('text')
    const job = await start('user-a')
    await job.settled
    expect(manager.get('user-b', job.id)).to.equal(null)
    expect(await manager.cancel('user-b', job.id)).to.equal(false)
    expect(manager.get('user-a', job.id)).to.equal(job)
  })

  it('says how far a running job is', async function () {
    await makeManager('hang')
    const job = await start()
    await waitFor(() => job.progress)
    expect(jobView(job)).to.deep.equal({
      id: job.id,
      status: 'running',
      fileName: 'notes.pdf',
      progress: { step: 'reading', done: 2, total: 7 },
    })
  })

  it('runs one job per user and refuses a second upload while it runs', async function () {
    await makeManager('hang', { maxJobs: 2 })
    const first = await start('user-a')
    const second = upload()
    const refused = await start('user-a', second).catch(error => error)
    expect(refused).to.be.instanceOf(ConversionError)
    expect(refused.code).to.equal('in-progress')
    expect(fs.existsSync(second)).to.equal(false) // the refused upload is deleted
    const other = await start('user-b')
    expect(other.status).to.equal('running')
    // the server-wide limit
    const third = upload()
    const busy = await start('user-c', third).catch(error => error)
    expect(busy).to.be.instanceOf(ConversionError)
    expect(busy.code).to.equal('busy')
    expect(fs.existsSync(third)).to.equal(false)
    expect(manager.running()).to.equal(2)
    await manager.cancel('user-a', first.id)
    expect((await start('user-c')).status).to.equal('running')
  })

  it('discards the finished job of a user who starts another', async function () {
    await makeManager('text')
    const first = await start()
    await first.settled
    const firstDir = first.dir
    const second = await start()
    await second.settled
    expect(fs.existsSync(firstDir)).to.equal(false)
    expect(manager.get('user-a', first.id)).to.equal(null)
    expect(manager.get('user-a', second.id).status).to.equal('done')
  })

  it('cancels a running job: the request is closed, which stops the container, and the scratch is deleted', async function () {
    await makeManager('hang')
    const job = await start()
    await waitFor(() => job.progress)
    expect(clsi.requests[0].closed).to.equal(false)
    expect(await manager.cancel('user-a', job.id)).to.equal(true)
    await waitFor(() => clsi.requests[0].closed)
    expect(scratchEntries()).to.deep.equal([])
    expect(manager.get('user-a', job.id)).to.equal(null)
    expect(manager.running()).to.equal(0)
  })

  it('gives up on a CLSI that does not answer in time', async function () {
    await makeManager('hang', { timeoutSeconds: -19.7 }) // and 20 seconds of margin
    const job = await start()
    await job.settled
    expect(jobView(job)).to.include({ status: 'failed', code: 'timeout' })
    await waitFor(() => clsi.requests[0].closed)
    expect(scratchEntries()).to.deep.equal([])
    expect(manager.running()).to.equal(0) // the user can start again
  })

  it.each([
    ['refuse:encrypted', 'refused', 'encrypted'],
    ['refuse:malformed', 'refused', 'malformed'],
    ['refuse:too-many-pages', 'refused', 'too-many-pages'],
    ['refuse:timeout', 'refused', 'timeout'],
    ['refuse:something-new', 'refused', 'malformed'],
    ['refuse:unexpected', 'failed', 'worker-error'],
    ['outcome:timeout', 'failed', 'timeout'],
    ['outcome:memory', 'failed', 'memory'],
    ['outcome:output-too-large', 'failed', 'output-too-large'],
    ['outcome:failed', 'failed', 'worker-error'],
    ['outcome:nonsense', 'failed', 'worker-error'],
    ['garbage', 'failed', 'worker-error'],
    ['no-result', 'failed', 'worker-error'],
    ['forged-preview', 'failed', 'worker-error'],
    ['cut-off', 'failed', 'worker-error'],
    ['not-frames', 'failed', 'worker-error'],
    ['broken', 'failed', 'worker-error'],
    ['busy', 'failed', 'busy'],
    ['sandbox-unavailable', 'failed', 'sandbox-unavailable'],
    ['blank', 'unavailable', 'no-content'],
  ])(
    '%s ends as %s (%s) and keeps no scratch',
    async function (mode, status, code) {
      await makeManager(mode)
      const job = await start()
      await job.settled
      expect(jobView(job)).to.include({ status, code })
      expect(jobView(job)).not.to.have.property('draft')
      expect(scratchEntries()).to.deep.equal([])
    }
  )

  it('refuses an empty file without sending it', async function () {
    await makeManager('text')
    const job = await start('user-a', upload(''))
    await job.settled
    expect(jobView(job)).to.include({ status: 'refused', code: 'malformed' })
    expect(clsi.requests).to.have.length(0)
    expect(scratchEntries()).to.deep.equal([])
  })

  it('fails without another way to convert when CLSI is not there', async function () {
    await makeManager('text')
    await clsi.close()
    const job = await start()
    await job.settled
    expect(jobView(job)).to.include({ status: 'failed', code: 'worker-error' })
    expect(scratchEntries()).to.deep.equal([])
  })

  it('shows a photo as it was uploaded', async function () {
    await makeManager('photo')
    const job = await start()
    await job.settled
    expect(job.status).to.equal('done')
    expect(job.format).to.equal('jpeg')
    expect(job.original).to.equal('original.jpg')
    expect(manager.originalPath(job)).to.equal(Path.join(job.dir, 'input'))
    expect(manager.previewPath(job, 1)).to.equal(null)
  })

  it('forgets a finished job after the review time and deletes its scratch', async function () {
    await makeManager('text', { reviewMinutes: 30 })
    const job = await start()
    await job.settled
    now += 29 * 60 * 1000
    expect(manager.get('user-a', job.id)).to.equal(job)
    now += 2 * 60 * 1000
    expect(manager.get('user-a', job.id)).to.equal(null)
    await waitFor(() => scratchEntries().length === 0)
  })

  it('removes scratch left by a crashed process at start-up, but not recent scratch', async function () {
    fs.mkdirSync(Path.join(scratchRoot, 'job-old'), { recursive: true })
    fs.mkdirSync(Path.join(scratchRoot, 'job-recent'))
    const old = new Date(now - 2 * 60 * 60 * 1000)
    fs.utimesSync(Path.join(scratchRoot, 'job-old'), old, old)
    await makeManager('text')
    expect(scratchEntries()).to.deep.equal(['job-recent'])
  })

  describe('for Word', function () {
    async function convert(makeWord) {
      await makeManager('text')
      manager.makeWord = makeWord
      const uploadPath = Path.join(uploads, 'word-upload')
      fs.writeFileSync(uploadPath, '%PDF-1.4 synthetic')
      const job = await manager.start({
        userId: 'user-a',
        uploadPath,
        fileName: 'notes.pdf',
        target: 'word',
      })
      await job.settled
      return job
    }

    it('keeps the Word file for the download, and shows no draft', async function () {
      let sent
      const job = await convert(async options => {
        sent = options
        fs.writeFileSync(options.output, 'docx')
      })
      expect(job.status).to.equal('done')
      expect(sent.originalName).to.equal('original.pdf')
      expect(sent.draft).to.contain('\\begin{document}')
      expect(fs.readFileSync(manager.wordPath(job), 'utf8')).to.equal('docx')
      const view = jobView(job)
      expect(view.target).to.equal('word')
      expect(view).to.not.have.any.keys('draft', 'original')
      expect(manager.previewPath(job, 1)).to.equal(null)
    })

    it.each([
      [new WordError('timeout'), 'timeout'],
      [new WordError('memory'), 'memory'],
      [new WordError('busy'), 'busy'],
      [new WordError('worker-error'), 'worker-error'],
      [new Error('no answer'), 'worker-error'],
    ])('keeps nothing when it fails: %s', async function (error, failure) {
      const job = await convert(async () => {
        throw error
      })
      expect(job).to.include({ status: 'failed', failure, dir: null })
      expect(manager.wordPath(job)).to.equal(null)
      expect(fs.readdirSync(scratchRoot)).to.deep.equal([])
    })

    it('exposes neither preview nor original for a Word job made from a photo', async function () {
      await makeManager('photo')
      manager.makeWord = async options => {
        fs.writeFileSync(options.output, 'docx')
      }
      const uploadPath = Path.join(uploads, 'word-photo')
      fs.writeFileSync(uploadPath, 'jpeg bytes')
      const job = await manager.start({
        userId: 'user-a',
        uploadPath,
        fileName: 'scan.jpg',
        target: 'word',
      })
      await job.settled
      expect(job.status).to.equal('done')
      expect(manager.originalPath(job)).to.equal(null)
      expect(manager.previewPath(job, 1)).to.equal(null)
      expect(fs.readFileSync(manager.wordPath(job), 'utf8')).to.equal('docx')
    })

    it('aborts the Word request and removes scratch on cancel', async function () {
      await makeManager('text')
      let aborted = false
      let started
      const entered = new Promise(resolve => (started = resolve))
      manager.makeWord = async ({ signal }) => {
        started()
        await new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true
            reject(new Error('aborted'))
          })
        })
      }
      const uploadPath = Path.join(uploads, 'word-cancel')
      fs.writeFileSync(uploadPath, '%PDF-1.4 synthetic')
      const job = await manager.start({
        userId: 'user-a',
        uploadPath,
        fileName: 'notes.pdf',
        target: 'word',
      })
      await entered
      expect(jobView(job).progress).to.deep.equal({
        step: 'word',
        done: 0,
        total: 1,
      })
      expect(await manager.cancel('user-a', job.id)).to.equal(true)
      expect(aborted).to.equal(true)
      expect(fs.readdirSync(scratchRoot)).to.deep.equal([])
    })
  })

  it('stops every job on shutdown', async function () {
    await makeManager('hang')
    await start('user-a')
    await start('user-b')
    await waitFor(() => clsi.requests.length === 2)
    await manager.shutdown()
    await waitFor(() => clsi.requests.every(request => request.closed))
    expect(scratchEntries()).to.deep.equal([])
    expect(manager.running()).to.equal(0)
  })

  it('never logs the name or the content of a file', async function () {
    await makeManager('garbage')
    await (
      await start()
    ).settled
    expect(logged.length).to.be.greaterThan(0)
    expect(JSON.stringify(logged)).not.to.contain('notes.pdf')
  })
})
