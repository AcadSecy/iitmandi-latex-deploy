import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api'
import OLButton from '@/shared/components/ol/ol-button'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import useSlideImages from '../hooks/use-slide-images'
import {
  formatElapsedTime,
  nextSlideNumber,
  presenterActionForKey,
} from '../util/presenter-view'

type PresenterWindowProps = {
  popup: Window
  pdfDocument: PDFDocumentProxy | null
  page: number | null
  totalPages: number | null
  setPage: (page: number) => void
  blank: boolean
  toggleBlank: () => void
}

// The contents of the presenter view window, rendered into it with a portal
export default function PresenterWindow({
  popup,
  pdfDocument,
  page,
  totalPages,
  setPage,
  blank,
  toggleBlank,
}: PresenterWindowProps) {
  const { t } = useTranslation()

  const nextPage = nextSlideNumber(page, totalPages)
  const slideImages = useSlideImages(pdfDocument, [page, nextPage])

  const [clock, setClock] = useState(() => {
    const now = Date.now()
    return { startedAt: now, now }
  })

  // the presenter window's own timer keeps running while the main window is
  // hidden behind it, when the browser slows down the timers of hidden pages
  useEffect(() => {
    const timer = popup.setInterval(() => {
      setClock(current => ({ ...current, now: Date.now() }))
    }, 500)

    return () => {
      if (!popup.closed) {
        popup.clearInterval(timer)
      }
    }
  }, [popup])

  const resetClock = useCallback(() => {
    const now = Date.now()
    setClock({ startedAt: now, now })
  }, [])

  const goToPreviousSlide = useCallback(() => {
    if (page !== null) {
      setPage(page - 1)
    }
  }, [page, setPage])

  const goToNextSlide = useCallback(() => {
    if (page !== null) {
      setPage(page + 1)
    }
  }, [page, setPage])

  // one key listener for the life of the window, calling the handlers of the
  // slide on show
  const handlersRef = useRef({ goToNextSlide, goToPreviousSlide, toggleBlank })
  useLayoutEffect(() => {
    handlersRef.current = { goToNextSlide, goToPreviousSlide, toggleBlank }
  }, [goToNextSlide, goToPreviousSlide, toggleBlank])

  useLayoutEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // leave Space and Enter to a focused button
      const target = event.target as HTMLElement | null
      if (
        (event.key === ' ' || event.key === 'Enter') &&
        target?.tagName === 'BUTTON'
      ) {
        return
      }

      switch (presenterActionForKey(event)) {
        case 'next':
          event.preventDefault()
          handlersRef.current.goToNextSlide()
          break

        case 'previous':
          event.preventDefault()
          handlersRef.current.goToPreviousSlide()
          break

        case 'toggle-blank':
          event.preventDefault()
          handlersRef.current.toggleBlank()
          break
      }
    }

    popup.addEventListener('keydown', handleKeyDown)
    return () => {
      popup.removeEventListener('keydown', handleKeyDown)
    }
  }, [popup])

  return (
    <div className="d-flex flex-column gap-3 p-3 vh-100 bg-dark text-white">
      <div className="d-flex align-items-center flex-wrap gap-3">
        <h1 className="h4 m-0">
          {page !== null && totalPages !== null
            ? t('slide_x_of_y', { page, total: totalPages })
            : t('presenter_view')}
        </h1>
        {blank && (
          <span className="badge bg-warning text-dark" role="status">
            {t('audience_screen_is_blank')}
          </span>
        )}
        <div className="d-flex align-items-center gap-2 ms-auto">
          <span
            className="fs-3 font-monospace"
            role="timer"
            aria-label={t('elapsed_time')}
            data-testid="presenter-view-timer"
          >
            {formatElapsedTime(clock.now - clock.startedAt)}
          </span>
          <OLButton variant="secondary" size="sm" onClick={resetClock}>
            {t('reset_timer')}
          </OLButton>
        </div>
      </div>

      <div className="d-flex flex-grow-1 gap-3" style={{ minHeight: 0 }}>
        <Slide
          label={t('current_slide')}
          pageNumber={page}
          imageUrl={page === null ? undefined : slideImages.get(page)}
          grow={2}
          testId="presenter-view-current"
        />
        <Slide
          label={t('next_slide')}
          pageNumber={nextPage}
          imageUrl={nextPage === null ? undefined : slideImages.get(nextPage)}
          grow={1}
          testId="presenter-view-next"
          emptyText={t('no_more_slides')}
        />
      </div>

      <div className="d-flex align-items-center flex-wrap gap-2">
        <OLButton
          variant="secondary"
          onClick={goToPreviousSlide}
          disabled={page === null || page <= 1}
        >
          {t('previous_slide')}
        </OLButton>
        <OLButton
          variant="secondary"
          onClick={goToNextSlide}
          disabled={nextPage === null}
        >
          {t('next_slide')}
        </OLButton>
        <OLButton
          variant={blank ? 'primary' : 'secondary'}
          onClick={toggleBlank}
          aria-pressed={blank}
        >
          {blank ? t('show_audience_screen') : t('blank_audience_screen')}
        </OLButton>
        <span className="small text-white-50 ms-auto">
          {t('presenter_view_keys')}
        </span>
      </div>
    </div>
  )
}

type SlideProps = {
  label: string
  pageNumber: number | null
  imageUrl?: string
  grow: number
  testId: string
  emptyText?: string
}

function Slide({
  label,
  pageNumber,
  imageUrl,
  grow,
  testId,
  emptyText,
}: SlideProps) {
  let content
  if (pageNumber === null) {
    content = (
      <div className="d-flex h-100 align-items-center justify-content-center text-white-50">
        {emptyText}
      </div>
    )
  } else if (imageUrl) {
    content = (
      <img
        src={imageUrl}
        alt={label}
        className="position-absolute top-0 start-0 w-100 h-100 object-fit-contain"
      />
    )
  } else {
    content = (
      <div className="d-flex h-100 align-items-center justify-content-center">
        <OLSpinner />
      </div>
    )
  }

  return (
    <figure
      className="d-flex flex-column m-0"
      style={{ flex: `${grow} 1 0`, minWidth: 0 }}
      data-testid={testId}
      data-page-number={pageNumber ?? undefined}
    >
      <figcaption className="small text-white-50 mb-1">{label}</figcaption>
      <div className="position-relative flex-grow-1">{content}</div>
    </figure>
  )
}
