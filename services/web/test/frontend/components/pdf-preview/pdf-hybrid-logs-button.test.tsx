import { render, screen } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import PdfHybridLogsButton from '../../../../frontend/js/features/pdf-preview/components/pdf-hybrid-logs-button'
import { DetachCompileContext } from '../../../../frontend/js/shared/context/detach-compile-context'

function renderLogsButton(context: Record<string, unknown>) {
  const toggleLogs = sinon.stub()
  const result = render(
    <DetachCompileContext.Provider
      value={
        {
          showLogs: true,
          toggleLogs,
          stoppedOnFirstError: false,
          logEntries: { errors: [], warnings: [] },
          ...context,
        } as any
      }
    >
      <PdfHybridLogsButton />
    </DetachCompileContext.Provider>
  )
  return { ...result, toggleLogs }
}

describe('<PdfHybridLogsButton /> Back to PDF', function () {
  it('enables Back to PDF after a stopped compile when an earlier PDF exists', function () {
    renderLogsButton({
      error: 'terminated',
      pdfFile: { pdfUrl: '/old.pdf' },
    })

    const button = screen.getByRole('button', { name: 'Back to PDF' })
    expect(button.hasAttribute('disabled')).to.equal(false)
  })

  it('enables Back to PDF after a stopped compile with a partial PDF', function () {
    renderLogsButton({
      error: 'terminated',
      pdfFile: { pdfUrl: '/partial.pdf', partial: 'terminated' },
    })

    const button = screen.getByRole('button', { name: 'Back to PDF' })
    expect(button.hasAttribute('disabled')).to.equal(false)
  })

  it('enables Back to PDF for a partial PDF after the viewer clears error', function () {
    const { unmount } = renderLogsButton({
      error: undefined,
      pdfFile: { pdfUrl: '/partial.pdf', partial: 'terminated' },
    })

    expect(
      screen
        .getByRole('button', { name: 'Back to PDF' })
        .hasAttribute('disabled')
    ).to.equal(false)
    unmount()

    renderLogsButton({
      error: undefined,
      pdfFile: { pdfUrl: '/partial.pdf', partial: 'timedout' },
    })

    expect(
      screen
        .getByRole('button', { name: 'Back to PDF' })
        .hasAttribute('disabled')
    ).to.equal(false)
  })

  it('shows the badge count on View logs even when warnings are missing from logEntries', function () {
    renderLogsButton({
      showLogs: false,
      error: undefined,
      logEntries: { errors: [{ message: 'err' }] },
      pdfFile: { pdfUrl: '/doc.pdf' },
    })

    const button = screen.getByRole('button', { name: 'View logs' })
    expect(button.textContent).to.include('1')
  })

  it('disables Back to PDF after a stopped compile when no PDF exists', function () {
    renderLogsButton({
      error: 'terminated',
      pdfFile: undefined,
    })

    const button = screen.getByRole('button', { name: 'Back to PDF' })
    expect(button.hasAttribute('disabled')).to.equal(true)
  })

  it('enables Back to PDF after a failed compile when an earlier PDF exists', function () {
    renderLogsButton({
      error: 'failure',
      pdfFile: { pdfUrl: '/old.pdf' },
    })

    const button = screen.getByRole('button', { name: 'Back to PDF' })
    expect(button.hasAttribute('disabled')).to.equal(false)
  })

  it('disables Back to PDF after a failed compile with a partial PDF from another status', function () {
    renderLogsButton({
      error: 'failure',
      pdfFile: { pdfUrl: '/partial.pdf', partial: 'timedout' },
    })

    const button = screen.getByRole('button', { name: 'Back to PDF' })
    expect(button.hasAttribute('disabled')).to.equal(true)
  })

  it('enables Back to PDF after stop on first error when an earlier PDF exists', function () {
    renderLogsButton({
      error: undefined,
      stoppedOnFirstError: true,
      pdfFile: { pdfUrl: '/old.pdf' },
    })

    const button = screen.getByRole('button', { name: 'Back to PDF' })
    expect(button.hasAttribute('disabled')).to.equal(false)
  })

  it('disables Back to PDF for unrelated errors even when an earlier PDF exists', function () {
    renderLogsButton({
      error: 'rate-limited',
      pdfFile: { pdfUrl: '/old.pdf' },
    })

    const button = screen.getByRole('button', { name: 'Back to PDF' })
    expect(button.hasAttribute('disabled')).to.equal(true)
  })

  it('disables Back to PDF when there is no PDF even with no error', function () {
    renderLogsButton({
      error: undefined,
      pdfFile: undefined,
    })

    const button = screen.getByRole('button', { name: 'Back to PDF' })
    expect(button.hasAttribute('disabled')).to.equal(true)
  })

  it('disables Back to PDF after a stopped compile when pdfFile has no pdfUrl', function () {
    renderLogsButton({
      error: 'terminated',
      pdfFile: {},
    })

    const button = screen.getByRole('button', { name: 'Back to PDF' })
    expect(button.hasAttribute('disabled')).to.equal(true)
  })

  it('keeps View logs enabled when there is no PDF and no error', function () {
    renderLogsButton({
      showLogs: false,
      error: undefined,
      pdfFile: undefined,
    })

    const button = screen.getByRole('button', { name: 'View logs' })
    expect(button.hasAttribute('disabled')).to.equal(false)
  })

  it('renders an icon-only Back to PDF button with accessible label in compact mode', function () {
    render(
      <DetachCompileContext.Provider
        value={
          {
            showLogs: true,
            toggleLogs: sinon.stub(),
            stoppedOnFirstError: false,
            logEntries: { errors: [], warnings: [] },
            error: 'failure',
            pdfFile: { pdfUrl: '/old.pdf' },
          } as any
        }
      >
        <PdfHybridLogsButton compact />
      </DetachCompileContext.Provider>
    )

    const button = screen.getByRole('button', { name: 'Back to PDF' })
    expect(button.className).to.include('pdf-toolbar-btn')
    expect(button.hasAttribute('disabled')).to.equal(false)
    expect(button.querySelector('.material-symbols')?.textContent).to.equal(
      'arrow_back'
    )
  })
})
