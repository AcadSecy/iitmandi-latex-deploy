import { FC, useCallback, useState } from 'react'
import { UnsavedDocsLockedAlert } from '@/features/ide-react/components/unsaved-docs/unsaved-docs-locked-alert'
import { UnsavedDocsAlert } from '@/features/ide-react/components/unsaved-docs/unsaved-docs-alert'
import { createPortal } from 'react-dom'
import { useGlobalAlertsContainer } from '@/features/ide-react/context/global-alerts-context'
import { useUnsavedDocsContext } from '@/features/ide-react/context/unsaved-docs-context'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { useConnectionContext } from '@/features/ide-react/context/connection-context'
import useSocketListener from '@/features/ide-react/hooks/use-socket-listener'

// The server has turned this session away from the project: access was
// removed, the session ended or another account signed in, or the project
// was deleted. Unsynced text is no longer offered for download after this.
const ACCESS_LOST_ERRORS = new Set<string>(['not-logged-in', 'project-deleted'])

export const UnsavedDocs: FC = () => {
  const { unsavedDocs, isLocked, isSavingStalled } = useUnsavedDocsContext()
  const { socket, connectionState } = useConnectionContext()
  const [accessRevoked, setAccessRevoked] = useState(false)
  useSocketListener(
    socket,
    'project:access:revoked',
    useCallback(() => setAccessRevoked(true), [])
  )
  const accessLost =
    accessRevoked || ACCESS_LOST_ERRORS.has(connectionState.error)
  const globalAlertsContainer = useGlobalAlertsContainer()
  const improvedFlakyConnections = useFeatureFlag(
    'intermittent-connection-improvements'
  )

  if (!globalAlertsContainer) {
    return null
  }

  return (
    <>
      {isLocked &&
        createPortal(<UnsavedDocsLockedAlert />, globalAlertsContainer)}

      {(!improvedFlakyConnections || isSavingStalled) &&
        unsavedDocs.size > 0 &&
        createPortal(
          <UnsavedDocsAlert
            unsavedDocs={unsavedDocs}
            allowDownload={!accessLost}
          />,
          globalAlertsContainer
        )}
    </>
  )
}
