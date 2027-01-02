import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import '../../stylesheets/question-paper.scss'

/** Opens the new file as soon as the file tree has it, and offers its PDF */
export default function PaperAdded({
  path,
  onClose,
}: {
  path: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { findEntityByPath } = useFileTreePathContext()
  const { openDocWithId } = useEditorManagerContext()
  const { currentDocument, currentDocumentId } = useEditorOpenDocContext()
  const { startCompile, compiling } = useDetachCompileContext()
  const found = findEntityByPath(path)
  const id = found?.type === 'doc' ? found.entity._id : null
  const opened = useRef(false)
  useEffect(() => {
    if (!id || opened.current) return
    opened.current = true
    openDocWithId(id)
  }, [id, openDocWithId])
  // the compile takes the open file, so that one has to be the paper
  const isOpen =
    id !== null &&
    currentDocumentId === id &&
    currentDocument?.doc_id === currentDocumentId

  return (
    <OLModal
      show
      themed
      onHide={onClose}
      id="question-paper-added"
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_question_paper')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody tabIndex={-1} className="question-paper-added">
        <CheckCircle size={48} weight="duotone" aria-hidden />
        <h3>{t('question_paper_ready', { name: path })}</h3>
        <ul>
          <li>{t('question_paper_ready_others')}</li>
          <li>{t('question_paper_ready_change')}</li>
          <li>{t('question_paper_ready_solutions')}</li>
        </ul>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onClose}>
          {t('question_paper_look_first')}
        </OLButton>
        <OLButton
          variant="primary"
          disabled={!isOpen || compiling}
          onClick={() => {
            startCompile()
            onClose()
          }}
        >
          {t('question_paper_compile')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
