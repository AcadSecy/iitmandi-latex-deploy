import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import { Writable } from 'node:stream'
import { startFakeClsi } from '../fixtures/fake-clsi.mjs'

const MODULE = Path.join(import.meta.dirname, '../../..')
const WEB = '../../../../../app/src'

// A response that records what the handlers send
function response() {
  const res = new Writable({
    write(chunk, encoding, callback) {
      res.body = Buffer.concat([res.body, chunk])
      callback()
    },
  })
  Object.assign(res, {
    statusCode: 200,
    headers: {},
    body: Buffer.alloc(0),
    headersSent: false,
    status: vi.fn(code => {
      res.statusCode = code
      return res
    }),
    json: vi.fn(data => {
      res.data = data
      res.emit('finish')
      return res
    }),
    set: vi.fn(headers => {
      Object.assign(res.headers, headers)
      return res
    }),
    attachment: vi.fn(filename => {
      res.headers['Content-Disposition'] = `attachment; filename="${filename}"`
      return res
    }),
    end: vi.fn(() => {
      res.emit('finish')
      return res
    }),
  })
  res.finished = new Promise(resolve => res.on('finish', resolve))
  return res
}

describe('ConversionPilotController', function () {
  let controller, jobs, clsi, work, uploads, projectCreation, mode

  beforeEach(async function () {
    work = fs.mkdtempSync(Path.join(os.tmpdir(), 'conversion-controller-'))
    uploads = Path.join(work, 'uploads')
    fs.mkdirSync(uploads)
    mode = 'text'
    vi.resetModules()
    vi.doMock('@overleaf/logger', () => ({
      default: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
    }))
    vi.doMock(`${WEB}/Features/Authentication/SessionManager.mjs`, () => ({
      default: { getLoggedInUserId: session => session?.user?._id ?? null },
    }))
    // Project creation is watched: a conversion must never call it
    projectCreation = {
      createProjectFromZipArchive: vi.fn(),
      createProjectFromZipArchiveWithName: vi.fn(),
      createBlankProject: vi.fn(),
      createBasicProject: vi.fn(),
    }
    vi.doMock(`${WEB}/Features/Uploads/ProjectUploadManager.mjs`, () => ({
      default: { promises: projectCreation, ...projectCreation },
    }))
    vi.doMock(`${WEB}/Features/Project/ProjectCreationHandler.mjs`, () => ({
      default: { promises: projectCreation, ...projectCreation },
    }))
    const [
      { ConversionJobManager },
      { readConversionPilotSettings },
      { createController },
      { createSandboxClient },
    ] = await Promise.all([
      import('../../../app/src/ConversionJobManager.mjs'),
      import('../../../app/src/ConversionPilotSettings.mjs'),
      import('../../../app/src/ConversionPilotController.mjs'),
      import('../../../app/src/SandboxClient.mjs'),
    ])
    clsi = await startFakeClsi(() => mode)
    jobs = new ConversionJobManager({
      settings: readConversionPilotSettings({}),
      scratchRoot: Path.join(work, 'scratch'),
      appName: 'IIT Mandi LaTeX',
      convert: createSandboxClient(clsi.url),
    })
    await jobs.prepare()
    controller = createController(jobs)
  })

  afterEach(async function () {
    await jobs.shutdown()
    await clsi.close()
    vi.doUnmock('@overleaf/logger')
    fs.rmSync(work, { recursive: true, force: true })
  })

  function request(userId, { params = {}, file } = {}) {
    return { session: { user: { _id: userId } }, params, file }
  }

  function uploaded(name = 'notes.pdf', content = '%PDF-1.4 synthetic') {
    const path = Path.join(uploads, `${Math.random()}`)
    fs.writeFileSync(path, content)
    return { path, originalname: name }
  }

  async function startJob(userId = 'user-a', file = uploaded()) {
    const res = response()
    controller.startJob(request(userId, { file }), res, error => {
      throw error
    })
    await res.finished
    return res
  }

  async function call(handler, userId, params) {
    const res = response()
    handler(request(userId, { params }), res, error => {
      throw error
    })
    await res.finished
    return res
  }

  function scratchEntries() {
    return fs.readdirSync(Path.join(work, 'scratch'))
  }

  it('starts a job and shows it only to its owner', async function () {
    const started = await startJob()
    expect(started.statusCode).to.equal(200)
    const { id } = started.data.job
    expect(started.data.job).to.include({
      status: 'running',
      fileName: 'notes.pdf',
    })
    await jobs.get('user-a', id).settled

    const own = await call(controller.getJob, 'user-a', { jobId: id })
    expect(own.data.job).to.include({
      status: 'done',
      original: 'original.pdf',
    })
    expect(own.data.job.draft).to.contain('\\begin{document}')

    for (const handler of [
      controller.getJob,
      controller.getPreview,
      controller.deleteJob,
    ]) {
      const other = await call(handler, 'user-b', { jobId: id, page: '1' })
      expect(other.statusCode).to.equal(404)
    }
    // still there for its owner
    expect(
      (await call(controller.getJob, 'user-a', { jobId: id })).statusCode
    ).to.equal(200)
  })

  it('sends page previews as images that cannot run scripts', async function () {
    const { id } = (await startJob()).data.job
    await jobs.get('user-a', id).settled
    const res = await call(controller.getPreview, 'user-a', {
      jobId: id,
      page: '1',
    })
    expect(res.body.subarray(0, 8).toString('latin1')).to.equal(
      '\x89PNG\r\n\x1a\n'
    )
    expect(res.headers).to.include({
      'Content-Type': 'image/png',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    })
    for (const page of ['2', '0', 'x', '1.5']) {
      expect(
        (await call(controller.getPreview, 'user-a', { jobId: id, page }))
          .statusCode
      ).to.equal(404)
    }
    // the original is offered for photos only
    expect(
      (await call(controller.getOriginal, 'user-a', { jobId: id })).statusCode
    ).to.equal(404)
  })

  it('sends the original of a photo with its own type', async function () {
    mode = 'photo'
    const { id } = (
      await startJob('user-a', uploaded('board.jpg', 'jpeg bytes'))
    ).data.job
    await jobs.get('user-a', id).settled
    const res = await call(controller.getOriginal, 'user-a', { jobId: id })
    expect(res.headers['Content-Type']).to.equal('image/jpeg')
    expect(res.body.toString()).to.equal('jpeg bytes')
  })

  it('refuses a request without a file, and a second job while one runs', async function () {
    const empty = response()
    controller.startJob(request('user-a', {}), empty, error => {
      throw error
    })
    await empty.finished
    expect(empty.statusCode).to.equal(400)
    expect(empty.data).to.deep.equal({ error: 'no-file' })

    mode = 'hang'
    expect((await startJob()).statusCode).to.equal(200)
    const second = uploaded()
    const refused = await startJob('user-a', second)
    expect(refused.statusCode).to.equal(409)
    expect(refused.data).to.deep.equal({ error: 'in-progress' })
    expect(fs.existsSync(second.path)).to.equal(false)

    expect((await startJob('user-b')).statusCode).to.equal(200)
    const busy = await startJob('user-c')
    expect(busy.statusCode).to.equal(503)
    expect(busy.data).to.deep.equal({ error: 'busy' })
  })

  it('cancels a running job: nothing is kept and no project is made', async function () {
    mode = 'hang'
    const { id } = (await startJob()).data.job
    const res = await call(controller.deleteJob, 'user-a', { jobId: id })
    expect(res.statusCode).to.equal(204)
    expect(scratchEntries()).to.deep.equal([])
    expect(
      (await call(controller.getJob, 'user-a', { jobId: id })).statusCode
    ).to.equal(404)
    expect(
      (await call(controller.deleteJob, 'user-a', { jobId: id })).statusCode
    ).to.equal(404)
    for (const spy of Object.values(projectCreation))
      expect(spy).not.toHaveBeenCalled()
  })

  it('discards a reviewed draft: nothing is kept and no project is made', async function () {
    const { id } = (await startJob()).data.job
    await jobs.get('user-a', id).settled
    expect(scratchEntries()).to.have.length(1)
    expect(
      (await call(controller.deleteJob, 'user-a', { jobId: id })).statusCode
    ).to.equal(204)
    expect(scratchEntries()).to.deep.equal([])
    for (const spy of Object.values(projectCreation))
      expect(spy).not.toHaveBeenCalled()
  })

  it.each(['refuse:encrypted', 'refuse:malformed'])(
    'reports %s without keeping the file or making a project',
    async function (refusal) {
      mode = refusal
      const { id } = (await startJob()).data.job
      await jobs.get('user-a', id).settled
      const res = await call(controller.getJob, 'user-a', { jobId: id })
      expect(res.data.job).to.deep.equal({
        id,
        status: 'refused',
        fileName: 'notes.pdf',
        code: refusal.slice(7),
      })
      expect(scratchEntries()).to.deep.equal([])
      expect(fs.readdirSync(uploads)).to.deep.equal([])
      for (const spy of Object.values(projectCreation))
        expect(spy).not.toHaveBeenCalled()
    }
  )

  it('refuses a file for Word while that is off, and keeps nothing', async function () {
    const res = response()
    const file = uploaded()
    controller.startJob(
      { ...request('user-a', { file }), query: { target: 'word' } },
      res,
      error => {
        throw error
      }
    )
    await res.finished
    expect(res.statusCode).to.equal(404)
    expect(fs.existsSync(file.path)).to.equal(false)
    expect(scratchEntries()).to.deep.equal([])
  })

  it('refuses an unknown or repeated target and keeps nothing', async function () {
    for (const target of ['html', ['word', 'word']]) {
      const res = response()
      const file = uploaded()
      controller.startJob(
        { ...request('user-a', { file }), query: { target } },
        res,
        error => {
          throw error
        }
      )
      await res.finished
      expect(res.statusCode).to.equal(400)
      expect(res.data).to.deep.equal({ error: 'invalid-target' })
      expect(fs.existsSync(file.path)).to.equal(false)
    }
    expect(scratchEntries()).to.deep.equal([])
  })

  it('serves a Word file only to its owner, supports repeat download, and hides photo originals', async function () {
    const { createController } =
      await import('../../../app/src/ConversionPilotController.mjs')
    const wordController = createController(jobs, { latex: false, word: true })
    jobs.makeWord = async ({ output }) => {
      fs.writeFileSync(output, 'PK-word-bytes')
    }
    mode = 'photo'
    const startRes = response()
    wordController.startJob(
      {
        ...request('user-a', { file: uploaded('   .pdf', 'jpeg bytes') }),
        query: { target: 'word' },
      },
      startRes,
      error => {
        throw error
      }
    )
    await startRes.finished
    expect(startRes.statusCode).to.equal(200)
    const { id } = startRes.data.job
    await jobs.get('user-a', id).settled

    // Other user cannot download or delete
    expect(
      (await call(wordController.getWord, 'user-b', { jobId: id })).statusCode
    ).to.equal(404)
    // Word jobs do not expose preview or original photo
    expect(
      (await call(wordController.getOriginal, 'user-a', { jobId: id }))
        .statusCode
    ).to.equal(404)
    expect(
      (
        await call(wordController.getPreview, 'user-a', {
          jobId: id,
          page: '1',
        })
      ).statusCode
    ).to.equal(404)

    // Owner can download repeatedly
    for (let i = 0; i < 2; i++) {
      const res = await call(wordController.getWord, 'user-a', { jobId: id })
      expect(res.statusCode).to.equal(200)
      expect(res.body.toString()).to.equal('PK-word-bytes')
      expect(res.headers['Content-Disposition']).to.equal(
        'attachment; filename="document.docx"'
      )
      expect(res.headers['Content-Type']).to.equal(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
      expect(res.headers['Content-Length']).to.equal(13)
      expect(res.headers['Cache-Control']).to.equal('private, no-store')
      expect(res.headers['X-Content-Type-Options']).to.equal('nosniff')
    }

    // Missing file on disk returns 404 without setting attachment headers
    fs.rmSync(jobs.wordPath(jobs.get('user-a', id)))
    const vanished = await call(wordController.getWord, 'user-a', { jobId: id })
    expect(vanished.statusCode).to.equal(404)
    expect(vanished.headers['Content-Disposition']).to.equal(undefined)

    // LaTeX target is refused when only Word is offered
    const latexFile = uploaded()
    const latexRes = response()
    wordController.startJob(
      request('user-a', { file: latexFile }),
      latexRes,
      error => {
        throw error
      }
    )
    await latexRes.finished
    expect(latexRes.statusCode).to.equal(404)
    expect(fs.existsSync(latexFile.path)).to.equal(false)

    // Discarding removes everything
    expect(
      (await call(wordController.deleteJob, 'user-a', { jobId: id })).statusCode
    ).to.equal(204)
    expect(
      (await call(wordController.getWord, 'user-a', { jobId: id })).statusCode
    ).to.equal(404)
  })

  it('refuses getWord for a LaTeX job', async function () {
    const { id } = (await startJob()).data.job
    await jobs.get('user-a', id).settled
    expect(
      (await call(controller.getWord, 'user-a', { jobId: id })).statusCode
    ).to.equal(404)
  })

  it('cleans the name of an upload', function () {
    expect(controller.cleanFileName('../../etc/notes.pdf')).to.equal(
      'notes.pdf'
    )
    expect(controller.cleanFileName('a\u0000b\nc.pdf')).to.equal('abc.pdf')
    expect(controller.cleanFileName('')).to.equal('upload')
    expect(controller.cleanFileName('x'.repeat(300))).to.have.length(150)
  })

  it('has no code path that makes a project', function () {
    const sources = [
      'index.mjs',
      ...fs
        .readdirSync(Path.join(MODULE, 'app/src'))
        .map(name => `app/src/${name}`),
    ]
    for (const source of sources) {
      const text = fs.readFileSync(Path.join(MODULE, source), 'utf8')
      expect(text, source).not.to.match(
        /ProjectCreationHandler|ProjectUploadManager|ProjectEntityUpdateHandler|createProject/
      )
    }
  })
})
