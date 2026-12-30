import {
  createContext,
  useContext,
  useEffect,
  FC,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useIdeReactContext } from '@/features/ide-react/context/ide-react-context'
import { useConnectionContext } from '@/features/ide-react/context/connection-context'
import { CursorPosition } from '@/features/ide-react/types/cursor-position'
import { omit } from 'lodash'
import { Doc } from '../../../../../types/doc'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { findDocEntityById } from '@/features/ide-react/util/find-doc-entity-by-id'
import useSocketListener from '@/features/ide-react/hooks/use-socket-listener'
import useEventListener from '@/shared/hooks/use-event-listener'
import { debugConsole } from '@/utils/debugging'
import { getHueForUserId } from '@/shared/utils/colors'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'

export type OnlineUser = {
  id: string
  user_id: string
  email: string
  name: string
  initial?: string
  doc_id?: string
  doc?: Doc | null
  row?: number
  column?: number
}

type ConnectedUser = {
  client_id: string
  user_id: string
  email: string
  first_name: string
  last_name: string
  cursorData?: {
    doc_id: string
    row: number
    column: number
  }
}

type CursorHighlight = {
  label: string
  cursor: {
    row: number
    column: number
  }
  hue: number
}

type OnlineUsersContextValue = {
  onlineUsers: Record<string, OnlineUser>
  onlineUserCursorHighlights: Record<string, CursorHighlight[]>
  onlineUsersArray: OnlineUser[]
  onlineUsersCount: number
}

export const OnlineUsersContext = createContext<
  OnlineUsersContextValue | undefined
>(undefined)

