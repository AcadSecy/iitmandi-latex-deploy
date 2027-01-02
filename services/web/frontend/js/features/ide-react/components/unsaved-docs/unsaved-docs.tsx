import { FC } from 'react'
import { UnsavedDocsLockedAlert } from '@/features/ide-react/components/unsaved-docs/unsaved-docs-locked-alert'
import { UnsavedDocsAlert } from '@/features/ide-react/components/unsaved-docs/unsaved-docs-alert'
import { createPortal } from 'react-dom'
import { useGlobalAlertsContainer } from '@/features/ide-react/context/global-alerts-context'
import { useUnsavedDocsContext } from '@/features/ide-react/context/unsaved-docs-context'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { useProjectAccessLost } from '@/features/ide-react/hooks/use-project-access-lost'

export const UnsavedDocs: FC = () => {
  const { unsavedDocs, isLocked, isSavingStalled } = useUnsavedDocsContext()
  const accessLost = useProjectAccessLost()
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
