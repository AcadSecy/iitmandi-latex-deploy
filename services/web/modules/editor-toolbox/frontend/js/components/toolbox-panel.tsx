import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import RailPanelHeader from '@/features/ide-react/components/rail/rail-panel-header'
import { useRailContext } from '@/features/ide-react/context/rail-context'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { ErrorBoundaryFallback } from '@/shared/components/error-boundary-fallback'
import { getMemory, remember } from '../memory'
import ToolboxContent from './toolbox-content'

/** Wide enough for two tiles side by side */
const GOOD_WIDTH = 330

function ToolboxPanel() {
  const { t } = useTranslation()
  const { panelRef } = useRailContext()

  // The rail opens narrow. The first time only, so that a width that somebody
  // sets by hand stays.
  useEffect(() => {
    if (getMemory().opened) return
    remember({ opened: true })
    const panel = panelRef.current
    const good = Math.min(35, (GOOD_WIDTH / window.innerWidth) * 100)
    if (panel && panel.getSize() < good) panel.resize(good)
  }, [panelRef])

  return (
    <div className="toolbox-panel">
      <RailPanelHeader title={t('toolbox')} />
      <ToolboxContent />
    </div>
  )
}

export default withErrorBoundary(ToolboxPanel, () => <ErrorBoundaryFallback />)
