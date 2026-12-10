import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import {
  ConversionError,
  ConversionJobManager,
  jobView,
  workerCommand,
} from '../../../app/src/ConversionJobManager.mjs'
import { readConversionPilotSettings } from '../../../app/src/ConversionPilotSettings.mjs'

const FAKE = Path.join(import.meta.dirname, '../fixtures/fake-worker.mjs')
const WORKER_DIR = Path.join(import.meta.dirname, '../../../worker')
const FIXTURES = Path.join(import.meta.dirname, '../../../../../../../doc/testing/fixtures/recognition-105')

function has(command, args = ['-v']) {
  try {
    execFileSync(command, args, { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
const REAL_WORKER = has('python3', ['--version']) && has('pdftotext') && fs.existsSync(FIXTURES)

function alive(pid) {
  try {
    process.kill(pid, 0)
  } catch {
    return false
  }
  // a zombie is dead but not yet reaped
  const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
  return stat.split(') ')[1]?.[0] !== 'Z'
}

async function waitFor(check, ms = 5000) {
  const deadline = Date.now() + ms
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out waiting')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

describe('ConversionJobManager', function () {
  let work, scratchRoot, uploads, manager, now

  function settings(overrides = {}) {
    return { ...readConversionPilotSettings({}), ...overrides }
  }

  async function makeManager(mode, overrides = {}) {
    manager = new ConversionJobManager({
      settings: settings(overrides),
      scratchRoot,
      appName: 'IIT Mandi LaTeX',
      now: () => now,
      command:
        mode === 'real'
          ? workerCommand
          : (_settings, input, scratch) => [
              process.execPath,
              [FAKE, mode, input, scratch],
            ],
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
    manager = null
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
    expect(fs.readFileSync(Path.join(job.dir, 'seen-input'), 'utf8')).to.equal('synthetic input')
    expect(job.draft).to.contain('50\\% of x\\_1 \\& \\{y\\}.')
    expect(job.original).to.equal('original.pdf')
    expect(fs.existsSync(manager.previewPath(job, 1))).to.equal(true)
    expect(manager.previewPath(job, 2)).to.equal(null)
    const view = jobView(job)
    expect(view).to.include({ status: 'done', fileName: 'notes.pdf', kind: 'pdf' })
    expect(view.pages[0].notices.map(notice => notice.code)).to.deep.equal(['columns'])
    expect(view).not.to.have.property('dir')

    expect(await manager.cancel('user-a', job.id)).to.equal(true)
    expect(scratchEntries()).to.deep.equal([])
    expect(manager.get('user-a', job.id)).to.equal(null)
  })

  it('keeps each job to its owner', async function () {
    await makeManager('text')
    const job = await start('user-a')
    await job.settled
    expect(manager.get('user-b', job.id)).to.equal(null)
    expect(await manager.cancel('user-b', job.id)).to.equal(false)
    expect(manager.get('user-a', job.id)).to.equal(job)
  })

  it('runs one job per user and refuses a second upload while it runs', async function () {
    await makeManager('sleep', { maxJobs: 2 })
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

  it('cancels a running job: the whole process group stops and the scratch is deleted', async function () {
    await makeManager('child')
    const job = await start()
    const pidFile = Path.join(job.dir, 'child.pid')
    await waitFor(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8'))
    const child = Number(fs.readFileSync(pidFile, 'utf8'))
    expect(alive(child)).to.equal(true)

    expect(await manager.cancel('user-a', job.id)).to.equal(true)
    await waitFor(() => !alive(child))
    expect(scratchEntries()).to.deep.equal([])
    expect(manager.get('user-a', job.id)).to.equal(null)
    expect(manager.running()).to.equal(0)
  })

  it('stops a job at its timeout, deletes its scratch and says why', async function () {
    await makeManager('sleep', { timeoutSeconds: 0.3 })
    const job = await start()
    await job.settled
    expect(job.status).to.equal('failed')
    expect(jobView(job)).to.include({ status: 'failed', code: 'timeout' })
    expect(scratchEntries()).to.deep.equal([])
    // the user can start again
    expect(manager.running()).to.equal(0)
  })

  it('kills a worker that ignores SIGTERM two seconds later', async function () {
    await makeManager('stubborn', { timeoutSeconds: 0.3 })
    const job = await start()
    const started = Date.now()
    await job.settled
    expect(Date.now() - started).to.be.within(2000, 6000)
    expect(job.status).to.equal('failed')
    expect(job.failure).to.equal('timeout')
    expect(scratchEntries()).to.deep.equal([])
  }, 10_000)

  it.each([
    ['refuse:encrypted', 'refused', 'encrypted'],
    ['refuse:malformed', 'refused', 'malformed'],
    ['refuse:too-many-pages', 'refused', 'too-many-pages'],
    ['refuse:something-new', 'refused', 'malformed'],
    ['garbage', 'failed', 'worker-error'],
    ['flood', 'failed', 'output-too-large'],
    ['scan', 'unavailable', 'needs-recognition'],
  ])('%s ends as %s (%s) and keeps no scratch', async function (mode, status, code) {
    await makeManager(mode)
    const job = await start()
    await job.settled
    expect(jobView(job)).to.include({ status, code })
    expect(jobView(job)).not.to.have.property('draft')
    expect(scratchEntries()).to.deep.equal([])
  })

  it('shows a photo only once a recognizer has read it', async function () {
    await makeManager('photo')
    const job = await start()
    await job.settled
    expect(job.status).to.equal('done')
    expect(job.original).to.equal('original.jpg')
    expect(job.draft).to.contain('\\[\nE = mc^2\n\\]')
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

  it('stops every job on shutdown', async function () {
    await makeManager('sleep')
    await start('user-a')
    await start('user-b')
    await manager.shutdown()
    expect(scratchEntries()).to.deep.equal([])
    expect(manager.running()).to.equal(0)
  })

  it('passes the limits to the worker', function () {
    const [python, args] = workerCommand(
      settings({ recognizer: ['/opt/recognizer', '--threads', '2'] }),
      '/scratch/input',
      '/scratch'
    )
    expect(python).to.equal('python3')
    expect(args.slice(0, 2)).to.deep.equal(['-I', '-B'])
    expect(args).to.include.members(['--max-bytes', String(10 * 1024 * 1024), '--max-pages', '10'])
    expect(args[args.indexOf('--recognizer') + 1]).to.equal('["/opt/recognizer","--threads","2"]')
    expect(args[args.indexOf('--cpu-seconds') + 1]).to.equal('150')
  })

  describe.runIf(REAL_WORKER)('with the real worker, Python and Poppler', function () {
    function pythonPdf(path, encrypt) {
      execFileSync('python3', [
        '-I',
        '-c',
        'import sys; sys.path.insert(0, sys.argv[1]); import test_convert; ' +
          'test_convert.make_pdf(sys.argv[2], ["Synthetic page for the job manager."], ' +
          'encrypt=(sys.argv[3], "owner") if sys.argv[3] != "-" else None)',
        WORKER_DIR,
        path,
        encrypt ?? '-',
      ])
      return path
    }

    it('converts the two-column fixture', async function () {
      await makeManager('real')
      const path = upload()
      fs.copyFileSync(Path.join(FIXTURES, 'two-column.pdf'), path)
      const job = await start('user-a', path)
      await job.settled
      expect(job.status).to.equal('done')
      expect(job.draft).to.contain('\\begin{document}')
      expect(job.draft).to.contain('% ==== Page 1 of 1 ====')
      expect(job.pages[0].notices.map(notice => notice.code)).to.include('columns')
      expect(fs.existsSync(manager.previewPath(job, 1))).to.equal(true)
    }, 30_000)

    it('refuses encrypted and malformed PDFs with their own codes', async function () {
      await makeManager('real')
      for (const [content, code] of [
        [pythonPdf(Path.join(work, 'locked.pdf'), 'secret'), 'encrypted'],
        [pythonPdf(Path.join(work, 'owner-only.pdf'), ''), 'encrypted'],
        ['%PDF-1.4\nnot really a PDF', 'malformed'],
        ['<html>not a PDF</html>', 'unsupported-type'],
      ]) {
        const path = upload()
        if (content.startsWith('/')) fs.copyFileSync(content, path)
        else fs.writeFileSync(path, content)
        const job = await start('user-a', path)
        await job.settled
        expect(jobView(job)).to.include({ status: 'refused', code })
        expect(scratchEntries()).to.deep.equal([])
      }
    }, 30_000)

    it('leaves the scanned fixture unavailable without a recognizer', async function () {
      await makeManager('real')
      const path = upload()
      fs.copyFileSync(Path.join(FIXTURES, 'phone-photo.jpg'), path)
      const job = await start('user-a', path)
      await job.settled
      expect(jobView(job)).to.include({ status: 'unavailable', code: 'needs-recognition' })
      expect(job.pages[0].notices.map(notice => notice.code)).to.deep.equal(['photo-omitted'])
      expect(scratchEntries()).to.deep.equal([])
    }, 30_000)

    it('times out the real worker without leaving processes or scratch', async function () {
      await makeManager('real', { timeoutSeconds: 0.2 })
      const path = upload()
      fs.copyFileSync(Path.join(FIXTURES, 'mixed-scan.pdf'), path)
      const job = await start('user-a', path)
      const pid = job.process.pid
      await job.settled
      expect(jobView(job)).to.include({ status: 'failed', code: 'timeout' })
      expect(alive(pid)).to.equal(false)
      const left = execFileSync('ps', ['-eo', 'pgid=,args='], { encoding: 'utf8' })
        .split('\n')
        .filter(line => line.includes(job.id) || line.includes(scratchRoot))
      expect(left).to.deep.equal([])
      expect(scratchEntries()).to.deep.equal([])
    }, 30_000)

    it('cancels the real worker while a Poppler tool runs, leaving no processes or scratch', async function () {
      await makeManager('real')
      const path = upload()
      fs.copyFileSync(Path.join(FIXTURES, 'mixed-scan.pdf'), path)
      const job = await start('user-a', path)
      const dir = job.dir
      const processes = () =>
        execFileSync('ps', ['-eo', 'args='], { encoding: 'utf8' })
          .split('\n')
          .filter(line => line.includes(dir))
      // Poppler's tools run in process groups of their own, under the worker
      await waitFor(() => processes().some(line => /^pdf\w+ /.test(line)))
      expect(await manager.cancel('user-a', job.id)).to.equal(true)
      expect(manager.get('user-a', job.id)).to.equal(null)
      expect(processes()).to.deep.equal([])
      expect(scratchEntries()).to.deep.equal([])
    }, 30_000)
  })
})
