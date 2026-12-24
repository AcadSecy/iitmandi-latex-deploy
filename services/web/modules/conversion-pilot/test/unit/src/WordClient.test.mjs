import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import Path from 'node:path'
import { createWordClient, WordError } from '../../../app/src/WordClient.mjs'

describe('createWordClient', function () {
  let root, original, output, server, handler, requests, makeWord

  beforeEach(async function () {
    root = fs.mkdtempSync(Path.join(os.tmpdir(), 'word-client-'))
    original = Path.join(root, 'original.pdf')
    output = Path.join(root, 'output.docx')
    fs.writeFileSync(original, '%PDF-1.4 synthetic')
    requests = []
    handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
      res.end('PK-docx-bytes')
    }
    server = http.createServer((req, res) => {
      const chunks = []
      req.on('data', chunk => chunks.push(chunk))
      req.on('end', () => {
        requests.push({
          url: req.url,
          method: req.method,
          contentType: req.headers['content-type'],
          body: Buffer.concat(chunks).toString('utf8'),
        })
        handler(req, res)
      })
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    makeWord = createWordClient(`http://127.0.0.1:${server.address().port}`)
  })

  afterEach(async function () {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    fs.rmSync(root, { recursive: true, force: true })
  })

  it('posts draft and original to CLSI and saves the Word file privately', async function () {
    await makeWord({
      draft: '\\documentclass{article}',
      original,
      originalName: 'original.pdf',
      output,
    })
    expect(requests).to.have.length(1)
    expect(requests[0].method).to.equal('POST')
    expect(requests[0].url).to.equal('/convert/draft-to-word')
    expect(requests[0].contentType).to.match(/^multipart\/form-data;/)
    expect(requests[0].body).to.contain('name="draft"; filename="main.tex"')
    expect(requests[0].body).to.contain('\\documentclass{article}')
    expect(requests[0].body).to.contain(
      'name="original"; filename="original.pdf"'
    )
    expect(requests[0].body).to.contain('%PDF-1.4 synthetic')
    expect(fs.readFileSync(output, 'utf8')).to.equal('PK-docx-bytes')
    expect(fs.statSync(output).mode & 0o777).to.equal(0o600)
  })

  it.each([
    [422, '{"error":"timeout"}', 'timeout'],
    [422, '{"error":"memory"}', 'memory'],
    [422, '{"error":"failed"}', 'worker-error'],
    [422, '{"detail":"contains timeout text"}', 'worker-error'],
    [422, 'not json', 'worker-error'],
    [503, '{"error":"busy"}', 'busy'],
  ])(
    'maps HTTP %s %s to WordError(%s) and leaves no output file',
    async function (status, body, expectedCode) {
      handler = (_req, res) => {
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(body)
      }
      const err = await makeWord({
        draft: 'x',
        original,
        originalName: 'original.pdf',
        output,
      }).catch(error => error)
      expect(err).to.be.instanceOf(WordError)
      expect(err.code).to.equal(expectedCode)
      expect(fs.existsSync(output)).to.equal(false)
    }
  )

  it('refuses an empty Word response and deletes the file', async function () {
    handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
      res.end()
    }
    const err = await makeWord({
      draft: 'x',
      original,
      originalName: 'original.pdf',
      output,
    }).catch(error => error)
    expect(err).to.be.instanceOf(WordError)
    expect(err.code).to.equal('worker-error')
    expect(fs.existsSync(output)).to.equal(false)
  })

  it('removes a partial output file when aborted', async function () {
    const abort = new AbortController()
    handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' })
      res.write('partial')
      abort.abort()
    }
    const err = await makeWord({
      draft: 'x',
      original,
      originalName: 'original.pdf',
      output,
      signal: abort.signal,
    }).catch(error => error)
    expect(err).to.be.instanceOf(Error)
    expect(fs.existsSync(output)).to.equal(false)
  })
})
