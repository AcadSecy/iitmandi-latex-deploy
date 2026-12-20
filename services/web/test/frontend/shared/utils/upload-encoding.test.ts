import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import Uppy from '@uppy/core'
import XHRUpload from '@uppy/xhr-upload'
import {
  BOUNDARY_LINE_MIN_LENGTH,
  encodeUploadBlobIfNeeded,
  needsUploadEncoding,
  readUploadBytes,
  registerUploadEncodingPreProcessor,
  UPLOAD_CHUNK_ENDPOINT,
  UPLOAD_CHUNK_FINALIZE_HEADER,
  UPLOAD_CHUNK_ID_HEADER,
  UPLOAD_CHUNK_INDEX_HEADER,
  UPLOAD_CHUNK_RAW_BYTES,
  UPLOAD_CHUNK_TOTAL_HEADER,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
  UPLOAD_METADATA_ENCODING_HEADER,
} from '@/shared/utils/upload-encoding'

const encodeUtf8 = (text: string) => new TextEncoder().encode(text)
const decodeB64 = (value: FormDataEntryValue | string | null | undefined) =>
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

describe('upload-encoding', function () {
  describe('needsUploadEncoding', function () {
    it('detects ${ and $( patterns anywhere in the bytes', function () {
      expect(needsUploadEncoding(encodeUtf8('hello ${1:caption} world'))).to.be
        .true
      expect(needsUploadEncoding(encodeUtf8('hello $(id) world'))).to.be.true
      expect(needsUploadEncoding(encodeUtf8('$${'))).to.be.true
      expect(needsUploadEncoding(encodeUtf8('$$('))).to.be.true
      expect(needsUploadEncoding(encodeUtf8('${'))).to.be.true
      expect(needsUploadEncoding(encodeUtf8('$('))).to.be.true
    })

    it('ignores lone $, braces, parentheses, and separated $ {', function () {
      expect(needsUploadEncoding(new Uint8Array(0))).to.be.false
      expect(needsUploadEncoding(encodeUtf8('$x + y$ = {1:b}'))).to.be.false
      expect(needsUploadEncoding(encodeUtf8('$ {foo} $ (bar) $'))).to.be.false
    })

    it('detects a long line starting with -- at the very start of the file', function () {
      const exactThreshold = `--${'a'.repeat(BOUNDARY_LINE_MIN_LENGTH - 2)}`
      expect(exactThreshold).to.have.lengthOf(BOUNDARY_LINE_MIN_LENGTH)
      expect(needsUploadEncoding(encodeUtf8(exactThreshold))).to.be.true
      expect(
        needsUploadEncoding(encodeUtf8('-'.repeat(BOUNDARY_LINE_MIN_LENGTH)))
      ).to.be.true
    })

    it('detects long -- lines after \\n, \\r\\n, and \\r', function () {
      const longDashLine = `--${'x'.repeat(BOUNDARY_LINE_MIN_LENGTH - 2)}`
      expect(needsUploadEncoding(encodeUtf8(`first\n${longDashLine}\nlast`))).to
        .be.true
      expect(
        needsUploadEncoding(encodeUtf8(`first\r\n${longDashLine}\r\nlast`))
      ).to.be.true
      expect(needsUploadEncoding(encodeUtf8(`first\r${longDashLine}\rlast`))).to
        .be.true
    })

    it('ignores short -- lines, excluding \\r and \\n from the line length', function () {
      const shortLine = `--${'a'.repeat(BOUNDARY_LINE_MIN_LENGTH - 3)}`
      expect(shortLine).to.have.lengthOf(BOUNDARY_LINE_MIN_LENGTH - 1)
      expect(needsUploadEncoding(encodeUtf8(shortLine))).to.be.false
      expect(needsUploadEncoding(encodeUtf8(`a\n${shortLine}\nb`))).to.be.false
      // Including \r\n would exceed the threshold if line endings were counted
      expect(needsUploadEncoding(encodeUtf8(`a\r\n${shortLine}\r\nb`))).to.be
        .false
      expect(needsUploadEncoding(encodeUtf8('--- short comment\n-- '))).to.be
        .false
    })

    it('ignores -- lines that do not start at column 0', function () {
      expect(needsUploadEncoding(encodeUtf8(` --${'a'.repeat(40)}\n`))).to.be
        .false
      expect(needsUploadEncoding(encodeUtf8(`-a--${'a'.repeat(40)}\n`))).to.be
        .false
    })
  })

  describe('readUploadBytes', function () {
    it('reads bytes via FileReader fallback when Blob.arrayBuffer is missing', async function () {
      const input = new Uint8Array([0, 1, 127, 128, 255])
      const blob = new Blob([input])
      expect(typeof (blob as { arrayBuffer?: unknown }).arrayBuffer).to.equal(
        'undefined'
      )
      const bytes = await readUploadBytes(blob)
      expect(Array.from(bytes)).to.deep.equal(Array.from(input))
    })

    it('reads bytes via Blob.arrayBuffer when available', async function () {
      const input = new Uint8Array([10, 20, 30, 40])
      const blobLike = {
        arrayBuffer: async () => input.buffer.slice(0),
      } as unknown as Blob
      const bytes = await readUploadBytes(blobLike)
      expect(Array.from(bytes)).to.deep.equal(Array.from(input))
    })
  })

  describe('encodeUploadBlobIfNeeded', function () {
    it('returns the original blob unchanged when content is safe', async function () {
      const file = new File(['plain latex \\section{Intro}'], 'main.tex', {
        type: 'text/plain',
      })
      const result = await encodeUploadBlobIfNeeded(file)
      expect(result.encoded).to.be.false
      expect(result.blob).to.equal(file)
    })

    it('base64-encodes risky bytes without forbidden characters and preserves File name', async function () {
      const content = '\\newcommand{\\x}{${1:arg}}\n--' + 'b'.repeat(30)
      const file = new File([content], 'snippet.tex', { type: 'text/x-tex' })

      const result = await encodeUploadBlobIfNeeded(file)
      expect(result.encoded).to.be.true
      expect(result.blob).to.be.instanceOf(File)
      expect((result.blob as File).name).to.equal('snippet.tex')
      expect(result.blob.type).to.equal('application/octet-stream')

      const encodedText = Buffer.from(
        await readUploadBytes(result.blob)
      ).toString('utf8')
      expect(encodedText).to.match(/^[A-Za-z0-9+/]+={0,2}$/)
      expect(encodedText).not.to.match(/[-${(]/)
      expect(Buffer.from(encodedText, 'base64').toString('utf8')).to.equal(
        content
      )
    })

    it('round-trips binary bytes across multiple chunks and padding remainders', async function () {
      for (const length of [4, 5, 6, 49_151, 49_152, 49_153, 120_000]) {
        const raw = new Uint8Array(length)
        for (let i = 0; i < length; i++) {
          raw[i] = (i * 73 + 19) & 0xff
        }
        // Inject ${ at the start so every size triggers encoding
        raw[0] = 0x24
        raw[1] = 0x7b

        const result = await encodeUploadBlobIfNeeded(new Blob([raw]))
        expect(result.encoded).to.be.true
        expect(result.blob.type).to.equal('application/octet-stream')

        const encodedText = Buffer.from(
          await readUploadBytes(result.blob)
        ).toString('utf8')
        expect(encodedText).to.match(/^[A-Za-z0-9+/]+={0,2}$/)
        const decoded = Buffer.from(encodedText, 'base64')
        expect(Buffer.compare(decoded, Buffer.from(raw))).to.equal(0)
      }
    })
  })

  describe('registerUploadEncodingPreProcessor with Uppy XHRUpload', function () {
    type SentRequest = {
      method: string
      url: string
      headers: Record<string, string>
      body: FormData
    }

    let originalXhr: typeof globalThis.XMLHttpRequest
    let sentRequests: SentRequest[]
    let nextStatus: number
    let nextResponseText: string

    class MockXMLHttpRequest {
      upload = { addEventListener() {} }
      listeners: Record<string, Array<() => void>> = {}
      headers: Record<string, string> = {}
      method = ''
      url = ''
      withCredentials = false
      responseType = ''
      status = 200
      responseText = ''

      addEventListener(event: string, cb: () => void) {
        ;(this.listeners[event] ||= []).push(cb)
      }

      open(method: string, url: string) {
        this.method = method
        this.url = url
      }

      setRequestHeader(name: string, value: string) {
        this.headers[name] = value
      }

      send(body: FormData) {
        sentRequests.push({
          method: this.method,
          url: this.url,
          headers: { ...this.headers },
          body,
        })
        this.status = nextStatus
        this.responseText = nextResponseText
        setTimeout(() => {
          for (const cb of this.listeners.load ?? []) {
            cb()
          }
        }, 0)
      }

      abort() {}
    }

    beforeEach(function () {
      originalXhr = globalThis.XMLHttpRequest
      sentRequests = []
      nextStatus = 200
      nextResponseText = JSON.stringify({ success: true })
      globalThis.XMLHttpRequest =
        MockXMLHttpRequest as unknown as typeof XMLHttpRequest
    })

    afterEach(function () {
      globalThis.XMLHttpRequest = originalXhr
      fetchMock.removeRoutes().clearHistory()
    })

    function createUppy() {
      const uppy = new Uppy({ allowMultipleUploadBatches: false }).use(
        XHRUpload,
        {
          endpoint: '/project/p1/upload',
          headers: { 'X-CSRF-TOKEN': 'csrf-123', Accept: 'application/json' },
          limit: 1,
          fieldName: 'qqfile',
        }
      )
      registerUploadEncodingPreProcessor(uppy)
      return uppy
    }

    it('encodes risky files and metadata, keeps file.name, preserves headers/endpoint, and is idempotent on retry', async function () {
      const uppy = createUppy()
      const payload = 'text\n${1:tabstop}\n--' + 'z'.repeat(30)
      const fileId = uppy.addFile({
        name: 'zip risky.tex',
        type: 'text/plain',
        data: new File([payload], 'zip risky.tex', { type: 'text/plain' }),
        meta: { relativePath: 'a; ls/zip risky.tex', targetFolderId: 'f2' },
      })
      const added = uppy.getFile(fileId)
      uppy.setFileState(fileId, {
        xhrUpload: {
          ...((added as unknown as { xhrUpload?: Record<string, unknown> })
            .xhrUpload || {}),
          endpoint: '/project/p1/upload?folder_id=f2',
        },
      })

      nextStatus = 500
      nextResponseText = JSON.stringify({ success: false })
      await uppy.upload()

      expect(sentRequests).to.have.lengthOf(1)
      const first = sentRequests[0]
      expect(first.url).to.equal('/project/p1/upload?folder_id=f2')
      expect(first.headers['X-CSRF-TOKEN']).to.equal('csrf-123')
      expect(first.headers[UPLOAD_ENCODING_HEADER]).to.equal(
        UPLOAD_ENCODING_BASE64
      )
      expect(first.headers[UPLOAD_METADATA_ENCODING_HEADER]).to.equal(
        UPLOAD_ENCODING_BASE64
      )
      expect(decodeB64(first.body.get('name'))).to.equal('zip risky.tex')
      expect(decodeB64(first.body.get('relativePath'))).to.equal(
        'a; ls/zip risky.tex'
      )
      expect(first.body.get('targetFolderId')).to.equal('f2')
      expect(uppy.getFile(fileId).name).to.equal('zip risky.tex')
      const uploadedFirst = first.body.get('qqfile') as File
      expect(decodeB64(uploadedFirst.name)).to.equal('zip risky.tex')
      const encodedFirst = Buffer.from(
        await readUploadBytes(uploadedFirst)
      ).toString('utf8')
      expect(Buffer.from(encodedFirst, 'base64').toString('utf8')).to.equal(
        payload
      )

      // Retry must not double-encode body or metadata
      nextStatus = 200
      nextResponseText = JSON.stringify({ success: true })
      await uppy.retryAll()

      expect(sentRequests).to.have.lengthOf(2)
      const second = sentRequests[1]
      expect(second.headers[UPLOAD_ENCODING_HEADER]).to.equal(
        UPLOAD_ENCODING_BASE64
      )
      expect(second.headers[UPLOAD_METADATA_ENCODING_HEADER]).to.equal(
        UPLOAD_ENCODING_BASE64
      )
      expect(decodeB64(second.body.get('name'))).to.equal('zip risky.tex')
      expect(decodeB64(second.body.get('relativePath'))).to.equal(
        'a; ls/zip risky.tex'
      )
      const uploadedSecond = second.body.get('qqfile') as File
      const encodedSecond = Buffer.from(
        await readUploadBytes(uploadedSecond)
      ).toString('utf8')
      expect(encodedSecond).to.equal(encodedFirst)
    })

    it('leaves safe file bytes unencoded while encoding metadata and omitting null relativePath', async function () {
      const uppy = createUppy()
      uppy.addFile({
        name: 'tar safe.txt',
        type: 'text/plain',
        data: new File(['safe text'], 'tar safe.txt', { type: 'text/plain' }),
        meta: { relativePath: null as unknown as string },
      })

      await uppy.upload()

      expect(sentRequests).to.have.lengthOf(1)
      const req = sentRequests[0]
      expect(req.headers['X-CSRF-TOKEN']).to.equal('csrf-123')
      expect(req.headers[UPLOAD_ENCODING_HEADER]).to.be.undefined
      expect(req.headers[UPLOAD_METADATA_ENCODING_HEADER]).to.equal(
        UPLOAD_ENCODING_BASE64
      )
      expect(decodeB64(req.body.get('name'))).to.equal('tar safe.txt')
      expect(req.body.has('relativePath')).to.be.false
      const uploaded = req.body.get('qqfile') as File
      expect(decodeB64(uploaded.name)).to.equal('tar safe.txt')
      expect(
        Buffer.from(await readUploadBytes(uploaded)).toString('utf8')
      ).to.equal('safe text')
    })

    // The proxy refused every zipped project whose name was not a multiple of
    // 3 bytes long: padded base64 put '=' in the multipart filename.
    it('sends a zipped project name with no = in the multipart filename', async function () {
      const uppy = createUppy()
      uppy.addFile({
        name: 'project.zip',
        type: 'application/zip',
        data: new File(['PK\u0003\u0004'], 'project.zip', {
          type: 'application/zip',
        }),
        meta: { relativePath: null as unknown as string },
      })

      await uppy.upload()

      expect(sentRequests).to.have.lengthOf(1)
      const req = sentRequests[0]
      const uploaded = req.body.get('qqfile') as File
      expect(uploaded.name).to.equal('cHJvamVjdC56aXA')
      expect(uploaded.name).to.match(/^[A-Za-z0-9_-]+$/)
      expect(req.body.get('name')).to.equal('cHJvamVjdC56aXA')
      expect(decodeB64(uploaded.name)).to.equal('project.zip')
    })

    it('stages chunks for files > UPLOAD_CHUNK_RAW_BYTES and finalizes with a 1-byte placeholder', async function () {
      fetchMock.post(UPLOAD_CHUNK_ENDPOINT, {
        status: 200,
        body: { success: true },
      })
      const uppy = createUppy()
      const payload = new Uint8Array(UPLOAD_CHUNK_RAW_BYTES + 200)
      payload.fill(0x42)
      payload[0] = 0x24
      payload[1] = 0x7b

      const fileId = uppy.addFile({
        name: 'zip large.pdf',
        type: 'application/pdf',
        data: new File([payload], 'zip large.pdf', { type: 'application/pdf' }),
        meta: { relativePath: 'chapters/zip large.pdf' },
      })
      const added = uppy.getFile(fileId)
      uppy.setFileState(fileId, {
        xhrUpload: {
          ...((added as unknown as { xhrUpload?: Record<string, unknown> })
            .xhrUpload || {}),
          endpoint: '/project/p1/upload?folder_id=f9',
          headers: { 'X-Custom-Header': 'keep-me' },
        },
      })

      await uppy.upload()

      const chunkCalls = fetchMock.callHistory.calls(UPLOAD_CHUNK_ENDPOINT)
      expect(chunkCalls).to.have.lengthOf(2)
      const chunk0Headers = chunkCalls[0].options.headers as Record<
        string,
        string
      >
      expect(headerValue(chunk0Headers, 'X-CSRF-TOKEN')).to.equal('csrf-123')
      expect(headerValue(chunk0Headers, 'Accept')).to.equal('application/json')
      expect(headerValue(chunk0Headers, UPLOAD_ENCODING_HEADER)).to.equal(
        UPLOAD_ENCODING_BASE64
      )
      const uploadId = headerValue(chunk0Headers, UPLOAD_CHUNK_ID_HEADER)
      expect(headerValue(chunk0Headers, UPLOAD_CHUNK_INDEX_HEADER)).to.equal('0')
      expect(headerValue(chunk0Headers, UPLOAD_CHUNK_TOTAL_HEADER)).to.equal('2')

      expect(sentRequests).to.have.lengthOf(1)
      const fin = sentRequests[0]
      expect(fin.url).to.equal('/project/p1/upload?folder_id=f9')
      expect(fin.headers['X-CSRF-TOKEN']).to.equal('csrf-123')
      expect(fin.headers['X-Custom-Header']).to.equal('keep-me')
      expect(fin.headers[UPLOAD_ENCODING_HEADER]).to.be.undefined
      expect(fin.headers[UPLOAD_METADATA_ENCODING_HEADER]).to.equal(
        UPLOAD_ENCODING_BASE64
      )
      expect(fin.headers[UPLOAD_CHUNK_FINALIZE_HEADER]).to.equal(uploadId)
      expect(fin.headers[UPLOAD_CHUNK_TOTAL_HEADER]).to.equal('2')
      expect(decodeB64(fin.body.get('name'))).to.equal('zip large.pdf')
      expect(decodeB64(fin.body.get('relativePath'))).to.equal(
        'chapters/zip large.pdf'
      )
      const placeholder = fin.body.get('qqfile') as File
      expect(placeholder.size).to.equal(1)
      expect(decodeB64(placeholder.name)).to.equal('zip large.pdf')
    })

    it('re-stages chunks with a fresh upload ID when a chunked finalize is rejected and retried', async function () {
      fetchMock.post(UPLOAD_CHUNK_ENDPOINT, {
        status: 200,
        body: { success: true },
      })
      const uppy = createUppy()
      const payload = new Uint8Array(UPLOAD_CHUNK_RAW_BYTES + 200)
      payload.fill(0x43)

      uppy.addFile({
        name: 'zip retry.pdf',
        type: 'application/pdf',
        data: new File([payload], 'zip retry.pdf', { type: 'application/pdf' }),
      })

      // The finalize request reaches the controller, which rejects it after the
      // staged chunks have been consumed and deleted.
      nextStatus = 422
      nextResponseText = JSON.stringify({ error: 'duplicate_file_name' })
      await uppy.upload()

      expect(sentRequests).to.have.lengthOf(1)
      const firstChunkCalls = fetchMock.callHistory.calls(UPLOAD_CHUNK_ENDPOINT)
      expect(firstChunkCalls).to.have.lengthOf(2)
      const firstUploadId = headerValue(
        firstChunkCalls[0].options.headers as Record<string, string>,
        UPLOAD_CHUNK_ID_HEADER
      )
      expect(firstUploadId).to.be.a('string').and.not.be.empty
      expect(sentRequests[0].headers[UPLOAD_CHUNK_FINALIZE_HEADER]).to.equal(
        firstUploadId
      )

      nextStatus = 200
      nextResponseText = JSON.stringify({ success: true })
      await uppy.retryAll()

      expect(sentRequests).to.have.lengthOf(2)
      const allChunkCalls = fetchMock.callHistory.calls(UPLOAD_CHUNK_ENDPOINT)
      expect(allChunkCalls).to.have.lengthOf(4)
      const retryHeaders = [
        allChunkCalls[2].options.headers as Record<string, string>,
        allChunkCalls[3].options.headers as Record<string, string>,
      ]
      const retryUploadId = headerValue(retryHeaders[0], UPLOAD_CHUNK_ID_HEADER)
      expect(retryUploadId).to.be.a('string').and.not.equal(firstUploadId)
      expect(headerValue(retryHeaders[1], UPLOAD_CHUNK_ID_HEADER)).to.equal(
        retryUploadId
      )
      expect(headerValue(retryHeaders[0], UPLOAD_CHUNK_INDEX_HEADER)).to.equal(
        '0'
      )
      expect(headerValue(retryHeaders[1], UPLOAD_CHUNK_INDEX_HEADER)).to.equal(
        '1'
      )
      expect(headerValue(retryHeaders[0], UPLOAD_CHUNK_TOTAL_HEADER)).to.equal(
        '2'
      )

      const retried = sentRequests[1]
      expect(retried.headers[UPLOAD_CHUNK_FINALIZE_HEADER]).to.equal(
        retryUploadId
      )
      expect(retried.headers[UPLOAD_CHUNK_TOTAL_HEADER]).to.equal('2')
      expect(decodeB64(retried.body.get('name'))).to.equal('zip retry.pdf')
      const placeholder = retried.body.get('qqfile') as File
      expect(placeholder.size).to.equal(1)
      expect(decodeB64(placeholder.name)).to.equal('zip retry.pdf')
    })

    it('surfaces chunk staging failure via upload-error without uploading placeholder', async function () {
      fetchMock.post(UPLOAD_CHUNK_ENDPOINT, {
        status: 403,
        headers: { 'Content-Type': 'text/html' },
        body: '<html>Forbidden</html>',
      })
      const uppy = createUppy()
      const errors: Array<{ status?: number; contentType: string | null }> = []
      uppy.on('upload-error', (_file, error, response) => {
        const req = (
          error as { request?: { getResponseHeader: (h: string) => string | null } }
        ).request
        errors.push({
          status: response?.status,
          contentType: req?.getResponseHeader('Content-Type') ?? null,
        })
      })

      uppy.addFile({
        name: 'big.pdf',
        type: 'application/pdf',
        data: new File(
          [new Uint8Array(UPLOAD_CHUNK_RAW_BYTES + 1)],
          'big.pdf',
          { type: 'application/pdf' }
        ),
      })

      const result = await uppy.upload()
      expect(result.failed).to.have.lengthOf(1)
      expect(sentRequests).to.have.lengthOf(0)
      expect(errors).to.deep.equal([{ status: 403, contentType: 'text/html' }])
    })

    it('re-encodes metadata when meta.name is changed before re-upload and stays idempotent when preset', async function () {
      const uppy = createUppy()
      const fileId = uppy.addFile({
        name: 'initial.tex',
        type: 'text/plain',
        data: new File(['safe'], 'initial.tex', { type: 'text/plain' }),
      })

      nextStatus = 422
      nextResponseText = JSON.stringify({ error: 'duplicate_file_name' })
      await uppy.upload()

      expect(sentRequests).to.have.lengthOf(1)
      expect(decodeB64(sentRequests[0].body.get('name'))).to.equal(
        'initial.tex'
      )

      // Simulate figure modal changing meta.name before retrying upload
      const updated = uppy.getFile(fileId)
      uppy.setFileState(fileId, {
        meta: { ...updated.meta, name: 'zip renamed.tex' },
      })
      nextStatus = 200
      nextResponseText = JSON.stringify({ success: true })
      await uppy.retryAll()

      expect(sentRequests).to.have.lengthOf(2)
      expect(decodeB64(sentRequests[1].body.get('name'))).to.equal(
        'zip renamed.tex'
      )
      expect(
        decodeB64((sentRequests[1].body.get('qqfile') as File).name)
      ).to.equal('zip renamed.tex')

      // Pre-set metadata encoding header is respected without double-encoding
      const presetUppy = createUppy()
      const preEncodedName = Buffer.from('already.tex', 'utf8').toString(
        'base64'
      )
      const presetId = presetUppy.addFile({
        name: 'already.tex',
        type: 'text/plain',
        data: new File(['safe'], 'already.tex', { type: 'text/plain' }),
      })
      const presetFile = presetUppy.getFile(presetId)
      presetUppy.setFileState(presetId, {
        meta: {
          ...presetFile.meta,
          name: preEncodedName,
        },
        xhrUpload: {
          ...((presetFile as unknown as { xhrUpload?: Record<string, unknown> })
            .xhrUpload || {}),
          headers: {
            [UPLOAD_METADATA_ENCODING_HEADER]: UPLOAD_ENCODING_BASE64,
          },
        },
      })
      await presetUppy.upload()
      expect(sentRequests).to.have.lengthOf(3)
      expect(sentRequests[2].body.get('name')).to.equal(preEncodedName)
    })
  })
})
