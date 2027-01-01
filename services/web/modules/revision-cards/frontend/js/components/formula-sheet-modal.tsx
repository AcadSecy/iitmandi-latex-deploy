import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import { useProjectContext } from '@/shared/context/project-context'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { addSheetToProject } from '../add-sheet'
import { useNotes } from '../use-notes'
import { NotesDialogProps, NotesNotReady } from './revision-cards-modal'
import FormulaSheet from './formula-sheet'
import '../../stylesheets/revision-cards.scss'

/** All displayed equations of the project, and a sheet with the chosen ones */
export default function FormulaSheetModal({
  onClose,
  onShowInNotes,
}: NotesDialogProps) {
  const { t } = useTranslation()
  const { projectId, name } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const { write } = usePermissionsContext()
  const [state, reload] = useNotes()
  // the buttons of the sheet go in the footer of the dialog
  const [footer, setFooter] = useState<HTMLElement | null>(null)

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onClose}
      id="formula-sheet-modal"
      dialogClassName="formula-sheet-dialog"
      fullscreen="sm-down"
      scrollable
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('formula_sheet')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {state.status === 'ready' ? (
          <FormulaSheet
            notes={state.notes}
            title={name}
            footer={footer}
            onAdd={
              write
                ? code => addSheetToProject(projectId, fileTreeData, code)
                : undefined
            }
            onShowInNotes={onShowInNotes}
          />
        ) : (
          <NotesNotReady failed={state.status === 'failed'} onRetry={reload} />
        )}
      </OLModalBody>
      <OLModalFooter>
        {/* on a phone the cross at the top is enough */}
        <div className="d-none d-sm-block">
          <OLButton variant="secondary" onClick={onClose}>
            {t('close')}
          </OLButton>
        </div>
        <div ref={setFooter} className="formula-sheet-actions" />
      </OLModalFooter>
    </OLModal>
  )
}
