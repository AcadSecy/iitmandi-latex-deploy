import { useTranslation } from 'react-i18next'
import { useContext } from 'react'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import MaterialIcon from '@/shared/components/material-icon'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { useAskAi } from '../use-ask-ai'
import { captureSelection } from '../selection-target'

// Review an explicitly selected excerpt. Readers can ask for an explanation;
// only writers can request an applicable replacement.
function AskAiToolbarButton() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const { settings, ask, modal } = useAskAi()
  const permissions = useContext(PermissionsContext)

  if (!settings) return null

  const askAboutSelection = () => {
    const target = captureSelection(view)
    ask(
      target.text,
      // a managed service suggests a replacement for a selection
      permissions?.write || !settings.managed ? 'selection' : 'error',
      permissions?.write ? target : undefined
    )
  }

  return (
    <>
      <OLTooltip
        id="ask-ai-toolbar-button"
        description={
          <>
            <div>{t('ask_ai')}</div>
            <div>{t('ask_ai_tooltip', { name: settings.name })}</div>
          </>
        }
        overlayProps={{ placement: 'bottom' }}
      >
        <button
          type="button"
          className="ol-cm-toolbar-button"
          aria-label={t('ask_ai')}
          // keeps the selection in the editor
          onMouseDown={event => event.preventDefault()}
          onClick={askAboutSelection}
        >
          <MaterialIcon type="auto_awesome" />
        </button>
      </OLTooltip>
      {modal}
    </>
  )
}

export default AskAiToolbarButton
