import { lazy, Suspense, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { useProjectContext } from '@/shared/context/project-context'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { useInsertTool } from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import { listDataFiles } from '../../../../insert-plot/frontend/js/project-data-files'
import { readDataFile } from '../project-file'

const LineFitDialog = lazy(() => retryImport(() => import('./line-fit-dialog')))

// Rendered inside the editor: "Insert > Line fit" writes a plot of readings
// with their best line at the cursor
function LineFitController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const { projectSnapshot } = useProjectContext()
  const { open, insert, close } = useInsertTool({
    tool: 'line-fit',
    command: 'insert-line-fit',
    label: 'line_fit_insert',
    menuLabel: 'line_fit_title',
    avoidBlocks: true,
  })

  const listFiles = useCallback(
    () => listDataFiles(projectSnapshot),
    [projectSnapshot]
  )
  const readFile = useCallback(
    (path: string) => readDataFile(projectSnapshot, path),
    [projectSnapshot]
  )
  // the text at the time of opening
  const text = useMemo(
    () => (open ? view.state.doc.toString() : ''),
    [open, view]
  )

  if (!open) return null
  return (
    <DialogGuard tool="line-fit" title={t('line_fit_title')} onClose={close}>
      <Suspense fallback={null}>
        <LineFitDialog
          hasPreamble={open.hasPreamble}
          selection={open.selection}
          documentText={text}
          listFiles={listFiles}
          readFile={readFile}
          onInsert={insert}
          onCancel={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default LineFitController
