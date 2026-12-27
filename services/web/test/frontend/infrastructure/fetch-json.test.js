import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import {
  BODY_ENCODING_BASE64,
  BODY_ENCODING_HEADER,
  deleteJSON,
  FetchError,
  getUserFacingMessage,
  getJSON,
  isRiskyBody,
  postJSON,
  putJSON,
} from '../../../frontend/js/infrastructure/fetch-json'

describe('fetchJSON', function () {
  before(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  }

  it('handles GET requests', function () {
    fetchMock.once(
      { method: 'GET', url: '/test', headers },
      { status: 200, body: { result: 'success' } }
    )

    return expect(getJSON('/test')).to.eventually.deep.equal({
      result: 'success',
    })
  })

  it('handles 4xx responses', function () {
    fetchMock.get('/test', {
      status: 400,
      body: { message: 'The request was invalid' },
    })

    return expect(getJSON('/test'))
      .to.eventually.be.rejectedWith('Bad Request')
      .and.be.an.instanceOf(FetchError)
      .to.nested.include({
        message: 'Bad Request',
        'data.message': 'The request was invalid',
        'response.status': 400,
        'info.statusCode': 400,
      })
  })

  it('handles 5xx responses', async function () {
    fetchMock.get('/test', { status: 500 })

    return expect(getJSON('/test'))
      .to.eventually.be.rejectedWith('Internal Server Error')
      .and.be.an.instanceOf(FetchError)
      .to.nested.include({
        'response.status': 500,
        'info.statusCode': 500,
      })
  })

  it('handles JSON error responses', async function () {
    fetchMock.get('/test', {
      status: 500,
      headers: {
        'Content-Type': 'application/json',
      },
      body: { message: 'lorem ipsum' },
    })

    return expect(getJSON('/test'))
      .to.eventually.be.rejectedWith('Internal Server Error')
      .and.be.an.instanceOf(FetchError)
      .to.nested.include({
        'data.message': 'lorem ipsum',
      })
  })

  it('handles text error responses', async function () {
    fetchMock.get('/test', {
      status: 500,
      headers: {
        'Content-Type': 'text/plain',
      },
      body: 'lorem ipsum',
    })

    return expect(getJSON('/test'))
      .to.eventually.be.rejectedWith('Internal Server Error')
      .and.be.an.instanceOf(FetchError)
      .to.nested.include({
        'data.message': 'lorem ipsum',
      })
  })

  it('handles text error responses sent as HTML', async function () {
    fetchMock.get('/test', {
      status: 500,
      headers: {
        'Content-Type': 'text/html',
      },
      body: 'lorem ipsum',
    })

    return expect(getJSON('/test'))
      .to.eventually.be.rejectedWith('Internal Server Error')
      .and.be.an.instanceOf(FetchError)
      .to.nested.include({
        'data.message': 'lorem ipsum',
      })
  })

  it('handles (ignores) HTML error responses sent as HTML', async function () {
    fetchMock.get('/test', {
      status: 500,
      headers: {
        'Content-Type': 'text/html',
      },
      body: '<!doctype html><html lang="en"><body><p>lorem ipsum</p></body></html>',
    })

    const promise = getJSON('/test')

    expect(promise)
      .to.eventually.be.rejectedWith('Internal Server Error')
      .and.be.an.instanceOf(FetchError)

    try {
      await promise
    } catch (error) {
      expect(error.data).to.eql({})
    }
  })

  it('handles 5xx responses without a status message', async function () {
    fetchMock.get('/test', { status: 599 })

    return expect(getJSON('/test'))
      .to.eventually.be.rejectedWith('Unexpected Error: 599')
      .and.be.an.instanceOf(FetchError)
      .to.nested.include({
        'response.status': 599,
        'info.statusCode': 599,
        message: 'Unexpected Error: 599',
      })
  })

  it('handles POST requests', function () {
    const body = { example: true }

    fetchMock.once(
      { method: 'POST', url: '/test', headers, body },
      { status: 200, body: { result: 'success' } }
    )

    return expect(postJSON('/test', { body })).to.eventually.deep.equal({
      result: 'success',
    })
  })

  it('handles PUT requests', function () {
    const body = { example: true }

    fetchMock.once(
      { method: 'PUT', url: '/test', headers, body },
      { status: 200, body: { result: 'success' } }
    )

    return expect(putJSON('/test', { body })).to.eventually.deep.equal({
      result: 'success',
    })
  })

  it('handles DELETE requests', function () {
    fetchMock.once({ method: 'DELETE', url: '/test', headers }, { status: 204 })

    return expect(deleteJSON('/test')).to.eventually.deep.equal({})
  })

  describe('when the server asks for PUT and DELETE as POST', function () {
    let exposedSettings

    beforeEach(function () {
      exposedSettings = window.metaAttributesCache.get('ol-ExposedSettings')
      window.metaAttributesCache.set('ol-ExposedSettings', {
        ...exposedSettings,
        methodOverride: true,
      })
    })

    afterEach(function () {
      window.metaAttributesCache.set('ol-ExposedSettings', exposedSettings)
    })

    it('sends PUT as POST with _method=PUT and the same body', async function () {
      const body = { example: 'value' }
      fetchMock.once(
        {
          method: 'POST',
          url: '/test?_method=PUT',
          headers,
          body,
        },
        { status: 200, body: { result: 'success' } }
      )

      await expect(putJSON('/test', { body })).to.eventually.deep.equal({
        result: 'success',
      })
    })

    it('sends DELETE as POST, keeping an existing query', async function () {
      fetchMock.once(
        { method: 'POST', url: '/test?a=1&_method=DELETE', headers },
        { status: 204 }
      )

      await expect(deleteJSON('/test?a=1')).to.eventually.deep.equal({})
    })

    it('leaves GET and POST unchanged', async function () {
      fetchMock.once({ method: 'GET', url: '/test' }, { status: 200, body: {} })
      fetchMock.once(
        { method: 'POST', url: '/test' },
        { status: 200, body: {} }
      )

      // fetch-mock rejects a request that matches no route
      await expect(getJSON('/test')).to.eventually.deep.equal({})
      await expect(postJSON('/test')).to.eventually.deep.equal({})
    })
  })

  describe('base64 encoding for proxy-blocked body patterns', function () {
    function decodeSentPayload(url) {
      const call = fetchMock.callHistory.lastCall(url)
      const wireBody = call.options.body
      expect(wireBody).to.not.match(/\$\{|\$\(/)
      const envelope = JSON.parse(wireBody)
      expect(Object.keys(envelope)).to.deep.equal(['payload'])
      return JSON.parse(
        Buffer.from(envelope.payload, 'base64').toString('utf8')
      )
    }

    it('keeps plain JSON bodies unencoded without the encoding header', async function () {
      for (const body of [
        { text: 'plain $dollar and {braces}', count: 2 },
        { name: 'my zip foo.zip' },
        { name: 'zipfoo.zip' },
        { name: 'zip' },
        { name: 'rm x' },
        { name: 'a | b' },
        { name: '`id`' },
        { name: 'a (v1) b (final)' },
        { first: 'a)', second: '(b' },
      ]) {
        fetchMock.once('/test', { status: 200, body: { result: 'ok' } })

        await expect(postJSON('/test', { body })).to.eventually.deep.equal({
          result: 'ok',
        })

        const call = fetchMock.callHistory.lastCall('/test')
        expect(call.options.body).to.equal(JSON.stringify(body))
        expect(call.options.headers).to.not.have.property(BODY_ENCODING_HEADER)
        expect(call.options.headers).to.not.have.property(
          BODY_ENCODING_HEADER.toLowerCase()
        )
      }
    })

    for (const [label, body] of [
      ['${...} in a value', { snippet: '\\caption{${1:x}}' }],
      ['$(...) in a value', { command: 'echo $(id)' }],
      ['${...} in an object key', { '${key}': 'value' }],
      ['$(...) nested in an array', { items: ['safe', '$(whoami)'] }],
      ['shell command zip prefix', { name: 'zip foo.zip' }],
      [
        'shell command tar prefix with leading space',
        { name: '  tar xvf a.tar' },
      ],
      ['shell command after = delimiter', { cmd: 'x=curl http://example.com' }],
      ['semicolon command', { name: 'a; ls' }],
      ['safe; rm -rf /', { name: 'safe; rm -rf /' }],
      ['shell command in an object key', { 'bash -c': 'x' }],
      ['shell command nested in an array', { items: ['safe', 'grep foo bar'] }],
      ['adjacent parentheses )( in a value', { name: 'Report (v1)(final)' }],
      ['adjacent parentheses ) ( in a value', { name: 'Report (v1) (final)' }],
      [
        'copied project name X (Copy) (Copy)',
        { projectName: 'X (Copy) (Copy)' },
      ],
      ['comment (1) (2)', { content: '(1) (2)' }],
      ['parentheses separated by newline', { content: 'a)\n(b' }],
      ['parentheses separated by tab', { content: 'a)\t(b' }],
      [
        'parentheses separated by non-breaking space',
        { content: 'a)\u00a0(b' },
      ],
      ['adjacent parentheses in an object key', { 'a) (b': 'value' }],
    ]) {
      it(`base64-encodes bodies containing ${label}`, async function () {
        fetchMock.once(
          {
            method: 'POST',
            url: '/test',
            headers: {
              ...headers,
              [BODY_ENCODING_HEADER]: BODY_ENCODING_BASE64,
            },
          },
          { status: 200, body: { result: 'ok' } }
        )

        await expect(postJSON('/test', { body })).to.eventually.deep.equal({
          result: 'ok',
        })

        const call = fetchMock.callHistory.lastCall('/test')
        expect(
          call.options.headers[BODY_ENCODING_HEADER.toLowerCase()]
        ).to.equal(BODY_ENCODING_BASE64)
        expect(decodeSentPayload('/test')).to.deep.equal(body)
      })
    }

    it('checks raw JSON and decoded strings for adjacent parentheses', function () {
      expect(isRiskyBody('["a)","(b"]')).to.be.false
      expect(isRiskyBody('{"a)":"(b"}')).to.be.false
      expect(isRiskyBody('a) (b')).to.be.true
      expect(isRiskyBody('{"name":"Report (v1) (final)"}')).to.be.true
      expect(isRiskyBody('{"name":"a)\\n(b"}')).to.be.true
      expect(isRiskyBody('{"name":"a (v1) b (final)"}')).to.be.false
    })

    it('round-trips non-ASCII text in encoded payloads', async function () {
      const body = {
        hindi: 'नमस्ते',
        latin: 'Ünïcode',
        snippet: '${1:x} $(id)',
      }
      fetchMock.once('/test', { status: 200, body: { saved: true } })

      await expect(postJSON('/test', { body })).to.eventually.deep.equal({
        saved: true,
      })

      const call = fetchMock.callHistory.lastCall('/test')
      expect(call.options.headers[BODY_ENCODING_HEADER.toLowerCase()]).to.equal(
        BODY_ENCODING_BASE64
      )
      expect(decodeSentPayload('/test')).to.deep.equal(body)
    })

    it('encodes large payloads in chunks without overflowing the call stack', async function () {
      const body = {
        large: 'a'.repeat(150000) + '${1:x}',
      }
      fetchMock.once('/test', { status: 200, body: { ok: true } })

      await expect(postJSON('/test', { body })).to.eventually.deep.equal({
        ok: true,
      })

      expect(decodeSentPayload('/test')).to.deep.equal(body)
    })

    it('preserves the encoding header in FetchError options on error responses', async function () {
      const body = { comment: 'see ${1:x}' }
      fetchMock.once('/test', {
        status: 422,
        headers: { 'Content-Type': 'application/json' },
        body: { message: 'Unprocessable' },
      })

      let caught
      try {
        await postJSON('/test', { body })
      } catch (error) {
        caught = error
      }

      expect(caught).to.be.an.instanceOf(FetchError)
      expect(caught.options.headers[BODY_ENCODING_HEADER]).to.equal(
        BODY_ENCODING_BASE64
      )
      expect(decodeSentPayload('/test')).to.deep.equal(body)
    })

    it('works with putJSON and deleteJSON when methodOverride is enabled', async function () {
      const exposedSettings =
        window.metaAttributesCache.get('ol-ExposedSettings')
      window.metaAttributesCache.set('ol-ExposedSettings', {
        ...exposedSettings,
        methodOverride: true,
      })
      try {
        const putBody = { label: '${1:x}' }
        fetchMock.once(
          { method: 'POST', url: '/test?_method=PUT' },
          { status: 200, body: { ok: true } }
        )
        await expect(
          putJSON('/test', { body: putBody })
        ).to.eventually.deep.equal({
          ok: true,
        })
        const putCall = fetchMock.callHistory.lastCall('/test?_method=PUT')
        expect(
          putCall.options.headers[BODY_ENCODING_HEADER.toLowerCase()]
        ).to.equal(BODY_ENCODING_BASE64)
        expect(decodeSentPayload('/test?_method=PUT')).to.deep.equal(putBody)

        const deleteBody = { reason: '$(id)' }
        fetchMock.once(
          { method: 'POST', url: '/test?_method=DELETE' },
          { status: 200, body: { deleted: true } }
        )
        await expect(
          deleteJSON('/test', { body: deleteBody })
        ).to.eventually.deep.equal({ deleted: true })
        const deleteCall = fetchMock.callHistory.lastCall(
          '/test?_method=DELETE'
        )
        expect(
          deleteCall.options.headers[BODY_ENCODING_HEADER.toLowerCase()]
        ).to.equal(BODY_ENCODING_BASE64)
        expect(decodeSentPayload('/test?_method=DELETE')).to.deep.equal(
          deleteBody
        )
      } finally {
        window.metaAttributesCache.set('ol-ExposedSettings', exposedSettings)
      }
    })
  })

  describe('getUserFacingMessage()', function () {
    it('returns the error facing message for FetchError instances', function () {
      const error = new FetchError(
        '403 error',
        'http:/example.com',
        {},
        { status: 403 }
      )
      expect(getUserFacingMessage(error)).to.equal(
        'Your session may have ended. Load the page again and sign in. If this keeps happening, check that your browser allows cookies for this site.'
      )
    })

    it('returns the error facing message for FetchError instances', function () {
      const error = new FetchError(
        '401 error',
        'http:/example.com',
        {},
        { status: 401 }
      )
      expect(getUserFacingMessage(error)).to.equal(
        'Your session may have ended. Load the page again and sign in. If this keeps happening, check that your browser allows cookies for this site.'
      )
    })

    it('returns useful messages for 503, 504, and 507 responses', function () {
      expect(
        getUserFacingMessage(
          new FetchError('', 'http://example.com', {}, { status: 503 })
        )
      ).to.equal(
        'The server is temporarily unavailable. Please try again shortly.'
      )
      const timeoutError = new FetchError(
        '',
        'http://example.com',
        {},
        { status: 504 }
      )
      expect(timeoutError.message).to.equal('Gateway Timeout')
      expect(getUserFacingMessage(timeoutError)).to.equal(
        'The server took too long to respond. Please try again.'
      )
      const fullError = new FetchError(
        '',
        'http://example.com',
        {},
        { status: 507 }
      )
      expect(fullError.message).to.equal('Insufficient Storage')
      expect(getUserFacingMessage(fullError)).to.equal(
        'There is not enough space on the server to save this request. Please try again later or tell an administrator.'
      )
      expect(
        getUserFacingMessage(
          new FetchError(
            '',
            'http://example.com',
            {},
            { status: 507 },
            { message: 'सर्वर भर गया है' }
          )
        )
      ).to.equal('सर्वर भर गया है')
      expect(
        getUserFacingMessage(new FetchError('', 'http://example.com'))
      ).to.equal('Something went wrong. Please try again.')
    })

    it('returns `message` for Error instances different than FetchError', function () {
      const error = new Error('403 error')
      expect(getUserFacingMessage(error)).to.equal('403 error')
    })

    it('returns `undefined` for non-Error instances', function () {
      expect(getUserFacingMessage(undefined)).to.be.undefined
      expect(getUserFacingMessage(null)).to.be.undefined
      expect(getUserFacingMessage('error')).to.be.undefined
    })
  })
})
