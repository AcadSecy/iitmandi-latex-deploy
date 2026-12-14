import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api'
import { debugConsole } from '@/utils/debugging'
import { renderSlideImage } from '../util/presenter-view'

// Keep the images of a few slides, so moving back and forth does not render
// them again
const MAX_SLIDE_IMAGES = 6

type SlideImages = {
  pdfDocument: PDFDocumentProxy | null
  urls: Map<number, string>
}

const NO_IMAGES = new Map<number, string>()

// Images of the given pages of the PDF, by page number, for the presenter view
export default function useSlideImages(
  pdfDocument: PDFDocumentProxy | null,
  pageNumbers: (number | null)[]
): Map<number, string> {
  const [slideImages, setSlideImages] = useState<SlideImages>(() => ({
    pdfDocument: null,
    urls: new Map(),
  }))

  const slideImagesRef = useRef(slideImages)
  useEffect(() => {
    slideImagesRef.current = slideImages
  }, [slideImages])

  const pagesKey = pageNumbers.filter(Boolean).join(',')

  useEffect(() => {
    if (!pdfDocument || !pagesKey) {
      return
    }

    let cancelled = false
    const pages = pagesKey.split(',').map(Number)

    for (const pageNumber of pages) {
      const known = slideImagesRef.current
      if (known.pdfDocument === pdfDocument && known.urls.has(pageNumber)) {
        continue
      }

      renderSlideImage(pdfDocument, pageNumber)
        .then(url => {
          if (cancelled || !url) {
            return
          }

          setSlideImages(current => {
            const urls = new Map(
              current.pdfDocument === pdfDocument ? current.urls : []
            )
            urls.delete(pageNumber)
            urls.set(pageNumber, url)

            // forget the oldest images, but not the ones on show
            for (const oldPage of urls.keys()) {
              if (urls.size <= MAX_SLIDE_IMAGES) {
                break
              }
              if (!pages.includes(oldPage)) {
                urls.delete(oldPage)
              }
            }

            return { pdfDocument, urls }
          })
        })
        .catch(error => {
          if (!cancelled) {
            debugConsole.error(error)
          }
        })
    }

    return () => {
      cancelled = true
    }
  }, [pdfDocument, pagesKey])

  return slideImages.pdfDocument === pdfDocument ? slideImages.urls : NO_IMAGES
}
