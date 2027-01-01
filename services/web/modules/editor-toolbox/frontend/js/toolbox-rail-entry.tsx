import { lazy, Suspense } from 'react'
import i18n from 'i18next'
import { Toolbox } from '@phosphor-icons/react'
import { RailElement } from '@/features/ide-react/util/rail-types'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { ErrorBoundaryFallback } from '@/shared/components/error-boundary-fallback'
import { FullSizeLoadingSpinner } from '@/shared/components/loading-spinner'
import { retryImport } from '@/utils/retry-import'
import ToolboxDot from './components/toolbox-dot'
import { isToolOn } from './tool-switch'
import { TOOLBOX_TAB, toolboxTabRef } from './toolbox-tab'

// Its icons and words are a good part of the editor's size, so they load when
// the tab is first opened
const LazyToolboxPanel = lazy(() =>
  retryImport(() => import('./components/toolbox-panel'))
)

const ToolboxPanel = withErrorBoundary(
  () => (
    <Suspense fallback={<FullSizeLoadingSpinner delay={500} />}>
      <LazyToolboxPanel />
    </Suspense>
  ),
  () => <ErrorBoundaryFallback />
)

const ToolboxIcon: RailElement['icon'] = ({ open, title }) => (
  <Toolbox
    aria-label={title}
    className="ide-rail-tab-link-icon"
    width={20}
    height={32}
    weight={open ? 'fill' : 'regular'}
  />
)

// A tab in the editor's left rail. The rail reads the title on each render,
// after the translations have loaded.
const toolboxRailEntry: RailElement = {
  key: TOOLBOX_TAB,
  ref: toolboxTabRef,
  indicator: <ToolboxDot />,
  icon: ToolboxIcon,
  get title() {
    return i18n.t('toolbox')
  },
  component: <ToolboxPanel />,
  hide: () => !isToolOn('editor-toolbox'),
}

export default toolboxRailEntry
