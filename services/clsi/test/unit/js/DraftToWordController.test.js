import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import express from 'express'

const MODULE_PATH = '../../../app/js/DraftToWordController'

describe('DraftToWordController', function () {
  let root,
    Settings,
    convert,
    server,
    url,
    ConversionError,
    TooManyCompileRequestsError

  beforeEach(async function () {
    root = fs.mkdtempSync(Path.join(os.tmpdir(), 'draft-to-word-'))
    Settings = {
      pdfToWord: { enabled: true },
      clsi: { dockerRunner: true },
      maxUploadSize: 1024,
      path: {
        compilesDir: Path.join(root, 'compiles'),
        uploadFolder: Path.join(root, 'uploads'),
      },
    }
    ConversionError = class extends Error {}
    TooManyCompileRequestsError = class extends Error {}
    convert = vi.fn(async (id, directory) => {
      const seen = fs.readdirSync(directory).sort().join(' ')
      const path = Path.join(directory, 'made.docx')
      fs.writeFileSync(path, seen)
      return path
    })
    vi.resetModules()
    vi.doMock('@overleaf/settings', () => ({ default: Settings }))
    vi.doMock('@overleaf/logger', () => ({ default: { warn: vi.fn() } }))
    vi.doMock('@overleaf/metrics', () => ({ default: { inc: vi.fn() } }))
    vi.doMock('../../../app/js/Errors', () => ({
      ConversionError,
      TooManyCompileRequestsError,
    }))
    vi.doMock('../../../app/js/ConversionManager', () => ({
      default: { promises: { convertLaTeXToDocumentInDirWithLock: convert } },
    }))
    const { default: controller } = await import(MODULE_PATH)
    const app = express()
    app.post(
      '/',
      controller.requireEnabled,
      controller.receiveFiles,
      controller.convertDraftToWord
    )
    app.use((err, req, res, next) => res.status(500).end(err.code))
    server = app.listen(0, '127.0.0.1')
    await new Promise(resolve => server.once('listening', resolve))
    url = `http://127.0.0.1:${server.address().port}/`
  })

  afterEach(function () {
    server.close()
    fs.rmSync(root, { recursive: true, force: true })
  })

  async function send({
    name = 'original.pdf',
    content = '%PDF',
    includeDraft = true,
    extraField,
  } = {}) {
    const body = new FormData()
    if (includeDraft) {
      body.append('draft', new Blob(['\\documentclass{article}']), 'main.tex')
    }
    if (name !== null) {
      body.append('original', new Blob([content]), name)
    }
    if (extraField) {
      body.append(extraField, 'unexpected')
    }
    return await fetch(url, { method: 'POST', body })
  }

  function left() {
    const list = path => (fs.existsSync(path) ? fs.readdirSync(path) : [])
    return [
      ...list(Settings.path.compilesDir),
      ...list(Settings.path.uploadFolder),
    ]
  }

  it('makes a Word file of the draft next to the original, and keeps nothing', async function () {
    const res = await send()
    expect(res.status).to.equal(200)
    expect(res.headers.get('content-type')).to.equal('application/octet-stream')
    expect(res.headers.get('x-content-type-options')).to.equal('nosniff')
    expect(await res.text()).to.equal('main.tex original.pdf')
    expect(res.headers.get('content-length')).to.equal('21')
    expect(convert.mock.calls[0].slice(2)).to.deep.equal(['main.tex', 'docx'])
    await vi.waitFor(() => expect(left()).to.deep.equal([]))
  })

  it.each(['../evil.pdf', 'main.tex', 'other.pdf'])(
    'refuses an original called %s',
    async function (name) {
      const res = await send({ name })
      expect(res.status).to.equal(400)
      expect(convert.mock.calls).to.have.length(0)
      await vi.waitFor(() => expect(left()).to.deep.equal([]))
    }
  )

  it('refuses a missing draft or original, or unexpected fields, and keeps nothing', async function () {
    expect((await send({ includeDraft: false })).status).to.equal(400)
    expect((await send({ name: null })).status).to.equal(400)
    expect((await send({ extraField: 'extra' })).status).to.equal(400)
    expect(convert.mock.calls).to.have.length(0)
    await vi.waitFor(() => expect(left()).to.deep.equal([]))
  })

  it('says whether it took too long, ran out of memory, or failed', async function () {
    convert.mockRejectedValueOnce(
      Object.assign(new ConversionError('x'), { cause: { timedout: true } })
    )
    const slow = await send()
    expect([slow.status, await slow.json()]).to.deep.equal([
      422,
      { error: 'timeout' },
    ])
    convert.mockRejectedValueOnce(
      Object.assign(new ConversionError('x'), {
        cause: { memoryLimitReached: 1024 },
      })
    )
    const oom = await send()
    expect([oom.status, await oom.json()]).to.deep.equal([
      422,
      { error: 'memory' },
    ])
    convert.mockRejectedValueOnce(new ConversionError('x'))
    expect(await (await send()).json()).to.deep.equal({ error: 'failed' })
    await vi.waitFor(() => expect(left()).to.deep.equal([]))
  })

  it('answers 503 when compile concurrency is full', async function () {
    convert.mockRejectedValueOnce(new TooManyCompileRequestsError('full'))
    const res = await send()
    expect([res.status, await res.json()]).to.deep.equal([
      503,
      { error: 'busy' },
    ])
    await vi.waitFor(() => expect(left()).to.deep.equal([]))
  })

  it('refuses a file over the limit with 422 and keeps nothing', async function () {
    const res = await send({ content: 'x'.repeat(2000) })
    expect([res.status, await res.json()]).to.deep.equal([
      422,
      { error: 'too-large' },
    ])
    expect(convert.mock.calls).to.have.length(0)
    await vi.waitFor(() => expect(left()).to.deep.equal([]))
  })

  it('cleans up without failing when the caller closes before streaming', async function () {
    let release
    const gate = new Promise(resolve => (release = resolve))
    let started
    const entered = new Promise(resolve => (started = resolve))
    convert.mockImplementationOnce(async (id, directory) => {
      started()
      await gate
      const path = Path.join(directory, 'made.docx')
      fs.writeFileSync(path, 'docx')
      return path
    })
    const abort = new AbortController()
    const req = fetch(url, {
      method: 'POST',
      body: (() => {
        const body = new FormData()
        body.append('draft', new Blob(['\\documentclass{article}']), 'main.tex')
        body.append('original', new Blob(['%PDF']), 'original.pdf')
        return body
      })(),
      signal: abort.signal,
    }).catch(() => null)
    await entered
    abort.abort()
    release()
    await req
    await vi.waitFor(() => expect(left()).to.deep.equal([]))
  })

  it('does not exist while it is off, or without containers', async function () {
    Settings.pdfToWord.enabled = false
    expect((await send()).status).to.equal(404)
    Settings.pdfToWord.enabled = true
    Settings.clsi.dockerRunner = false
    expect((await send()).status).to.equal(404)
  })
})
