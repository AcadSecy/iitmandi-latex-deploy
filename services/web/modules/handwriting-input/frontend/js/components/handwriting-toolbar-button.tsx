import { useTranslation } from 'react-i18next'
import { language } from '@codemirror/language'
import { useCodeMirrorStateContext } from '@/features/source-editor/components/codemirror-context'
import { ToolbarButton } from '@/features/source-editor/components/toolbar/toolbar-button'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import getMeta from '@/utils/meta'
import { OPEN_HANDWRITING_EVENT } from './handwriting-controller'

export const overflowGroupId = 'group-handwriting'

const openPanel = () => {
  window.dispatchEvent(new CustomEvent(OPEN_HANDWRITING_EVENT))
}

// Editor toolbar button that opens the handwriting panel (pilot, off unless
// the server enables it)
function HandwritingToolbarButton() {
  const { t } = useTranslation()
  const state = useCodeMirrorStateContext()
  const { write } = usePermissionsContext()
  // a reviewer can edit, but the panel does not open for one
  if (!write) return null
  if (!getMeta('ol-ExposedSettings').handwritingEnabled) return null
  if (state.facet(language)?.name !== 'latex') return null

  return (
    <div
      role="group"
      className="ol-cm-toolbar-button-group"
      data-overflow={overflowGroupId}
      aria-label={t('handwriting_to_latex')}
    >
      <ToolbarButton
        id="toolbar-handwriting"
        label={t('handwriting_to_latex')}
        command={openPanel}
        icon="draw"
      />
    </div>
  )
}

export default HandwritingToolbarButton
