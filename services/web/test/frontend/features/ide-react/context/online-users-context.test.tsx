import { expect } from 'chai'
import { EventEmitter } from 'events'
import { act, render, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { EditorProviders } from '../../../helpers/editor-providers'
import { useIdeReactContext } from '@/features/ide-react/context/ide-react-context'
import {
  OnlineUsersProvider,
  useOnlineUsersContext,
  type OnlineUser,
} from '@/features/ide-react/context/online-users-context'

function makeSocket() {
  const emitter = new EventEmitter()
  const getConnectedUsersCallbacks: Array<(err: any, users: any[]) => void> = []
  return {
    publicId: 'me',
    on: (event: string, listener: (...args: any[]) => void) =>
      emitter.on(event, listener),
    removeListener: (event: string, listener: (...args: any[]) => void) =>
      emitter.removeListener(event, listener),
    emit: (event: string, ...args: any[]) => {
      if (event === 'clientTracking.getConnectedUsers') {
        getConnectedUsersCallbacks.push(args[0])
      }
      return emitter.emit(event, ...args)
    },
    emitToClient: (event: string, ...args: any[]) =>
      emitter.emit(event, ...args),
    getConnectedUsersCallbacks,
    socket: { connected: true },
  }
}

describe('OnlineUsersProvider', function () {
  it('keeps both presence updates when disconnect and cursor update arrive in the same batch', async function () {
    const socket = makeSocket()
    let latestUsers: Record<string, OnlineUser> = {}

    function Probe() {
      const { onlineUsers } = useOnlineUsersContext()
      useEffect(() => {
        latestUsers = onlineUsers
      }, [onlineUsers])
      return null
    }

    render(
      <EditorProviders socket={socket as any}>
        <OnlineUsersProvider>
          <Probe />
        </OnlineUsersProvider>
      </EditorProviders>
    )

    act(() => {
      socket.emitToClient('clientTracking.clientUpdated', {
        id: 'client-a',
        user_id: 'user-a',
        email: 'a@example.com',
        name: 'Alice One',
        doc_id: '_root_doc_id',
        row: 0,
        column: 0,
      })
    })
    await waitFor(() =>
      expect(Object.keys(latestUsers)).to.deep.equal(['client-a'])
    )

    act(() => {
      socket.emitToClient('clientTracking.clientDisconnected', 'client-a')
      socket.emitToClient('clientTracking.clientUpdated', {
        id: 'client-b',
        user_id: 'user-b',
        email: 'b@example.com',
        name: 'Bob Two',
        doc_id: '_root_doc_id',
        row: 1,
        column: 2,
      })
    })

    await waitFor(() => {
      expect(Object.keys(latestUsers)).to.deep.equal(['client-b'])
    })
  })

  it('does not show a user who disconnected while getConnectedUsers was in flight or from a stale reconnect response', async function () {
    const socket = makeSocket()
    let latestUsers: Record<string, OnlineUser> = {}
    let eventEmitter: ReturnType<typeof useIdeReactContext>['eventEmitter']

    function Probe() {
      const { onlineUsers } = useOnlineUsersContext()
      const ide = useIdeReactContext()
      useEffect(() => {
        eventEmitter = ide.eventEmitter
      }, [ide.eventEmitter])
      useEffect(() => {
        latestUsers = onlineUsers
      }, [onlineUsers])
      return null
    }

    render(
      <EditorProviders socket={socket as any}>
        <Probe />
      </EditorProviders>
    )

    act(() => {
      ;(eventEmitter as any).emit('project:joined')
    })
    expect(socket.getConnectedUsersCallbacks).to.have.lengthOf(1)

    act(() => {
      socket.emitToClient('clientTracking.clientDisconnected', 'bob-tab-1')
      socket.emitToClient('clientTracking.clientUpdated', {
        id: 'alice-tab-1',
        user_id: 'alice',
        email: 'alice@example.com',
        name: 'Alice One',
      })
    })
    act(() => {
      socket.getConnectedUsersCallbacks[0](null, [
        {
          client_id: 'bob-tab-1',
          user_id: 'bob',
          email: 'bob@example.com',
          first_name: 'Bob',
          last_name: 'Two',
        },
      ])
    })

    await waitFor(() => {
      expect(Object.keys(latestUsers)).to.deep.equal(['alice-tab-1'])
    })

    act(() => {
      ;(eventEmitter as any).emit('project:joined')
      ;(eventEmitter as any).emit('project:joined')
    })
    expect(socket.getConnectedUsersCallbacks).to.have.lengthOf(3)

    act(() => {
      socket.getConnectedUsersCallbacks[2](null, [])
      socket.getConnectedUsersCallbacks[1](null, [
        {
          client_id: 'bob-tab-1',
          user_id: 'bob',
          email: 'bob@example.com',
          first_name: 'Bob',
          last_name: 'Two',
        },
      ])
    })

    await waitFor(() => {
      expect(Object.keys(latestUsers)).to.deep.equal([])
    })
  })

  it('uses email or Anonymous instead of undefined or empty cursor labels when a user has no name', async function () {
    const socket = makeSocket()
    let latestUsers: Record<string, OnlineUser> = {}
    let latestHighlights: Record<
      string,
      Array<{ label: string; cursor: { row: number; column: number } }>
    > = {}
    let eventEmitter: ReturnType<typeof useIdeReactContext>['eventEmitter']

    function Probe() {
      const { onlineUsers, onlineUserCursorHighlights } =
        useOnlineUsersContext()
      const ide = useIdeReactContext()
      useEffect(() => {
        eventEmitter = ide.eventEmitter
      }, [ide.eventEmitter])
      useEffect(() => {
        latestUsers = onlineUsers
        latestHighlights = onlineUserCursorHighlights
      }, [onlineUsers, onlineUserCursorHighlights])
      return null
    }

    render(
      <EditorProviders socket={socket as any}>
        <Probe />
      </EditorProviders>
    )

    act(() => {
      ;(eventEmitter as any).emit('project:joined')
    })
    act(() => {
      socket.getConnectedUsersCallbacks[0](null, [
        {
          client_id: 'no-name-email',
          user_id: 'u1',
          email: 'student@example.edu',
          cursorData: { doc_id: 'd1', row: 1, column: 2 },
        },
        {
          client_id: 'anon',
          user_id: 'u2',
          cursorData: { doc_id: 'd1', row: 3, column: 4 },
        },
      ])
    })

    await waitFor(() => {
      expect(Object.keys(latestUsers)).to.have.members([
        'no-name-email',
        'anon',
      ])
    })
    expect(latestUsers['no-name-email'].name).to.equal('student@example.edu')
    expect(latestUsers['no-name-email'].initial).to.equal('s')
    expect(latestUsers['anon'].name).to.equal('Anonymous')
    expect(latestUsers['anon'].initial).to.equal('A')
    expect(latestHighlights['d1'].map(h => h.label)).to.deep.equal([
      'student@example.edu',
      'Anonymous',
    ])

    act(() => {
      socket.emitToClient('clientTracking.clientUpdated', {
        id: 'updated-missing-name',
        user_id: 'u3',
        email: 'other@example.edu',
        doc_id: 'd2',
        row: 0,
        column: 0,
      })
    })
    await waitFor(() => {
      expect(latestUsers['updated-missing-name']?.name).to.equal(
        'other@example.edu'
      )
    })
    expect(latestUsers['updated-missing-name'].initial).to.equal('o')
    expect(latestHighlights['d2'][0].label).to.equal('other@example.edu')
  })
})
