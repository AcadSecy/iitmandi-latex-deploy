import { lazy, Suspense, useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUUpLeft, X } from '@phosphor-icons/react'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useProjectContext } from '@/shared/context/project-context'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import type { Remembered } from './reference-check-modal'

const ReferenceCheckModal = lazy(() =>
  retryImport(() => import('./reference-check-modal'))
)

export const REFERENCE_CHECK_COMMAND = 'reference-check'

// Outside the code editor, so that it also opens for readers and beside the
// PDF
function ReferenceCheck() {
  const { t } = useTranslation()
  const { projectSnapshot, project } = useProjectContext()
  const { pathInFolder, findEntityByPath } = useFileTreePathContext()
  const { openDocWithId, openFileWithId, openDocs } = useEditorManagerContext()
  const [open, setOpen] = useState(false)
  // while a place from the list is open
  const [isAway, setIsAway] = useState(false)
  const remembered = useRef<Remembered>({
    tab: 'check',
    search: '',
    filter: '',
  })

  const show = useCallback(() => {
    setIsAway(false)
    setOpen(true)
  }, [])
  const close = useCallback(() => setOpen(false), [])

  const rootDocId = project?.rootDocId
  const load = useCallback(async () => {
    const { readProjectFiles } = await retryImport(
      () => import('../../../../project-map/frontend/js/project-files')
    )
    // what was typed a moment ago counts too
    await openDocs.awaitBufferedOps(AbortSignal.timeout(5000)).catch(() => {})
    return {
      files: await readProjectFiles(projectSnapshot),
      root: rootDocId ? pathInFolder(rootDocId) : null,
    }
  }, [openDocs, pathInFolder, projectSnapshot, rootDocId])

  const openPlace = useCallback(
    (place: Place) => {
      const found = findEntityByPath(place.path)
      if (!found || found.type === 'folder') return
      setOpen(false)
      setIsAway(true)
      if (found.type === 'doc') {
        openDocWithId(found.entity._id, { gotoLine: place.line, gotoColumn: 0 })
      } else {
        openFileWithId(found.entity._id)
      }
    },
    [findEntityByPath, openDocWithId, openFileWithId]
  )

  useCommandProvider(
    () => [
      {
        id: REFERENCE_CHECK_COMMAND,
        label: t('toolbox_reference_check'),
        handler: show,
      },
    ],
    [show, t]
  )

  if (open) {
    return (
      <DialogGuard
        tool="reference-check"
        title={t('toolbox_reference_check')}
        onClose={close}
      >
        <Suspense fallback={null}>
          <ReferenceCheckModal
            load={load}
            openPlace={openPlace}
            remembered={remembered.current}
            onClose={close}
          />
        </Suspense>
      </DialogGuard>
    )
  }
  if (!isAway) return null
  return (
    <div className="reference-check-back">
      <button type="button" onClick={show}>
        <ArrowUUpLeft size={18} aria-hidden />
        {t('reference_check_back')}
      </button>
      <button
        type="button"
        onClick={() => setIsAway(false)}
        aria-label={t('reference_check_back_hide')}
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  )
}

export default function ReferenceCheckController() {
  // Visitors with a read-only link may not read the project's history, which
  // the texts of all files come from (as in the word count)
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('reference-check') && canRead ? <ReferenceCheck /> : null
}
