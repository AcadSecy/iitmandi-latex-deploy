import { useTranslation } from 'react-i18next'
import { language } from '@codemirror/language'
import { useCodeMirrorStateContext } from '@/features/source-editor/components/codemirror-context'
import { ToolbarButton } from '@/features/source-editor/components/toolbar/toolbar-button'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { openEquationEditor } from '../events'

export const overflowGroupId = 'group-equation-editor'

const open = () => openEquationEditor()

// Editor toolbar button (sourceEditorToolbarButtonGroups) that opens the
// equation editor at the cursor
function EquationEditorToolbarButton() {
  const { t } = useTranslation()
  const state = useCodeMirrorStateContext()
  const { trackedWrite } = usePermissionsContext()
  if (state.facet(language)?.name !== 'latex' || !trackedWrite) return null

  return (
    <div
      role="group"
      className="ol-cm-toolbar-button-group"
      data-overflow={overflowGroupId}
      aria-label={t('equation_editor')}
    >
      <ToolbarButton
        id="toolbar-equation-editor"
        label={t('equation_editor')}
        command={open}
        icon="functions"
      />
    </div>
  )
}

export default EquationEditorToolbarButton
