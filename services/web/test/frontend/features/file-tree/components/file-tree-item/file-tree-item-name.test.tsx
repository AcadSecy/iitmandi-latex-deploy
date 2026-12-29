import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen } from '@testing-library/react'
import FileTreeItemName from '@/features/file-tree/components/file-tree-item/file-tree-item-name'
import { FileTreeActionableContext } from '@/features/file-tree/contexts/file-tree-actionable'

describe('<FileTreeItemName /> IME composition', function () {
  function renderRenamingInput() {
    const finishRenaming = sinon.stub()
    const cancel = sinon.stub()
    render(
      <FileTreeActionableContext.Provider
        value={
          {
            isRenaming: true,
            finishRenaming,
            cancel,
            error: null,
          } as any
        }
      >
        <FileTreeItemName
          name="notes.tex"
          isSelected
          setIsDraggable={sinon.stub()}
        />
      </FileTreeActionableContext.Provider>
    )
    return {
      input: screen.getByRole<HTMLInputElement>('textbox', { name: 'Rename' }),
      finishRenaming,
      cancel,
    }
  }

  it('ignores Enter and Escape while composing with a phone keyboard', function () {
    const { input, finishRenaming, cancel } = renderRenamingInput()

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true })
    fireEvent.keyDown(input, { key: 'Escape', keyCode: 229 })

    expect(finishRenaming).not.to.have.been.called
    expect(cancel).not.to.have.been.called

    fireEvent.keyDown(input, { key: 'Enter' })
    expect(finishRenaming).to.have.been.calledOnceWith('notes.tex')

    fireEvent.keyDown(input, { key: 'Escape' })
    expect(cancel).to.have.been.calledOnce
  })
})
