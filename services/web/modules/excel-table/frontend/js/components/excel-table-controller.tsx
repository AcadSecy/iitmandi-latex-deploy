import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import {
  OpenTool,
  useInsertTool,
} from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import type { PreambleNeeds } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import { readPageSize } from '../../../../table-fit/frontend/js/page-size'
import { sheetFiles } from '../project-sheets'

const ExcelTableDialog = lazy(() =>
  retryImport(() => import('./excel-table-dialog'))
)

// Rendered inside the editor: writes cells of a spreadsheet as a table at the
// cursor. The file is read in the browser.
export default function ExcelTableController() {
  const { t } = useTranslation()
  const { open, insert, close } = useInsertTool({
    tool: 'excel-table',
    command: 'insert-excel-table',
    label: 'excel_table_insert',
    menuLabel: 'excel_table_title',
    avoidBlocks: true,
  })
  if (!open) return null
  return (
    <DialogGuard
      tool="excel-table"
      title={t('excel_table_title')}
      onClose={close}
    >
      <OpenExcelTable open={open} onInsert={insert} onCancel={close} />
    </DialogGuard>
  )
}

// Reads what the dialog needs of the project, once it is open
function OpenExcelTable({
  open,
  onInsert,
  onCancel,
}: {
  open: OpenTool
  onInsert: (code: string, needs: PreambleNeeds) => void
  onCancel: () => void
}) {
  const view = useCodeMirrorViewContext()
  const { fileTreeData } = useFileTreeData()
  const { previewByPath, pathInFolder } = useFileTreePathContext()
  const { projectSnapshot, project } = useProjectContext()
  const rootDocId = project?.rootDocId
  const [main, setMain] = useState<string | null>(null)

  // the page of a chapter is the one of its main file
  useEffect(() => {
    if (open.hasPreamble) return
    let current = true
    const read = async () => {
      try {
        await projectSnapshot.refresh()
        const path = rootDocId ? pathInFolder(rootDocId) : null
        if (current && path) setMain(projectSnapshot.getDocContents(path))
      } catch (error) {
        debugConsole.error(error)
      }
    }
    read()
    return () => {
      current = false
    }
  }, [open.hasPreamble, pathInFolder, projectSnapshot, rootDocId])

  const text = useMemo(() => view.state.doc.toString(), [view])
  const page = useMemo(
    () => readPageSize(open.hasPreamble ? text : main),
    [main, open.hasPreamble, text]
  )
  const files = useMemo(() => sheetFiles(fileTreeData), [fileTreeData])

  const readFile = useCallback(
    async (path: string) => {
      const url = previewByPath(path)?.url
      if (url) {
        const response = await fetch(url)
        if (!response.ok) throw new Error(`${response.status} for ${path}`)
        return new Uint8Array(await response.arrayBuffer())
      }
      // a CSV file that is edited in the project
      await projectSnapshot.refresh()
      const contents = projectSnapshot.getDocContents(path)
      if (contents === null) throw new Error(`no text in ${path}`)
      return new TextEncoder().encode(contents)
    },
    [previewByPath, projectSnapshot]
  )

  return (
    <Suspense fallback={null}>
      <ExcelTableDialog
        hasPreamble={open.hasPreamble}
        documentText={text}
        page={page}
        projectFiles={files}
        readProjectFile={readFile}
        onInsert={onInsert}
        onCancel={onCancel}
      />
    </Suspense>
  )
}
