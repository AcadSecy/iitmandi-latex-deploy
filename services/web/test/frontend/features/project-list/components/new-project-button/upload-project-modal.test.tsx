import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import UploadProjectModal from '@/features/project-list/components/new-project-button/upload-project-modal'
import ImportDocumentModal from '@/features/project-list/components/new-project-button/import-document-modal'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'

type FakeResponse = {
  status: number
  headers?: Record<string, string>
  body: string
}

function dropFile(file: File, label: string) {
  const button = screen.getByRole('button', { name: label })
  fireEvent.drop(button, {
    dataTransfer: {
      files: [file],
      types: ['Files'],
    },
  })
}

describe('<UploadProjectModal />', function () {
  const maxUploadSize = 10 * 1024 * 1024
  let xhr: any // missing from sinon's types
  let responses: FakeResponse[]
  let openProject: sinon.SinonStub
  let requestCount: number
  let savedExposedSettings: unknown
  let savedCsrfToken: unknown

  beforeEach(function () {
    savedExposedSettings = window.metaAttributesCache.get('ol-ExposedSettings')
    savedCsrfToken = window.metaAttributesCache.get('ol-csrfToken')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
      maxUploadSize,
      projectUploadTimeout: 30000,
    })
    window.metaAttributesCache.set('ol-csrfToken', 'csrf-token')
    responses = []
    requestCount = 0
    openProject = sinon.stub()
    xhr = (sinon as any).useFakeXMLHttpRequest()
    xhr.onCreate = (request: any) => {
      const response = responses.shift()
      requestCount += 1
      setTimeout(function answer() {
        if (request.readyState !== 1 || !request.requestBody) {
          return setTimeout(answer, 5)
        }
        if (response) {
          request.respond(
            response.status,
            response.headers ?? { 'Content-Type': 'application/json' },
            response.body
          )
        }
      })
    }
  })

  afterEach(function () {
    xhr.restore()
    if (savedExposedSettings === undefined) {
      window.metaAttributesCache.delete('ol-ExposedSettings')
    } else {
      window.metaAttributesCache.set('ol-ExposedSettings', savedExposedSettings)
    }
    if (savedCsrfToken === undefined) {
      window.metaAttributesCache.delete('ol-csrfToken')
    } else {
      window.metaAttributesCache.set('ol-csrfToken', savedCsrfToken)
    }
  })

  function renderUpload() {
    render(
      <SplitTestProvider>
        <UserSettingsProvider>
          <UploadProjectModal onHide={sinon.stub()} openProject={openProject} />
        </UserSettingsProvider>
      </SplitTestProvider>
    )
  }

  function renderImport() {
    render(
      <SplitTestProvider>
        <UserSettingsProvider>
          <ImportDocumentModal
            type="docx"
            onHide={sinon.stub()}
            openProject={openProject}
          />
        </UserSettingsProvider>
      </SplitTestProvider>
    )
  }

  it('shows the maximum upload size before a file is chosen', function () {
    renderUpload()
    screen.getByText('Maximum file size: 10 MB')
  })

  it('removes a failed ZIP so the next ZIP uploads and clears the old error', async function () {
    responses = [
      {
        status: 422,
        body: JSON.stringify({ success: false, error: 'Invalid zip file' }),
      },
      {
        status: 200,
        body: JSON.stringify({ success: true, project_id: 'project-123' }),
      },
    ]

    renderUpload()
    dropFile(
      new File(['not a zip'], 'bad.zip', { type: 'application/zip' }),
      'Select a .zip file'
    )

    await screen.findByText('Invalid zip file')
    expect(requestCount).to.equal(1)

    // wait for Uppy to finish removing the failed file
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Remove file/i })).to.be.null
    })

    dropFile(
      new File(['zip bytes'], 'good.zip', { type: 'application/zip' }),
      'Select a .zip file'
    )

    await waitFor(() => {
      expect(openProject).to.have.been.calledOnceWith('project-123')
    })
    expect(requestCount).to.equal(2)
    expect(screen.queryByText('Invalid zip file')).to.be.null
    expect(screen.queryByText('Cannot add more files')).to.be.null
  })

  it('shows Upload failed when the server gives no error message', async function () {
    responses = [
      {
        status: 422,
        body: JSON.stringify({ success: false }),
      },
    ]

    renderUpload()
    dropFile(
      new File(['zip bytes'], 'bad.zip', { type: 'application/zip' }),
      'Select a .zip file'
    )

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Remove file/i })).to.be.null
    })
    // the dialog notification itself must say "Upload failed"
    await waitFor(() => {
      const message = screen.getByText('Upload failed')
      expect(message.closest('.notification')).to.exist
    })
    expect(openProject).not.to.have.been.called
  })

  it('keeps the error and allows retrying in ImportDocumentModal', async function () {
    responses = [
      {
        status: 422,
        body: JSON.stringify({ success: false }),
      },
      {
        status: 200,
        body: JSON.stringify({ success: true, project_id: 'doc-456' }),
      },
    ]

    renderImport()
    screen.getByText('Maximum file size: 10 MB')

    dropFile(
      new File(['bad'], 'bad.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      'Select .docx file'
    )

    await waitFor(() => {
      expect(requestCount).to.equal(1)
    })
    await waitFor(() => {
      const summary = screen.getByText('Conversion error details')
      const notification = summary.closest('.notification')
      expect(notification).to.exist
      expect(notification?.textContent).to.include('Upload failed')
    })

    dropFile(
      new File(['good'], 'good.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      }),
      'Select .docx file'
    )

    await waitFor(() => {
      expect(openProject).to.have.been.calledOnceWith('doc-456', 'docx')
    })
    expect(requestCount).to.equal(2)
  })
})
