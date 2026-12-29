import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api'
import OLButton from '@/shared/components/ol/ol-button'
import type PDFJSWrapper from '../util/pdf-js-wrapper'
import PresenterWindow from './presenter-window'
import {
  OPEN_PRESENTER_VIEW_EVENT,
  type OpenedPresenterWindow,
  openPresenterWindow,
  presenterActionForKey,
} from '../util/presenter-view'

type PresenterViewProps = {
  pdfJsWrapper: PDFJSWrapper | null | undefined
  page: number | null
  totalPages: number | null
  setPage: (page: number) => void
  requestPresentationMode: () => void
}

// Whether the PDF viewer is in presentation mode (full screen)
function isPresenting(pdfJsWrapper: PDFJSWrapper | null | undefined) {
  const target = pdfJsWrapper?.container.parentElement
  return Boolean(target) && document.fullscreenElement === target
}

function usePresenting(pdfJsWrapper: PDFJSWrapper | null | undefined) {
  const [presenting, setPresenting] = useState(false)

  useEffect(() => {
    const updatePresenting = () => {
      setPresenting(isPresenting(pdfJsWrapper))
    }

    updatePresenting()
    document.addEventListener('fullscreenchange', updatePresenting)
    return () => {
      document.removeEventListener('fullscreenchange', updatePresenting)
    }
  }, [pdfJsWrapper])

  return presenting
}

// The PDF document on show, updated after each compile
function useViewerDocument(pdfJsWrapper: PDFJSWrapper | null | undefined) {
  const [pdfDocument, setPdfDocument] = useState<PDFDocumentProxy | null>(null)

  useEffect(() => {
    if (!pdfJsWrapper) {
      return
    }

    const updateDocument = () => {
      setPdfDocument(pdfJsWrapper.viewer.pdfDocument ?? null)
    }
    const clearDocument = () => {
      setPdfDocument(null)
    }

    updateDocument()
    pdfJsWrapper.eventBus.on('pagesinit', updateDocument)
    pdfJsWrapper.eventBus.on('pagesdestroy', clearDocument)
    return () => {
      pdfJsWrapper.eventBus.off('pagesinit', updateDocument)
      pdfJsWrapper.eventBus.off('pagesdestroy', clearDocument)
    }
  }, [pdfJsWrapper])

  return pdfDocument
}

// The presenter view: opened from presentation mode with P, or from the PDF
// viewer's menu. Its window shows the current and next slide and a clock; the
// main window keeps showing the slides to the audience, and B blanks them.
export default function PresenterView({
  pdfJsWrapper,
  page,
  totalPages,
  setPage,
  requestPresentationMode,
}: PresenterViewProps) {
  const { t } = useTranslation()
  const presenting = usePresenting(pdfJsWrapper)
  const pdfDocument = useViewerDocument(pdfJsWrapper)

  const [presenterWindow, setPresenterWindow] =
    useState<OpenedPresenterWindow | null>(null)
  const [blank, setBlank] = useState(false)
  const [blocked, setBlocked] = useState(false)

  // Browsers leave full screen when a page opens a new window, so a session
  // only ends with full screen once the slides went full screen after the
  // presenter window opened.
  const enteredFullscreenRef = useRef(false)
  const presentingRef = useRef(presenting)

  // the open window, known at once to the key listeners
  const presenterWindowRef = useRef<OpenedPresenterWindow | null>(null)
  useLayoutEffect(() => {
    presenterWindowRef.current = presenterWindow
  }, [presenterWindow])

  const openPresenterView = useCallback(() => {
    const current = presenterWindowRef.current
    if (current && !current.popup.closed) {
      current.popup.focus()
      return
    }

    const opened = openPresenterWindow(t('presenter_view'))
    presenterWindowRef.current = opened
    setBlocked(!opened)
    if (opened) {
      enteredFullscreenRef.current = false
      // full screen as it is now, even if that has not been rendered yet, so
      // that only a later return to full screen counts as entering it
      presentingRef.current = isPresenting(pdfJsWrapper)
      setBlank(false)
      setPresenterWindow(opened)
    }
  }, [t, pdfJsWrapper])

  const closePresenterView = useCallback(() => {
    presenterWindow?.popup.close()
    setPresenterWindow(null)
    setBlank(false)
  }, [presenterWindow])

  const toggleBlank = useCallback(() => {
    setBlank(value => !value)
  }, [])

  // the menu item in the PDF viewer's toolbar
  useEffect(() => {
    window.addEventListener(OPEN_PRESENTER_VIEW_EVENT, openPresenterView)
    return () => {
      window.removeEventListener(OPEN_PRESENTER_VIEW_EVENT, openPresenterView)
    }
  }, [openPresenterView])

  // P and B in presentation mode. The arrow keys stay with presentation mode,
  // and the presenter window follows the page number.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isPresenting(pdfJsWrapper)) {
        return
      }

      const action = presenterActionForKey(event)
      if (action === 'open') {
        openPresenterView()
      } else if (action === 'toggle-blank' && presenterWindowRef.current) {
        toggleBlank()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [pdfJsWrapper, openPresenterView, toggleBlank])

  // notice when the presenter window is closed, and close it with this page
  useEffect(() => {
    if (!presenterWindow) {
      return
    }

    const { popup } = presenterWindow
    const closePopup = () => popup.close()

    const checkClosed = window.setInterval(() => {
      if (popup.closed) {
        setPresenterWindow(null)
        setBlank(false)
      }
    }, 500)

    window.addEventListener('pagehide', closePopup)
    return () => {
      window.clearInterval(checkClosed)
      window.removeEventListener('pagehide', closePopup)
      closePopup()
    }
  }, [presenterWindow])

  // close the presenter view when presentation mode ends
  useEffect(() => {
    const wasPresenting = presentingRef.current
    presentingRef.current = presenting

    if (!presenterWindow || wasPresenting === presenting) {
      return
    }

    if (presenting) {
      enteredFullscreenRef.current = true
    } else if (enteredFullscreenRef.current) {
      closePresenterView()
    }
  }, [presenting, presenterWindow, closePresenterView])

  return (
    <>
      {presenterWindow && blank && (
        <div
          className="position-absolute top-0 start-0 w-100 h-100 bg-black"
          style={{ zIndex: 10 }}
          data-testid="presenter-view-blank"
          aria-hidden="true"
        />
      )}

      {presenterWindow && !presenting && (
        <div className="pdf-partial-banner-container" style={{ zIndex: 11 }}>
          <div className="pdf-partial-banner" role="status">
            {t('presenter_view_is_open')}
            <OLButton
              variant="link"
              size="sm"
              onClick={() => requestPresentationMode()}
            >
              {t('show_slides_full_screen')}
            </OLButton>
          </div>
        </div>
      )}

      {blocked && (
        <div className="pdf-partial-banner-container" style={{ zIndex: 11 }}>
          <div className="pdf-partial-banner" role="alert">
            {t('presenter_view_blocked')}
            <OLButton
              variant="link"
              size="sm"
              onClick={event => {
                // a click in presentation mode would also turn the page
                event.stopPropagation()
                setBlocked(false)
              }}
            >
              {t('close')}
            </OLButton>
          </div>
        </div>
      )}

      {presenterWindow &&
        createPortal(
          <PresenterWindow
            popup={presenterWindow.popup}
            pdfDocument={pdfDocument}
            page={page}
            totalPages={totalPages}
            setPage={setPage}
            blank={blank}
            toggleBlank={toggleBlank}
          />,
          presenterWindow.container
        )}
    </>
  )
}
