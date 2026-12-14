import {
  Dispatch,
  SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import usePersistedState from '@/shared/hooks/use-persisted-state'
import useEventListener from '@/shared/hooks/use-event-listener'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { CursorPosition } from '@/features/ide-react/types/cursor-position'
import {
  createCursorFollower,
  FollowCursorConditions,
} from '../util/follow-cursor'

export const FOLLOW_CURSOR_STORAGE_KEY = 'pdf.followCursor'

// When the switch is on, move the PDF to the cursor's line once the cursor
// has rested there, using the same SyncTeX request as the "go to PDF" arrow.
// Nothing is listened to or sent while the switch is off.
export default function usePdfFollowCursor({
  syncToPdf,
  syncToPdfInFlight,
  canSyncToPdf,
  available,
}: {
  syncToPdf: () => boolean
  syncToPdfInFlight: boolean
  canSyncToPdf: boolean
  available: boolean
}): [boolean, Dispatch<SetStateAction<boolean>>] {
  const [followCursor, setFollowCursor] = usePersistedState<boolean>(
    FOLLOW_CURSOR_STORAGE_KEY,
    false
  )

  const { compiling, pdfUrl, pdfViewer, showLogs } = useCompileContext()
  const { pdfPreviewOpen, view, mobilePane } = useLayoutContext()
  const { getCurrentDocumentId } = useEditorManagerContext()

  const enabled = Boolean(followCursor) && available

  const conditions: FollowCursorConditions = {
    enabled,
    hasPdf: Boolean(pdfUrl) && pdfViewer !== 'native',
    // the editor has to be on screen too: in "PDF only" view, or on the phone's
    // PDF pane, the cursor still moves when collaborators add lines above it,
    // and the PDF the user is reading must not jump to it
    pdfVisible:
      pdfPreviewOpen &&
      view !== 'history' &&
      view !== 'pdf' &&
      mobilePane !== 'pdf',
    canSync: Boolean(canSyncToPdf),
    logsOpen: Boolean(showLogs),
    compiling: Boolean(compiling),
    syncInFlight: syncToPdfInFlight,
  }

  // the follower reads the latest values when its timer fires
  const conditionsRef = useRef(conditions)
  const syncToPdfRef = useRef(syncToPdf)
  useEffect(() => {
    conditionsRef.current = conditions
    syncToPdfRef.current = syncToPdf
  })

  const [follower] = useState(() =>
    createCursorFollower({
      getConditions: () => conditionsRef.current,
      sync: () => {
        syncToPdfRef.current()
      },
    })
  )

  // drop any pending follow when the switch is turned off, and on unmount
  useEffect(() => {
    return () => follower.stop()
  }, [enabled, follower])

  useEventListener(
    'cursor:editor:update',
    useCallback(
      (event: CustomEvent<CursorPosition>) => {
        if (!conditionsRef.current.enabled) {
          return
        }
        follower.cursorMoved({
          docId: getCurrentDocumentId(),
          row: event.detail.row,
        })
      },
      [follower, getCurrentDocumentId]
    )
  )

  return [Boolean(followCursor), setFollowCursor]
}
