import { memo, useCallback, useEffect, useId, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import PdfPageNumberControl from './pdf-page-number-control'
import PdfZoomButtons from './pdf-zoom-buttons'
import PdfZoomDropdown from './pdf-zoom-dropdown'
import PdfViewerControlsMenuButton from './pdf-viewer-controls-menu-button'
import { useDetachCompileContext as useCompileContext } from '../../../shared/context/detach-compile-context'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useTranslation } from 'react-i18next'
import { useLayoutContext } from '@/shared/context/layout-context'
import { PdfHybridThemeButton } from './pdf-hybrid-theme-button'
import PdfBookmarksButton from './pdf-bookmarks-button'
import PdfBookmarksPanel from './pdf-bookmarks-panel'
import PdfSearchButton from './pdf-search-button'
import { usePdfToolbarContext } from './pdf-preview-provider'
import type PDFJSWrapper from '../util/pdf-js-wrapper'

type PdfViewerControlsToolbarProps = {
  requestPresentationMode: () => void
  setZoom: (zoom: string) => void
  rawScale: number
  setPage: (page: number) => void
  page: number
  totalPages: number
  pdfContainer?: HTMLDivElement
  savePageImage?: (dpi: number) => void
  pdfJsWrapper?: PDFJSWrapper | null
  searchBarId?: string
  searchOpen?: boolean
  /** Left out when the search is switched off */
  onOpenSearch?: () => void
  onCloseSearch?: () => void
}

function PdfViewerControlsToolbar({
  requestPresentationMode,
  setZoom,
  rawScale,
  setPage,
  page,
  totalPages,
  pdfContainer,
  savePageImage,
  pdfJsWrapper,
  searchBarId,
  searchOpen = false,
  onOpenSearch,
  onCloseSearch,
}: PdfViewerControlsToolbarProps) {
  const { t } = useTranslation()
  const {
    showLogs,
    activeOverallTheme,
    pdfViewer,
    darkModePdf,
    setDarkModePdf,
  } = useCompileContext()
  const {
    toolbarMode,
    useSmallControls,
    controlsContainer,
    overflowTriggerRef,
    setViewerControls,
  } = usePdfToolbarContext()
  const [bookmarksOpen, setBookmarksOpen] = useState(false)
  const bookmarksPanelId = useId()

  useEffect(() => {
    if (!pdfJsWrapper) {
      setBookmarksOpen(false)
    }
  }, [pdfJsWrapper])

  const toggleBookmarks = useCallback(
    () => setBookmarksOpen(value => !value),
    []
  )
  const closeBookmarks = useCallback(() => {
    setBookmarksOpen(false)
    if (toolbarMode !== 'full') {
      overflowTriggerRef.current?.focus()
    }
  }, [overflowTriggerRef, toolbarMode])
  const toggleSearch = useMemo(
    () => onOpenSearch && (searchOpen ? onCloseSearch : onOpenSearch),
    [onCloseSearch, onOpenSearch, searchOpen]
  )
  const toggleDarkMode = useCallback(
    () => setDarkModePdf(!darkModePdf),
    [darkModePdf, setDarkModePdf]
  )
  const canInvertColors = activeOverallTheme === 'dark' && pdfViewer === 'pdfjs'

  const { view: ideView, pdfLayout } = useLayoutContext()
  const editorOnly = ideView !== 'pdf' && pdfLayout === 'flat'

  const overflowState = useMemo(
    () => ({
      hasBookmarks: Boolean(pdfJsWrapper),
      bookmarksOpen,
      bookmarksPanelId,
      toggleBookmarks,
      searchBarId,
      searchOpen,
      toggleSearch,
      canInvertColors,
      darkModePdf: Boolean(darkModePdf),
      toggleDarkMode,
      requestPresentationMode,
      setZoom,
      rawScale,
      setPage,
      page,
      totalPages,
      savePageImage,
    }),
    [
      pdfJsWrapper,
      bookmarksOpen,
      bookmarksPanelId,
      toggleBookmarks,
      searchBarId,
      searchOpen,
      toggleSearch,
      canInvertColors,
      darkModePdf,
      toggleDarkMode,
      requestPresentationMode,
      setZoom,
      rawScale,
      setPage,
      page,
      totalPages,
      savePageImage,
    ]
  )

  useEffect(() => {
    if (showLogs) {
      setViewerControls(null)
      return
    }
    setViewerControls(overflowState)
    return () => setViewerControls(null)
  }, [overflowState, setViewerControls, showLogs])

  useCommandProvider(() => {
    if (editorOnly) {
      return
    }

    return [
      {
        id: 'view-pdf-presentation-mode',
        label: t('presentation_mode'),
        handler: requestPresentationMode,
      },
      {
        id: 'view-pdf-zoom-in',
        label: t('zoom_in'),
        handler: () => setZoom('zoom-in'),
      },
      {
        id: 'view-pdf-zoom-out',
        label: t('zoom_out'),
        handler: () => setZoom('zoom-out'),
      },
      {
        id: 'view-pdf-fit-width',
        label: t('fit_to_width'),
        handler: () => setZoom('page-width'),
      },
      {
        id: 'view-pdf-fit-height',
        label: t('fit_to_height'),
        handler: () => setZoom('page-height'),
      },
    ]
  }, [t, requestPresentationMode, setZoom, editorOnly])

  if (!controlsContainer || showLogs) {
    return null
  }

  const viewerElement = pdfJsWrapper?.container.parentElement
  const bookmarksPanelPortal =
    toolbarMode !== 'full' &&
    bookmarksOpen &&
    pdfJsWrapper &&
    viewerElement &&
    createPortal(
      <PdfBookmarksPanel
        id={bookmarksPanelId}
        pdfJsWrapper={pdfJsWrapper}
        onClose={closeBookmarks}
      />,
      viewerElement
    )

  if (toolbarMode === 'narrow') {
    return <>{bookmarksPanelPortal}</>
  }

  if (toolbarMode === 'compact') {
    return (
      <>
        {createPortal(
          <div className="pdfjs-viewer-controls">
            <PdfZoomDropdown
              requestPresentationMode={requestPresentationMode}
              rawScale={rawScale}
              setZoom={setZoom}
              savePageImage={savePageImage}
            />
          </div>,
          controlsContainer
        )}
        {bookmarksPanelPortal}
      </>
    )
  }

  const InnerControlsComponent = useSmallControls
    ? PdfViewerControlsToolbarSmall
    : PdfViewerControlsToolbarFull

  return createPortal(
    <div className="pdfjs-viewer-controls">
      {pdfJsWrapper && (
        <PdfBookmarksButton
          pdfJsWrapper={pdfJsWrapper}
          panelId={bookmarksPanelId}
          open={bookmarksOpen}
          onToggle={toggleBookmarks}
          onClose={closeBookmarks}
        />
      )}
      {toggleSearch && (
        <PdfSearchButton
          open={searchOpen}
          barId={searchBarId}
          onToggle={toggleSearch}
        />
      )}
      <InnerControlsComponent
        requestPresentationMode={requestPresentationMode}
        setZoom={setZoom}
        rawScale={rawScale}
        setPage={setPage}
        page={page}
        totalPages={totalPages}
        pdfContainer={pdfContainer}
        savePageImage={savePageImage}
      />
    </div>,
    controlsContainer
  )
}

