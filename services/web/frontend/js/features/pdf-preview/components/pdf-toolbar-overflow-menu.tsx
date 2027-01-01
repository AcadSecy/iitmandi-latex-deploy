import { useCallback, useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import OLButton from '@/shared/components/ol/ol-button'
import OLBadge from '@/shared/components/ol/ol-badge'
import OLOverlay from '@/shared/components/ol/ol-overlay'
import OLPopover from '@/shared/components/ol/ol-popover'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import { useProjectContext } from '@/shared/context/project-context'
import { useEditorAnalytics } from '@/shared/hooks/use-editor-analytics'
import * as eventTracking from '@/infrastructure/event-tracking'
import { isSmallDevice } from '@/infrastructure/event-tracking'
import { usePdfToolbarContext } from './pdf-preview-provider'
import PdfPageNumberControl from './pdf-page-number-control'
import PdfZoomButtons from './pdf-zoom-buttons'
import PdfZoomDropdown from './pdf-zoom-dropdown'
import { fitViewportHeightModifier } from '@/features/ide-react/components/toolbar/mobile-toolbar-actions'
import type { PdfToolbarMode } from '../util/pdf-toolbar-layout'

type PdfToolbarOverflowMenuProps = {
  mode: Exclude<PdfToolbarMode, 'full'>
}

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), a[href]:not([aria-disabled="true"]), input:not(:disabled)'

const overflowPopperConfig = { modifiers: [fitViewportHeightModifier] }

