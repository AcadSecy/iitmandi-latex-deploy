import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isolateHistory } from '@codemirror/commands'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { useInsertTool } from '../../../../editor-toolbox/frontend/js/use-insert-tool'
import { lineChanges } from '../../../../page-setup/frontend/js/preamble'

const QuestionPaperModal = lazy(() =>
  retryImport(() => import('./question-paper-modal'))
)
const PaperAdded = lazy(() => retryImport(() => import('./paper-added')))

// Rendered inside the editor: the tool Question paper
function QuestionPaper() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const { write } = usePermissionsContext()
  const { open, close } = useInsertTool({
    tool: 'question-paper',
    command: 'question-paper',
    label: 'toolbox_question_paper',
    menuLabel: 'toolbox_question_paper',
  })
  // the new file, until it is open
  const [added, setAdded] = useState<string | null>(null)
  const closeAdded = useCallback(() => setAdded(null), [])

  const editor = useMemo(
    () => ({
      text: () => view.state.doc.toString(),
      /** False when the text is not the one that was read any more */
      replace: (before: string, after: string) => {
        if (
          view.state.readOnly ||
          !view.dom.isConnected ||
          view.state.doc.toString() !== before
        ) {
          return false
        }
        view.dispatch({
          changes: lineChanges(before, after),
          selection: { anchor: 0 },
          scrollIntoView: true,
          annotations: isolateHistory.of('full'),
          userEvent: 'input.question-paper',
        })
        return true
      },
    }),
    [view]
  )

  if (added) {
    return (
      <DialogGuard
        tool="question-paper"
        title={t('toolbox_question_paper')}
        onClose={closeAdded}
      >
        <Suspense fallback={null}>
          <PaperAdded path={added} onClose={closeAdded} />
        </Suspense>
      </DialogGuard>
    )
  }
  if (!open) return null
  return (
    <DialogGuard
      tool="question-paper"
      title={t('toolbox_question_paper')}
      onClose={close}
    >
      <Suspense fallback={null}>
        <QuestionPaperModal
          editor={editor}
          canAddFile={write}
          onAdded={path => {
            close()
            setAdded(path)
          }}
          onClose={close}
        />
      </Suspense>
    </DialogGuard>
  )
}

export default function QuestionPaperController() {
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return canRead ? <QuestionPaper /> : null
}
