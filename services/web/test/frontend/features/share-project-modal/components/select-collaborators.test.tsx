import { expect } from 'chai'
import sinon from 'sinon'
import { useRef, useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { useMultipleSelection } from 'downshift'
import SelectCollaborators, {
  ContactItem,
} from '@/features/share-project-modal/components/select-collaborators'
import {
  ShareProjectContext,
  ShareProjectContextValue,
} from '@/features/share-project-modal/components/share-project-modal'
import { SplitTestProvider } from '@/shared/context/split-test-context'

function Harness({ addSpy }: { addSpy: (item: ContactItem) => void }) {
  const emailInputRef = useRef<HTMLInputElement | null>(null)
  const [inputValue, setInputValue] = useState('')
  const multipleSelectionProps = useMultipleSelection<ContactItem>()
  const wrappedSelection = {
    ...multipleSelectionProps,
    addSelectedItem: (item: ContactItem) => {
      addSpy(item)
      multipleSelectionProps.addSelectedItem(item)
    },
  }
  const shareContext = {
    emailInputRef,
    setError: sinon.stub(),
    setSuccessActionMessage: sinon.stub(),
  } as unknown as ShareProjectContextValue

  return (
    <SplitTestProvider>
      <ShareProjectContext.Provider value={shareContext}>
        <SelectCollaborators
          loading={false}
          options={[
            {
              id: '1',
              email: 'friend@example.com',
              display: 'Friend <friend@example.com>',
              name: 'Friend',
              first_name: 'Friend',
              last_name: '',
              type: 'user',
            },
          ]}
          multipleSelectionProps={wrappedSelection}
          currentMemberEmails={[]}
          inputValue={inputValue}
          setInputValue={setInputValue}
          showInlineInvite={false}
        />
      </ShareProjectContext.Provider>
    </SplitTestProvider>
  )
}

describe('<SelectCollaborators /> IME composition', function () {
  it('does not add a tag or pick a contact on Enter, comma or space during composition', function () {
    const addSpy = sinon.stub()
    render(<Harness addSpy={addSpy} />)

    const input = screen.getByTestId<HTMLInputElement>(
      'collaborator-email-input'
    )
    fireEvent.change(input, { target: { value: 'friend@example.com' } })

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
    fireEvent.keyDown(input, { key: ',', isComposing: true })
    fireEvent.keyDown(input, { key: ',', keyCode: 229 })
    fireEvent.keyDown(input, { key: ' ', isComposing: true })
    fireEvent.keyDown(input, { key: ' ', keyCode: 229 })

    expect(addSpy).not.to.have.been.called

    fireEvent.keyDown(input, { key: 'Enter' })
    expect(addSpy).to.have.been.calledOnce
  })
})