// Single overflow menu for compact and narrow PDF toolbars. Holds Logs,
// Download PDF, Bookmarks, Invert colors (dark theme), page controls, zoom
// buttons, and (in narrow mode) the zoom dropdown.
export default function PdfToolbarOverflowMenu({
  mode,
}: PdfToolbarOverflowMenuProps) {
  const { t } = useTranslation()
  const { logEntries, toggleLogs, showLogs, pdfDownloadUrl } =
    useCompileContext()
  const { viewerControls, overflowTriggerRef } = usePdfToolbarContext()
  const { sendEvent } = useEditorAnalytics()
  const { projectId } = useProjectContext()

  const popoverId = useId()
  const statusId = useId()
  const [popoverOpen, setPopoverOpen] = useState(false)

  const errorCount = logEntries?.errors?.length ?? 0
  const warningCount = logEntries?.warnings?.length ?? 0
  const totalCount = errorCount + warningCount

  const closePopover = useCallback(
    (restoreFocus: boolean) => {
      setPopoverOpen(false)
      if (restoreFocus) {
        overflowTriggerRef.current?.focus()
      }
    },
    [overflowTriggerRef]
  )

  useEffect(() => {
    if (!popoverOpen) {
      return
    }
    const getPopoverElement = () => document.getElementById(popoverId)
    const firstFocusable =
      getPopoverElement()?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)
    firstFocusable?.focus()

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null
      if (
        target &&
        !getPopoverElement()?.contains(target) &&
        !overflowTriggerRef.current?.contains(target)
      ) {
        closePopover(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return
      }
      // Let an open zoom dropdown handle Escape first instead of closing both.
      if (getPopoverElement()?.querySelector('.dropdown-menu.show')) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      closePopover(true)
    }

    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [popoverOpen, popoverId, closePopover, overflowTriggerRef])

  const handleTriggerClick = useCallback(() => {
    setPopoverOpen(open => !open)
  }, [])

  const handleLogsClick = useCallback(() => {
    if (!showLogs) {
      eventTracking.sendMB('logs-click')
    }
    closePopover(false)
    toggleLogs()
  }, [showLogs, toggleLogs, closePopover])

  const handleDownloadClick = useCallback(
    (e: React.MouseEvent) => {
      if (!pdfDownloadUrl) {
        e.preventDefault()
        return
      }
      sendEvent('download-pdf-button-click', {
        projectId,
        location: 'pdf-preview',
        isSmallDevice,
      })
      closePopover(true)
    },
    [pdfDownloadUrl, projectId, sendEvent, closePopover]
  )

  const handleBookmarksClick = useCallback(() => {
    const closing = Boolean(viewerControls?.bookmarksOpen)
    viewerControls?.toggleBookmarks()
    closePopover(closing)
  }, [viewerControls, closePopover])

  const handleSearchClick = useCallback(() => {
    const closing = Boolean(viewerControls?.searchOpen)
    viewerControls?.toggleSearch?.()
    closePopover(closing)
  }, [viewerControls, closePopover])

  const handleInvertColorsClick = useCallback(() => {
    viewerControls?.toggleDarkMode()
  }, [viewerControls])

  const invertLabel = viewerControls?.darkModePdf
    ? t('showing_pdf_preview_with_inverted_colors')
    : t('invert_pdf_preview_colors')

  const issueSummary =
    totalCount > 0
      ? [
          errorCount > 0 ? `${t('errors')}: ${errorCount}` : null,
          warningCount > 0 ? `${t('warnings')}: ${warningCount}` : null,
        ]
          .filter(Boolean)
          .join(', ')
      : ''

  return (
    <>
      <OLTooltip
        id="pdf-toolbar-overflow-tooltip"
        description={t('view_options')}
        hidden={popoverOpen}
        overlayProps={{ placement: 'bottom' }}
      >
        <OLButton
          variant="ghost"
          className="pdf-toolbar-btn pdfjs-toolbar-popover-button pdf-toolbar-overflow-button"
          onClick={handleTriggerClick}
          ref={overflowTriggerRef}
          aria-label={t('view_options')}
          aria-expanded={popoverOpen}
          aria-controls={popoverOpen ? popoverId : undefined}
          aria-describedby={totalCount > 0 ? statusId : undefined}
        >
          <MaterialIcon type="more_horiz" />
          {totalCount > 0 && (
            <>
              <OLBadge
                bg={errorCount === 0 ? 'warning' : 'danger'}
                aria-hidden="true"
              >
                {totalCount}
              </OLBadge>
              <span id={statusId} className="visually-hidden">
                {issueSummary}
              </span>
            </>
          )}
        </OLButton>
      </OLTooltip>

      <OLOverlay
        show={popoverOpen}
        target={overflowTriggerRef.current}
        placement="bottom-end"
        containerPadding={4}
        popperConfig={overflowPopperConfig}
        transition
      >
        <OLPopover
          className="pdfjs-toolbar-popover pdf-toolbar-overflow-popover"
          id={popoverId}
          role="dialog"
          aria-label={t('view_options')}
          tabIndex={-1}
        >
          <div className="pdf-toolbar-overflow-actions">
            <OLButton
              variant="ghost"
              className="pdf-toolbar-overflow-item"
              onClick={handleLogsClick}
            >
              <MaterialIcon type="description" />
              <span>{t('logs_and_output_files')}</span>
              {totalCount > 0 && (
                <OLBadge bg={errorCount === 0 ? 'warning' : 'danger'}>
                  {totalCount}
                </OLBadge>
              )}
            </OLButton>
            <OLButton
              variant="ghost"
              className="pdf-toolbar-overflow-item"
              draggable={false}
              disabled={!pdfDownloadUrl}
              download={pdfDownloadUrl ? true : undefined}
              href={pdfDownloadUrl || undefined}
              target={pdfDownloadUrl ? '_blank' : undefined}
              rel={pdfDownloadUrl ? 'noopener noreferrer' : undefined}
              style={{ pointerEvents: 'auto' }}
              onClick={handleDownloadClick}
            >
              <MaterialIcon type="download" />
              <span>{t('download_pdf')}</span>
            </OLButton>
            {viewerControls?.toggleSearch && (
              <OLButton
                variant="ghost"
                active={viewerControls.searchOpen}
                aria-expanded={Boolean(viewerControls.searchOpen)}
                aria-controls={
                  viewerControls.searchOpen
                    ? viewerControls.searchBarId
                    : undefined
                }
                className="pdf-toolbar-overflow-item"
                onClick={handleSearchClick}
              >
                <MaterialIcon type="search" />
                <span>{t('pdf_search_open')}</span>
              </OLButton>
            )}
            {viewerControls?.hasBookmarks && (
              <OLButton
                variant="ghost"
                active={viewerControls.bookmarksOpen}
                aria-expanded={viewerControls.bookmarksOpen}
                aria-controls={
                  viewerControls.bookmarksOpen
                    ? viewerControls.bookmarksPanelId
                    : undefined
                }
                className="pdf-toolbar-overflow-item"
                onClick={handleBookmarksClick}
              >
                <MaterialIcon type="bookmarks" />
                <span>{t('pdf_bookmarks')}</span>
              </OLButton>
            )}
            {viewerControls?.canInvertColors && (
              <OLButton
                variant="ghost"
                active={viewerControls.darkModePdf}
                aria-pressed={viewerControls.darkModePdf}
                className="pdf-toolbar-overflow-item"
                onClick={handleInvertColorsClick}
              >
                <MaterialIcon type="invert_colors" />
                <span>{invertLabel}</span>
              </OLButton>
            )}
          </div>
          {viewerControls && (
            <div className="pdf-toolbar-overflow-controls">
              <PdfPageNumberControl
                setPage={viewerControls.setPage}
                page={viewerControls.page}
                totalPages={viewerControls.totalPages}
              />
              <div className="pdfjs-zoom-controls">
                <PdfZoomButtons setZoom={viewerControls.setZoom} />
                {mode === 'narrow' && (
                  <PdfZoomDropdown
                    requestPresentationMode={
                      viewerControls.requestPresentationMode
                    }
                    rawScale={viewerControls.rawScale}
                    setZoom={viewerControls.setZoom}
                    savePageImage={viewerControls.savePageImage}
                  />
                )}
              </div>
            </div>
          )}
        </OLPopover>
      </OLOverlay>
    </>
  )
}
