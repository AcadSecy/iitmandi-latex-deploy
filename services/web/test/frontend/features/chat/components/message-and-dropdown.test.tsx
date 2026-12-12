import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen } from '@testing-library/react'

import { MessageAndDropdown } from '@/features/chat/components/message-and-dropdown'
import {
  ChatContext,
  Message as MessageType,
} from '@/features/chat/context/chat-context'
import { UserProvider } from '@/shared/context/user-context'
import { ModalsContextProvider } from '@/features/ide-react/context/modals-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { User, UserId } from '@ol-types/user'
import { stubMathJax, tearDownMathJaxStubs } from './stubs'

// The edit/delete menu on chat messages is behind the `chat-edit-delete` flag.
describe('<MessageAndDropdown /> with the chat-edit-delete flag', function () {
  const currentUser: User = {
    id: 'fake_user' as UserId,
    first_name: 'fake_user_first_name',
    email: 'fake@example.com',
  }

  const message: MessageType = {
    content: 'a message',
    user: currentUser,
    id: 'msg_1',
    timestamp: new Date('2025-01-01T00:00:00.000Z').getTime(),
  }

  let deleteMessage: sinon.SinonStub
  let startedEditingMessage: sinon.SinonStub

  function renderMessage({ fromSelf }: { fromSelf: boolean }) {
    const chatContextValue = {
      idOfMessageBeingEdited: null,
      cancelMessageEdit: () => {},
      editMessage: () => {},
      deleteMessage,
      startedEditingMessage,
    }

    return render(
      <UserProvider>
        <SplitTestProvider>
          <ModalsContextProvider>
            <ChatContext.Provider value={chatContextValue as any}>
              <MessageAndDropdown
                message={message}
                fromSelf={fromSelf}
                isFirst
                isLast
              />
            </ChatContext.Provider>
          </ModalsContextProvider>
        </SplitTestProvider>
      </UserProvider>
    )
  }

  beforeEach(function () {
    deleteMessage = sinon.stub()
    startedEditingMessage = sinon.stub()
    window.metaAttributesCache.set('ol-user', currentUser)
    window.metaAttributesCache.set('ol-splitTestVariants', {})
    stubMathJax()
  })

  afterEach(function () {
    tearDownMathJaxStubs()
    window.metaAttributesCache.delete('ol-splitTestVariants')
  })

  describe('when the flag is enabled', function () {
    beforeEach(function () {
      window.metaAttributesCache.set('ol-splitTestVariants', {
        'chat-edit-delete': 'enabled',
      })
    })

    it('offers edit and delete on your own message', function () {
      renderMessage({ fromSelf: true })

      fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))

      sinon.assert.calledOnceWithExactly(startedEditingMessage, 'msg_1')
    })

    it('deletes your own message once confirmed', async function () {
      renderMessage({ fromSelf: true })

      fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))

      await screen.findByText(
        'Are you sure you want to delete this message? This can’t be undone.'
      )
      sinon.assert.notCalled(deleteMessage)

      fireEvent.click(screen.getByRole('button', { name: 'OK' }))

      sinon.assert.calledOnceWithExactly(deleteMessage, 'msg_1')
    })

    it('offers no menu on messages from someone else', function () {
      renderMessage({ fromSelf: false })

      screen.getByText('a message')
      expect(screen.queryByRole('button', { name: 'Actions' })).to.not.exist
    })
  })

  describe('when the flag is not enabled', function () {
    it('offers no menu on your own message', function () {
      renderMessage({ fromSelf: true })

      screen.getByText('a message')
      expect(screen.queryByRole('button', { name: 'Actions' })).to.not.exist
    })
  })
})