type InnerControlsProps = {
  requestPresentationMode: () => void
  setZoom: (zoom: string) => void
  rawScale: number
  setPage: (page: number) => void
  page: number
  totalPages: number
  // eslint-disable-next-line react/no-unused-prop-types
  pdfContainer?: HTMLDivElement
  savePageImage?: (dpi: number) => void
}

function PdfViewerControlsToolbarFull({
  requestPresentationMode,
  setZoom,
  rawScale,
  setPage,
  page,
  totalPages,
  savePageImage,
}: InnerControlsProps) {
  return (
    <>
      <PdfHybridThemeButton />
      <PdfPageNumberControl
        setPage={setPage}
        page={page}
        totalPages={totalPages}
      />
      <div className="pdfjs-zoom-controls">
        <PdfZoomButtons setZoom={setZoom} />
        <PdfZoomDropdown
          requestPresentationMode={requestPresentationMode}
          rawScale={rawScale}
          setZoom={setZoom}
          savePageImage={savePageImage}
        />
      </div>
    </>
  )
}

function PdfViewerControlsToolbarSmall({
  requestPresentationMode,
  setZoom,
  rawScale,
  setPage,
  page,
  totalPages,
  pdfContainer,
  savePageImage,
}: InnerControlsProps) {
  return (
    <div className="pdfjs-viewer-controls-small">
      <PdfHybridThemeButton />
      <PdfZoomDropdown
        requestPresentationMode={requestPresentationMode}
        rawScale={rawScale}
        setZoom={setZoom}
        savePageImage={savePageImage}
      />
      <PdfViewerControlsMenuButton
        setZoom={setZoom}
        setPage={setPage}
        page={page}
        totalPages={totalPages}
        pdfContainer={pdfContainer}
      />
    </div>
  )
}

export default memo(PdfViewerControlsToolbar)
