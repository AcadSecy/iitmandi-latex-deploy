import { useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { debugConsole } from '@/utils/debugging'
import type PDFJSWrapper from '../util/pdf-js-wrapper'
import { PdfBookmark } from '../util/pdf-outline'
import usePdfBookmarks from '../hooks/use-pdf-bookmarks'
import PDFToolbarButton from './pdf-toolbar-button'

type PdfBookmarksPanelProps = {
  id: string
  pdfJsWrapper: PDFJSWrapper
  onClose: () => void
}

export default function PdfBookmarksPanel({
  id,
  pdfJsWrapper,
  onClose,
}: PdfBookmarksPanelProps) {
  const { t } = useTranslation()
  const bookmarks = usePdfBookmarks(pdfJsWrapper)
  const panelRef = useRef<HTMLElement>(null)
  const titleId = `${id}-title`

  // move focus into the panel when it opens, so the next Tab reaches the list
  useEffect(() => {
    panelRef.current?.focus()
  }, [])

  useEffect(() => {
    const panel = panelRef.current
    if (!panel) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }

    panel.addEventListener('keydown', handleKeyDown)
    return () => panel.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const goToBookmark = useCallback(
    (bookmark: PdfBookmark) => {
      if (bookmark.dest === null) {
        return
      }

      pdfJsWrapper.goToDestination(bookmark.dest).catch(debugConsole.error)

      // on a narrow viewer the panel hides most of the page, so close it
      const panel = panelRef.current
      const viewer = panel?.parentElement
      if (panel && viewer && panel.offsetWidth > viewer.offsetWidth / 2) {
        onClose()
      }
    },
    [pdfJsWrapper, onClose]
  )

  return (
    <nav
      id={id}
      ref={panelRef}
      className="pdf-bookmarks-panel"
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <div className="pdf-bookmarks-panel-header d-flex align-items-center justify-content-between">
        <span id={titleId} className="fw-bold">
          {t('pdf_bookmarks')}
        </span>
        <PDFToolbarButton
          tooltipId={`${id}-close-tooltip`}
          icon="close"
          label={t('close')}
          onClick={onClose}
        />
      </div>
      <div className="pdf-bookmarks-panel-body">
        {bookmarks === null ? (
          <p className="pdf-bookmarks-message">{t('loading')}…</p>
        ) : bookmarks.length === 0 ? (
          <p className="pdf-bookmarks-message">{t('pdf_bookmarks_none')}</p>
        ) : (
          <PdfBookmarksList bookmarks={bookmarks} onSelect={goToBookmark} />
        )}
      </div>
    </nav>
  )
}

function PdfBookmarksList({
  bookmarks,
  onSelect,
}: {
  bookmarks: PdfBookmark[]
  onSelect: (bookmark: PdfBookmark) => void
}) {
  return (
    <ul className="pdf-bookmarks-list list-unstyled mb-0">
      {bookmarks.map(bookmark => (
        <li key={bookmark.id}>
          <button
            type="button"
            className="pdf-bookmarks-entry"
            disabled={bookmark.dest === null}
            onClick={() => onSelect(bookmark)}
          >
            {bookmark.title}
          </button>
          {bookmark.children.length > 0 && (
            <PdfBookmarksList
              bookmarks={bookmark.children}
              onSelect={onSelect}
            />
          )}
        </li>
      ))}
    </ul>
  )
}
