import { Panel, PanelGroup } from 'react-resizable-panels'
import { ErrorBoundary } from 'react-error-boundary'
import classNames from 'classnames'
import { captureException } from '@/infrastructure/error-reporter'
import { HorizontalResizeHandle } from '@/features/ide-react/components/resize/horizontal-resize-handle'
import PdfPreview from '@/features/pdf-preview/components/pdf-preview'
import { RailLayout } from '../rail/rail'
import { Toolbar } from '../toolbar/toolbar'
import { HorizontalToggler } from '@/features/ide-react/components/resize/horizontal-toggler'
import { EditingPausedBanner } from '../toolbar/editing-paused-banner'
import { useTranslation } from 'react-i18next'
import { usePdfPane } from '@/features/ide-react/hooks/use-pdf-pane'
import { useLayoutContext } from '@/shared/context/layout-context'
import { useChatAvailable } from '@/features/chat/hooks/use-chat-available'
import { ElementType, useEffect, useState } from 'react'
import EditorPanel from '../editor/editor-panel'
import { useRailContext } from '../../context/rail-context'
import HistoryContainer from '@/features/ide-react/components/history-container'
import { DefaultSynctexControl } from '@/features/pdf-preview/components/detach-synctex-control'
import importOverleafModules from '../../../../../macros/import-overleaf-module.macro'
import MobilePaneSwitcher from './mobile-pane-switcher'
import MobileHistoryPaneSwitcher, {
  MobileHistoryPane,
} from './mobile-history-pane-switcher'
import { useMobileEditorLayout } from '../../hooks/use-mobile-editor-layout'
import { usePdfBelowEditor } from '../../hooks/use-pdf-below-editor'

const mainEditorLayoutPanels: Array<{
  import: { default: ElementType }
  path: string
}> = importOverleafModules('mainEditorLayoutPanels')

const mainEditorLayoutModalsModules: Array<{
  import: { default: ElementType }
  path: string
}> = importOverleafModules('mainEditorLayoutModals')

export default function MainLayout() {
  const [resizing, setResizing] = useState(false)
  const { resizing: railResizing } = useRailContext()
  const {
    togglePdfPane,
    handlePdfPaneExpand,
    handlePdfPaneCollapse,
    setPdfIsOpen: setIsPdfOpen,
    pdfIsOpen: isPdfOpen,
    pdfPanelRef,
  } = usePdfPane()
  const { view, pdfLayout } = useLayoutContext()
  const { pane, setPane, isMobile } = useMobileEditorLayout()
  const chatAvailable = useChatAvailable()
  const mobileLayout = isMobile && view !== 'history'
  const mobileHistoryLayout = isMobile && view === 'history'
  const editorAndPdf = usePdfBelowEditor({
    isMobile,
    pdfIsOpen: isPdfOpen,
    pdfPanelRef,
    onPdfPaneExpand: handlePdfPaneExpand,
    onPdfPaneCollapse: handlePdfPaneCollapse,
  })
  const [mobileHistoryPane, setMobileHistoryPane] =
    useState<MobileHistoryPane>('versions')

  useEffect(() => {
    if (view !== 'history') setMobileHistoryPane('versions')
  }, [view])

  const editorIsOpen =
    view === 'editor' || view === 'file' || pdfLayout === 'sideBySide'

  const { t } = useTranslation()

  return (
    <div
      className="ide-redesign-main"
      data-mobile-pane={mobileLayout ? pane : undefined}
      data-mobile-history-pane={
        mobileHistoryLayout ? mobileHistoryPane : undefined
      }
    >
      <Toolbar mobile={isMobile} />
      <EditingPausedBanner />
      {mobileLayout && (
        <MobilePaneSwitcher
          pane={pane}
          onSelect={setPane}
          showChat={chatAvailable}
        />
      )}
      {mobileHistoryLayout && (
        <MobileHistoryPaneSwitcher
          pane={mobileHistoryPane}
          onSelect={setMobileHistoryPane}
        />
      )}
      <div className="ide-redesign-body">
        <PanelGroup
          autoSaveId="ide-redesign-outer-layout"
          direction="horizontal"
          className={classNames('ide-redesign-inner', {
            'ide-panel-group-resizing': resizing || railResizing,
          })}
        >
          <RailLayout mobilePane={mobileLayout ? pane : undefined} />
          <Panel
            id="ide-redesign-editor-and-pdf-panel"
            className="mobile-editor-and-pdf-panel"
            order={2}
          >
            <HistoryContainer />
            <PanelGroup
              autoSaveId={editorAndPdf.autoSaveId}
              direction={editorAndPdf.direction}
              className={classNames({
                hidden: view === 'history',
                'ide-redesign-pdf-below-editor': editorAndPdf.belowEditor,
              })}
            >
              <Panel
                id={editorAndPdf.editorPanelId}
                order={1}
                className={classNames('mobile-code-panel', {
                  hidden: !editorIsOpen || view === 'history',
                })}
                minSize={5}
                defaultSize={50}
                tagName="section"
                aria-label={t('editor')}
              >
                <div className="ide-redesign-editor-container">
                  <EditorPanel />
                </div>
              </Panel>
              <HorizontalResizeHandle
                resizable={pdfLayout === 'sideBySide'}
                onDragging={setResizing}
                onDoubleClick={togglePdfPane}
                hitAreaMargins={{ coarse: 0, fine: 0 }}
                className={classNames({
                  hidden: !editorIsOpen,
                })}
              >
                <HorizontalToggler
                  id="ide-redesign-pdf-panel"
                  togglerType="east"
                  isOpen={isPdfOpen}
                  setIsOpen={setIsPdfOpen}
                  tooltipWhenOpen={t('tooltip_hide_pdf')}
                  tooltipWhenClosed={t('tooltip_show_pdf')}
                />
                {pdfLayout === 'sideBySide' && (
                  <div className="synctex-controls">
                    <DefaultSynctexControl />
                  </div>
                )}
              </HorizontalResizeHandle>
              <Panel
                collapsible
                className={classNames('ide-redesign-pdf-container', {
                  hidden: view === 'history',
                })}
                id={editorAndPdf.pdfPanelId}
                order={2}
                defaultSize={50}
                minSize={5}
                ref={pdfPanelRef}
                onExpand={editorAndPdf.onPdfPaneExpand}
                onCollapse={editorAndPdf.onPdfPaneCollapse}
                tagName="section"
                aria-label={t('pdf_preview')}
              >
                <PdfPreview />
                {pdfLayout === 'flat' && view === 'pdf' && (
                  <div className="synctex-controls" hidden>
                    <DefaultSynctexControl />
                  </div>
                )}
              </Panel>
            </PanelGroup>
          </Panel>
          {mainEditorLayoutPanels.map(
            ({ import: { default: Component }, path }, i) => {
              return <Component key={path} order={i + 3} />
            }
          )}
        </PanelGroup>
      </div>
      {mainEditorLayoutModalsModules.map(
        ({ import: { default: Component }, path }) => (
          <ErrorBoundary
            key={path}
            fallback={null}
            onError={error => {
              captureException(error, { tags: { handler: path } })
            }}
          >
            <Component />
          </ErrorBoundary>
        )
      )}
    </div>
  )
}