export const OnlineUsersProvider: FC<React.PropsWithChildren> = ({
  children,
}) => {
  const { eventEmitter } = useIdeReactContext()
  const { socket } = useConnectionContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const { fileTreeData } = useFileTreeData()

  const [onlineUsers, setOnlineUsers] = useState<Record<string, OnlineUser>>({})
  const onlineUsersRef = useRef<OnlineUsersContextValue['onlineUsers']>({})
  const nextJoinRequestIdRef = useRef(0)
  const joinRequestRef = useRef<{
    id: number
    updated: OnlineUsersContextValue['onlineUsers']
    disconnected: Set<string>
  } | null>(null)
  const [onlineUserCursorHighlights, setOnlineUserCursorHighlights] = useState<
    Record<string, CursorHighlight[]>
  >({})
  const [onlineUsersArray, setOnlineUsersArray] = useState<OnlineUser[]>([])
  const [onlineUsersCount, setOnlineUsersCount] = useState(0)

  const [currentPosition, setCurrentPosition] = useState<CursorPosition | null>(
    null
  )
  const [cursorUpdateInterval, setCursorUpdateInterval] = useState(500)

  const calculateValues = useCallback(
    (onlineUsers: OnlineUsersContextValue['onlineUsers']) => {
      const decoratedOnlineUsers: OnlineUsersContextValue['onlineUsers'] = {}
      const onlineUsersArray: OnlineUser[] = []
      const onlineUserCursorHighlights: OnlineUsersContextValue['onlineUserCursorHighlights'] =
        {}

      for (const [clientId, user] of Object.entries(onlineUsers)) {
        const decoratedUser = { ...user }
        const docId = user.doc_id
        if (docId && fileTreeData) {
          decoratedUser.doc = findDocEntityById(fileTreeData, docId)
        }

        // If the user's name is empty use their email as display name
        // Otherwise they're probably an anonymous user
        if (!user.name?.trim()) {
          decoratedUser.name = user.email?.trim() || 'Anonymous'
        }

        decoratedUser.initial = decoratedUser.name?.[0]
        if (!decoratedUser.initial || decoratedUser.initial === ' ') {
          decoratedUser.initial = '?'
        }

        onlineUsersArray.push(decoratedUser)
        decoratedOnlineUsers[clientId] = decoratedUser

        if (docId == null || user.row == null || user.column == null) {
          continue
        }
        if (!onlineUserCursorHighlights[docId]) {
          onlineUserCursorHighlights[docId] = []
        }
        onlineUserCursorHighlights[docId].push({
          label: decoratedUser.name,
          cursor: {
            row: user.row,
            column: user.column,
          },
          hue: getHueForUserId(user.user_id),
        })
      }

      const cursorUpdateInterval =
        onlineUsersArray.length > 0 ? 500 : 60 * 1000 * 5

      return {
        onlineUsers: decoratedOnlineUsers,
        onlineUsersArray,
        onlineUserCursorHighlights,
        cursorUpdateInterval,
      }
    },
    [fileTreeData]
  )

  const setAllValues = useCallback(
    (newOnlineUsers: OnlineUsersContextValue['onlineUsers']) => {
      onlineUsersRef.current = newOnlineUsers
      const values = calculateValues(newOnlineUsers)
      setOnlineUsers(values.onlineUsers)
      setOnlineUsersArray(values.onlineUsersArray)
      setOnlineUsersCount(values.onlineUsersArray.length)
      setOnlineUserCursorHighlights(values.onlineUserCursorHighlights)
      setCursorUpdateInterval(values.cursorUpdateInterval)
    },
    [
      calculateValues,
      setOnlineUserCursorHighlights,
      setOnlineUsers,
      setOnlineUsersArray,
      setOnlineUsersCount,
    ]
  )

  useEffect(() => {
    const handleProjectJoined = () => {
      const req = {
        id: ++nextJoinRequestIdRef.current,
        updated: {} as OnlineUsersContextValue['onlineUsers'],
        disconnected: new Set<string>(),
      }
      joinRequestRef.current = req
      socket.emit(
        'clientTracking.getConnectedUsers',
        (error: Error, connectedUsers: ConnectedUser[]) => {
          if (joinRequestRef.current?.id !== req.id) {
            return
          }
          joinRequestRef.current = null
          if (error) {
            // TODO: handle this error or ignore it?
            debugConsole.error(error)
            return
          }
          const newOnlineUsers: OnlineUsersContextValue['onlineUsers'] = {}
          for (const user of connectedUsers) {
            if (
              user.client_id === socket.publicId ||
              req.disconnected.has(user.client_id)
            ) {
              // Don't store myself or clients that already left while loading
              continue
            }
            // Store data in the same format returned by clientTracking.clientUpdated
            newOnlineUsers[user.client_id] = {
              id: user.client_id,
              user_id: user.user_id,
              email: user.email,
              name: [user.first_name, user.last_name]
                .map(part => part?.trim())
                .filter(Boolean)
                .join(' '),
              doc_id: user.cursorData?.doc_id,
              row: user.cursorData?.row,
              column: user.cursorData?.column,
            }
          }
          Object.assign(newOnlineUsers, req.updated)
          setAllValues(newOnlineUsers)
        }
      )
    }
    eventEmitter.on('project:joined', handleProjectJoined)

    return () => {
      eventEmitter.off('project:joined', handleProjectJoined)
    }
  }, [eventEmitter, setAllValues, setOnlineUsers, socket])

  // Track the position of the main cursor
  useEventListener(
    'cursor:editor:update',
    useCallback((event: CustomEvent<CursorPosition>) => {
      const position = event.detail
      if (position) {
        setCurrentPosition(position)
      }
    }, [])
  )

  // After a lost connection the others see a new client without a position, so
  // send it again. Twice, because the server ignores a position in a document
  // that this client has not joined again yet.
  const [joinCount, setJoinCount] = useState(0)
  useEffect(() => {
    const handleProjectJoined = () => setJoinCount(count => count + 1)
    eventEmitter.on('project:joined', handleProjectJoined)
    return () => {
      eventEmitter.off('project:joined', handleProjectJoined)
    }
  }, [eventEmitter])

  const latestPosition = useRef({ currentPosition, currentDocumentId })
  latestPosition.current = { currentPosition, currentDocumentId }
  useEffect(() => {
    if (joinCount < 2) return // the first join of this page, not a return
    const send = () => {
      const { currentPosition, currentDocumentId } = latestPosition.current
      socket.emit('clientTracking.updatePosition', {
        row: currentPosition?.row,
        column: currentPosition?.column,
        doc_id: currentDocumentId,
      })
    }
    const timers = [1000, 4000].map(delay => window.setTimeout(send, delay))
    return () => timers.forEach(timer => window.clearTimeout(timer))
  }, [joinCount, socket])

  // Send the latest position to other clients when currentPosition changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      socket.emit('clientTracking.updatePosition', {
        row: currentPosition?.row,
        column: currentPosition?.column,
        doc_id: currentDocumentId,
      })
    }, cursorUpdateInterval)

    return () => {
      window.clearTimeout(timer)
    }
  }, [currentPosition, cursorUpdateInterval, currentDocumentId, socket])

  const handleClientUpdated = useCallback(
    (client: OnlineUser) => {
      // Check it's not me!
      if (client.id !== socket.publicId) {
        if (joinRequestRef.current) {
          joinRequestRef.current.disconnected.delete(client.id)
          joinRequestRef.current.updated[client.id] = client
        }
        setAllValues({ ...onlineUsersRef.current, [client.id]: client })
      }
    },
    [setAllValues, socket.publicId]
  )

  useSocketListener(socket, 'clientTracking.clientUpdated', handleClientUpdated)

  const handleClientDisconnected = useCallback(
    (clientId: string) => {
      if (joinRequestRef.current) {
        delete joinRequestRef.current.updated[clientId]
        joinRequestRef.current.disconnected.add(clientId)
      }
      setAllValues(omit(onlineUsersRef.current, clientId))
    },
    [setAllValues]
  )

  useSocketListener(
    socket,
    'clientTracking.clientDisconnected',
    handleClientDisconnected
  )

  const value = useMemo<OnlineUsersContextValue>(
    () => ({
      onlineUsers,
      onlineUsersArray,
      onlineUserCursorHighlights,
      onlineUsersCount,
    }),
    [
      onlineUsers,
      onlineUsersArray,
      onlineUserCursorHighlights,
      onlineUsersCount,
    ]
  )

  return (
    <OnlineUsersContext.Provider value={value}>
      {children}
    </OnlineUsersContext.Provider>
  )
}

export function useOnlineUsersContext(): OnlineUsersContextValue {
  const context = useContext(OnlineUsersContext)

  if (!context) {
    throw new Error(
      'useOnlineUsersContext is only available inside OnlineUsersProvider'
    )
  }

  return context
}
