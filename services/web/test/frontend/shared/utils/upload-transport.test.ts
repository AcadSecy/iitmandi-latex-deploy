import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import {
  encodeUploadFieldValue,
  readUploadBytes,
  UPLOAD_CHUNK_ENDPOINT,
  UPLOAD_CHUNK_FINALIZE_HEADER,
  UPLOAD_CHUNK_ID_HEADER,
  UPLOAD_CHUNK_INDEX_HEADER,
  UPLOAD_CHUNK_RAW_BYTES,
  UPLOAD_CHUNK_TOTAL_HEADER,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
  UPLOAD_METADATA_ENCODING_HEADER,
  uploadBlobWithBypass,
} from '@/shared/utils/upload-transport'

const decodeB64 = (value: FormDataEntryValue | null) =>
  Buffer.from(String(value ?? ''), 'base64').toString('utf8')

const headerValue = (
  headers: Record<string, string> | undefined,
  target: string
) => {
  if (!headers) return undefined
  const key = Object.keys(headers).find(
    k => k.toLowerCase() === target.toLowerCase()
  )
  return key ? headers[key] : undefined
}

describe('upload-transport', function () {
  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  describe('encodeUploadFieldValue', function () {
    it('encodes ASCII, UTF-8, empty strings, and large strings without stack overflow', function () {
      expect(encodeUploadFieldValue('')).to.equal('')
      expect(
        Buffer.from(encodeUploadFieldValue('zip foo; ls.tex'), 'base64').toString(
          'utf8'
        )
      ).to.equal('zip foo; ls.tex')
      expect(
        Buffer.from(encodeUploadFieldValue('नमस्ते/Ünïcode.pdf'), 'base64').toString(
          'utf8'
        )
      ).to.equal('नमस्ते/Ünïcode.pdf')

      const huge = 'a'.repeat(150_000) + 'नमस्ते'
      expect(
        Buffer.from(encodeUploadFieldValue(huge), 'base64').toString('utf8')
      ).to.equal(huge)
    })

    // The value is also the multipart filename: the proxy refuses a filename
    // containing '=' (base64 padding) and busboy cuts a filename at '/'.
    it('emits unpadded base64url with no =, + or /, whatever the length', function () {
      expect(encodeUploadFieldValue('test.zip')).to.equal('dGVzdC56aXA')
      expect(encodeUploadFieldValue('thesis.zip')).to.equal('dGhlc2lzLnppcA')
      expect(encodeUploadFieldValue('>>>?')).to.equal('Pj4-Pw')
      expect(encodeUploadFieldValue('???')).to.equal('Pz8_')
      for (const name of [
        'a',
        'ab',
        'abc',
        'project.zip',
        'my project (final).zip',
        'नमस्ते/Ünïcode.pdf',
        'a; ls/${1:x}.tex',
      ]) {
        const encoded = encodeUploadFieldValue(name)
        expect(encoded).to.match(/^[A-Za-z0-9_-]+$/)
        expect(Buffer.from(encoded, 'base64url').toString('utf8')).to.equal(
          name
        )
      }
    })
  })

  describe('uploadBlobWithBypass', function () {
    it('encodes metadata on small safe files without base64-encoding the file body', async function () {
      fetchMock.post('/project/p1/upload', {
        status: 200,
        body: { success: true },
      })

      const res = await uploadBlobWithBypass({
        url: '/project/p1/upload',
        blob: new Blob(['plain safe content'], { type: 'text/plain' }),
        fileName: 'zip foo.tex',
        fields: {
          name: 'zip foo.tex',
          relativePath: 'a; ls/zip foo.tex',
          type: 'text/plain',
        },
        headers: {
          'X-CSRF-TOKEN': 'csrf-1',
          Accept: 'application/json',
        },
      })

      expect(res.status).to.equal(200)
      const calls = fetchMock.callHistory.calls()
      expect(calls).to.have.lengthOf(1)
      const call = calls[0]
      const headers = call.options.headers as Record<string, string>
      expect(
        headerValue(headers, UPLOAD_METADATA_ENCODING_HEADER)
      ).to.equal(UPLOAD_ENCODING_BASE64)
      expect(headerValue(headers, UPLOAD_ENCODING_HEADER)).to.be.undefined
      expect(headerValue(headers, 'X-CSRF-TOKEN')).to.equal('csrf-1')
      expect(headerValue(headers, 'Accept')).to.equal('application/json')

      const body = call.options.body as FormData
      expect(decodeB64(body.get('name'))).to.equal('zip foo.tex')
      expect(decodeB64(body.get('relativePath'))).to.equal(
        'a; ls/zip foo.tex'
      )
      expect(body.get('type')).to.equal('text/plain')
      const file = body.get('qqfile') as File
      expect(decodeB64(file.name)).to.equal('zip foo.tex')
      expect(
        Buffer.from(await readUploadBytes(file)).toString('utf8')
      ).to.equal('plain safe content')
    })

    it('never chunks an empty blob and base64-encodes small risky blobs', async function () {
      fetchMock.post('/project/p1/upload', { status: 200, body: { ok: true } })

      await uploadBlobWithBypass({
        url: '/project/p1/upload',
        blob: new Blob([]),
        fileName: 'empty.tex',
        fields: { name: 'empty.tex' },
      })
      await uploadBlobWithBypass({
        url: '/project/p1/upload',
        blob: new Blob(['${1:x}']),
        fileName: 'risky.tex',
        fields: { name: 'risky.tex' },
      })

      const calls = fetchMock.callHistory.calls()
      expect(calls).to.have.lengthOf(2)
      expect(calls[0].url).to.include('/project/p1/upload')
      expect(
        headerValue(
          calls[0].options.headers as Record<string, string>,
          UPLOAD_ENCODING_HEADER
        )
      ).to.be.undefined
      expect(
        headerValue(
          calls[1].options.headers as Record<string, string>,
          UPLOAD_ENCODING_HEADER
        )
      ).to.equal(UPLOAD_ENCODING_BASE64)
    })

    it('chunks files over UPLOAD_CHUNK_RAW_BYTES, base64-encodes chunks, and finalizes with a 1-byte placeholder', async function () {
      fetchMock.post(UPLOAD_CHUNK_ENDPOINT, {
        status: 200,
        body: { success: true },
      })
      fetchMock.post('/project/p1/upload?folder_id=f1', {
        status: 200,
        body: { success: true, entity_id: 'e1' },
      })

      const raw = new Uint8Array(UPLOAD_CHUNK_RAW_BYTES + 128)
      for (let i = 0; i < raw.length; i++) {
        raw[i] = (i * 31 + 7) & 0xff
      }

      const res = await uploadBlobWithBypass({
        url: '/project/p1/upload?folder_id=f1',
        blob: new Blob([raw], { type: 'application/pdf' }),
        fileName: 'tar xvf big.pdf',
        fields: {
          name: 'tar xvf big.pdf',
          relativePath: 'chapters/tar xvf big.pdf',
        },
        headers: {
          'X-CSRF-TOKEN': 'csrf-token',
          Accept: 'application/json',
        },
      })

      expect(res.status).to.equal(200)
      const chunkCalls = fetchMock.callHistory.calls(UPLOAD_CHUNK_ENDPOINT)
      const finalizeCalls = fetchMock.callHistory.calls(
        '/project/p1/upload?folder_id=f1'
      )
      expect(chunkCalls).to.have.lengthOf(2)
      expect(finalizeCalls).to.have.lengthOf(1)

      const uploadId = headerValue(
        chunkCalls[0].options.headers as Record<string, string>,
        UPLOAD_CHUNK_ID_HEADER
      )
      expect(uploadId).to.match(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      )

      const reassembled: Buffer[] = []
      for (let i = 0; i < chunkCalls.length; i++) {
        const headers = chunkCalls[i].options.headers as Record<string, string>
        expect(headerValue(headers, 'X-CSRF-TOKEN')).to.equal('csrf-token')
        expect(headerValue(headers, 'Accept')).to.equal('application/json')
        expect(headerValue(headers, UPLOAD_ENCODING_HEADER)).to.equal(
          UPLOAD_ENCODING_BASE64
        )
        expect(
          headerValue(headers, UPLOAD_METADATA_ENCODING_HEADER)
        ).to.be.undefined
        expect(headerValue(headers, UPLOAD_CHUNK_ID_HEADER)).to.equal(uploadId)
        expect(headerValue(headers, UPLOAD_CHUNK_INDEX_HEADER)).to.equal(
          String(i)
        )
        expect(headerValue(headers, UPLOAD_CHUNK_TOTAL_HEADER)).to.equal('2')

        const form = chunkCalls[i].options.body as FormData
        const chunkFile = form.get('qqfile') as File
        expect(chunkFile.name).to.equal('chunk.bin')
        const encodedText = Buffer.from(
          await readUploadBytes(chunkFile)
        ).toString('utf8')
        reassembled.push(Buffer.from(encodedText, 'base64'))
      }
      expect(Buffer.compare(Buffer.concat(reassembled), Buffer.from(raw))).to.equal(
        0
      )

      const finHeaders = finalizeCalls[0].options.headers as Record<
        string,
        string
      >
      expect(
        headerValue(finHeaders, UPLOAD_METADATA_ENCODING_HEADER)
      ).to.equal(UPLOAD_ENCODING_BASE64)
      expect(headerValue(finHeaders, UPLOAD_ENCODING_HEADER)).to.be.undefined
      expect(headerValue(finHeaders, UPLOAD_CHUNK_FINALIZE_HEADER)).to.equal(
        uploadId
      )
      expect(headerValue(finHeaders, UPLOAD_CHUNK_TOTAL_HEADER)).to.equal('2')

      const finForm = finalizeCalls[0].options.body as FormData
      expect(decodeB64(finForm.get('name'))).to.equal('tar xvf big.pdf')
      expect(decodeB64(finForm.get('relativePath'))).to.equal(
        'chapters/tar xvf big.pdf'
      )
      const placeholder = finForm.get('qqfile') as File
      expect(placeholder.size).to.equal(1)
      expect(decodeB64(placeholder.name)).to.equal('tar xvf big.pdf')
    })

    it('returns the chunk refusal response immediately without sending finalize', async function () {
      fetchMock.post(UPLOAD_CHUNK_ENDPOINT, {
        status: 403,
        headers: { 'Content-Type': 'text/html' },
        body: '<html>Forbidden</html>',
      })
      fetchMock.post('/project/p1/upload', { status: 200, body: {} })

      const res = await uploadBlobWithBypass({
        url: '/project/p1/upload',
        blob: new Blob([new Uint8Array(UPLOAD_CHUNK_RAW_BYTES + 10)]),
        fileName: 'big.pdf',
        fields: { name: 'big.pdf' },
      })

      expect(res.status).to.equal(403)
      expect(fetchMock.callHistory.calls(UPLOAD_CHUNK_ENDPOINT)).to.have.lengthOf(
        1
      )
      expect(fetchMock.callHistory.calls('/project/p1/upload')).to.have.lengthOf(
        0
      )
    })

    const flush = () => new Promise<void>(resolve => setImmediate(resolve))
    const advanceTimers = async (clock: sinon.SinonFakeTimers, ms: number) => {
      for (let elapsed = 0; elapsed < ms; elapsed += 500) {
        await flush()
        clock.tick(Math.min(500, ms - elapsed))
      }
      await flush()
    }

    it('retries a failed chunk with the same uploadId and index without re-sending earlier chunks', async function () {
      const clock = sinon.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
      })
      try {
        let chunk1Attempts = 0
        fetchMock.post(UPLOAD_CHUNK_ENDPOINT, ({ options }) => {
          const index = headerValue(
            options.headers as Record<string, string>,
            UPLOAD_CHUNK_INDEX_HEADER
          )
          if (index === '1') {
            chunk1Attempts++
            if (chunk1Attempts === 1) {
              throw new TypeError('Failed to fetch')
            }
          }
          return { status: 200, body: { success: true } }
        })
        fetchMock.post('/project/p1/upload', {
          status: 200,
          body: { success: true },
        })

        const uploadPromise = uploadBlobWithBypass({
          url: '/project/p1/upload',
          blob: new Blob([new Uint8Array(UPLOAD_CHUNK_RAW_BYTES + 10)]),
          fileName: 'big.pdf',
          fields: { name: 'big.pdf' },
        })

        let done = false
        uploadPromise.finally(() => {
          done = true
        })
        for (let i = 0; i < 10 && !done; i++) {
          await advanceTimers(clock, 1000)
        }
        const res = await uploadPromise
        expect(res.status).to.equal(200)

        const chunkCalls = fetchMock.callHistory.calls(UPLOAD_CHUNK_ENDPOINT)
        expect(chunkCalls).to.have.lengthOf(3)
        const ids = chunkCalls.map(c =>
          headerValue(
            c.options.headers as Record<string, string>,
            UPLOAD_CHUNK_ID_HEADER
          )
        )
        const indexes = chunkCalls.map(c =>
          headerValue(
            c.options.headers as Record<string, string>,
            UPLOAD_CHUNK_INDEX_HEADER
          )
        )
        expect(indexes).to.deep.equal(['0', '1', '1'])
        expect(ids[0]).to.equal(ids[1])
        expect(ids[1]).to.equal(ids[2])
        expect(
          fetchMock.callHistory.calls('/project/p1/upload')
        ).to.have.lengthOf(1)
      } finally {
        clock.restore()
      }
    })

    it('retries transient 503 chunk responses and stops after max retries', async function () {
      const clock = sinon.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
      })
      try {
        fetchMock.post(UPLOAD_CHUNK_ENDPOINT, {
          status: 503,
          body: { error: 'unavailable' },
        })
        fetchMock.post('/project/p1/upload', { status: 200, body: {} })

        const uploadPromise = uploadBlobWithBypass({
          url: '/project/p1/upload',
          blob: new Blob([new Uint8Array(UPLOAD_CHUNK_RAW_BYTES + 10)]),
          fileName: 'big.pdf',
          fields: { name: 'big.pdf' },
        })

        let done = false
        uploadPromise.finally(() => {
          done = true
        })
        for (let i = 0; i < 10 && !done; i++) {
          await advanceTimers(clock, 1000)
        }
        const res = await uploadPromise
        expect(res.status).to.equal(503)
        expect(
          fetchMock.callHistory.calls(UPLOAD_CHUNK_ENDPOINT)
        ).to.have.lengthOf(3)
        expect(
          fetchMock.callHistory.calls('/project/p1/upload')
        ).to.have.lengthOf(0)
      } finally {
        clock.restore()
      }
    })

    it('does not retry a chunk when aborted during the retry wait', async function () {
      const clock = sinon.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
      })
      try {
        const controller = new AbortController()
        fetchMock.post(UPLOAD_CHUNK_ENDPOINT, () => {
          throw new TypeError('Failed to fetch')
        })

        const uploadPromise = uploadBlobWithBypass({
          url: '/project/p1/upload',
          blob: new Blob([new Uint8Array(UPLOAD_CHUNK_RAW_BYTES + 10)]),
          fileName: 'big.pdf',
          fields: { name: 'big.pdf' },
          signal: controller.signal,
        })
        while (
          fetchMock.callHistory.calls(UPLOAD_CHUNK_ENDPOINT).length === 0
        ) {
          await flush()
        }
        await flush()
        controller.abort()

        let caught
        try {
          await uploadPromise
        } catch (err) {
          caught = err
        }
        expect(caught).to.exist
        await advanceTimers(clock, 5000)
        expect(
          fetchMock.callHistory.calls(UPLOAD_CHUNK_ENDPOINT)
        ).to.have.lengthOf(1)
      } finally {
        clock.restore()
      }
    })

    it('does not retry a 503 chunk response when already aborted', async function () {
      const clock = sinon.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
      })
      const controller = new AbortController()
      const fetchStub = sinon.stub(globalThis, 'fetch').callsFake(async () => {
        controller.abort()
        return {
          ok: false,
          status: 503,
        } as unknown as Response
      })
      try {
        const res = await uploadBlobWithBypass({
          url: '/project/p1/upload',
          blob: new Blob([new Uint8Array(UPLOAD_CHUNK_RAW_BYTES + 10)]),
          fileName: 'big.pdf',
          fields: { name: 'big.pdf' },
          signal: controller.signal,
        })
        await advanceTimers(clock, 5000)
        expect(res.status).to.equal(503)
        expect(fetchStub).to.have.been.calledOnce
      } finally {
        fetchStub.restore()
        clock.restore()
      }
    })
  })
})
