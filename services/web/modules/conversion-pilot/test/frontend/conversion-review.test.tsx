import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import fs from 'fs'
import path from 'path'
import zlib from 'node:zlib'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { OLModal } from '@/shared/components/ol/ol-modal'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import ConversionReview, {
  projectName,
} from '../../frontend/js/components/conversion-review'
import ConversionModal from '../../frontend/js/components/conversion-modal'
import type { ConversionJob } from '../../frontend/js/util/conversion-api'
import { readBytes } from '../../frontend/js/util/conversion-project-zip'
import {
  UPLOAD_CHUNK_ENDPOINT,
  UPLOAD_CHUNK_FINALIZE_HEADER,
  UPLOAD_CHUNK_RAW_BYTES,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
  UPLOAD_METADATA_ENCODING_HEADER,
} from '@/shared/utils/upload-encoding'

const decodeB64 = (value: FormDataEntryValue | null) =>
  Buffer.from(String(value ?? ''), 'base64').toString('utf8')

const JOB_URL = '/conversion-pilot/jobs/job-1'
const PDF = '%PDF-1.4 synthetic original\n%%EOF\n'
const DRAFT =
  '\\documentclass{article}\n\\begin{document}\n% ==== Page 1 of 2 ====\nTypo in teh text\n\\end{document}\n'

const JOB: ConversionJob = {
  id: 'job-1',
  status: 'done',
  fileName: 'lecture notes.pdf',
  kind: 'pdf',
  original: 'original.pdf',
  draft: DRAFT,
  pages: [
    {
      page: 1,
      route: 'text',
      preview: { width: 778, height: 1100 },
      notices: [
        { code: 'columns', page: 1, message: 'Page 1 has two columns.' },
      ],
    },
    {
      page: 2,
      route: 'ocr',
      preview: { width: 778, height: 1100 },
      notices: [
        {
          code: 'recognised',
          page: 2,
          message: 'The text of page 2 was read from a picture of the page.',
        },
      ],
    },
  ],
}

// The entries of a ZIP archive, read from its central directory; each entry's
// CRC-32 is checked against Node's
function readZip(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.length - 22
  expect(view.getUint32(end, true)).to.equal(0x06054b50)
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const entries: Record<string, string> = {}
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).to.equal(0x02014b50)
    const method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const offset = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(
      bytes.subarray(at + 46, at + 46 + nameLength)
    )
    expect(view.getUint32(offset, true)).to.equal(0x04034b50)
    const start = offset + 30 + view.getUint16(offset + 26, true)
    const data = bytes.subarray(start, start + size)
    expect(method).to.equal(0)
    expect(crc).to.equal(zlib.crc32(data))
    entries[name] = new TextDecoder().decode(data)
    at += 46 + nameLength
  }
  return entries
}

// Requests to a path by method. Where METHOD_OVERRIDE is on, deleteJSON sends
// DELETE as POST with _method=DELETE, which counts as a DELETE here.
function callsTo(path: string, method?: string) {
  return fetchMock.callHistory.calls().filter(call => {
    const url = new URL(call.url, 'http://localhost')
    const sent =
      url.searchParams.get('_method') ??
      (call.options.method ?? 'GET').toUpperCase()
    return url.pathname === path && (!method || sent === method)
  })
}

async function uploadedZip() {
  const [call] = callsTo('/project/new/upload', 'POST')
  const headers = call.options.headers as Record<string, string>
  expect(
    headers[UPLOAD_METADATA_ENCODING_HEADER] ??
      headers[UPLOAD_METADATA_ENCODING_HEADER.toLowerCase()]
  ).to.equal(UPLOAD_ENCODING_BASE64)
  const form = call.options.body as FormData
  expect(decodeB64(form.get('name'))).to.equal('lecture notes.zip')
  const zip = form.get('qqfile') as File
  expect(decodeB64(zip.name)).to.equal('lecture notes.zip')
  return readZip(await readBytes(zip))
}

function renderReview() {
  const onCancelled = sinon.stub()
  const onCreated = sinon.stub()
  render(
    <OLModal show onHide={() => {}}>
      <ConversionReview
        job={JOB}
        file={new File([PDF], 'lecture notes.pdf', { type: 'application/pdf' })}
        onCancelled={onCancelled}
        onCreated={onCreated}
      />
    </OLModal>
  )
  return { onCancelled, onCreated }
}

