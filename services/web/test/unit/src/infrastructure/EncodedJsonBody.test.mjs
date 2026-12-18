import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import express from 'express'
import MockRequest from '../helpers/MockRequest.mjs'
import MockResponse from '../helpers/MockResponse.mjs'
import {
  BODY_ENCODING_BASE64,
  BODY_ENCODING_HEADER,
} from '../../../../shared/encoded-json-body.mjs'

const MODULE_PATH = '../../../../app/src/infrastructure/EncodedJsonBody.mjs'
const BODY_PARSER_PATH =
  '../../../../app/src/infrastructure/BodyParserWrapper.mjs'
const METHOD_OVERRIDE_PATH =
  '../../../../app/src/infrastructure/MethodOverride.mjs'
const HEADER_NAME = BODY_ENCODING_HEADER.toLowerCase()

function encodeEnvelope(value) {
  return {
    payload: Buffer.from(JSON.stringify(value), 'utf8').toString('base64'),
  }
}

describe('EncodedJsonBody', function () {
  let encodedJsonBody

  beforeEach(async function () {
    vi.doMock('@overleaf/settings', () => ({
      default: {
        appName: 'Overleaf',
      },
    }))
    ;({ default: encodedJsonBody } = await import(MODULE_PATH))
  })

  function run(req) {
    const res = new MockResponse(vi)
    const next = vi.fn()
    encodedJsonBody(req, res, next)
    return { req, res, next }
  }

  function makeJsonRequest(body, overrides = {}) {
    const req = new MockRequest(vi)
    req.method = 'POST'
    req.headers = {
      'content-type': 'application/json',
      [HEADER_NAME]: BODY_ENCODING_BASE64,
      ...overrides.headers,
    }
    req.body = body
    if (overrides.accepts) {
      req.accepts = overrides.accepts
    }
    return req
  }

  it('decodes a valid base64 JSON envelope into req.body', function () {
    const original = {
      snippet: '\\caption{${1:x}}',
      command: '$(id)',
      hindi: 'नमस्ते',
      latin: 'Ünïcode',
    }
    const req = makeJsonRequest(encodeEnvelope(original), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    })

    const { next } = run(req)
    expect(next).toHaveBeenCalledOnce()
    expect(req.body).to.deep.equal(original)
  })

  it('decodes a valid JSON array payload', function () {
    const original = ['${1:x}', '$(id)']
    const req = makeJsonRequest(encodeEnvelope(original))

    const { next } = run(req)
    expect(next).toHaveBeenCalledOnce()
    expect(req.body).to.deep.equal(original)
  })

  it('ignores requests without the encoding header (preserving snippet payloads)', function () {
    const snippetEnvelope = encodeEnvelope({
      name: '\\myfig',
      body: '\\caption{${1:caption}}',
    })
    const req = makeJsonRequest(snippetEnvelope)
    delete req.headers[HEADER_NAME]

    const { next } = run(req)
    expect(next).toHaveBeenCalledOnce()
    expect(req.body).to.deep.equal(snippetEnvelope)
  })

  it('ignores requests with an unrecognized encoding header value', function () {
    const envelope = encodeEnvelope({ a: 1 })
    const req = makeJsonRequest(envelope, {
      headers: { [HEADER_NAME]: 'gzip' },
    })

    const { next } = run(req)
    expect(next).toHaveBeenCalledOnce()
    expect(req.body).to.deep.equal(envelope)
  })

  for (const contentType of [
    undefined,
    'text/plain',
    'application/x-www-form-urlencoded',
    'multipart/form-data; boundary=abc',
  ]) {
    it(`ignores requests with content-type ${String(contentType)}`, function () {
      const envelope = encodeEnvelope({ a: '${1:x}' })
      const req = makeJsonRequest(envelope)
      if (contentType === undefined) {
        delete req.headers['content-type']
      } else {
        req.headers['content-type'] = contentType
      }

      const { next } = run(req)
      expect(next).toHaveBeenCalledOnce()
      expect(req.body).to.deep.equal(envelope)
    })
  }

  it('respects req.is when present on Express requests', function () {
    const envelope = encodeEnvelope({ a: 1 })
    const req = makeJsonRequest(envelope)
    req.is = vi.fn().mockReturnValue(false)

    const { next } = run(req)
    expect(req.is).toHaveBeenCalledWith('application/json')
    expect(next).toHaveBeenCalledOnce()
    expect(req.body).to.deep.equal(envelope)
  })

  it('reads and updates req.body cleanly when request lockdown is active', function () {
    const original = { text: '${1:x}' }
    const envelope = encodeEnvelope(original)
    const rawBodySymbol = Symbol.for('overleaf.lockdown.rawBody')
    const installedSymbol = Symbol.for('overleaf.lockdown.installed')
    const req = makeJsonRequest(envelope)
    req[installedSymbol] = true
    req[rawBodySymbol] = envelope
    Object.defineProperty(req, 'body', {
      configurable: true,
      get() {
        throw new Error('raw req.body read is forbidden under lockdown')
      },
      set(value) {
        this[rawBodySymbol] = value
      },
    })

    const { next } = run(req)
    expect(next).toHaveBeenCalledOnce()
    expect(req[rawBodySymbol]).to.deep.equal(original)
  })

  for (const [label, nonEnvelopeBody] of [
    ['null', null],
    ['undefined', undefined],
    ['an array', ['e30=']],
    ['an empty object', {}],
    ['non-string payload', { payload: 123 }],
    ['extra keys alongside payload', { payload: 'e30=', extra: 1 }],
    ['different key', { name: 'a', body: 'b' }],
  ]) {
    it(`leaves body untouched when req.body is ${label}`, function () {
      const req = makeJsonRequest(nonEnvelopeBody)
      const { next } = run(req)
      expect(next).toHaveBeenCalledOnce()
      expect(req.body).to.deep.equal(nonEnvelopeBody)
    })
  }

  for (const [label, payload] of [
    ['empty string', ''],
    ['invalid base64 characters', 'not-valid-base64!'],
    ['unpadded base64', 'e30'],
    ['embedded non-base64 garbage', '!@#e30='],
    ['non-canonical padding bits', 'e31='],
    ['invalid UTF-8 bytes', Buffer.from([0xff, 0xfe]).toString('base64')],
    ['malformed decoded JSON', Buffer.from('{"a":').toString('base64')],
    ['top-level JSON string', Buffer.from('"hello"').toString('base64')],
    ['top-level JSON null', Buffer.from('null').toString('base64')],
  ]) {
    it(`rejects ${label} with status 400`, function () {
      const req = makeJsonRequest({ payload }, { accepts: () => 'json' })
      const { res, next } = run(req)

      expect(next).not.toHaveBeenCalled()
      expect(res.statusCode).to.equal(400)
      expect(JSON.parse(res.body)).to.deep.equal({})
      expect(req.logger.addFields).toHaveBeenCalledOnce()
      expect(req.logger.setLevel).toHaveBeenCalledWith('warn')
    })
  }

  describe('in an Express app', function () {
    let server, origin

    beforeAll(async function () {
      vi.doMock('@overleaf/settings', () => ({
        default: {
          appName: 'Overleaf',
        },
      }))
      const { default: bodyParser } = await import(BODY_PARSER_PATH)
      const { default: middleware } = await import(MODULE_PATH)
      const { default: methodOverride } = await import(METHOD_OVERRIDE_PATH)

      const app = express()
      app.use((req, res, next) => {
        req.logger = { addFields: vi.fn(), setLevel: vi.fn() }
        next()
      })
      app.use(bodyParser.urlencoded({ extended: true }))
      app.use(bodyParser.json())
      app.use(middleware)
      app.use(methodOverride)

      const reply = (req, res) =>
        res.json({
          method: req.method,
          query: req.query,
          body: req.body,
        })
      app.post('/echo', reply)
      app.put('/echo', reply)
      app.delete('/echo', reply)

      await new Promise(resolve => {
        server = app.listen(0, '127.0.0.1', resolve)
      })
      origin = `http://127.0.0.1:${server.address().port}`
    })

    afterAll(async function () {
      await new Promise(resolve => server.close(resolve))
    })

    it('decodes base64 JSON and restores PUT via methodOverride', async function () {
      const payloadData = {
        latex: '\\caption{${1:caption}}',
        cmd: 'echo $(id)',
        text: 'नमस्ते Ünïcode',
      }
      const response = await fetch(`${origin}/echo?_method=PUT`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          [BODY_ENCODING_HEADER]: BODY_ENCODING_BASE64,
        },
        body: JSON.stringify(encodeEnvelope(payloadData)),
      })

      expect(response.status).to.equal(200)
      expect(await response.json()).to.deep.equal({
        method: 'PUT',
        query: {},
        body: payloadData,
      })
    })

    it('keeps unencoded snippet-style payload untouched when header is absent', async function () {
      const body = encodeEnvelope({ name: '\\fig', body: '${1:x}' })
      const response = await fetch(`${origin}/echo`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })

      expect(response.status).to.equal(200)
      expect((await response.json()).body).to.deep.equal(body)
    })

    it('ignores the encoding header on form-urlencoded requests', async function () {
      const response = await fetch(`${origin}/echo`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          [BODY_ENCODING_HEADER]: BODY_ENCODING_BASE64,
        },
        body: 'payload=not-base64!',
      })

      expect(response.status).to.equal(200)
      expect((await response.json()).body).to.deep.equal({
        payload: 'not-base64!',
      })
    })

    it('answers 400 JSON for malformed base64 identically to malformed JSON', async function () {
      const malformedJsonResponse = await fetch(`${origin}/echo`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: '{"broken":',
      })
      const malformedBase64Response = await fetch(`${origin}/echo`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          [BODY_ENCODING_HEADER]: BODY_ENCODING_BASE64,
        },
        body: JSON.stringify({ payload: '!!!' }),
      })
      const malformedDecodedJsonResponse = await fetch(`${origin}/echo`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          [BODY_ENCODING_HEADER]: BODY_ENCODING_BASE64,
        },
        body: JSON.stringify({
          payload: Buffer.from('{"broken":', 'utf8').toString('base64'),
        }),
      })

      expect(malformedBase64Response.status).to.equal(
        malformedJsonResponse.status
      )
      expect(await malformedBase64Response.json()).to.deep.equal(
        await malformedJsonResponse.json()
      )
      expect(malformedDecodedJsonResponse.status).to.equal(400)
      expect(await malformedDecodedJsonResponse.json()).to.deep.equal({})
    })

    it('still answers 400 when req.logger is absent', async function () {
      const { default: middleware } = await import(MODULE_PATH)
      const bareApp = express()
      bareApp.use(express.json())
      bareApp.use(middleware)
      bareApp.post('/echo', (req, res) => res.json({ body: req.body }))

      let bareServer
      await new Promise(resolve => {
        bareServer = bareApp.listen(0, '127.0.0.1', resolve)
      })
      try {
        const bareOrigin = `http://127.0.0.1:${bareServer.address().port}`
        const jsonRes = await fetch(`${bareOrigin}/echo`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            [BODY_ENCODING_HEADER]: BODY_ENCODING_BASE64,
          },
          body: JSON.stringify({ payload: '!!!' }),
        })
        expect(jsonRes.status).to.equal(400)
        expect(await jsonRes.json()).to.deep.equal({})

        const textRes = await fetch(`${bareOrigin}/echo`, {
          method: 'POST',
          headers: {
            Accept: 'text/plain',
            'Content-Type': 'application/json',
            [BODY_ENCODING_HEADER]: BODY_ENCODING_BASE64,
          },
          body: JSON.stringify({ payload: '!!!' }),
        })
        expect(textRes.status).to.equal(400)
        expect(await textRes.text()).to.equal('client error')
      } finally {
        await new Promise(resolve => bareServer.close(resolve))
      }
    })
  })
})
