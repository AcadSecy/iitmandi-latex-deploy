import { useCallback, useRef } from 'react'
import type PDFJSWrapper from '../util/pdf-js-wrapper'
import { pageImageFileName } from '../util/pdf-page-image'
import { useProjectContext } from '@/shared/context/project-context'
import { downloadFileFromUrl } from '@/utils/download-file'
import { debugConsole } from '@/utils/debugging'

// How long the downloaded image is kept in memory, so the browser has time to
// save it
const RELEASE_IMAGE_AFTER_MS = 10 * 1000

// Saves the page shown in the PDF viewer as a PNG image named after the project
// and the page. The image is drawn and saved in the browser: nothing is sent to
// the server.
export default function useSavePageImage(
  pdfJsWrapper: PDFJSWrapper | null | undefined
) {
  const { name } = useProjectContext()
  const savingRef = useRef(false)

  return useCallback(
    async (dpi: number) => {
      // draw one image at a time
      if (!pdfJsWrapper || savingRef.current) {
        return
      }

      savingRef.current = true
      try {
        const image = await pdfJsWrapper.currentPageAsPng(dpi)
        if (image) {
          const url = URL.createObjectURL(image.blob)
          downloadFileFromUrl(url, pageImageFileName(name, image.pageNumber))
          window.setTimeout(
            () => URL.revokeObjectURL(url),
            RELEASE_IMAGE_AFTER_MS
          )
        }
      } catch (error) {
        debugConsole.error('Unable to save the page as an image', error)
      } finally {
        savingRef.current = false
      }
    },
    [pdfJsWrapper, name]
  )
}