describe('<ConversionReview/>', function () {
  beforeEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('shows each page of the original with what to check on it, beside the draft', function () {
    renderReview()
    const page1 = screen.getByRole('img', { name: 'Page 1 of the original' })
    expect(page1.getAttribute('src')).to.equal(`${JOB_URL}/pages/1`)
    screen.getByRole('img', { name: 'Page 2 of the original' })
    expect(
      screen.getByRole('list', { name: 'What to check on page 1' }).textContent
    ).to.equal('Page 1 has two columns.')
    expect(
      screen.getByRole('list', { name: 'What to check on page 2' }).textContent
    ).to.equal('The text of page 2 was read from a picture of the page.')
    const draft = screen.getByRole('textbox', {
      name: 'LaTeX draft, which you can edit',
    }) as HTMLTextAreaElement
    expect(draft.value).to.equal(DRAFT)
  })

  it('accepts the draft: a project is made from it and the original, and the job is discarded', async function () {
    fetchMock.post('/project/new/upload', {
      status: 200,
      body: { success: true, project_id: 'project-1' },
    })
    fetchMock.delete(JOB_URL, 204)
    const { onCreated, onCancelled } = renderReview()

    fireEvent.click(
      screen.getByRole('button', { name: 'Accept and create project' })
    )
    await waitFor(() => expect(onCreated).to.have.been.calledOnceWith('project-1'))

    expect(await uploadedZip()).to.deep.equal({
      'main.tex': DRAFT,
      'original.pdf': PDF,
    })
    expect(callsTo(JOB_URL, 'DELETE')).to.have.length(1)
    expect(onCancelled).not.to.have.been.called
  })

  it('sends the edited draft, not the generated one', async function () {
    fetchMock.post('/project/new/upload', {
      status: 200,
      body: { success: true, project_id: 'project-1' },
    })
    fetchMock.delete(JOB_URL, 204)
    const { onCreated } = renderReview()

    const edited = DRAFT.replace('teh', 'the')
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: edited },
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Accept and create project' })
    )
    await waitFor(() => expect(onCreated).to.have.been.calledOnce)
    expect((await uploadedZip())['main.tex']).to.equal(edited)
  })

  it('cancels: the job is discarded and no project is made', async function () {
    fetchMock.delete(JOB_URL, 204)
    const { onCancelled, onCreated } = renderReview()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(onCancelled).to.have.been.calledOnce)

    expect(callsTo(JOB_URL, 'DELETE')).to.have.length(1)
    expect(callsTo('/project/new/upload')).to.have.length(0)
    expect(onCreated).not.to.have.been.called
  })

  it('keeps the draft and says why when the project cannot be made', async function () {
    fetchMock.post('/project/new/upload', {
      status: 422,
      body: { success: false, error: 'This project ZIP is not valid.' },
    })
    const { onCreated } = renderReview()
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'my edits' },
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Accept and create project' })
    )
    await screen.findByText('This project ZIP is not valid.')
    expect(onCreated).not.to.have.been.called
    expect(callsTo(JOB_URL, 'DELETE')).to.have.length(0)
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).to.equal(
      'my edits'
    )
    expect(
      screen
        .getByRole('button', { name: 'Accept and create project' })
        .hasAttribute('disabled')
    ).to.equal(false)
  })

  it("explains a refusal by the network's security filter", async function () {
    fetchMock.post('/project/new/upload', {
      status: 403,
      headers: { 'Content-Type': 'text/html' },
      body: '<html>Forbidden</html>',
    })
    renderReview()
    fireEvent.click(
      screen.getByRole('button', { name: 'Accept and create project' })
    )
    await screen.findByText(/security filter refused this upload/)
  })

  it('copies the draft as it is now', async function () {
    const writeText = sinon.stub().resolves()
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    try {
      renderReview()
      fireEvent.change(screen.getByRole('textbox'), {
        target: { value: 'copied text' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
      await screen.findByText('Copied')
      expect(writeText).to.have.been.calledOnceWith('copied text')
      expect(callsTo('/project/new/upload')).to.have.length(0)
    } finally {
      // @ts-ignore
      delete navigator.clipboard
    }
  })

  // The Institute proxy refuses PUT and DELETE (#231); deleteJSON sends them
  // as POST with _method where METHOD_OVERRIDE is on, raw requests would not
  it('sends DELETE and PUT only through the fetch-json helpers', function () {
    const root = path.join(__dirname, '../../frontend/js')
    const sources = fs
      .readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter(name => /\.tsx?$/.test(name))
    expect(sources).to.include('util/conversion-api.ts')
    for (const name of sources) {
      const text = fs.readFileSync(path.join(root, name), 'utf8')
      expect(text, name).not.to.match(/XMLHttpRequest\(|method: '(PUT|DELETE)'/i)
    }
  })

  it('names the project after the file', function () {
    expect(projectName('lecture notes.pdf')).to.equal('lecture notes')
    expect(projectName('C:\\scans\\board.JPEG')).to.equal('board')
    expect(projectName('.pdf')).to.equal('Converted draft')
  })

  it('base64-encodes the stored project ZIP when its contents would trigger proxy rules', async function () {
    fetchMock.post('/project/new/upload', {
      status: 200,
      body: { success: true, project_id: 'project-1' },
    })
    fetchMock.delete(JOB_URL, 204)
    const { onCreated } = renderReview()
    const riskyDraft = '\\documentclass{article}\n${1:caption}\n--' + 'a'.repeat(30)

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: riskyDraft },
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Accept and create project' })
    )
    await waitFor(() => expect(onCreated).to.have.been.calledOnceWith('project-1'))

    const [call] = callsTo('/project/new/upload', 'POST')
    const headers = call.options.headers as Record<string, string>
    expect(
      headers[UPLOAD_ENCODING_HEADER] ??
        headers[UPLOAD_ENCODING_HEADER.toLowerCase()]
    ).to.equal(UPLOAD_ENCODING_BASE64)
    expect(
      headers[UPLOAD_METADATA_ENCODING_HEADER] ??
        headers[UPLOAD_METADATA_ENCODING_HEADER.toLowerCase()]
    ).to.equal(UPLOAD_ENCODING_BASE64)
    const form = call.options.body as FormData
    expect(decodeB64(form.get('name'))).to.equal('lecture notes.zip')
    const encodedZip = Buffer.from(
      await readBytes(form.get('qqfile') as File)
    ).toString('utf8')
    const decodedZip = Buffer.from(encodedZip, 'base64')
    expect(readZip(decodedZip)).to.deep.equal({
      'main.tex': riskyDraft,
      'original.pdf': PDF,
    })
  })
})

