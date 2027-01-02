import { lazy, Suspense, useCallback, useRef, useState } from 'react'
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
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useLayoutContext } from '@/shared/context/layout-context'
import { useProjectContext } from '@/shared/context/project-context'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'

const MyDetailsModal = lazy(() =>
  retryImport(() => import('./my-details-modal'))
)

// Rendered inside the editor: fills a student's details into the lines where
// a template asks for them
function MyDetails() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const { project, projectSnapshot } = useProjectContext()
  const { pathInFolder, findEntityByPath } = useFileTreePathContext()
  const { openDocs, openDocWithId } = useEditorManagerContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const [open, setOpen] = useState(false)
  const hasChanged = useRef(false)
  const show = useCallback(() => {
    hasChanged.current = false
    setOpen(true)
  }, [])
  const close = useCallback(() => {
    setOpen(false)
    if (hasChanged.current) {
      // Not on the tile of the toolbox, so that Ctrl+Z takes the change back
      window.setTimeout(() => view.dom.isConnected && view.focus())
    } else {
      focusAfterDialog(view)
    }
  }, [view])

  const isTeXFile = state.facet(language)?.name === 'latex'
  const canWrite = layoutView === 'editor' && isTeXFile && trackedWrite

  useCommandProvider(() => {
    if (!canWrite) return
    return [{ id: 'my-details', label: t('my_details_title'), handler: show }]
  }, [canWrite, show, t])

  const rootDocId = project?.rootDocId
  const readFiles = useCallback(async () => {
    const root = rootDocId && pathInFolder(rootDocId)
    if (!root) return new Map<string, string>()
    const [{ documentFiles }, { resolvePath }] = await Promise.all([
      retryImport(() => import('../find-places')),
      retryImport(
        () => import('../../../../project-map/frontend/js/read-document')
      ),
    ])
    await openDocs.awaitBufferedOps(AbortSignal.timeout(5000))
    await projectSnapshot.refresh()
    const paths = new Set(projectSnapshot.getDocPaths())
    const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)
    return documentFiles(
      root,
      path => projectSnapshot.getDocContents(path),
      (path, from) =>
        resolvePath(paths, [folderOf(root), folderOf(from)], path, ['.tex'])
    )
  }, [openDocs, pathInFolder, projectSnapshot, rootDocId])

  const openFile = useCallback(
    (path: string, line: number) => {
      const found = findEntityByPath(path)
      if (found?.type !== 'doc') return
      openDocWithId(found.entity._id, { gotoLine: line, gotoColumn: 0 })
    },
    [findEntityByPath, openDocWithId]
  )

  const change = useCallback(
    (
      changes: { from: number; to: number; insert: string }[],
      cursor?: number
    ) => {
      if (view.state.readOnly || !view.dom.isConnected) return
      hasChanged.current = true
      const first = Math.min(...changes.map(({ from }) => from))
      view.dispatch({
        changes,
        ...(cursor === undefined ? {} : { selection: { anchor: cursor } }),
        effects: EditorView.scrollIntoView(first, { y: 'center' }),
        annotations: isolateHistory.of('full'),
        userEvent: 'input.my-details',
      })
    },
    [view]
  )

  if (!open) return null
  const user = getMeta('ol-user')
  return (
    <DialogGuard
      tool="my-details"
      title={t('my_details_title')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <MyDetailsModal
          userId={getMeta('ol-user_id') ?? user?.id ?? ''}
          accountName={[user?.first_name, user?.last_name]
            .filter(Boolean)
            .join(' ')}
          fileName={
            (currentDocumentId && pathInFolder(currentDocumentId)) || ''
          }
          text={state.doc}
          cursor={state.selection.main}
          currentCursor={() => view.state.selection.main}
          canWrite={canWrite}
          usesPdfLatex={project?.compiler === 'pdflatex'}
          readFiles={readFiles}
          openFile={openFile}
          currentText={() => view.state.doc.toString()}
          change={change}
          onClose={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default function MyDetailsController() {
  return isToolOn('my-details') ? <MyDetails /> : null
}
