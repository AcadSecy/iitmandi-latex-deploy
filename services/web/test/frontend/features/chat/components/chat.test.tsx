import { expect } from 'chai'
import {
  fireEvent,
  screen,
  waitFor,
  waitForElementToBeRemoved,
} from '@testing-library/react'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import { useEffect, useState } from 'react'

import ChatPane from '../../../../../frontend/js/features/chat/components/chat-pane'
import { useChatContext } from '../../../../../frontend/js/features/chat/context/chat-context'
import { renderWithEditorContext } from '../../../helpers/render-with-context'
import { stubMathJax, tearDownMathJaxStubs } from './stubs'
import { UserId } from '@ol-types/user'

describe('<ChatPane />', function () {
  const user = {
    id: 'fake_user' as UserId,
    first_name: 'fake_user_first_name',
    email: 'fake@example.com',
  }

  beforeEach(function () {
    window.metaAttributesCache.set('ol-user', user)
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  const testMessages = [
    {
      id: 'msg_1',
      content: 'a message',
      user,
      timestamp: new Date().getTime(),
    },
    {
      id: 'msg_2',
      content: 'another message',
      user,
      timestamp: new Date().getTime(),
    },
  ]

  beforeEach(function () {
    fetchMock.removeRoutes().clearHistory()
    stubMathJax()
  })

  afterEach(function () {
    tearDownMathJaxStubs()
  })

  // First in this file, because the list is loaded only once
  it('opens at the newest message when the messages are there before the list', async function () {
    function Tab() {
      const { messages, loadInitialMessages } = useChatContext()
      const [open, setOpen] = useState(false)
      useEffect(loadInitialMessages, [loadInitialMessages])
      return open ? (
        <ChatPane />
      ) : (
        <button onClick={() => setOpen(true)}>Chat {messages.length}</button>
      )
    }
    fetchMock.get(/messages/, testMessages)
    const height = sinon
      .stub(HTMLElement.prototype, 'scrollHeight')
      .get(function (this: HTMLElement) {
        return this.textContent?.includes('another message') ? 900 : 100
      })
    try {
      const { container } = renderWithEditorContext(<Tab />, { user })
      fireEvent.click(await screen.findByRole('button', { name: 'Chat 2' }))
      await screen.findByText('another message')
      expect(container.querySelector('.messages')!.scrollTop).to.equal(900)
    } finally {
      height.restore()
    }
  })

  it('renders multiple messages', async function () {
    fetchMock.get(/messages/, testMessages)

    renderWithEditorContext(<ChatPane />, { user })

    await screen.findByText('a message')
    await screen.findByText('another message')
  })

  it('provides error message with reload button on FetchError', async function () {
    fetchMock.get(/messages/, 500)

    renderWithEditorContext(<ChatPane />, { user })

    // should have hit a FetchError and will prompt user to reconnect
    await screen.findByText('Try again')

    // bring chat back up
    fetchMock.removeRoutes().clearHistory()
    fetchMock.get(/messages/, [])

    const reconnectButton = screen.getByRole('button', {
      name: 'Try again',
    })
    expect(reconnectButton).to.exist

    // should now reconnect with placeholder message
    fireEvent.click(reconnectButton)
    await screen.findByText(
      'Start the conversation by saying hello or sharing an update'
    )
  })

  it('puts a message that could not be sent back in the box', async function () {
    fetchMock.get(/messages/, testMessages)
    fetchMock.post(/messages/, 500)

    renderWithEditorContext(<ChatPane />, { user })
    await screen.findByText('a message')

    const box = () => screen.getByRole<HTMLTextAreaElement>('textbox')
    fireEvent.change(box(), { target: { value: 'typed with care' } })
    fireEvent.keyDown(box(), { key: 'Enter' })

    await screen.findByText(/could not be sent/)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('a message')
    expect(box().value).to.equal('typed with care')

    // once it is sent, the box stays empty
    fetchMock.removeRoutes()
    fetchMock.get(/messages/, testMessages)
    fetchMock.post(/messages/, 204)
    fireEvent.keyDown(box(), { key: 'Enter' })
    await screen.findByText('typed with care', { selector: 'p' })
    await waitFor(() => expect(box().value).to.equal(''))
  })

  it('a loading spinner is rendered while the messages are loading, then disappears', async function () {
    fetchMock.get(/messages/, [], { delay: 1000 })

    renderWithEditorContext(<ChatPane />, { user })

    // not displayed initially
    expect(screen.queryByText('Loading…')).to.not.exist

    // eventually displayed
    await screen.findByText('Loading…')

    // eventually removed when the fetch call returns
    await waitForElementToBeRemoved(() => screen.getByText('Loading…'))
  })

  describe('"send your first message" placeholder', function () {
    it('is rendered when there are no messages ', async function () {
      fetchMock.get(/messages/, [])

      renderWithEditorContext(<ChatPane />, { user })

      await screen.findByText(
        'Start the conversation by saying hello or sharing an update'
      )
    })

    it('is not rendered when messages are displayed', function () {
      fetchMock.get(/messages/, testMessages)

      renderWithEditorContext(<ChatPane />, { user })

      expect(
        screen.queryByText(
          'Start the conversation by saying hello or sharing an update'
        )
      ).to.not.exist
    })
  })
})
