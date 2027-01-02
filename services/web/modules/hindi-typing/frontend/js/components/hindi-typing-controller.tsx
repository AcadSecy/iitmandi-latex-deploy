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
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useProjectContext } from '@/shared/context/project-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { afterMath } from '../../../../editor-toolbox/frontend/js/free-place'
import { offerInSlashMenu } from '../../../../editor-toolbox/frontend/js/slash-tools'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const HindiTypingDialog = lazy(() =>
  retryImport(() => import('./hindi-typing-dialog'))
)
const COMMAND = 'hindi-typing'

/** Short plain words, which may be Hindi typed in English letters */
const WORDS = /^[A-Za-z][A-Za-z ,.?!'\n-]{0,300}$/

// Rendered inside the editor: "Insert > Type in Hindi" writes Hindi text at
// the cursor, in the line where it is
function HindiTypingController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const { projectSnapshot, project } = useProjectContext()
  const { pathInFolder } = useFileTreePathContext()
  const canInsert =
    isToolOn('hindi-typing') &&
    layoutView === 'editor' &&
    state.facet(language)?.name === 'latex' &&
    trackedWrite
  const [open, setOpen] = useState<{ selection: string } | null>(null)
  const inserted = useRef(false)

  useEffect(() => {
    if (!canInsert) setOpen(null)
  }, [canInsert])

  const show = useCallback(() => {
    const { from, to } = view.state.selection.main
    const selection = view.state.sliceDoc(from, to)
    inserted.current = false
    setOpen({ selection: WORDS.test(selection) ? selection : '' })
  }, [view])

  const close = useCallback(() => {
    setOpen(null)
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

  const readFile = useCallback(() => view.state.doc.toString(), [view])

  const insert = useCallback(
    (
      make: (
        doc: string,
        from: number,
        to: number
      ) => {
        changes: { from: number; to: number; insert: string }[]
        cursor: number
      }
    ) => {
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return
      }
      const { from, to } = view.state.selection.main
      // what was selected is written over only while it is still selected
      const replace =
        open?.selection && view.state.sliceDoc(from, to) === open.selection
      const at = afterMath(view.state, to)
      const { changes, cursor } = make(
        view.state.doc.toString(),
        replace && at === to ? from : at,
        at
      )
      view.dispatch({
        changes,
        selection: { anchor: cursor },
        effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
        annotations: isolateHistory.of('full'),
        userEvent: 'input.hindi-typing',
      })
      inserted.current = true
      close()
    },
    [close, open, view]
  )

  useCommandProvider(() => {
    if (!canInsert) return
    return [
      {
        id: COMMAND,
        label: t('hindi_typing_title'),
        menuLabel: t('hindi_typing_title'),
        handler: show,
      },
    ]
  }, [canInsert, show, t])

  useEffect(() => {
    if (!canInsert) return
    return offerInSlashMenu(COMMAND, {
      label: t('hindi_typing_title'),
      open: show,
    })
  }, [canInsert, show, t])

  if (!open || !canInsert) return null
  return (
    <DialogGuard
      tool="hindi-typing"
      title={t('hindi_typing_title')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <HindiTypingDialog
          initial={open.selection}
          compiler={project?.compiler}
          readFile={readFile}
          readProject={readProject}
          onInsert={insert}
          onCancel={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default HindiTypingController
