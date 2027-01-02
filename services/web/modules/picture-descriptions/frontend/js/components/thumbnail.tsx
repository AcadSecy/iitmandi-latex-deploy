import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileImage, PenNib } from '@phosphor-icons/react'
import { debugConsole } from '@/utils/debugging'
import type { PreviewPath } from '../../../../../types/preview-path'
import type { Picture } from '../pictures'

const WIDTH = 320

/** The first page of a PDF, drawn when it comes into view */
function PdfThumbnail({ url, onFail }: { url: string; onFail: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    let gone = false
    let destroy = () => {}
    const draw = async () => {
      const { loadPdfDocumentFromUrl } =
        await import('@/features/pdf-preview/util/pdf-js')
      if (gone) return
      const task = loadPdfDocumentFromUrl(url)
      destroy = () => {
        task.destroy().catch(() => {})
      }
      const pdf = await task.promise
      const page = await pdf.getPage(1)
      const { width } = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: WIDTH / width })
      if (gone) return
      canvas.width = viewport.width
      canvas.height = viewport.height
      const canvasContext = canvas.getContext('2d')!
      await page.render({ canvasContext, viewport }).promise
      destroy()
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return
      observer.disconnect()
      draw().catch(error => {
        if (gone) return
        debugConsole.error(error)
        onFail()
      })
    })
    observer.observe(canvas)
    return () => {
      gone = true
      observer.disconnect()
      destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])
  return <canvas ref={ref} width={WIDTH} height={200} aria-hidden />
}

/** The picture, or a tile that says what it is */
export default function Thumbnail({
  picture,
  preview,
}: {
  picture: Picture
  preview: PreviewPath | null
}) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  const kind = preview?.extension.toLowerCase() ?? ''
  if (preview && !failed) {
    if (/^(?:png|jpe?g|gif|webp|svg)$/.test(kind)) {
      return (
        <img
          src={preview.url}
          // what it shows is the question of this window
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )
    }
    if (kind === 'pdf') {
      return <PdfThumbnail url={preview.url} onFail={() => setFailed(true)} />
    }
  }
  const isDrawing = picture.kind === 'drawing'
  const Icon = isDrawing ? PenNib : FileImage
  return (
    <span className="picture-desc-tile">
      <Icon size={28} aria-hidden />
      <span>
        {isDrawing
          ? t('picture_desc_drawing')
          : preview
            ? kind.toUpperCase()
            : t('picture_desc_not_found')}
      </span>
    </span>
  )
}
