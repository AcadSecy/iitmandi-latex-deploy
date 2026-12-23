import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen } from '@testing-library/react'
import FileTreeModalCreateFolder from '@/features/file-tree/components/modals/file-tree-modal-create-folder'
import { FileTreeActionableContext } from '@/features/file-tree/contexts/file-tree-actionable'
import { DuplicateFilenameError } from '@/features/file-tree/errors'
import { SplitTestProvider } from '@/shared/context/split-test-context'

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
})
