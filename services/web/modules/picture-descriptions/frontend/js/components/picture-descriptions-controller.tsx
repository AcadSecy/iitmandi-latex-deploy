import { lazy, Suspense, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import BackToWindow from '../../../../todo-list/frontend/js/components/back-to-window'
import { useProjectReader } from '../../../../todo-list/frontend/js/use-project-reader'

const PictureDescriptionsModal = lazy(() =>
  retryImport(() => import('./picture-descriptions-modal'))
)

export const PICTURE_DESCRIPTIONS_COMMAND = 'picture-descriptions'
const ACCESSIBLE_PDF_COMMAND = 'insert-accessible-pdf'

// Beside the code editor, so that it also opens for readers and next to the
// PDF
function PictureDescriptions() {
  const { t } = useTranslation()
  const title = t('toolbox_picture_descriptions')
  const { previewByPath } = useFileTreePathContext()
  const { registry } = useCommandRegistry()
  const { open, show, close, isAway, stay, load, openPlace } = useProjectReader(
    PICTURE_DESCRIPTIONS_COMMAND,
    title
  )

  const previewOf = useCallback(
    (paths: string[]) => {
      for (const path of paths) {
        const found = previewByPath(path)
        if (found) return found
      }
      return null
    },
    [previewByPath]
  )

  const makeAccessible = registry.get(ACCESSIBLE_PDF_COMMAND)?.handler
  const onMakeAccessible =
    makeAccessible &&
    (() => {
      close()
      makeAccessible({ location: 'menu-bar' })
    })

  if (open) {
    return (
      <DialogGuard tool="picture-descriptions" title={title} onClose={close}>
        <Suspense fallback={null}>
          <PictureDescriptionsModal
            load={load}
            openPlace={openPlace}
            previewOf={previewOf}
            onMakeAccessible={onMakeAccessible}
            onClose={close}
          />
        </Suspense>
      </DialogGuard>
    )
  }
  return isAway ? (
    <BackToWindow label={t('picture_desc_back')} onBack={show} onHide={stay} />
  ) : null
}

export default function PictureDescriptionsController() {
  // Visitors with a read-only link may not read the project's history, which
  // the texts of all files come from (as in the word count)
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('picture-descriptions') && canRead ? (
    <PictureDescriptions />
  ) : null
}