describe('<ConversionModal/>', function () {
  let exposedSettings: Record<string, unknown>

  beforeEach(function () {
    fetchMock.removeRoutes().clearHistory()
    exposedSettings = window.metaAttributesCache.get('ol-ExposedSettings')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...exposedSettings,
      conversionPilot: {
        maxBytes: 1.5 * 1024 * 1024,
        maxPages: 10,
      },
    })
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
    window.metaAttributesCache.set('ol-ExposedSettings', exposedSettings)
  })

  function renderModal(target?: 'latex' | 'word') {
    const onHide = sinon.stub()
    const openProject = sinon.stub()
    render(
      <SplitTestProvider>
        <ConversionModal
          onHide={onHide}
          openProject={openProject}
          pollInterval={5}
          target={target}
        />
      </SplitTestProvider>
    )
    return { onHide, openProject }
  }

  function choose(file: File) {
    fireEvent.change(screen.getByLabelText('PDF or photo to convert'), {
      target: { files: [file] },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Convert' }))
  }

  it('says what to expect and what the limits are', function () {
    renderModal()
    screen.getByText(/from a PDF, a scan or a photo/)
    screen.getByText(/Handwriting in English is read too/)
    screen.getByText(/up to 1\.5 MB and 10 pages/)
  })

  it('links PDF to Word to its help in a new tab, so that the dialog stays open', function () {
    renderModal('word')
    const link = screen.getByRole('link', { name: 'How this works' })
    expect(link.getAttribute('href')).to.equal('/learn#pdf-to-word')
    expect(link.getAttribute('target')).to.equal('_blank')
  })

  it('has no help link for PDF to LaTeX, which has no help section yet', function () {
    renderModal()
    expect(screen.queryByRole('link', { name: 'How this works' })).to.equal(
      null
    )
  })

  it('uploads the file, waits for the draft and shows it for review', async function () {
    fetchMock.post('/conversion-pilot/jobs', {
      job: { id: 'job-1', status: 'running', fileName: 'lecture notes.pdf' },
    })
    fetchMock.get(JOB_URL, { job: { ...JOB, status: 'running' } }, { repeat: 2 })
    fetchMock.get(JOB_URL, { job: JOB })
    renderModal()
    choose(new File([PDF], 'lecture notes.pdf', { type: 'application/pdf' }))

    await screen.findByRole('textbox', { name: 'LaTeX draft, which you can edit' })
    const [call] = callsTo('/conversion-pilot/jobs', 'POST')
    const headers = call.options.headers as Record<string, string>
    expect(
      headers[UPLOAD_METADATA_ENCODING_HEADER] ??
        headers[UPLOAD_METADATA_ENCODING_HEADER.toLowerCase()]
    ).to.equal(UPLOAD_ENCODING_BASE64)
    const form = call.options.body as FormData
    expect(decodeB64((form.get('qqfile') as File).name)).to.equal(
      'lecture notes.pdf'
    )
    expect(callsTo(JOB_URL, 'GET')).to.have.length(3)
  })

  it('says how far the conversion is', async function () {
    const running = (progress: object) => ({
      job: { id: 'job-1', status: 'running', fileName: 'long.pdf', progress },
    })
    fetchMock.post('/conversion-pilot/jobs', running({}))
    let answer = running({ step: 'reading', done: 2, total: 20 })
    fetchMock.get(JOB_URL, () => answer)
    fetchMock.delete(JOB_URL, 204)
    renderModal()
    choose(new File([PDF], 'long.pdf'))
    await screen.findByText('Reading page 3 of 20')
    answer = running({ step: 'reading', done: 20, total: 20 })
    await screen.findByText('Reading page 20 of 20')
    answer = running({ step: 'previews', done: 5, total: 20 })
    await screen.findByText('Making page previews: 5 of 20')
    answer = running({ step: 'formulas', done: 0, total: 9 })
    await screen.findByText('Checking formulas…')
    // Only that it is converting is announced, not every page
    expect(screen.getByRole('status').textContent).to.match(/^Converting/)
  })

  const failures: [string, string, RegExp][] = [
    ['failed', 'timeout', /took too long/],
    ['failed', 'memory', /more memory than is allowed/],
    ['failed', 'output-too-large', /too complex to convert/],
    ['failed', 'sandbox-unavailable', /cannot be converted right now/],
    ['failed', 'busy', /Too many files are being converted/],
    ['failed', 'worker-error', /The conversion failed/],
    ['refused', 'malformed', /damaged or is not a valid/],
    ['unavailable', 'no-content', /No text was found/],
  ]
  for (const [status, code, message] of failures) {
    it(`explains ${code}, and lets the user choose another file`, async function () {
      fetchMock.post('/conversion-pilot/jobs', {
        job: { id: 'job-1', status: 'running', fileName: 'a.pdf' },
      })
      fetchMock.get(JOB_URL, {
        job: { id: 'job-1', status, fileName: 'a.pdf', code },
      })
      renderModal()
      choose(new File([PDF], 'a.pdf'))
      await screen.findByText(message)
      screen.getByText(/Nothing was kept and no project was made/)
      screen.getByLabelText('PDF or photo to convert')
    })
  }

  it('discards the job when the dialog is closed during the conversion', async function () {
    fetchMock.post('/conversion-pilot/jobs', {
      job: { id: 'job-1', status: 'running', fileName: 'lecture notes.pdf' },
    })
    fetchMock.get(JOB_URL, { job: { ...JOB, status: 'running' } })
    fetchMock.delete(JOB_URL, 204)
    const { onHide } = renderModal()
    choose(new File([PDF], 'lecture notes.pdf'))
    await screen.findByText(/Converting lecture notes\.pdf/)

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onHide).to.have.been.calledOnce
    await waitFor(() => expect(callsTo(JOB_URL, 'DELETE')).to.have.length(1))
    expect(callsTo('/project/new/upload')).to.have.length(0)
  })

  it('says why a file was refused, and that nothing was kept', async function () {
    fetchMock.post('/conversion-pilot/jobs', {
      job: { id: 'job-1', status: 'running', fileName: 'locked.pdf' },
    })
    fetchMock.get(JOB_URL, {
      job: { id: 'job-1', status: 'refused', fileName: 'locked.pdf', code: 'encrypted' },
    })
    renderModal()
    choose(new File([PDF], 'locked.pdf'))
    await screen.findByText(/This PDF is protected by a password/)
    screen.getByText(/Nothing was kept and no project was made/)
    expect(callsTo(JOB_URL, 'DELETE')).to.have.length(0)
  })

  it('refuses a file over the limit before sending it', async function () {
    renderModal()
    choose(new File(['x'.repeat(2 * 1024 * 1024)], 'big.pdf'))
    await screen.findByText(/larger than 1\.5 MB/)
    expect(callsTo('/conversion-pilot/jobs')).to.have.length(0)
  })

  it('explains that another conversion is running', async function () {
    fetchMock.post('/conversion-pilot/jobs', {
      status: 409,
      body: { error: 'in-progress' },
    })
    renderModal()
    choose(new File([PDF], 'notes.pdf'))
    await screen.findByText(/Another of your files is still being converted/)
  })

  it('base64-encodes a PDF containing a proxy-blocked boundary line', async function () {
    fetchMock.post('/conversion-pilot/jobs', {
      job: { id: 'job-1', status: 'running', fileName: 'risky.pdf' },
    })
    fetchMock.get(JOB_URL, { job: JOB })
    renderModal()
    const riskyPdf = `${PDF}--${'b'.repeat(30)}\n`
    choose(new File([riskyPdf], 'risky.pdf', { type: 'application/pdf' }))

    await screen.findByRole('textbox', { name: 'LaTeX draft, which you can edit' })
    const [call] = callsTo('/conversion-pilot/jobs', 'POST')
    const headers = call.options.headers as Record<string, string>
    expect(
      headers[UPLOAD_ENCODING_HEADER] ??
        headers[UPLOAD_ENCODING_HEADER.toLowerCase()]
    ).to.equal(UPLOAD_ENCODING_BASE64)
    const encoded = Buffer.from(
      await readBytes((call.options.body as FormData).get('qqfile') as File)
    ).toString('utf8')
    expect(Buffer.from(encoded, 'base64').toString('utf8')).to.equal(riskyPdf)
  })

  it('base64-encodes risky PDF filenames and chunks files over UPLOAD_CHUNK_RAW_BYTES', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...exposedSettings,
      conversionPilot: {
        maxBytes: 10 * 1024 * 1024,
        maxPages: 10,
      },
    })
    fetchMock.post(UPLOAD_CHUNK_ENDPOINT, {
      status: 200,
      body: { success: true },
    })
    fetchMock.post('/conversion-pilot/jobs', {
      job: { id: 'job-1', status: 'running', fileName: 'zip timing 109.pdf' },
    })
    fetchMock.get(JOB_URL, { job: JOB })
    renderModal()
    const bigPdf = new Uint8Array(UPLOAD_CHUNK_RAW_BYTES + 64)
    bigPdf.set(new TextEncoder().encode(PDF), 0)
    choose(new File([bigPdf], 'zip timing 109.pdf', { type: 'application/pdf' }))

    await screen.findByRole('textbox', { name: 'LaTeX draft, which you can edit' })
    expect(callsTo(UPLOAD_CHUNK_ENDPOINT, 'POST')).to.have.length(2)
    const [finCall] = callsTo('/conversion-pilot/jobs', 'POST')
    const finHeaders = finCall.options.headers as Record<string, string>
    expect(
      finHeaders[UPLOAD_CHUNK_FINALIZE_HEADER] ??
        finHeaders[UPLOAD_CHUNK_FINALIZE_HEADER.toLowerCase()]
    ).to.be.a('string')
    const finForm = finCall.options.body as FormData
    expect(decodeB64((finForm.get('qqfile') as File).name)).to.equal(
      'zip timing 109.pdf'
    )
  })
})
