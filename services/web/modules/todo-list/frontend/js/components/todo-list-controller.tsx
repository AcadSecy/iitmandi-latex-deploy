import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { useProjectContext } from '@/shared/context/project-context'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import { useProjectReader } from '../use-project-reader'
import BackToWindow from './back-to-window'

const TodoListModal = lazy(() => retryImport(() => import('./todo-list-modal')))

export const TODO_LIST_COMMAND = 'todo-list'

// Beside the code editor, so that it also opens for readers and next to the
// PDF
function TodoList() {
  const { t } = useTranslation()
  const { name } = useProjectContext()
  const title = t('toolbox_todo_list')
  const { open, show, close, isAway, stay, load, openPlace } = useProjectReader(
    TODO_LIST_COMMAND,
    title
  )
  if (open) {
    return (
      <DialogGuard tool="todo-list" title={title} onClose={close}>
        <Suspense fallback={null}>
          <TodoListModal
            projectName={name}
            load={load}
            openPlace={openPlace}
            onClose={close}
          />
        </Suspense>
      </DialogGuard>
    )
  }
  return isAway ? (
    <BackToWindow label={t('todo_list_back')} onBack={show} onHide={stay} />
  ) : null
}

export default function TodoListController() {
  // Visitors with a read-only link may not read the project's history, which
  // the texts of all files come from (as in the word count)
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('todo-list') && canRead ? <TodoList /> : null
}
