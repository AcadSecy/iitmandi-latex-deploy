import { useEffect, useState } from 'react'
import type PDFJSWrapper from '../util/pdf-js-wrapper'
import { buildBookmarks, PdfBookmark } from '../util/pdf-outline'
import { debugConsole } from '@/utils/debugging'

// The bookmarks of the PDF on show, read again each time a new PDF is shown.
// null until the first outline has been read.
export default function usePdfBookmarks(pdfJsWrapper: PDFJSWrapper) {
  const [bookmarks, setBookmarks] = useState<PdfBookmark[] | null>(null)

  useEffect(() => {
    let active = true
    let latestRequest = 0

    const readOutline = () => {
      const request = ++latestRequest

      pdfJsWrapper
        .getOutline()
        .then(outline => {
          // an older PDF may answer after a newer one: keep the newest
          if (active && request === latestRequest) {
            setBookmarks(buildBookmarks(outline))
          }
        })
        .catch(error => {
          debugConsole.error(error)
          if (active && request === latestRequest) {
            setBookmarks([])
          }
        })
    }

    readOutline()

    // `pagesinit` fires once a newly loaded PDF is in the viewer
    pdfJsWrapper.eventBus.on('pagesinit', readOutline)

    return () => {
      active = false
      pdfJsWrapper.eventBus.off('pagesinit', readOutline)
    }
  }, [pdfJsWrapper])

  return bookmarks
}
