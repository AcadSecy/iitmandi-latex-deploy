import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen } from '@testing-library/react'
import FileTreeModalCreateFolder from '@/features/file-tree/components/modals/file-tree-modal-create-folder'
import { FileTreeActionableContext } from '@/features/file-tree/contexts/file-tree-actionable'
import { DuplicateFilenameError } from '@/features/file-tree/errors'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { withModalFocusTestEnv } from '../../../helpers/modal-focus'

describe('<FileTreeModalCreateFolder/>', function () {
  it('shows one error at a time', function () {
    const ui = (error: Error | null) => (
      <SplitTestProvider>
        <FileTreeActionableContext.Provider
          value={
            {
              isCreatingFolder: true,
              inFlight: false,
              finishCreatingFolder: sinon.stub(),
              cancel: sinon.stub(),
              error,
            } as any
          }
        >
          <FileTreeModalCreateFolder />
        </FileTreeActionableContext.Provider>
      </SplitTestProvider>
    )
    const type = (value: string) =>
      fireEvent.change(screen.getByLabelText('Folder name'), {
        target: { value },
      })

    const { rerender } = render(ui(null))
    type('figures')
    rerender(ui(new DuplicateFilenameError()))
    screen.getByText('A file or folder with this name already exists')

    type('figures/')
    expect(screen.getAllByRole('alert').map(alert => alert.textContent)).to.eql(
      ['File name is empty or contains invalid characters']
    )

    type('images')
    expect(screen.queryByRole('alert')).to.be.null
  })

  it('says that a name is too long, and lets the longest one through', function () {
    render(
      <SplitTestProvider>
        <FileTreeActionableContext.Provider
          value={
            {
              isCreatingFolder: true,
              inFlight: false,
              finishCreatingFolder: sinon.stub(),
              cancel: sinon.stub(),
              error: null,
            } as any
          }
        >
          <FileTreeModalCreateFolder />
        </FileTreeActionableContext.Provider>
      </SplitTestProvider>
    )
    const type = (value: string) =>
      fireEvent.change(screen.getByLabelText('Folder name'), {
        target: { value },
      })
    const create = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Create',
    })

    type('a'.repeat(151))
    expect(screen.getByRole('alert').textContent).to.equal(
      'This name is too long. A name can have at most 150 characters.'
    )
    expect(create.disabled).to.be.true

    type('a'.repeat(150))
    expect(screen.queryByRole('alert')).to.be.null
    expect(create.disabled).to.be.false
  })

  it('reports invalid characters instead of too long when both apply', function () {
    render(
      <SplitTestProvider>
        <FileTreeActionableContext.Provider
          value={
            {
              isCreatingFolder: true,
              inFlight: false,
              finishCreatingFolder: sinon.stub(),
              cancel: sinon.stub(),
              error: null,
            } as any
          }
        >
          <FileTreeModalCreateFolder />
        </FileTreeActionableContext.Provider>
      </SplitTestProvider>
    )
    const type = (value: string) =>
      fireEvent.change(screen.getByLabelText('Folder name'), {
        target: { value },
      })

    type(`${'a'.repeat(149)}/b`)
    expect(screen.getByRole('alert').textContent).to.equal(
      'File name is empty or contains invalid characters'
    )

    type('😀'.repeat(76))
    expect(screen.getByRole('alert').textContent).to.equal(
      'File name is empty or contains invalid characters'
    )
  })

  it('clears the invalid-name state after closing and reopening the modal', function () {
    const ui = (isCreatingFolder: boolean) => (
      <SplitTestProvider>
        <FileTreeActionableContext.Provider
          value={
            {
              isCreatingFolder,
              inFlight: false,
              finishCreatingFolder: sinon.stub(),
              cancel: sinon.stub(),
              error: null,
            } as any
          }
        >
          <FileTreeModalCreateFolder />
        </FileTreeActionableContext.Provider>
      </SplitTestProvider>
    )

    const { rerender } = render(ui(true))
    fireEvent.change(screen.getByLabelText('Folder name'), {
      target: { value: 'figures/' },
    })
    screen.getByRole('alert')
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Create' }).disabled
    ).to.be.true

    rerender(ui(false))
    rerender(ui(true))

    const input = screen.getByLabelText<HTMLInputElement>('Folder name')
    expect(input.value).to.equal('')
    expect(screen.queryByRole('alert')).to.be.null
    // Nothing to create without a name, and nothing wrong yet
    const create = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Create',
    })
    expect(create.disabled).to.be.true
    fireEvent.change(input, { target: { value: 'figures' } })
    expect(create.disabled).to.be.false
  })

  it('starts focused in the folder name input', async function () {
    await withModalFocusTestEnv(() => {
      render(
        <SplitTestProvider>
          <FileTreeActionableContext.Provider
            value={
              {
                isCreatingFolder: true,
                inFlight: false,
                finishCreatingFolder: sinon.stub(),
                cancel: sinon.stub(),
                error: null,
              } as any
            }
          >
            <FileTreeModalCreateFolder />
          </FileTreeActionableContext.Provider>
        </SplitTestProvider>
      )

      const input = screen.getByLabelText('Folder name')
      expect(
        document.activeElement === input,
        `expected focus on folder name input, got ${document.activeElement?.outerHTML}`
      ).to.be.true
    })
  })

  it('submits the trimmed folder name when spaces surround it', function () {
    const finishCreatingFolder = sinon.stub()
    render(
      <SplitTestProvider>
        <FileTreeActionableContext.Provider
          value={
            {
              isCreatingFolder: true,
              inFlight: false,
              finishCreatingFolder,
              cancel: sinon.stub(),
              error: null,
            } as any
          }
        >
          <FileTreeModalCreateFolder />
        </FileTreeActionableContext.Provider>
      </SplitTestProvider>
    )
    fireEvent.change(screen.getByLabelText('Folder name'), {
      target: { value: ' figures ' },
    })
    const create = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Create',
    })
    expect(create.disabled).to.be.false
    fireEvent.click(create)
    expect(finishCreatingFolder).to.have.been.calledOnceWithExactly('figures')
  })
})
