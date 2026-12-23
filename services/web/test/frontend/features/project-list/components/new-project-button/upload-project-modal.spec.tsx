import UploadProjectModal from '../../../../../../frontend/js/features/project-list/components/new-project-button/upload-project-modal'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'

function mountModal() {
  cy.mount(
    <SplitTestProvider>
      <UserSettingsProvider>
        <UploadProjectModal
          onHide={cy.stub()}
          openProject={cy.stub().as('openProject')}
        />
      </UserSettingsProvider>
    </SplitTestProvider>
  )
}

describe('<UploadProjectModal />', function () {
  const maxUploadSize = 10 * 1024 * 1024 // 10 MB

  beforeEach(function () {
    cy.window().then(win => {
      win.metaAttributesCache.set('ol-ExposedSettings', { maxUploadSize })
    })
  })

  it('uploads a dropped file', function () {
    cy.intercept('post', '/project/new/upload', {
      body: { success: true, project_id: '123abc' },
    }).as('uploadProject')

    mountModal()

    cy.findByRole('button', {
      name: 'Select a .zip file',
    }).trigger('drop', {
      dataTransfer: {
        files: [new File(['test'], 'test.zip', { type: 'application/zip' })],
      },
    })

    cy.wait('@uploadProject')
    cy.get('@openProject').should('have.been.calledOnceWith', '123abc')
  })

  it('shows error on file type other than zip', function () {
    mountModal()

    cy.findByRole('button', {
      name: 'Select a .zip file',
    }).trigger('drop', {
      dataTransfer: {
        files: [new File(['test'], 'test.png', { type: 'image/png' })],
      },
    })

    cy.findByText('You can only upload: .zip')
    cy.get('@openProject').should('not.have.been.called')
  })

  it('shows error for files bigger than maxUploadSize', function () {
    mountModal()

    const file = new File(['test'], 'test.zip', { type: 'application/zip' })
    Object.defineProperty(file, 'size', { value: maxUploadSize + 1 })

    cy.findByRole('button', {
      name: 'Select a .zip file',
    }).trigger('drop', {
      dataTransfer: {
        files: [file],
      },
    })

    cy.findByText('test.zip exceeds maximum allowed size of 10 MB')
    cy.get('@openProject').should('not.have.been.called')
  })

  it('handles server error', function () {
    cy.intercept('post', '/project/new/upload', {
      statusCode: 422,
      body: { success: false },
    }).as('uploadProject')

    mountModal()

    cy.findByRole('button', {
      name: 'Select a .zip file',
    }).trigger('drop', {
      dataTransfer: {
        files: [new File(['test'], 'test.zip', { type: 'application/zip' })],
      },
    })

    cy.wait('@uploadProject')

    cy.findByText('Upload failed')
    cy.get('@openProject').should('not.have.been.called')
  })

  function dropZip() {
    cy.findByRole('button', {
      name: 'Select a .zip file',
    }).trigger('drop', {
      dataTransfer: {
        files: [new File(['test'], 'project.zip', { type: 'application/zip' })],
      },
    })
  }

  it('explains a 403 page from a network filter', function () {
    cy.intercept('post', '/project/new/upload', {
      statusCode: 403,
      headers: { 'content-type': 'text/html; charset=iso-8859-1' },
      body: '<!DOCTYPE HTML PUBLIC "-//IETF//DTD HTML 2.0//EN">\n<html><head>\n<title>403 Forbidden</title>\n</head><body>\n<h1>Forbidden</h1>\n</body></html>\n',
    }).as('uploadProject')

    mountModal()
    dropZip()

    cy.wait('@uploadProject')
      .its('request.headers.accept')
      .should('equal', 'application/json')
    cy.findByText(
      /^The network’s security filter refused this upload before it reached Overleaf\. You are still logged in\./
    )
    cy.get('@openProject').should('not.have.been.called')
  })

  it('says that a ZIP refused with 413 is too large, with the limit', function () {
    cy.intercept('post', '/project/new/upload', {
      statusCode: 413,
      headers: { 'content-type': 'text/html; charset=iso-8859-1' },
      body: '<!DOCTYPE HTML PUBLIC "-//IETF//DTD HTML 2.0//EN">\n<html><head>\n<title>413 Request Entity Too Large</title>\n</head></html>\n',
    }).as('uploadProject')

    mountModal()
    dropZip()

    cy.wait('@uploadProject')
    cy.findByText(
      'This file is too large to upload. The maximum size is 10 MB.'
    )
    cy.get('@openProject').should('not.have.been.called')
  })

  it("does not blame the network for the app's own 403", function () {
    cy.intercept('post', '/project/new/upload', {
      statusCode: 403,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
      body: 'Forbidden',
    }).as('uploadProject')

    mountModal()
    dropZip()

    cy.wait('@uploadProject')
    cy.findByText('Upload failed')
    cy.findByText(/security filter/).should('not.exist')
    cy.get('@openProject').should('not.have.been.called')
  })

  it('shows the maximum file size before a file is chosen', function () {
    mountModal()
    cy.findByText('Maximum file size: 10 MB')
  })

  it('allows uploading another ZIP after a failed upload and clears the old error', function () {
    let calls = 0
    cy.intercept('post', '/project/new/upload', req => {
      calls += 1
      if (calls === 1) {
        req.reply({
          statusCode: 422,
          body: { success: false, error: 'Invalid zip file' },
        })
      } else {
        req.reply({
          statusCode: 200,
          body: { success: true, project_id: 'good-123' },
        })
      }
    }).as('uploadProject')

    mountModal()
    dropZip()

    cy.wait('@uploadProject')
    cy.findByText('Invalid zip file')
    cy.findByText('Cannot add more files').should('not.exist')

    dropZip()

    cy.wait('@uploadProject')
    cy.findByText('Invalid zip file').should('not.exist')
    cy.get('@openProject').should('have.been.calledOnceWith', 'good-123')
  })
})
