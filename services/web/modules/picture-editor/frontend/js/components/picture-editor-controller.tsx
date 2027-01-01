import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { language } from '@codemirror/language'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { focusAfterDialog } from '@/features/source-editor/utils/focus-after-dialog'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import { offerInSlashMenu } from '../../../../editor-toolbox/frontend/js/slash-tools'

const PictureDialog = lazy(() => retryImport(() => import('./picture-dialog')))

const COMMAND = 'edit-picture'

// Rendered inside the editor: "Edit a picture" changes a photo of the project,
// the one at the cursor to begin with. It adds a file, so it is only there
// for those who may.
function PictureEditorController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { write, trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const canEdit =
    isToolOn('picture-editor') &&
    layoutView === 'editor' &&
    state.facet(language)?.name === 'latex' &&
    write &&
    trackedWrite
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!canEdit) setOpen(false)
  }, [canEdit])

  const show = useCallback(() => setOpen(true), [])
  const close = useCallback(() => {
    setOpen(false)
    focusAfterDialog(view)
  }, [view])

  useCommandProvider(() => {
    if (!canEdit) return
    return [{ id: COMMAND, label: t('toolbox_picture_editor'), handler: show }]
  }, [canEdit, show, t])

  useEffect(() => {
    if (!canEdit) return
    return offerInSlashMenu(COMMAND, {
      label: t('toolbox_picture_editor'),
      open: show,
    })
  }, [canEdit, show, t])

  if (!open || !canEdit) return null
  return (
    <DialogGuard
      tool="picture-editor"
      title={t('toolbox_picture_editor')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <PictureDialog onClose={close} />
      </Suspense>
    </DialogGuard>
  )
}

export default PictureEditorController
