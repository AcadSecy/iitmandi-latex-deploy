import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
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
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useLayoutContext } from '@/shared/context/layout-context'
import { useProjectContext } from '@/shared/context/project-context'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import type { PreambleLine } from '../preamble-lines'

const ExplainLatexModal = lazy(() =>
  retryImport(() => import('./explain-latex-modal'))
)

type Open = { text: string; selection: { from: number; to: number } }

// Rendered inside the editor: says what the LaTeX at the cursor does. Readers
// have it too, as it only changes the text when a line is taken out.
function ExplainLatexController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const { projectSnapshot, project } = useProjectContext()
  const { pathInFolder } = useFileTreePathContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const isTeXFile = state.facet(language)?.name === 'latex'
  const canOpen =
    isToolOn('explain-latex') && layoutView === 'editor' && isTeXFile
  const [open, setOpen] = useState<Open | null>(null)

  useEffect(() => {
    if (!canOpen) setOpen(null)
  }, [canOpen, currentDocumentId])

  const show = useCallback(() => {
    const { from, to } = view.state.selection.main
    setOpen({ text: view.state.doc.toString(), selection: { from, to } })
  }, [view])
  const isChanged = useRef(false)
  const close = useCallback(() => {
    setOpen(null)
    if (isChanged.current) {
      // the next key belongs to the text, for example to take the change back
      window.setTimeout(() => view.dom.isConnected && view.focus())
    } else {
      focusAfterDialog(view)
    }
    isChanged.current = false
  }, [view])

  // Visitors with a read-only link may not read the other files
  const loadFiles = useMemo(
    () =>
      getMeta('ol-isRestrictedTokenMember')
        ? null
        : async () => {
            const { readProjectFiles } =
              await import('../../../../project-map/frontend/js/project-files')
            return await readProjectFiles(projectSnapshot)
          },
    [projectSnapshot]
  )

  const [remover, setRemover] = useState<
    | ((
        text: string,
        line: PreambleLine
      ) => { from: number; to: number } | null)
    | null
  >(null)
  useEffect(() => {
    if (!open || remover) return
    let current = true
    // the dialog loads it too, and says so when it can't be loaded
    import('../preamble-lines').then(
      ({ duplicateRange }) => current && setRemover(() => duplicateRange),
      () => {}
    )
    return () => {
      current = false
    }
  }, [open, remover])

  const remove = useCallback(
    (line: PreambleLine) => {
      const range = remover?.(view.state.doc.toString(), line)
      if (!range || view.state.readOnly) return false
      view.dispatch({
        changes: range,
        annotations: isolateHistory.of('full'),
        userEvent: 'delete.explain-latex',
      })
      isChanged.current = true
      setOpen(open => open && { ...open, text: view.state.doc.toString() })
      return true
    },
    [remover, view]
  )
  const goTo = useCallback(
    ({ line, source }: PreambleLine) => {
      // others may have typed above it
      const near = view.state.doc.line(Math.min(line, view.state.doc.lines))
      const text = view.state.doc.toString()
      const at = nearest(text, source, near.from)
      view.dispatch({
        selection: { anchor: at ?? near.from },
        effects: EditorView.scrollIntoView(at ?? near.from, { y: 'center' }),
      })
      isChanged.current = true
      close()
    },
    [close, view]
  )

  useCommandProvider(() => {
    if (!canOpen) return
    return [
      { id: 'explain-latex', label: t('toolbox_explain_latex'), handler: show },
    ]
  }, [canOpen, show, t])

  if (!canOpen || !open) return null
  const rootDocId = project?.rootDocId
  return (
    <DialogGuard
      tool="explain-latex"
      title={t('toolbox_explain_latex')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <ExplainLatexModal
          text={open.text}
          selection={open.selection}
          openPath={
            (currentDocumentId && pathInFolder(currentDocumentId)) || ''
          }
          rootPath={rootDocId ? pathInFolder(rootDocId) : null}
          loadFiles={loadFiles}
          canChange={trackedWrite && remover !== null}
          onRemove={remove}
          onGoTo={goTo}
          onClose={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

/** Where `source` stands nearest to `from` */
function nearest(text: string, source: string, from: number) {
  const before = text.lastIndexOf(source, from)
  const after = text.indexOf(source, from)
  if (before === -1 && after === -1) return null
  if (before === -1) return after
  if (after === -1) return before
  return from - before < after - from ? before : after
}

export default ExplainLatexController
