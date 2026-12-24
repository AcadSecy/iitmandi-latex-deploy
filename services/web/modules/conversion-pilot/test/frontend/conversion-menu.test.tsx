import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import NewProjectButton from '@/features/project-list/components/new-project-button'
import { renderWithProjectListContext } from '../../../../test/frontend/features/project-list/helpers/render-with-context'

describe('PDF to LaTeX in the New project menu', function () {
  let exposedSettings: Record<string, unknown>

  beforeEach(function () {
    fetchMock.removeRoutes().clearHistory()
    exposedSettings = window.metaAttributesCache.get('ol-ExposedSettings')
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
    window.metaAttributesCache.set('ol-ExposedSettings', exposedSettings)
  })

  function deleteCalls(path: string) {
    return fetchMock.callHistory.calls().filter(call => {
      const url = new URL(call.url, 'http://localhost')
      const method =
        url.searchParams.get('_method') ??
        (call.options.method ?? 'GET').toUpperCase()
      return url.pathname === path && method === 'DELETE'
    })
  }

  function openMenu() {
    renderWithProjectListContext(<NewProjectButton id="test" />)
    fireEvent.click(screen.getByRole('button', { name: 'New project' }))
  }

  it('is not offered while the pilot is off', function () {
    openMenu()
    screen.getByText('Existing project (.zip)')
    expect(screen.queryByText('PDF to LaTeX (pilot)')).to.equal(null)
  })

  it('opens the conversion dialog when the pilot is on', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...exposedSettings,
      conversionPilot: {
        latex: true,
        word: false,
        maxBytes: 10 * 1024 * 1024,
        maxPages: 10,
      },
    })
    openMenu()
    fireEvent.click(
      screen.getByRole('menuitem', { name: 'PDF to LaTeX (pilot)' })
    )
    await screen.findByRole('heading', {
      name: 'Convert a PDF to LaTeX (pilot)',
    })
    screen.getByText(/up to 10 MB and 10 pages/)
  })

  it('offers PDF to Word by itself, and gives the file to download', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...exposedSettings,
      conversionPilot: {
        latex: false,
        word: true,
        maxBytes: 10 * 1024 * 1024,
        maxPages: 10,
      },
    })
    const job = { id: 'job-1', target: 'word', fileName: 'notes.pdf' }
    fetchMock.post('/conversion-pilot/jobs?target=word', {
      job: { ...job, status: 'running' },
    })
    fetchMock.get('/conversion-pilot/jobs/job-1', {
      job: {
        ...job,
        status: 'done',
        pages: [
          {
            page: 2,
            route: 'text',
            preview: null,
            notices: [
              { code: 'formula-unsure', page: 2, message: 'Check page 2.' },
            ],
          },
        ],
      },
    })
    openMenu()
    expect(screen.queryByText('PDF to LaTeX (pilot)')).to.equal(null)
    fireEvent.click(screen.getByRole('menuitem', { name: 'PDF to Word' }))
    await screen.findByRole('heading', { name: 'Convert a PDF to Word' })
    fireEvent.change(screen.getByLabelText('PDF or photo to convert'), {
      target: {
        files: [new File(['%PDF'], 'notes.pdf', { type: 'application/pdf' })],
      },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Convert' }))
    await screen.findByText(
      'The Word file of notes.pdf is ready.',
      {},
      { timeout: 3000 }
    )
    screen.getByText('Check page 2.')
    const link = screen.getByRole('link', { name: 'Download Word file' })
    expect(link.getAttribute('href')).to.equal(
      '/conversion-pilot/jobs/job-1/word'
    )
    fetchMock.delete('/conversion-pilot/jobs/job-1', 204)
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() =>
      expect(deleteCalls('/conversion-pilot/jobs/job-1')).to.have.length(1)
    )
  })

  it('shows the Word progress step, cancels cleanly, and explains protected PDFs', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...exposedSettings,
      conversionPilot: {
        latex: false,
        word: true,
        maxBytes: 10 * 1024 * 1024,
        maxPages: 10,
      },
    })
    fetchMock.post('/conversion-pilot/jobs?target=word', {
      job: {
        id: 'job-2',
        target: 'word',
        fileName: 'paper.pdf',
        status: 'running',
        progress: { step: 'word', done: 0, total: 1 },
      },
    })
    fetchMock.get('/conversion-pilot/jobs/job-2', {
      job: {
        id: 'job-2',
        target: 'word',
        fileName: 'paper.pdf',
        status: 'running',
        progress: { step: 'word', done: 0, total: 1 },
      },
    })
    fetchMock.delete('/conversion-pilot/jobs/job-2', 204)
    openMenu()
    fireEvent.click(screen.getByRole('menuitem', { name: 'PDF to Word' }))
    await screen.findByRole('heading', { name: 'Convert a PDF to Word' })
    fireEvent.change(screen.getByLabelText('PDF or photo to convert'), {
      target: {
        files: [new File(['%PDF'], 'paper.pdf', { type: 'application/pdf' })],
      },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Convert' }))
    await screen.findByText('Making the Word file…')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() =>
      expect(deleteCalls('/conversion-pilot/jobs/job-2')).to.have.length(1)
    )

    fetchMock.removeRoutes().clearHistory()
    fetchMock.post('/conversion-pilot/jobs?target=word', {
      job: {
        id: 'job-3',
        target: 'word',
        fileName: 'locked.pdf',
        status: 'running',
      },
    })
    fetchMock.get('/conversion-pilot/jobs/job-3', {
      job: {
        id: 'job-3',
        target: 'word',
        fileName: 'locked.pdf',
        status: 'refused',
        code: 'encrypted',
      },
    })
    fireEvent.click(screen.getByRole('button', { name: 'New project' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'PDF to Word' }))
    await screen.findByRole('heading', { name: 'Convert a PDF to Word' })
    fireEvent.change(screen.getByLabelText('PDF or photo to convert'), {
      target: {
        files: [new File(['%PDF'], 'locked.pdf', { type: 'application/pdf' })],
      },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Convert' }))
    await screen.findByText(
      /This PDF is protected by a password/,
      {},
      { timeout: 3000 }
    )
    screen.getByText(/Nothing was kept\.$/)
  })
})
