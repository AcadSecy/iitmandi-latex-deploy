import http from 'node:http'
import Path from 'node:path'
import express from 'express'
import sinon from 'sinon'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleValidationError } from '@overleaf/validation-tools'

const MODULE_PATH = Path.join(
  import.meta.dirname,
  '../../../app/js/PdfToLatexController'
)
const QUERY = {
  timeoutSeconds: '60',
  memoryMb: '1024',
  cpus: '2',
  maxPages: '50',
  maxPixels: '1000000',
  maxOutputMb: '8',
}

describe('PdfToLatexController', function () {
  let server, base, start, received, SandboxUnavailableError, Settings

  beforeEach(async function () {
    Settings = { maxUploadSize: 1000, pdfToLatex: { enabled: true } }
    SandboxUnavailableError = class extends Error {
      constructor(reason) {
        super(reason)
        this.reason = reason
      }
    }
    start = sinon.stub()
    vi.resetModules()
    vi.doMock('@overleaf/settings', () => ({
      default: Settings,
    }))
    vi.doMock('@overleaf/logger', () => ({
      default: { info() {}, warn() {}, error() {}, err() {} },
    }))
    vi.doMock('../../../app/js/PdfToLatexSandbox', () => ({
      default: { start, SandboxUnavailableError },
    }))
    const { default: controller } = await import(MODULE_PATH)
    const app = express()
    app.post(
      '/convert/pdf-to-latex',
      controller.requireEnabled,
      controller.convertPdfToLatex
    )
    app.use(handleValidationError)
    server = http.createServer(app)
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${server.address().port}`
  })

  afterEach(async function () {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  })

  /** A sandbox that reads the file, prints and ends */
  function sandbox({ output = [], outcome = 'exited', exitCode = 0 }) {
    start.callsFake(async ({ input, inputBytes, limits, onOutput }) => {
      received = { inputBytes, limits, body: '' }
      const finished = (async () => {
        for await (const chunk of input) received.body += chunk
        for (const part of output) onOutput(Buffer.from(part))
        return { outcome, exitCode, stderr: '' }
      })()
      return { stop: sinon.stub(), finished }
    })
  }

  function post(body, query = QUERY, options = {}) {
    return fetch(`${base}/convert/pdf-to-latex?${new URLSearchParams(query)}`, {
      method: 'POST',
      body,
      ...options,
    })
  }

  function frames(data) {
    const result = []
    for (let at = 0; at < data.length; ) {
      const size = data.readUInt32BE(at + 1)
      const content = data.subarray(at + 5, at + 5 + size).toString()
      result.push([String.fromCharCode(data[at]), content])
      at += 5 + size
    }
    return result
  }

  it('passes the file and the limits in, and the output out in frames', async function () {
    sandbox({ output: ['first', 'second'] })
    const response = await post('the file')
    expect(response.status).to.equal(200)
    expect(frames(Buffer.from(await response.arrayBuffer()))).to.deep.equal([
      ['O', 'first'],
      ['O', 'second'],
      ['E', '{"outcome":"exited","exitCode":0}'],
    ])
    expect(received).to.deep.equal({
      inputBytes: 8,
      body: 'the file',
      limits: {
        timeoutSeconds: 60,
        memoryMb: 1024,
        cpus: 2,
        maxPages: 50,
        maxPixels: 1_000_000,
        maxOutputMb: 8,
      },
    })
  })

  it('says how a conversion that was stopped ended', async function () {
    sandbox({ outcome: 'timeout', exitCode: null })
    const response = await post('x')
    expect(frames(Buffer.from(await response.arrayBuffer()))).to.deep.equal([
      ['E', '{"outcome":"timeout","exitCode":null}'],
    ])
  })

  it('stops the container when the caller goes away', async function () {
    const stop = sinon.stub()
    start.callsFake(async ({ input, onOutput }) => {
      input.resume()
      onOutput(Buffer.from('started'))
      return { stop, finished: new Promise(() => {}) }
    })
    const controller = new AbortController()
    const response = await post('x', QUERY, { signal: controller.signal })
    expect(response.status).to.equal(200)
    controller.abort()
    await vi.waitFor(() => expect(stop).to.have.been.calledWith('cancelled'))
  })

  it.each([
    ['busy', 'busy'],
    ['docker', 'sandbox-unavailable'],
    ['not-configured', 'sandbox-unavailable'],
  ])('answers 503 when the sandbox is %s', async function (reason, error) {
    start.rejects(new SandboxUnavailableError(reason))
    const response = await post('x')
    expect(response.status).to.equal(503)
    expect(await response.json()).to.deep.equal({ error })
  })

  it.each([
    ['timeoutSeconds', '99999'],
    ['timeoutSeconds', '0'],
    ['memoryMb', '-1'],
    ['cpus', '64'],
    ['cpus', 'x'],
    ['maxPages', '1e9'],
    ['maxOutputMb', undefined],
  ])('refuses %s=%s', async function (name, value) {
    const query = { ...QUERY, [name]: value }
    if (value === undefined) delete query[name]
    const response = await post('x', query)
    expect(response.status).to.equal(400)
    expect(start).not.to.have.been.called
  })

  it('sets stream headers when the worker prints before start resolves, and does not stop after finishing', async function () {
    const stop = sinon.stub()
    start.callsFake(async ({ input, onOutput }) => {
      input.resume()
      onOutput(Buffer.from('early'))
      return {
        stop,
        finished: Promise.resolve({
          outcome: 'exited',
          exitCode: 0,
          stderr: '',
        }),
      }
    })
    const response = await post('x')
    expect(response.status).to.equal(200)
    expect(response.headers.get('content-type')).to.equal(
      'application/octet-stream'
    )
    expect(response.headers.get('x-content-type-options')).to.equal('nosniff')
    expect(frames(Buffer.from(await response.arrayBuffer()))).to.deep.equal([
      ['O', 'early'],
      ['E', '{"outcome":"exited","exitCode":0}'],
    ])
    expect(stop).not.to.have.been.called
  })

  it('answers 404 when PDF to LaTeX is switched off', async function () {
    Settings.pdfToLatex.enabled = false
    const response = await post('x')
    expect(response.status).to.equal(404)
    expect(start).not.to.have.been.called
  })

  it('refuses a file that is too large, or whose size is not given', async function () {
    expect((await post('x'.repeat(1001))).status).to.equal(400)
    const unsized = await post(new Blob(['x']).stream(), QUERY, {
      duplex: 'half',
    })
    expect(unsized.status).to.equal(400)
    expect(start).not.to.have.been.called
  })
})
