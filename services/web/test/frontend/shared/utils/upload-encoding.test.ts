import { expect } from 'chai'
import Uppy from '@uppy/core'
import XHRUpload from '@uppy/xhr-upload'
import {
  BOUNDARY_LINE_MIN_LENGTH,
  encodeUploadBlobIfNeeded,
  needsUploadEncoding,
  readUploadBytes,
  registerUploadEncodingPreProcessor,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
} from '@/shared/utils/upload-encoding'

const encodeUtf8 = (text: string) => new TextEncoder().encode(text)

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

    it('encodes risky files, keeps metadata, preserves headers/endpoint, and is idempotent on retry', async function () {
      const uppy = createUppy()
      const payload = 'text\n${1:tabstop}\n--' + 'z'.repeat(30)
      const fileId = uppy.addFile({
        name: 'risky.tex',
        type: 'text/plain',
        data: new File([payload], 'risky.tex', { type: 'text/plain' }),
        meta: { relativePath: 'chapters/risky.tex' },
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
      expect(first.body.get('name')).to.equal('risky.tex')
      expect(first.body.get('relativePath')).to.equal('chapters/risky.tex')
      const uploadedFirst = first.body.get('qqfile') as File
      expect(uploadedFirst.name).to.equal('risky.tex')
      const encodedFirst = Buffer.from(
        await readUploadBytes(uploadedFirst)
      ).toString('utf8')
      expect(Buffer.from(encodedFirst, 'base64').toString('utf8')).to.equal(
        payload
      )

      // Retry must not double-encode
      nextStatus = 200
      nextResponseText = JSON.stringify({ success: true })
      await uppy.retryAll()

      expect(sentRequests).to.have.lengthOf(2)
      const second = sentRequests[1]
      expect(second.headers[UPLOAD_ENCODING_HEADER]).to.equal(
        UPLOAD_ENCODING_BASE64
      )
      const uploadedSecond = second.body.get('qqfile') as File
      const encodedSecond = Buffer.from(
        await readUploadBytes(uploadedSecond)
      ).toString('utf8')
      expect(encodedSecond).to.equal(encodedFirst)
    })

    it('leaves safe files unencoded without the encoding header', async function () {
      const uppy = createUppy()
      uppy.addFile({
        name: 'safe.txt',
        type: 'text/plain',
        data: new File(['safe text'], 'safe.txt', { type: 'text/plain' }),
      })

      await uppy.upload()

      expect(sentRequests).to.have.lengthOf(1)
      const req = sentRequests[0]
      expect(req.headers['X-CSRF-TOKEN']).to.equal('csrf-123')
      expect(req.headers[UPLOAD_ENCODING_HEADER]).to.be.undefined
      const uploaded = req.body.get('qqfile') as File
      expect(
        Buffer.from(await readUploadBytes(uploaded)).toString('utf8')
      ).to.equal('safe text')
    })
  })
})
