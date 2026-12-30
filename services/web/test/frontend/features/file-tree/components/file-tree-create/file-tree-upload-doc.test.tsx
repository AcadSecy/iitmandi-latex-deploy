import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import FileTreeUploadDoc from '@/features/file-tree/components/file-tree-create/modes/file-tree-upload-doc'
import { FileTreeActionableContext } from '@/features/file-tree/contexts/file-tree-actionable'
import { FileTreeDataContext } from '@/shared/context/file-tree-data-context'
import { ProjectContext } from '@/shared/context/project-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'

type Upload = { url: string; name: string; file: File }

const file = (name: string, relativePath?: string) => {
  const f = new File(['text'], name)
  if (relativePath !== undefined) {
    ;(f as any).relativePath = relativePath
  }
  return f
}

describe('<FileTreeUploadDoc/>', function () {
  let xhr: any // missing from sinon's types
  let uploads: Upload[]
  let cancel: sinon.SinonStub
  let respond: (request: any) => void

  beforeEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
      maxUploadSize: 1024 * 1024,
      fileIgnorePattern: '**/{.DS_Store,*.aux}',
    })
    window.metaAttributesCache.set('ol-csrfToken', 'csrf-token')
    uploads = []
    cancel = sinon.stub()
    respond = request =>
      request.respond(
        200,
        { 'Content-Type': 'application/json' },
        JSON.stringify({
          success: true,
          entity_id: 'f1',
          entity_type: 'file',
        })
      )
    xhr = (sinon as any).useFakeXMLHttpRequest()
    xhr.onCreate = (request: any) => {
      // answered once it is sent
      setTimeout(function answer() {
        if (request.readyState !== 1 || !request.requestBody) {
          return setTimeout(answer, 5)
        }
        const form = request.requestBody as unknown as FormData
        uploads.push({
          url: request.url,
          // encoded for the Institute proxy (upload-encoding.ts)
          name: Buffer.from(form.get('name') as string, 'base64url').toString(),
          file: form.get('qqfile') as File,
        })
        respond(request)
      })
    }
  })

  afterEach(function () {
    xhr.restore()
    fetchMock.removeRoutes().clearHistory()
  })

  // Files dropped on the file tree open the dialog, which uploads them
  function drop(files: File[], existing: string[] = [], folders: any[] = []) {
    const actionable = {
      parentFolderId: 'root-folder',
      cancel,
      droppedFiles: { files, targetFolderId: 'root-folder' },
      setDroppedFiles: sinon.stub(),
    }
    const fileTreeData = {
      _id: 'root-folder',
      name: 'rootFolder',
      docs: existing.map((name, i) => ({ _id: `doc-${i}`, name })),
      fileRefs: [],
      folders,
    }
    render(
      <SplitTestProvider>
        <UserSettingsProvider>
          <ProjectContext.Provider value={{ projectId: 'project-1' } as any}>
            <FileTreeDataContext.Provider value={{ fileTreeData } as any}>
              <FileTreeActionableContext.Provider value={actionable as any}>
                <FileTreeUploadDoc />
              </FileTreeActionableContext.Provider>
            </FileTreeDataContext.Provider>
          </ProjectContext.Provider>
        </UserSettingsProvider>
      </SplitTestProvider>
    )
  }

  const uploadButton = () =>
    screen.getByRole<HTMLButtonElement>('button', { name: 'Upload' })

  it('uploads the files and closes', async function () {
    drop([file('b.tex'), file('a.tex')])
    fireEvent.click(uploadButton())
    await waitFor(() => expect(cancel).to.have.been.calledOnce)
    expect(uploads.map(upload => upload.name).sort()).to.deep.equal([
      'a.tex',
      'b.tex',
    ])
    expect(uploads[0].url).to.contain('/project/project-1/upload')
    expect(uploads[0].url).to.contain('folder_id=root-folder')
  })

  it('removes spaces around a name', async function () {
    drop([file(' notes.tex ')])
    fireEvent.click(uploadButton())
    await waitFor(() => expect(cancel).to.have.been.calledOnce)
    expect(uploads.map(upload => upload.name)).to.deep.equal(['notes.tex'])
  })

  it('names files that would end up in the same place, and sends none', async function () {
    drop([file('notes.tex'), file('notes.tex ')])
    await screen.findByText(/would be saved to the same destination/)
    expect(
      screen.getAllByRole('listitem').map(li => li.textContent)
    ).to.include('notes.tex')
    expect(uploadButton().disabled).to.equal(true)
    expect(uploads).to.deep.equal([])
    expect(cancel).not.to.have.been.called
  })

  it('asks before it replaces a file', async function () {
    drop([file('main.tex')], ['main.tex'])
    fireEvent.click(uploadButton())
    fireEvent.click(await screen.findByRole('button', { name: 'Overwrite' }))
    await waitFor(() => expect(cancel).to.have.been.calledOnce)
    expect(uploads.map(upload => upload.name)).to.deep.equal(['main.tex'])
  })

  it('keeps an upload error such as storage full when a file is removed', async function () {
    respond = request =>
      request.respond(
        400,
        { 'Content-Type': 'application/json' },
        JSON.stringify({ error: 'storage-quota-exceeded' })
      )
    drop([file('large.bin'), file('notes.tex')])
    fireEvent.click(uploadButton())
    await screen.findByText(/isn’t enough storage space left/)
    const removeButtons = screen.getAllByRole('button', {
      name: /Remove file/i,
    })
    fireEvent.click(removeButtons[0])
    expect(screen.getByText(/isn’t enough storage space left/)).to.not.equal(
      null
    )
  })

  it('skips a dropped ignored file with spaces around its name and uploads the rest', async function () {
    drop([
      file(' main.aux ', 'dir/ main.aux '),
      file('notes.tex', 'dir/notes.tex'),
    ])
    fireEvent.click(uploadButton())
    await waitFor(() => expect(cancel).to.have.been.calledOnce)
    expect(uploads.map(upload => upload.name)).to.deep.equal(['notes.tex'])
  })

  it('shows a clear message when the server disk is full (507)', async function () {
    respond = request =>
      request.respond(
        507,
        { 'Content-Type': 'application/json' },
        JSON.stringify({ success: false, error: 'upload_disk_full' })
      )
    drop([file('notes.tex')])
    fireEvent.click(uploadButton())
    await screen.findByText(/isn’t enough space on the server/)
  })

  it('lists and deletes an existing folder only once when overwriting it with several files', async function () {
    let deleteCount = 0
    fetchMock.delete('/project/project-1/folder/figs-id', () => {
      deleteCount += 1
      return deleteCount === 1 ? 204 : 404
    })
    drop(
      [file('a.tex', 'figs/a.tex'), file('b.tex', 'figs/b.tex')],
      [],
      [{ _id: 'figs-id', name: 'figs', docs: [], fileRefs: [], folders: [] }]
    )
    fireEvent.click(uploadButton())
    const items = await screen.findAllByRole('listitem')
    expect(items.map(li => li.textContent)).to.deep.equal(['figs'])
    fireEvent.click(screen.getByRole('button', { name: 'Overwrite' }))
    await waitFor(() => expect(cancel).to.have.been.calledOnce)
    expect(deleteCount).to.equal(1)
    expect(uploads.map(upload => upload.name).sort()).to.deep.equal([
      'a.tex',
      'b.tex',
    ])
  })

  it('lets the user retry a dropped upload after a 503 without reopening the modal', async function () {
    let attempts = 0
    respond = request => {
      attempts += 1
      if (attempts === 1) {
        request.respond(
          503,
          { 'Content-Type': 'application/json' },
          JSON.stringify({
            message: 'The site is being updated, it will be back in a minute.',
          })
        )
      } else {
        request.respond(
          200,
          { 'Content-Type': 'application/json' },
          JSON.stringify({
            success: true,
            entity_id: 'f1',
            entity_type: 'file',
          })
        )
      }
    }
    drop([file('notes.tex')])
    fireEvent.click(uploadButton())
    await screen.findByText(
      'The site is being updated, it will be back in a minute.'
    )
    expect(uploadButton().disabled).to.equal(false)
    fireEvent.click(uploadButton())
    await waitFor(() =>
      expect(
        screen.queryByText(
          'The site is being updated, it will be back in a minute.'
        )
      ).to.equal(null)
    )
    expect(uploadButton().disabled).to.equal(true)
    await waitFor(() => expect(cancel).to.have.been.calledOnce)
    expect(attempts).to.equal(2)
  })
})
