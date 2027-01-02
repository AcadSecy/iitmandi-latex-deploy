import { FC, useCallback, useState } from 'react'
import useIsMounted from '@/shared/hooks/use-is-mounted'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { GenericErrorBoundaryFallback } from '@/shared/components/generic-error-boundary-fallback'
import { retryImport } from '@/utils/retry-import'

const FileViewPdf: FC<{
  fileId: string
  onLoad: () => void
  onError: () => void
}> = ({ fileId, onLoad, onError }) => {
  const mountedRef = useIsMounted()
  const [chunkFailed, setChunkFailed] = useState(false)

  const { previewByPath, pathInFolder } = useFileTreePathContext()

  const handleContainer = useCallback(
    async (element: HTMLDivElement | null) => {
      if (element) {
        let loadPdfDocumentFromUrl
        try {
          ;({ loadPdfDocumentFromUrl } = await retryImport(
            () => import('@/features/pdf-preview/util/pdf-js')
          ))
        } catch {
          if (mountedRef.current) {
            setChunkFailed(true)
            onLoad()
          }
          return
        }

        // bail out if loading PDF.js took too long
        if (!mountedRef.current) {
          return
        }

        const path = pathInFolder(fileId)
        const preview = path ? previewByPath(path) : null

        if (!preview) {
          onError()
          return
        }

        try {
          const pdf = await loadPdfDocumentFromUrl(preview.url).promise

          // bail out if loading the PDF took too long
          if (!mountedRef.current) {
            return
          }

          element.textContent = '' // ensure the element is empty

          const scale = window.devicePixelRatio || 1

          for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i)

            // bail out if the component has been unmounted
            if (!mountedRef.current) {
              return
            }

            const viewport = page.getViewport({ scale })

            const canvas = document.createElement('canvas')
            canvas.classList.add('pdf-page')
            canvas.width = viewport.width
            canvas.height = viewport.height
            canvas.style.width = `${viewport.width / scale}px`
            canvas.style.height = `${viewport.height / scale}px`

            element.append(canvas)
            page.render({
              canvasContext: canvas.getContext('2d')!,
              viewport,
            })
          }

          onLoad()
        } catch {
          if (mountedRef.current) {
            // keep the pages that are already shown
            if (element.childElementCount > 0) onLoad()
            else onError()
          }
        }
      }
    },
    [mountedRef, pathInFolder, fileId, previewByPath, onLoad, onError]
  )

  if (chunkFailed) {
    return <GenericErrorBoundaryFallback />
  }

  return <div className="file-view-pdf" ref={handleContainer} />
}

export default FileViewPdf
