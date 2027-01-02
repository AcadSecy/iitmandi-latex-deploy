import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isolateHistory } from '@codemirror/commands'
import { language } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { focusAfterDialog } from '@/features/source-editor/utils/focus-after-dialog'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useProjectContext } from '@/shared/context/project-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import type { MakeChanges } from './language-setup-dialog'

const LanguageSetupDialog = lazy(() =>
  retryImport(() => import('./language-setup-dialog'))
)

// Rendered inside the editor: writes the lines that a document needs to print
// another language, and a sample line at the cursor
function LanguageSetupController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const { projectSnapshot, project } = useProjectContext()
  const { pathInFolder } = useFileTreePathContext()
  const { openDocWithId } = useEditorManagerContext()
  const canInsert =
    isToolOn('language-setup') &&
    layoutView === 'editor' &&
    state.facet(language)?.name === 'latex' &&
    trackedWrite
  const [open, setOpen] = useState(false)
  const inserted = useRef(false)

  useEffect(() => {
    if (!canInsert) setOpen(false)
  }, [canInsert])

  const show = useCallback(() => {
    inserted.current = false
    setOpen(true)
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    if (inserted.current) {
      // the next key belongs to the text, not to the tile of the toolbox
      window.setTimeout(() => view.dom.isConnected && view.focus())
    } else {
      focusAfterDialog(view)
    }
  }, [view])

  const rootDocId = project?.rootDocId
  const readProject = useCallback(async () => {
    const path = rootDocId ? pathInFolder(rootDocId) : null
    if (!path) return null
    await projectSnapshot.refresh()
    const text = projectSnapshot.getDocContents(path)
    if (text === null) return null
    return {
      path,
      text,
      read: (name: string) => projectSnapshot.getDocContents(name),
    }
  }, [pathInFolder, projectSnapshot, rootDocId])

  const openMain = useCallback(() => {
    if (!rootDocId) return
    setOpen(false)
    openDocWithId(rootDocId)
  }, [openDocWithId, rootDocId])

  const insert = useCallback(
    (make: MakeChanges) => {
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return false
      }
      const made = make(view.state.doc.toString(), view.state.selection.main.to)
      if (!made) return false
      const { changes, cursor } = made
      view.dispatch({
        changes,
        ...(cursor === null
          ? {}
          : {
              selection: { anchor: cursor },
              effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
            }),
        annotations: isolateHistory.of('full'),
        userEvent: 'input.language-setup',
      })
      inserted.current = true
      close()
      return true
    },
    [close, view]
  )

  useCommandProvider(() => {
    if (!canInsert) return
    return [
      {
        id: 'language-setup',
        label: t('language_setup_title'),
        menuLabel: t('language_setup_title'),
        handler: show,
      },
    ]
  }, [canInsert, show, t])

  if (!open || !canInsert) return null
  return (
    <DialogGuard
      tool="language-setup"
      title={t('language_setup_title')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <LanguageSetupDialog
          text={state.doc}
          compiler={project?.compiler}
          readProject={readProject}
          openMain={rootDocId ? openMain : null}
          onInsert={insert}
          onCancel={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default LanguageSetupController
