import { expect } from 'chai'
import { fireEvent, render, screen } from '@testing-library/react'
import FileTreeCreateNameInput from '@/features/file-tree/components/file-tree-create/file-tree-create-name-input'
import FileTreeCreateNameProvider from '@/features/file-tree/contexts/file-tree-create-name'
import { DuplicateFilenameError } from '@/features/file-tree/errors'

const NAME_IN_USE = 'A file or folder with this name already exists'
const INVALID_NAME = /^File name is empty or contains invalid characters/

describe('<FileTreeCreateNameInput/> errors', function () {
  function renderInput(initialName: string) {
    const ui = (error: Error | null) => (
      <FileTreeCreateNameProvider initialName={initialName}>
        <FileTreeCreateNameInput error={error ?? undefined} inFlight={false} />
      </FileTreeCreateNameProvider>
    )
    const { rerender } = render(ui(null))
    return { failWith: (error: Error | null) => rerender(ui(error)) }
  }

  const type = (value: string) =>
    fireEvent.change(screen.getByLabelText('File Name'), { target: { value } })

  it('replaces the error of the last attempt when the name changes', function () {
    const { failWith } = renderInput('main.tex')
    failWith(new DuplicateFilenameError())
    screen.getByText(NAME_IN_USE)

    type('main/.tex')
    screen.getByText(INVALID_NAME)
    expect(screen.queryByText(NAME_IN_USE)).to.be.null

    type('chapter.tex')
    expect(screen.queryByText(INVALID_NAME)).to.be.null
    expect(screen.queryByText(NAME_IN_USE)).to.be.null
  })

  it('says that a name is too long, and not that it has wrong characters', function () {
    renderInput('main.tex')
    type(`${'a'.repeat(147)}.tex`)
    screen.getByText(
      'This name is too long. A name can have at most 150 characters.'
    )
    expect(screen.queryByText(INVALID_NAME)).to.be.null

    type(`${'a'.repeat(146)}.tex`)
    expect(screen.queryByText(/too long/)).to.be.null
  })

  it('counts Hindi UTF-16 units and reports invalid characters before length', function () {
    renderInput('main.tex')
    // 76 × "कि" = 152 UTF-16 code units; 75 × "कि" = 150 UTF-16 code units
    type('क\u093F'.repeat(76))
    screen.getByText(
      'This name is too long. A name can have at most 150 characters.'
    )
    type('क\u093F'.repeat(75))
    expect(screen.queryByText(/too long/)).to.be.null

    // 76 emoji = 152 UTF-16 code units, but surrogates are invalid characters
    type('😀'.repeat(76))
    screen.getByText(INVALID_NAME)
    expect(screen.queryByText(/too long/)).to.be.null

    type(`${'a'.repeat(149)}/b`)
    screen.getByText(INVALID_NAME)
    expect(screen.queryByText(/too long/)).to.be.null
  })

  it('shows the error again when the next attempt fails too', function () {
    const { failWith } = renderInput('main.tex')
    failWith(new DuplicateFilenameError())
    type('other.tex')
    failWith(null)
    failWith(new DuplicateFilenameError())
    screen.getByText(NAME_IN_USE)
  })
})
