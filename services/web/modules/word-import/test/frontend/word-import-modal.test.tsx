import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import WordImportModal from '../../frontend/js/components/word-import-modal'
import {
  projectName,
  type WordImport,
} from '../../frontend/js/util/word-import-api'

const WORD_IMPORT: WordImport = {
  id: 'import-1',
  fileName: 'My thesis.docx',
  engine: 'pdflatex',
  counts: { headings: 12, tables: 3, characters: 4000 },
  items: [
    {
      kind: 'changed',
      text: 'The table of contents and similar lists are made by LaTeX.',
      details: [],
    },
    {
      kind: 'left-out',
      text: '1 picture is damaged or missing in the Word file.',
      details: ['Map of the slope'],
    },
  ],
}

const DISCARD = '/word-import/import-1/discard'
const CREATE = '/word-import/import-1/project'

describe('<WordImportModal />', function () {
  let onHide: sinon.SinonSpy
  let openProject: sinon.SinonSpy
  let unmount: () => void
  let settings: any

  beforeEach(function () {
    settings = window.metaAttributesCache.get('ol-ExposedSettings')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      maxUploadSize: 50 * 1024 * 1024,
      wordImport: true,
    } as any)
    onHide = sinon.spy()
    openProject = sinon.spy()
    fetchMock.post(`express:${DISCARD}`, 204)
    ;({ unmount } = render(
      <SplitTestProvider>
        <WordImportModal onHide={onHide} openProject={openProject} />
      </SplitTestProvider>
    ))
  })

  afterEach(function () {
    // leaving the page discards what waits, so before the calls are cleared
    unmount()
    fetchMock.removeRoutes().clearHistory()
    window.metaAttributesCache.set('ol-ExposedSettings', settings)
  })

  function choose(name = 'My thesis.docx', content = 'PK') {
    fireEvent.change(screen.getByLabelText('Word file (.docx)'), {
      target: { files: [new File([content], name)] },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Convert' }))
  }

  async function review() {
    fetchMock.post('express:/word-import', { import: WORD_IMPORT })
    choose()
    await screen.findByText('Review the imported document')
  }

  const discarded = () => fetchMock.callHistory.called(`express:${DISCARD}`)

  it('says which files it takes', function () {
    screen.getByText(/Word documents \(\.docx, \.docm\).* up to 50 MB\./)
    expect(
      (screen.getByRole('button', { name: 'Convert' }) as HTMLButtonElement)
        .disabled
    ).to.equal(true)
  })

  it('links to its help in a new tab, so that the dialog stays open', function () {
    const link = screen.getByRole('link', { name: 'How this works' })
    expect(link.getAttribute('href')).to.equal('/learn#existing-work')
    expect(link.getAttribute('target')).to.equal('_blank')
  })

  it('shows what was kept, changed and left out before making a project', async function () {
    await review()
    expect(openProject.called).to.equal(false)
    screen.getByText(
      'My thesis.docx was converted. No project has been created yet.'
    )
    expect(screen.getByText('Headings').nextSibling?.textContent).to.equal('12')
    screen.getByRole('region', { name: 'Kept' })
    const leftOut = screen.getByRole('region', { name: 'Left out' })
    expect(leftOut.textContent).to.include('Map of the slope')
    expect(
      screen.getByRole('region', { name: 'Changed' }).textContent
    ).to.include('The table of contents')
    expect(screen.queryByText('Please check')).to.equal(null)
    // numbers that mean nothing to a user are not shown
    expect(screen.queryByText('4000')).to.equal(null)
  })

  it('makes the project with the name the user chose', async function () {
    await review()
    fetchMock.post(`express:${CREATE}`, { project_id: 'project-1' })
    const input = screen.getByLabelText('Project name') as HTMLInputElement
    expect(input.value).to.equal('My thesis')
    fireEvent.change(input, { target: { value: 'Slope thesis' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() => expect(openProject.calledOnce).to.equal(true))
    expect(openProject.firstCall.args).to.deep.equal(['project-1'])
    const call = fetchMock.callHistory.lastCall(`express:${CREATE}`)
    expect(JSON.parse(String(call?.options.body))).to.deep.equal({
      name: 'Slope thesis',
    })
    unmount()
    expect(discarded()).to.equal(false)
  })

  it('makes nothing and keeps nothing when the user cancels', async function () {
    await review()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onHide.calledOnce).to.equal(true)
    expect(discarded()).to.equal(true)
    expect(openProject.called).to.equal(false)
  })

  it('discards the import when the page is left', async function () {
    await review()
    unmount()
    expect(discarded()).to.equal(true)
  })

  it('says why a file can’t be imported and lets the user try again', async function () {
    const message = 'This Word file has a password.'
    fetchMock.post('express:/word-import', {
      status: 422,
      body: { error: 'protected', message },
    })
    choose()
    await screen.findByText(message)
    screen.getByRole('button', { name: 'Convert' })
  })

  it('shows a single-word message from the server', async function () {
    fetchMock.post('express:/word-import', {
      status: 422,
      body: { error: 'protected', message: 'Locked.' },
    })
    choose()
    await screen.findByText('Locked.')
  })

  it('hides raw upload error codes from the user', async function () {
    fetchMock.post('express:/word-import', {
      status: 400,
      body: { success: false, error: 'invalid_upload_request' },
    })
    choose()
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).to.not.include(
        'invalid_upload_request'
      )
    )
  })

  it('does not send an empty file', async function () {
    fetchMock.post('express:/word-import', 500)
    choose('My thesis.docx', '')
    await screen.findByText('This file is empty. Please choose another one.')
    expect(fetchMock.callHistory.called('express:/word-import')).to.equal(false)
  })

  it('explains an upload that the network refused', async function () {
    fetchMock.post('express:/word-import', {
      status: 403,
      headers: { 'Content-Type': 'text/html' },
      body: '<html>Forbidden</html>',
    })
    choose()
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).to.not.include('<html>')
    )
  })

  it('goes back to the start when the import has expired', async function () {
    await review()
    fetchMock.post(`express:${CREATE}`, 404)
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    await screen.findByText(/no longer available/)
    screen.getByLabelText('Word file (.docx)')
    expect(openProject.called).to.equal(false)
  })

  it('lets the user try again when the project could not be made', async function () {
    await review()
    fetchMock.post(`express:${CREATE}`, 500)
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    await screen.findByText(/upload failed/i)
    screen.getByRole('button', { name: 'Create project' })
  })

  it('falls back to Upload failed when create returns a non-string error', async function () {
    await review()
    fetchMock.post(`express:${CREATE}`, {
      status: 400,
      body: { error: { code: 'invalid' } },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    await screen.findByText(/upload failed/i)
    screen.getByRole('button', { name: 'Create project' })
  })

  it('names the project after the file', function () {
    expect(projectName('C:\\files\\शोध.DOCX')).to.equal('शोध')
    expect(projectName('a.b.docm')).to.equal('a.b')
  })

  it('does not create a project with a whitespace-only name', async function () {
    await review()
    fetchMock.post(`express:${CREATE}`, { project_id: 'project-1' })
    const input = screen.getByLabelText('Project name') as HTMLInputElement
    fireEvent.change(input, { target: { value: '   ' } })
    fireEvent.submit(input.form!)
    await Promise.resolve()
    expect(fetchMock.callHistory.called(`express:${CREATE}`)).to.equal(false)
    expect(openProject.called).to.equal(false)
  })

  it('sends only one request when Create project is submitted twice at once', async function () {
    await review()
    let finishCreate!: (value: Response) => void
    fetchMock
      .postOnce(
        `express:${CREATE}`,
        () => new Promise<Response>(resolve => (finishCreate = resolve))
      )
      .postOnce(`express:${CREATE}`, 404)

    const input = screen.getByLabelText('Project name') as HTMLInputElement
    fireEvent.submit(input.form!)
    fireEvent.submit(input.form!)

    await waitFor(() =>
      expect(fetchMock.callHistory.calls(`express:${CREATE}`)).to.have.length(1)
    )
    expect(screen.queryByText(/no longer available/)).to.equal(null)

    finishCreate(
      new Response(JSON.stringify({ project_id: 'project-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    await waitFor(() => expect(openProject.calledOnce).to.equal(true))
  })

  it('does not close or discard while creating the project', async function () {
    await review()
    let finishCreate!: (value: Response) => void
    fetchMock.post(
      `express:${CREATE}`,
      () => new Promise<Response>(resolve => (finishCreate = resolve))
    )

    fireEvent.click(screen.getByRole('button', { name: 'Create project' }))
    await waitFor(() =>
      expect(fetchMock.callHistory.called(`express:${CREATE}`)).to.equal(true)
    )

    const dialog = screen.getByRole('dialog')
    fireEvent.keyDown(dialog, { key: 'Escape', keyCode: 27 })
    const closeButton = screen.queryByRole('button', { name: 'Close dialog' })
    if (closeButton) fireEvent.click(closeButton)

    expect(onHide.called).to.equal(false)
    expect(discarded()).to.equal(false)

    finishCreate(
      new Response(JSON.stringify({ project_id: 'project-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    await waitFor(() => expect(openProject.calledOnce).to.equal(true))
  })
})
