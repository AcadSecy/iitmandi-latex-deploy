import { useCallback, useState } from 'react'
import { useConnectionContext } from '@/features/ide-react/context/connection-context'
import useSocketListener from '@/features/ide-react/hooks/use-socket-listener'

// The server has turned this session away from the project: access was
// removed, the session ended or another account signed in, or the project
// was deleted. Unsynced text is no longer offered for download after this.
export const ACCESS_LOST_ERRORS = new Set<string>([
  'not-logged-in',
  'project-deleted',
])

export function useProjectAccessLost(): boolean {
  const { socket, connectionState } = useConnectionContext()
  const [accessRevoked, setAccessRevoked] = useState(false)
  useSocketListener(
    socket,
    'project:access:revoked',
    useCallback(() => setAccessRevoked(true), [])
  )
  return accessRevoked || ACCESS_LOST_ERRORS.has(connectionState.error)
}
