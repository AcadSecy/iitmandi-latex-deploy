import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import UnableToSyncModal from '@/features/ide-react/components/modals/unable-to-sync-modal'
import * as eventTracking from '@/infrastructure/event-tracking'

const PROJECT_ID = 'project-123'
const ROOT_FOLDER_ID = 'root-folder-id'
const UPLOAD_URL = `express:/project/${PROJECT_ID}/upload`

describe('<UnableToSyncModal />', function () {
  let sendMBSpy: sinon.SinonSpy
  let onHide: sinon.SinonStub
  let onResolved: sinon.SinonStub

  const renderModal = (props: { show?: boolean } = {}) =>
    render(
      <UnableToSyncModal
        baseContent="server content"
        targetContent="offline content"
        docName="main.tex"
        rootFolderId={ROOT_FOLDER_ID}
        show
        onHide={onHide}
        onResolved={onResolved}
        {...props}
      />
    )

  const clickSaveAsNewFile = () =>
    fireEvent.click(screen.getByRole('button', { name: 'Save as new file' }))

  beforeEach(function () {
    window.metaAttributesCache.set('ol-project_id', PROJECT_ID)
    sendMBSpy = sinon.spy(eventTracking, 'sendMB')
    onHide = sinon.stub()
    onResolved = sinon.stub()
  })

  afterEach(function () {
    sendMBSpy.restore()
    fetchMock.removeRoutes().clearHistory()
  })

  it('emits unable-to-sync-modal-shown when the modal is shown', function () {
    renderModal()

    expect(sendMBSpy).to.have.been.calledOnceWith('unable-to-sync-modal-shown')
  })

  it('does not emit unable-to-sync-modal-shown while hidden', function () {
    renderModal({ show: false })

    expect(sendMBSpy).not.to.have.been.called
  })

  it('emits a discard-changes click and hides the modal', function () {
    renderModal()

    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))

    expect(sendMBSpy).to.have.been.calledWithMatch(
      'unable-to-sync-modal-click',
      { action: 'discard-changes' }
    )
    expect(onHide).to.have.been.calledOnce
    expect(onResolved).to.have.been.calledOnce
  })

  it('emits a save-new-file click and hides the modal when the upload succeeds', async function () {
    fetchMock.post(UPLOAD_URL, { status: 200, body: {} })

    renderModal()
    clickSaveAsNewFile()

    await waitFor(() => expect(onHide).to.have.been.calledOnce)
    expect(onResolved).to.have.been.calledOnce
    expect(sendMBSpy).to.have.been.calledWithMatch(
      'unable-to-sync-modal-click',
      { action: 'save-new-file' }
    )
  })

  it('emits unable-to-sync-modal-error-shown when the upload fails', async function () {
    fetchMock.post(UPLOAD_URL, 500)

    renderModal()
    clickSaveAsNewFile()

    await screen.findByRole('link', { name: 'download the file' })
    expect(sendMBSpy).to.have.been.calledWith(
      'unable-to-sync-modal-error-shown'
    )
    expect(onHide).not.to.have.been.called
    expect(onResolved).not.to.have.been.called
  })

  describe('downloading', function () {
    let anchorClickStub: sinon.SinonStub

    beforeEach(function () {
      // jsdom implements neither object URLs nor anchor-triggered downloads.
      window.URL.createObjectURL = sinon.stub().returns('blob:fake')
      window.URL.revokeObjectURL = sinon.stub()
      anchorClickStub = sinon.stub(HTMLAnchorElement.prototype, 'click')
    })

    afterEach(function () {
      anchorClickStub.restore()
      delete (window.URL as Partial<typeof window.URL>).createObjectURL
      delete (window.URL as Partial<typeof window.URL>).revokeObjectURL
    })

    it('emits a download click from the upload error notification', async function () {
      fetchMock.post(UPLOAD_URL, 500)

      renderModal()
      clickSaveAsNewFile()

      const downloadLink = await screen.findByRole('link', {
        name: 'download the file',
      })
      fireEvent.click(downloadLink)

      expect(sendMBSpy).to.have.been.calledWithMatch(
        'unable-to-sync-modal-click',
        { action: 'download' }
      )
      expect(anchorClickStub).to.have.been.calledOnce

      // Let the deferred revokeObjectURL run before the shims are removed.
      await new Promise(resolve => setTimeout(resolve, 0))
    })

    it('lets a read-only author copy or download without saving as a new file', async function () {
      const writeText = sinon.stub().resolves()
      const originalClipboard = navigator.clipboard
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText },
      })
      try {
        render(
          <UnableToSyncModal
            baseContent="server content"
            targetContent="my unsaved text"
            docName="main.tex"
            rootFolderId={ROOT_FOLDER_ID}
            show
            onHide={onHide}
            onResolved={onResolved}
            reason="read-only"
            allowDownload
          />
        )

        screen.getByText('You no longer have permission to edit this file')
        expect(
          screen.queryByRole('button', { name: 'Save as new file' })
        ).to.equal(null)

        fireEvent.click(screen.getByRole('button', { name: 'Copy text' }))
        await screen.findByRole('button', { name: 'Copied' })
        expect(writeText).to.have.been.calledOnceWith('my unsaved text')

        fireEvent.click(
          screen.getByRole('button', { name: 'Download local copy' })
        )
        expect(anchorClickStub).to.have.been.calledOnce
        await new Promise(resolve => setTimeout(resolve, 0))
      } finally {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: originalClipboard,
        })
      }
    })

    it('shows a selectable text box when clipboard copying is unavailable', async function () {
      const originalClipboard = navigator.clipboard
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: undefined,
      })
      try {
        render(
          <UnableToSyncModal
            baseContent="server content"
            targetContent="fallback copy text"
            docName="main.tex"
            rootFolderId={ROOT_FOLDER_ID}
            show
            onHide={onHide}
            onResolved={onResolved}
            reason="read-only"
            allowDownload
          />
        )

        fireEvent.click(screen.getByRole('button', { name: 'Copy text' }))
        const textarea = (await screen.findByDisplayValue(
          'fallback copy text'
        )) as HTMLTextAreaElement
        expect(textarea.readOnly).to.equal(true)
      } finally {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: originalClipboard,
        })
      }
    })

    it('hides text, copy, download and save when access is lost', function () {
      render(
        <UnableToSyncModal
          baseContent="server content"
          targetContent="secret unsaved text"
          docName="main.tex"
          rootFolderId={ROOT_FOLDER_ID}
          show
          onHide={onHide}
          onResolved={onResolved}
          reason="read-only"
          allowDownload={false}
        />
      )

      screen.getByText('Your unsaved changes could not be saved')
      expect(screen.queryByText(/secret unsaved text/)).to.equal(null)
      expect(
        screen.queryByRole('button', { name: 'Download local copy' })
      ).to.equal(null)
      expect(screen.queryByRole('button', { name: 'Copy text' })).to.equal(null)
      expect(
        screen.queryByRole('button', { name: 'Save as new file' })
      ).to.equal(null)

      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      expect(onHide).to.have.been.calledOnce
    })
  })
})
