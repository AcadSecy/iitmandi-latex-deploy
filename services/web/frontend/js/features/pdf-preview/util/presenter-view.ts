import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api'
import { pageImageScale } from './pdf-page-image'

// The presenter view is a second window, opened from presentation mode, that
// shows the presenter the current slide, the next slide and a clock, while the
// main window shows the slides to the audience. The main window renders into
// it through a React portal, so both windows share one state.

export const OPEN_PRESENTER_VIEW_EVENT = 'pdf-viewer:open-presenter-view'

// Ask the PDF viewer to open the presenter view. Call it from a click or key
// handler: browsers only allow a new window in response to the user.
export function requestPresenterView() {
  window.dispatchEvent(new CustomEvent(OPEN_PRESENTER_VIEW_EVENT))
}

export type PresenterAction = 'next' | 'previous' | 'toggle-blank' | 'open'

type PresenterKey = Pick<
  KeyboardEvent,
  'key' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'
>

// The keys of presentation mode move between slides. B, or the full stop that
// many presentation remotes send, blanks the audience screen, and P opens the
// presenter view.
export function presenterActionForKey(
  event: PresenterKey
): PresenterAction | null {
  if (event.altKey || event.ctrlKey || event.metaKey) {
    return null
  }

  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowUp':
    case 'PageUp':
    case 'Backspace':
      return 'previous'

    case 'ArrowRight':
    case 'ArrowDown':
    case 'PageDown':
      return 'next'

    case ' ':
      return event.shiftKey ? 'previous' : 'next'

    case 'b':
    case 'B':
    case '.':
      return 'toggle-blank'

    case 'p':
    case 'P':
      return 'open'

    default:
      return null
  }
}

// The number of the slide after the current one, or null at the last slide
export function nextSlideNumber(
  page: number | null,
  totalPages: number | null
) {
  if (page === null || totalPages === null || page >= totalPages) {
    return null
  }
  return page + 1
}

// Elapsed time as minutes and seconds, with hours once it reaches an hour
export function formatElapsedTime(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (value: number) => String(value).padStart(2, '0')

  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`
}

export const PRESENTER_WINDOW_FEATURES = 'popup,width=1100,height=700'

export type OpenedPresenterWindow = {
  popup: Window
  container: HTMLElement
}

// Open an empty window of the same origin and prepare it for a React portal.
// The page's stylesheets are copied so that the same classes work there.
// Returns null when the browser blocked the new window.
export function openPresenterWindow(
  title: string
): OpenedPresenterWindow | null {
  const popup = window.open('', '_blank', PRESENTER_WINDOW_FEATURES)
  if (!popup) {
    return null
  }

  const popupDocument = popup.document
  popupDocument.title = title
  document
    .querySelectorAll('link[rel="stylesheet"], style')
    .forEach(element => {
      popupDocument.head.append(element.cloneNode(true))
    })

  const container = popupDocument.createElement('div')
  popupDocument.body.style.margin = '0'
  popupDocument.body.append(container)

  return { popup, container }
}

// Width in pixels of the slide images in the presenter view
const SLIDE_IMAGE_WIDTH = 1600

// Render a page of the PDF as an image. The image is drawn in this window and
// passed to the presenter window as a data URL, which the editor's content
// security policy allows for images.
export async function renderSlideImage(
  pdfDocument: PDFDocumentProxy,
  pageNumber: number
) {
  const page = await pdfDocument.getPage(pageNumber)
  const canvas = document.createElement('canvas')

  try {
    const { width, height } = page.getViewport({ scale: 1 })
    const scale = pageImageScale(
      width,
      height,
      (SLIDE_IMAGE_WIDTH / width) * 72
    )
    const viewport = page.getViewport({ scale })

    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(viewport.height))

    const canvasContext = canvas.getContext('2d')
    if (!canvasContext) {
      return null
    }

    await page.render({ canvasContext, viewport }).promise

    return canvas.toDataURL('image/png')
  } finally {
    // free the canvas memory at once (Safari keeps it otherwise)
    canvas.width = 0
    canvas.height = 0
    page.cleanup()
  }
}
