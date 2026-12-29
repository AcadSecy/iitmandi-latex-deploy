// Disable prop type checks for test harnesses
/* eslint-disable react/prop-types */

import { ReactNode } from 'react'
import { renderHook, act, waitFor } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import clientIdGenerator from '@/utils/client-id'
import {
  useChatContext,
  ServerMessageEntry,
} from '@/features/chat/context/chat-context'
import { useChatAvailable } from '@/features/chat/hooks/use-chat-available'
import { stubMathJax, tearDownMathJaxStubs } from '../components/stubs'
import { SocketIOMock } from '@/ide/connection/SocketIoShim'
import {
  EditorProviders,
  EditorProvidersProps,
} from '../../../helpers/editor-providers'
import { useRailContext } from '@/features/ide-react/context/rail-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { User, UserId } from '@ol-types/user'
import { Socket } from '@/features/ide-react/connection/types/socket'

describe('ChatContext', function () {
  const user: User = {
    id: 'fake_user' as UserId,
    first_name: 'fake_user_first_name',
    email: 'fake@example.com',
  }
  const uuidValue = '00000000-0000-0000-0000-000000000000'

  beforeEach(function () {
    fetchMock.removeRoutes().clearHistory()

    stubMathJax()

    window.metaAttributesCache.set('ol-user', user)
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)

    this.stub = sinon.stub(clientIdGenerator, 'get').returns(uuidValue)
  })

  afterEach(function () {
    tearDownMathJaxStubs()

    this.stub.restore()
  })

  describe('socket connection', function () {
    beforeEach(function () {
      // Mock GET messages to return no messages
      fetchMock.get('express:/project/:projectId/messages', [], {
        name: 'fetchMessages',
      })

      // Mock POST new message to return 200
      fetchMock.post('express:/project/:projectId/messages', 200)
    })

    afterEach(function () {
      fetchMock.removeRoutes().clearHistory()
    })

    it('subscribes when mounted', function () {
      const socket = new SocketIOMock()
      renderChatContextHook({
        socket: socket as any as Socket,
      })
      expect(socket.countEventListeners('new-chat-message')).to.equal(1)
    })

    it('unsubscribes when unmounted', function () {
      const socket = new SocketIOMock()
      const { unmount } = renderChatContextHook({
        socket: socket as any as Socket,
      })

      unmount()

      expect(socket.countEventListeners('new-chat-message')).to.equal(0)
    })

    it('adds received messages to the list', async function () {
      // Mock socket: we only need to emit events, not mock actual connections
      const socket = new SocketIOMock()
      const { result } = renderChatContextHook({
        socket: socket as any as Socket,
      })

      // Wait until initial messages have loaded
      result.current.loadInitialMessages()
      await waitFor(
        () => expect(result.current.initialMessagesLoaded).to.be.true
      )

      // No messages shown at first
      expect(result.current.messages).to.deep.equal([])

      // Mock message being received from another user
      socket.emitToClient('new-chat-message', {
        id: 'msg_1',
        content: 'new message',
        timestamp: Date.now(),
        user: {
          id: 'another_fake_user',
          first_name: 'another_fake_user_first_name',
          email: 'another_fake@example.com',
        },
      })

      await waitFor(() => {
        const message = result.current.messages[0]
        expect(message.id).to.equal('msg_1')
        expect(message.content).to.deep.equal('new message')
      })
    })

    it('deduplicate messages from preloading', async function () {
      // Mock socket: we only need to emit events, not mock actual connections
      const socket = new SocketIOMock()
      const { result } = renderChatContextHook({
        socket: socket as any as Socket,
      })

      fetchMock.modifyRoute('fetchMessages', {
        response: () => [
          {
            id: 'msg_1',
            content: 'new message',
            timestamp: Date.now(),
            user: {
              id: 'another_fake_user',
              first_name: 'another_fake_user_first_name',
              email: 'another_fake@example.com',
            },
          },
        ],
      })

      // Mock message being received from another user
      socket.emitToClient('new-chat-message', {
        id: 'msg_1',
        content: 'new message',
        timestamp: Date.now(),
        user: {
          id: 'another_fake_user',
          first_name: 'another_fake_user_first_name',
          email: 'another_fake@example.com',
        },
      })

      // Check if received the message ID
      await waitFor(() => expect(result.current.messages).to.have.length(1))

      // Wait until initial messages have loaded
      result.current.loadInitialMessages()
      await waitFor(
        () => expect(result.current.initialMessagesLoaded).to.be.true
      )

      // Check if there are no message duplication
      expect(result.current.messages).to.have.length(1)

      const message = result.current.messages[0]
      expect(message.id).to.equal('msg_1')
      expect(message.content).to.deep.equal('new message')
    })

    it('deduplicate messages from websocket', async function () {
      // Mock socket: we only need to emit events, not mock actual connections
      const socket = new SocketIOMock()
      const { result } = renderChatContextHook({
        socket: socket as any as Socket,
      })

      fetchMock.modifyRoute('fetchMessages', {
        response: [
          {
            id: 'msg_1',
            content: 'new message',
            timestamp: Date.now(),
            user: {
              id: 'another_fake_user',
              first_name: 'another_fake_user_first_name',
              email: 'another_fake@example.com',
            },
          },
        ],
      })

      // Wait until initial messages have loaded
      result.current.loadInitialMessages()

      // Check if received the message ID
      await waitFor(() => expect(result.current.messages).to.have.length(1))

      // Mock message being received from another user
      socket.emitToClient('new-chat-message', {
        id: 'msg_1',
        content: 'new message',
        timestamp: Date.now(),
        user: {
          id: 'another_fake_user',
          first_name: 'another_fake_user_first_name',
          email: 'another_fake@example.com',
        },
      })

      // Check if there are no message duplication
      expect(result.current.messages).to.have.length(1)

      const message = result.current.messages[0]
      expect(message.id).to.equal('msg_1')
      expect(message.content).to.deep.equal('new message')
    })

    it("doesn't add received messages from the current user if a message was just sent", async function () {
      const socket = new SocketIOMock()
      const { result } = renderChatContextHook({
        socket: socket as any as Socket,
      })

      // Wait until initial messages have loaded
      result.current.loadInitialMessages()
      await waitFor(
        () => expect(result.current.initialMessagesLoaded).to.be.true
      )

      // Send a message from the current user
      const content = 'sent message'
      result.current.sendMessage(content)

      act(() => {
        // Receive a message from the current user
        socket.emitToClient('new-chat-message', {
          id: 'msg_1',
          content,
          timestamp: Date.now(),
          user,
          clientId: uuidValue,
        })
      })

      await waitFor(() => expect(result.current.messages).to.have.length(1))

      const [message] = result.current.messages

      expect(message.content).to.deep.equal(content)
    })

    it('adds the new message from the current user if another message was received after sending', async function () {
      const socket = new SocketIOMock()
      const { result } = renderChatContextHook({
        socket: socket as any as Socket,
      })

      // Wait until initial messages have loaded
      result.current.loadInitialMessages()
      await waitFor(
        () => expect(result.current.initialMessagesLoaded).to.be.true
      )

      // Send a message from the current user
      const content = 'sent message from current user'
      act(() => {
        result.current.sendMessage(content)
      })

      const [sentMessageFromCurrentUser] = result.current.messages
      expect(sentMessageFromCurrentUser.content).to.deep.equal(content)

      const otherMsg = 'new message from other user'

      act(() => {
        // Receive a message from another user.
        socket.emitToClient('new-chat-message', {
          id: 'msg_1',
          content: otherMsg,
          timestamp: Date.now(),
          user: {
            id: 'another_fake_user',
            first_name: 'another_fake_user_first_name',
            email: 'another_fake@example.com',
          },
          clientId: '123',
        })
      })

      const [, messageFromOtherUser] = result.current.messages
      expect(messageFromOtherUser.content).to.deep.equal(otherMsg)

      const receivedMessageTimestamp = Date.now()
      act(() => {
        // Receive a message from the current user
        socket.emitToClient('new-chat-message', {
          id: 'msg_2',
          content,
          timestamp: receivedMessageTimestamp,
          user,
          clientId: uuidValue,
        })
      })

      // Since this message has the same clientId, it should update the pending message
      const updatedSentMessage = {
        ...sentMessageFromCurrentUser,
        id: 'msg_2',
        content,
        pending: false,
        user,
        timestamp: receivedMessageTimestamp,
      }
      expect(result.current.messages).to.deep.equal([
        updatedSentMessage,
        messageFromOtherUser,
      ])
    })

    it('handles multiple pending messages correctly when confirmed out of order', async function () {
      const socket = new SocketIOMock()
      const { result } = renderChatContextHook({
        socket: socket as any as Socket,
      })

      // Wait until initial messages have loaded
      result.current.loadInitialMessages()
      await waitFor(
        () => expect(result.current.initialMessagesLoaded).to.be.true
      )

      // Send first message
      act(() => {
        result.current.sendMessage('first message')
      })

      // Send second message quickly
      act(() => {
        result.current.sendMessage('second message')
      })

      // At this point we should have 2 pending messages
      expect(result.current.messages).to.have.length(2)
      expect(result.current.messages[0].content).to.equal('first message')
      expect(result.current.messages[0].pending).to.be.true
      expect(result.current.messages[1].content).to.equal('second message')
      expect(result.current.messages[1].pending).to.be.true

      // Server confirms the second message first
      const secondMessageTimestamp = Date.now()
      act(() => {
        socket.emitToClient('new-chat-message', {
          id: 'server-id-2',
          content: 'second message',
          user,
          timestamp: secondMessageTimestamp,
          clientId: uuidValue,
        })
      })

      await waitFor(() => {
        expect(result.current.messages[0].content).to.equal('first message')
        expect(result.current.messages[0].pending).to.be.true // Still pending
        expect(result.current.messages[1].content).to.equal('second message')
        expect(result.current.messages[1].pending).to.be.false // Confirmed
        expect(result.current.messages[1].id).to.equal('server-id-2')
      })

      // Server confirms the first message
      const firstMessageTimestamp = Date.now()
      act(() => {
        socket.emitToClient('new-chat-message', {
          id: 'server-id-1',
          content: 'first message',
          user,
          timestamp: firstMessageTimestamp,
          clientId: uuidValue,
        })
      })

      await waitFor(() => {
        expect(result.current.messages[0].content).to.equal('first message')
        expect(result.current.messages[0].pending).to.be.false // Now confirmed
        expect(result.current.messages[0].id).to.equal('server-id-1')
        expect(result.current.messages[1].content).to.equal('second message')
        expect(result.current.messages[1].pending).to.be.false // Still confirmed
        expect(result.current.messages[1].id).to.equal('server-id-2')
      })
    })
  })

  describe('loadInitialMessages', function () {
    beforeEach(function () {
      fetchMock.get('express:/project/:projectId/messages', [
        {
          id: 'msg_1',
          content: 'a message',
          user,
          timestamp: Date.now(),
        },
      ])
    })

    it('adds messages to the list', async function () {
      const { result } = renderChatContextHook({})

      result.current.loadInitialMessages()
      await waitFor(() =>
        expect(result.current.messages[0].content).to.deep.equal('a message')
      )
    })

    it("won't load messages a second time", async function () {
      const { result } = renderChatContextHook({})

      result.current.loadInitialMessages()

      await waitFor(() =>
        expect(result.current.initialMessagesLoaded).to.equal(true)
      )

      // Calling a second time won't do anything
      result.current.loadInitialMessages()
      await waitFor(
        () => expect(result.current.initialMessagesLoaded).to.be.true
      )

      expect(
        fetchMock.callHistory.calls('express:/project/:projectId/messages')
      ).to.have.lengthOf(1)
    })

    it('provides an error on failure', async function () {
      fetchMock.removeRoutes().clearHistory()
      fetchMock.get('express:/project/:projectId/messages', 500)
      const { result } = renderChatContextHook({})

      result.current.loadInitialMessages()
      await waitFor(() => expect(result.current.error).to.exist)
      expect(result.current.status).to.equal('error')
    })
  })

  describe('loadMoreMessages', function () {
    it('adds messages to the list', async function () {
      // Mock a GET request for an initial message
      fetchMock.getOnce('express:/project/:projectId/messages', [
        {
          id: 'msg_1',
          content: 'first message',
          user,
          timestamp: new Date('2021-03-04T10:00:00').getTime(),
        },
      ])

      const { result } = renderChatContextHook({})

      result.current.loadMoreMessages()
      await waitFor(() =>
        expect(result.current.messages[0].content).to.deep.equal(
          'first message'
        )
      )

      // The before query param is not set
      expect(getLastFetchMockQueryParam('before')).to.be.null
    })

    it('adds more messages if called a second time', async function () {
      // Mock 2 GET requests, with different content
      fetchMock
        .getOnce(
          'express:/project/:projectId/messages',
          // Resolve a full "page" of messages (50)
          createMessages(50, user, new Date('2021-03-04T10:00:00').getTime())
        )
        .getOnce('express:/project/:projectId/messages', [
          {
            id: 'msg_51',
            content: 'message from second page',
            user,
            timestamp: new Date('2021-03-04T11:00:00').getTime(),
          },
        ])

      const { result } = renderChatContextHook({})

      result.current.loadMoreMessages()
      await waitFor(() => expect(result.current.messages).to.have.length(50))

      // Call a second time
      result.current.loadMoreMessages()

      // The second request is added to the list
      // Since both messages from the same user, they are collapsed into the
      // same "message"
      await waitFor(() =>
        expect(result.current.messages[0].content).to.include(
          'message from second page'
        )
      )

      // The before query param for the second request matches the timestamp
      // of the first message
      const beforeParamRaw = getLastFetchMockQueryParam('before')
      expect(beforeParamRaw).to.not.be.null
      const beforeParam = parseInt(beforeParamRaw!, 10)
      expect(beforeParam).to.equal(new Date('2021-03-04T10:00:00').getTime())
    })

    it("won't load more messages if there are no more messages", async function () {
      // Mock a GET request for 49 messages. This is less than the full page
      // size (50 messages), meaning that there are no further messages to be
      // loaded
      fetchMock.getOnce(
        'express:/project/:projectId/messages',
        createMessages(49, user)
      )

      const { result } = renderChatContextHook({})

      result.current.loadMoreMessages()
      await waitFor(() => expect(result.current.messages).to.have.length(49))

      result.current.loadMoreMessages()

      await waitFor(() => expect(result.current.atEnd).to.be.true)

      expect(
        fetchMock.callHistory.calls('express:/project/:projectId/messages')
      ).to.have.lengthOf(1)
    })

    it('handles socket messages while loading', async function () {
      // Mock GET messages so that we can control when the promise is resolved
      let resolveLoadingMessages: (messages: ServerMessageEntry[]) => void
      fetchMock.get(
        'express:/project/:projectId/messages',
        new Promise(resolve => {
          resolveLoadingMessages = resolve
        })
      )

      const socket = new SocketIOMock()
      const { result } = renderChatContextHook({
        socket: socket as any as Socket,
      })

      // Start loading messages
      result.current.loadMoreMessages()

      // Mock message being received from the socket while the request is in
      // flight
      socket.emitToClient('new-chat-message', {
        id: 'socket_msg',
        content: 'socket message',
        timestamp: Date.now(),
        user: {
          id: 'another_fake_user',
          first_name: 'another_fake_user_first_name',
          email: 'another_fake@example.com',
        },
      })

      // Resolve messages being loaded
      resolveLoadingMessages!([
        {
          id: 'fetched_msg',
          content: 'loaded message',
          user,
          timestamp: Date.now(),
        },
      ])

      await waitFor(() => {
        // Although the loaded message was resolved last, it appears first (since
        // requested messages must have come first)
        const messageContents = result.current.messages.map(
          ({ content }) => content
        )
        expect(messageContents).to.deep.equal([
          'loaded message',
          'socket message',
        ])
      })
    })

    it('provides an error on failures', async function () {
      fetchMock.removeRoutes().clearHistory()
      fetchMock.get('express:/project/:projectId/messages', 500)
      const { result } = renderChatContextHook({})

      result.current.loadMoreMessages()
      await waitFor(() => expect(result.current.error).to.exist)
      expect(result.current.status).to.equal('error')
    })
  })

  describe('sendMessage', function () {
    beforeEach(function () {
      // Mock GET messages to return no messages and POST new message to be
      // successful
      fetchMock
        .get('express:/project/:projectId/messages', [])
        .postOnce('express:/project/:projectId/messages', 200)
    })

    it('optimistically adds the message to the list', async function () {
      const { result } = renderChatContextHook({})

      result.current.sendMessage('sent message')

      await waitFor(() =>
        expect(result.current.messages[0].content).to.deep.equal('sent message')
      )
    })

    it('POSTs the message to the backend', function () {
      const { result } = renderChatContextHook({})

      result.current.sendMessage('sent message')

      const calls = fetchMock.callHistory.calls(
        'express:/project/:projectId/messages',
        { method: 'POST' }
      )
      expect(calls.length).to.be.greaterThanOrEqual(1)

      const {
        options: { body },
      } = calls.at(-1)!
      expect(body).to.not.be.undefined
      expect(JSON.parse(body!.toString())).to.deep.include({
        content: 'sent message',
      })
    })

    it("doesn't send if the content is empty", function () {
      const { result } = renderChatContextHook({})

      result.current.sendMessage('')
      result.current.sendMessage('  \n ')

      expect(result.current.messages).to.be.empty
      expect(
        fetchMock.callHistory.called('express:/project/:projectId/messages', {
          method: 'post',
        })
      ).to.be.false
    })

    it('provides an error on failure', async function () {
      fetchMock.removeRoutes().clearHistory()
      fetchMock
        .get('express:/project/:projectId/messages', [])
        .postOnce('express:/project/:projectId/messages', 500)
      const { result } = renderChatContextHook({})

      result.current.sendMessage('sent message')
      await waitFor(() => expect(result.current.error).to.exist)

      expect(result.current.status).to.equal('error')
    })
  })

  it('goes on when others delete or edit a message that is not loaded', function () {
    const socket = new SocketIOMock()
    const { result } = renderChatContextHook({
      socket: socket as any as Socket,
    })

    act(() => {
      socket.emitToClient('delete-global-message', {
        messageId: 'old_message',
        userId: 'someone_else',
      })
      socket.emitToClient('edit-global-message', {
        messageId: 'old_message',
        userId: 'someone_else',
        content: 'new words',
      })
    })

    expect(result.current.messages).to.deep.equal([])
    expect(result.current.error).not.to.exist
  })

  it('applies delete and edit events sent by the same user from another tab', async function () {
    fetchMock.get('express:/project/:projectId/messages', [
      {
        id: 'msg_2',
        content: 'second message',
        timestamp: 2000,
        user,
      },
      {
        id: 'msg_1',
        content: 'first message',
        timestamp: 1000,
        user,
      },
    ])
    const socket = new SocketIOMock()
    const { result } = renderChatContextHook({
      socket: socket as any as Socket,
      user,
    })

    act(() => {
      result.current.loadInitialMessages()
    })
    await waitFor(() => expect(result.current.messages).to.have.lengthOf(2))

    act(() => {
      socket.emitToClient('edit-global-message', {
        messageId: 'msg_1',
        userId: user.id,
        content: 'edited from other tab',
      })
      socket.emitToClient('delete-global-message', {
        messageId: 'msg_2',
        userId: user.id,
      })
    })

    expect(result.current.messages[0].content).to.equal('edited from other tab')
    expect(result.current.messages[0].edited).to.be.true
    expect(result.current.messages[1].deleted).to.be.true
  })

  describe('after the connection was down', function () {
    const other: User = {
      id: 'other_user' as UserId,
      first_name: 'other',
      email: 'other@example.com',
    }
    const start = Date.now() - 100_000
    const line = (n: number, from = other, content = `line ${n}`) => ({
      id: `line_${n}`,
      content,
      user: from,
      timestamp: start + n * 100,
    })
    const range = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => line(from + i))

    let socket: SocketIOMock
    // the messages on the server, oldest first
    let onServer: ReturnType<typeof line>[]

    beforeEach(function () {
      socket = new SocketIOMock()
      fetchMock.get('express:/project/:projectId/messages', ({ url }) => {
        const before = Number(new URL(url).searchParams.get('before'))
        return onServer
          .filter(({ timestamp }) => !before || timestamp < before)
          .slice(-50)
          .reverse()
      })
    })

    async function loadChat() {
      const { result } = renderChatContextHook({
        user,
        socket: socket as any as Socket,
      })
      act(() => result.current.loadInitialMessages())
      await waitFor(() => expect(result.current.status).to.equal('idle'))
      return result
    }

    function reconnect() {
      act(() => {
        socket.emitToClient('disconnect')
        socket.emitToClient('joinProjectResponse', {})
      })
    }

    const contents = (result: {
      current: { messages: { content: string }[] }
    }) => result.current.messages.map(({ content }) => content)

    it('adds, changes and removes what was missed', async function () {
      onServer = range(1, 4)
      const result = await loadChat()

      onServer = [line(1), line(3, other, 'corrected'), line(4), line(5)]
      reconnect()

      await waitFor(() =>
        expect(contents(result)).to.deep.equal([
          'line 1',
          'corrected',
          'line 4',
          'line 5',
        ])
      )
      expect(result.current.unreadMessageCount).to.equal(1)
    })

    it('counts missed messages before the chat was opened, and keeps their order', async function () {
      onServer = range(1, 2)
      const { result } = renderChatContextHook({
        user,
        socket: socket as any as Socket,
      })
      act(() => socket.emitToClient('new-chat-message', line(2)))

      onServer = range(1, 4)
      reconnect()
      await waitFor(() => expect(result.current.unreadMessageCount).to.equal(3))

      act(() => result.current.loadInitialMessages())
      await waitFor(() => expect(result.current.status).to.equal('idle'))
      expect(contents(result)).to.deep.equal(range(1, 4).map(m => m.content))
      expect(result.current.atEnd).to.be.true
    })

    it('keeps the older messages that were loaded', async function () {
      onServer = range(1, 120)
      const result = await loadChat()
      act(() => result.current.loadMoreMessages())
      await waitFor(() => expect(result.current.messages).to.have.length(100))

      onServer = range(1, 121)
      reconnect()
      await waitFor(() => expect(result.current.messages).to.have.length(101))
      expect(contents(result)).to.deep.equal(range(21, 121).map(m => m.content))

      act(() => result.current.loadMoreMessages())
      await waitFor(() => expect(result.current.messages).to.have.length(121))
      expect(contents(result)).to.deep.equal(range(1, 121).map(m => m.content))
    })

    it('leaves no gap when more than a page was missed', async function () {
      onServer = range(1, 10)
      const result = await loadChat()

      onServer = range(1, 90)
      reconnect()
      await waitFor(() => expect(result.current.messages).to.have.length(50))
      expect(contents(result)).to.deep.equal(range(41, 90).map(m => m.content))

      act(() => result.current.loadMoreMessages())
      await waitFor(() => expect(result.current.messages).to.have.length(90))
      expect(contents(result)).to.deep.equal(range(1, 90).map(m => m.content))
    })

    it('shows an own message once when only the answer to it was lost', async function () {
      onServer = range(1, 2)
      const result = await loadChat()
      fetchMock.post('express:/project/:projectId/messages', 204)
      act(() => result.current.sendMessage('mine'))
      expect(result.current.messages.at(-1)!.pending).to.be.true

      onServer = [...range(1, 2), line(3, user, 'mine')]
      reconnect()
      await waitFor(
        () => expect(result.current.messages.at(-1)!.pending).to.not.be.ok
      )
      expect(contents(result)).to.deep.equal(['line 1', 'line 2', 'mine'])
      expect(result.current.unreadMessageCount).to.equal(0)
    })

    it('does not ask again when the connection was never down', async function () {
      onServer = range(1, 2)
      await loadChat()
      act(() => socket.emitToClient('joinProjectResponse', {}))
      expect(
        fetchMock.callHistory.calls('express:/project/:projectId/messages')
      ).to.have.length(1)
    })

    it('starts with the latest messages after an error', async function () {
      onServer = range(1, 120)
      const result = await loadChat()
      fetchMock.post('express:/project/:projectId/messages', 500)
      act(() => result.current.sendMessage('not sent'))
      await waitFor(() => expect(result.current.status).to.equal('error'))

      act(() => result.current.reset())
      await waitFor(() => expect(result.current.status).to.equal('idle'))
      act(() => result.current.loadInitialMessages())

      expect(contents(result)).to.deep.equal(range(71, 120).map(m => m.content))
      expect(result.current.unsentMessage).to.equal('not sent')
    })

    it('does not fetch messages for an anonymous or restricted viewer', function () {
      const anonymous: User = { id: null as any, email: '' }
      renderChatContextHook({
        user: anonymous,
        socket: socket as any as Socket,
        isRestrictedTokenMember: true,
      })

      reconnect()

      expect(
        fetchMock.callHistory.calls('express:/project/:projectId/messages')
      ).to.have.length(0)
    })

    it('does not fetch messages or subscribe for an anonymous viewer even without restricted token status', function () {
      const anonymous: User = { id: null as any, email: '' }
      const hadAnonymous = window.metaAttributesCache.has('ol-anonymous')
      const previousAnonymous = window.metaAttributesCache.get('ol-anonymous')
      window.metaAttributesCache.set('ol-anonymous', true)
      const onSpy = sinon.spy(socket as any, 'on')
      try {
        renderChatContextHook({
          user: anonymous,
          socket: socket as any as Socket,
          isRestrictedTokenMember: false,
        })
        // EditorProviders resets ol-capabilities; keep ol-anonymous set to true
        expect(window.metaAttributesCache.get('ol-anonymous')).to.equal(true)
        reconnect()
        expect(
          fetchMock.callHistory.calls('express:/project/:projectId/messages')
        ).to.have.length(0)
        expect(onSpy.calledWith('new-chat-message')).to.equal(false)
      } finally {
        onSpy.restore()
        if (hadAnonymous) {
          window.metaAttributesCache.set('ol-anonymous', previousAnonymous)
        } else {
          window.metaAttributesCache.delete('ol-anonymous')
        }
      }
    })

    it('does not duplicate older messages loaded while a refresh is in flight', async function () {
      onServer = range(1, 100)
      const result = await loadChat()

      let resolveRefresh!: (messages: ServerMessageEntry[]) => void
      let resolveOlder!: (messages: ServerMessageEntry[]) => void
      fetchMock.removeRoutes()
      fetchMock.get('express:/project/:projectId/messages', ({ url }) => {
        const before = new URL(url).searchParams.get('before')
        return new Promise(resolve => {
          if (before) resolveOlder = resolve
          else resolveRefresh = resolve
        })
      })

      reconnect()
      act(() => result.current.loadMoreMessages())
      await waitFor(() => {
        expect(resolveRefresh).to.be.a('function')
        expect(resolveOlder).to.be.a('function')
      })

      act(() => resolveOlder(range(1, 50).reverse()))
      await waitFor(() => expect(result.current.messages).to.have.length(100))

      act(() => resolveRefresh(range(52, 101).reverse()))
      await waitFor(() =>
        expect(result.current.messages.at(-1)!.content).to.equal('line 101')
      )
      expect(contents(result)).to.deep.equal(range(1, 101).map(m => m.content))
    })

    it('ignores a stale older page that arrives after a long-break refresh', async function () {
      onServer = range(51, 100)
      const result = await loadChat()

      let resolveRefresh!: (messages: ServerMessageEntry[]) => void
      let resolveOlder!: (messages: ServerMessageEntry[]) => void
      fetchMock.removeRoutes()
      fetchMock.get('express:/project/:projectId/messages', ({ url }) => {
        const before = new URL(url).searchParams.get('before')
        return new Promise(resolve => {
          if (before) resolveOlder = resolve
          else resolveRefresh = resolve
        })
      })

      reconnect()
      act(() => result.current.loadMoreMessages())
      await waitFor(() => {
        expect(resolveRefresh).to.be.a('function')
        expect(resolveOlder).to.be.a('function')
      })

      act(() => resolveRefresh(range(131, 180).reverse()))
      await waitFor(() =>
        expect(contents(result)).to.deep.equal(
          range(131, 180).map(m => m.content)
        )
      )

      act(() => resolveOlder(range(1, 50).reverse()))
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(contents(result)).to.deep.equal(
        range(131, 180).map(m => m.content)
      )
      expect(result.current.atEnd).to.be.false
    })

    it('counts missed messages even when a live message arrives during refresh', async function () {
      onServer = range(1, 2)
      const result = await loadChat()

      let resolveRefresh!: (messages: ServerMessageEntry[]) => void
      fetchMock.removeRoutes()
      fetchMock.get(
        'express:/project/:projectId/messages',
        () =>
          new Promise(resolve => {
            resolveRefresh = resolve
          })
      )

      reconnect()
      await waitFor(() => expect(resolveRefresh).to.be.a('function'))

      act(() => socket.emitToClient('new-chat-message', line(4)))
      act(() => resolveRefresh(range(1, 4).reverse()))

      await waitFor(() =>
        expect(contents(result)).to.deep.equal(range(1, 4).map(m => m.content))
      )
      expect(result.current.unreadMessageCount).to.equal(2)
    })

    it('keeps live edits and deletes received while a refresh is in flight', async function () {
      onServer = range(1, 3)
      const result = await loadChat()

      let resolveRefresh!: (messages: ServerMessageEntry[]) => void
      fetchMock.removeRoutes()
      fetchMock.get(
        'express:/project/:projectId/messages',
        () =>
          new Promise(resolve => {
            resolveRefresh = resolve
          })
      )

      reconnect()
      await waitFor(() => expect(resolveRefresh).to.be.a('function'))

      act(() => {
        socket.emitToClient('edit-global-message', {
          messageId: 'line_2',
          userId: other.id,
          content: 'edited during refresh',
        })
        socket.emitToClient('delete-global-message', {
          messageId: 'line_3',
          userId: other.id,
        })
      })

      act(() => resolveRefresh(range(1, 4).reverse()))
      await waitFor(() =>
        expect(contents(result)).to.deep.equal([
          'line 1',
          'edited during refresh',
          'line 4',
        ])
      )
      expect(result.current.messages[1].edited).to.be.true
      expect(result.current.unreadMessageCount).to.equal(1)
    })

    it('ignores an older refresh response when two reconnects overlap', async function () {
      onServer = range(1, 2)
      const result = await loadChat()

      const resolvers: ((messages: ServerMessageEntry[]) => void)[] = []
      fetchMock.removeRoutes()
      fetchMock.get(
        'express:/project/:projectId/messages',
        () =>
          new Promise(resolve => {
            resolvers.push(resolve)
          })
      )

      reconnect()
      reconnect()
      await waitFor(() => expect(resolvers).to.have.length(2))

      act(() => resolvers[1](range(1, 4).reverse()))
      await waitFor(() =>
        expect(contents(result)).to.deep.equal(range(1, 4).map(m => m.content))
      )

      act(() => resolvers[0](range(1, 3).reverse()))
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(contents(result)).to.deep.equal(range(1, 4).map(m => m.content))
    })
  })

  describe('unread messages', function () {
    beforeEach(function () {
      // Mock GET messages to return no messages
      fetchMock.get('express:/project/:projectId/messages', [])
    })

    it('increments unreadMessageCount when a new message is received', function () {
      const socket = new SocketIOMock()
      const { result } = renderChatContextHook({
        socket: socket as any as Socket,
      })

      // Receive a new message from the socket
      act(() => {
        socket.emitToClient('new-chat-message', {
          id: 'msg_1',
          content: 'new message',
          timestamp: Date.now(),
          user,
        })
      })

      expect(result.current.unreadMessageCount).to.equal(1)
    })

    it('resets unreadMessageCount when markMessagesAsRead is called', function () {
      const socket = new SocketIOMock()
      const { result } = renderChatContextHook({
        socket: socket as any as Socket,
      })

      // Receive a new message from the socket, incrementing unreadMessageCount
      // by 1
      socket.emitToClient('new-chat-message', {
        id: 'msg_1',
        content: 'new message',
        timestamp: Date.now(),
        user,
      })

      result.current.markMessagesAsRead()

      expect(result.current.unreadMessageCount).to.equal(0)
    })

    it('counts a message as read on a phone only while the Chat tab is shown', async function () {
      const socket = new SocketIOMock()
      const { result } = renderHook(
        () => ({
          chat: useChatContext(),
          layout: useLayoutContext(),
          rail: useRailContext(),
        }),
        {
          wrapper: ({ children }) => (
            <EditorProviders socket={socket as any as Socket}>
              {children}
            </EditorProviders>
          ),
        }
      )
      const receive = (id: string) =>
        socket.emitToClient('new-chat-message', {
          id,
          content: 'new message',
          timestamp: Date.now(),
          user,
        })

      // the chat was left open on a computer, and a phone does not show it
      act(() => {
        result.current.rail.openTab('chat')
        result.current.layout.setMobilePane('code')
      })
      act(() => {
        window.dispatchEvent(new Event('focus'))
        receive('msg_1')
      })
      expect(result.current.chat.unreadMessageCount).to.equal(1)

      act(() => result.current.layout.setMobilePane('chat'))
      await waitFor(() => {
        expect(result.current.chat.unreadMessageCount).to.equal(0)
      })

      // message arriving while the Chat tab is already open on a phone is read
      act(() => receive('msg_2'))
      await waitFor(() => {
        expect(result.current.chat.unreadMessageCount).to.equal(0)
      })

      // leaving the phone Chat tab for history counts new messages as unread
      act(() => {
        result.current.layout.setView('history')
        receive('msg_3')
      })
      expect(result.current.chat.unreadMessageCount).to.equal(1)

      // returning from history to the open Chat tab marks it read
      act(() => result.current.layout.setMobilePane('chat'))
      act(() => result.current.layout.setView('editor'))
      await waitFor(() => {
        expect(result.current.chat.unreadMessageCount).to.equal(0)
      })

      // switching from phone with Chat open to wide layout with file tree open
      act(() => {
        result.current.layout.setMobilePane('chat')
        result.current.rail.openTab('file-tree')
      })
      act(() => {
        result.current.layout.setMobilePane(null)
        receive('msg_4')
      })
      expect(result.current.chat.unreadMessageCount).to.equal(1)

      // switching back to phone with Chat remembered clears unread messages
      act(() => result.current.layout.setMobilePane('chat'))
      await waitFor(() => {
        expect(result.current.chat.unreadMessageCount).to.equal(0)
      })
    })
  })

  describe('useChatAvailable', function () {
    it('hides chat when disabled, restricted, or anonymous', function () {
      const hadAnonymous = window.metaAttributesCache.has('ol-anonymous')
      const previousAnonymous = window.metaAttributesCache.get('ol-anonymous')
      const hadCapabilities = window.metaAttributesCache.has('ol-capabilities')
      const previousCapabilities =
        window.metaAttributesCache.get('ol-capabilities')

      const renderAvailable = (isRestrictedTokenMember = false) =>
        renderHook(() => useChatAvailable(), {
          // eslint-disable-next-line react/display-name
          wrapper: ({ children }) => (
            <EditorProviders isRestrictedTokenMember={isRestrictedTokenMember}>
              {children}
            </EditorProviders>
          ),
        })

      try {
        window.metaAttributesCache.set('ol-anonymous', false)
        expect(renderAvailable(false).result.current).to.equal(true)
        expect(renderAvailable(true).result.current).to.equal(false)

        window.metaAttributesCache.set('ol-anonymous', true)
        expect(renderAvailable(false).result.current).to.equal(false)

        window.metaAttributesCache.set('ol-anonymous', false)
        const SetCapabilities = ({
          capabilities,
          children,
        }: {
          capabilities: Array<'dropbox' | 'chat' | 'use-ai' | 'link-sharing'>
          children?: ReactNode
        }) => {
          window.metaAttributesCache.set('ol-capabilities', capabilities)
          return <>{children}</>
        }

        const disabledResult = renderHook(() => useChatAvailable(), {
          // eslint-disable-next-line react/display-name
          wrapper: ({ children }) => (
            <EditorProviders isRestrictedTokenMember={false}>
              <SetCapabilities capabilities={[]}>{children}</SetCapabilities>
            </EditorProviders>
          ),
        })
        expect(disabledResult.result.current).to.equal(false)
      } finally {
        if (hadAnonymous) {
          window.metaAttributesCache.set('ol-anonymous', previousAnonymous)
        } else {
          window.metaAttributesCache.delete('ol-anonymous')
        }
        if (hadCapabilities) {
          window.metaAttributesCache.set(
            'ol-capabilities',
            previousCapabilities
          )
        } else {
          window.metaAttributesCache.delete('ol-capabilities')
        }
      }
    })
  })
})

function renderChatContextHook(props: EditorProvidersProps) {
  return renderHook(() => useChatContext(), {
    // Wrap with ChatContext.Provider (and the other editor context providers)
    // eslint-disable-next-line react/display-name
    wrapper: ({ children }) => (
      <EditorProviders {...props}>{children}</EditorProviders>
    ),
  })
}

function createMessages(
  number: number,
  user: User,
  timestamp = Date.now()
): ServerMessageEntry[] {
  return Array.from({ length: number }, (_m, idx) => ({
    id: `msg_${idx + 1}`,
    content: `message ${idx + 1}`,
    user,
    timestamp,
  }))
}

/*
 * Get query param by key from the last fetchMock response
 */
function getLastFetchMockQueryParam(key: string) {
  const calls = fetchMock.callHistory.calls()
  if (calls.length === 0) {
    throw new Error('No fetchMock calls found')
  }
  const { url } = calls.at(-1)!
  const { searchParams } = new URL(url, 'https://www.overleaf.com')
  return searchParams.get(key)
}
