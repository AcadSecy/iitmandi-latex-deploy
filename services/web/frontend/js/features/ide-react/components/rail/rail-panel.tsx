import { Panel } from 'react-resizable-panels'
import {
  RailTabKey,
  useRailContext,
} from '@/features/ide-react/context/rail-context'
import classNames from 'classnames'
import { useCallback, useMemo } from 'react'
import usePreviousValue from '@/shared/hooks/use-previous-value'
import { HistorySidebar } from '@/features/ide-react/components/history-sidebar'
import { Tab } from 'react-bootstrap'
import { RailElement } from '@/features/ide-react/util/rail-types'
import { shouldIncludeElement } from '@/features/ide-react/util/rail-utils'

export function getRailPanelSizing(
  selectedTab: RailTabKey,
  isHistoryView: boolean
): { id: string; defaultSize: number; minSize: number } {
  if (isHistoryView) {
    return {
      id: 'ide-redesign-sidebar-panel-file-tree',
      defaultSize: 15,
      minSize: 5,
    }
  }
  return {
    id: `ide-redesign-sidebar-panel-${selectedTab}`,
    defaultSize:
      selectedTab === 'chat' ? 25 : selectedTab === 'workbench' ? 20 : 15,
    minSize: selectedTab === 'chat' ? 15 : 5,
  }
}

export default function RailPanel({
  isReviewPanelOpen,
  isHistoryView,
  railTabs,
  focusMode,
}: {
  isReviewPanelOpen: boolean
  isHistoryView: boolean
  railTabs: RailElement[]
  focusMode: boolean
}) {
  const { selectedTab, panelRef, handlePaneExpand, handlePaneCollapse } =
    useRailContext()

  const prevTab = usePreviousValue(selectedTab)

  const tabHasChanged = useMemo(() => {
    return prevTab !== selectedTab
  }, [prevTab, selectedTab])

  const onCollapse = useCallback(() => {
    if (!tabHasChanged) {
      handlePaneCollapse()
    }
  }, [tabHasChanged, handlePaneCollapse])

  const panelSizing = getRailPanelSizing(selectedTab, isHistoryView)

  return (
    <Panel
      id={panelSizing.id}
      className={classNames('mobile-files-panel', {
        hidden: isReviewPanelOpen || focusMode,
      })}
      order={1}
      defaultSize={panelSizing.defaultSize}
      minSize={panelSizing.minSize}
      maxSize={80}
      ref={panelRef}
      collapsible
      onCollapse={onCollapse}
      onExpand={handlePaneExpand}
    >
      {isHistoryView && <HistorySidebar />}
      <div
        className={classNames('ide-rail-content', {
          hidden: isHistoryView,
        })}
      >
        <Tab.Content className="ide-rail-tab-content">
          {railTabs
            .filter(shouldIncludeElement)
            .map(({ key, component, mountOnFirstLoad }) => (
              <Tab.Pane
                eventKey={key}
                key={key}
                mountOnEnter={!mountOnFirstLoad}
              >
                {component}
              </Tab.Pane>
            ))}
        </Tab.Content>
      </div>
    </Panel>
  )
}
