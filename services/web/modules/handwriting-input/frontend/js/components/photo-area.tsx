import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLButton from '@/shared/components/ol/ol-button'
import { Area, areaBetween, readArea } from '../picture'
import type { Picture } from '../recognition'
import { useOnePointer } from './use-one-pointer'

const MAX_HEIGHT = 360
// A smaller drag is a tap: it goes back to the whole photo
const LEAST_DRAG = 12

// A photo of a formula. The photo stays on show, so it can be compared with
// the LaTeX, and dragging over it picks the part to read.
export default function PhotoArea({
  onPicture,
}: {
  onPicture: (picture: Picture | null) => void
}) {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [image, setImage] = useState<ImageBitmap | null>(null)
  // the part that is read, and the one being dragged over
  const [area, setArea] = useState<Area | null>(null)
  const [dragged, setDragged] = useState<Area | null>(null)
  const [failed, setFailed] = useState(false)
  const corner = useRef<{ x: number; y: number } | null>(null)
  const pointer = useOnePointer()
  const shown = dragged ?? area
  const loadVersion = useRef(0)

  useEffect(() => () => image?.close(), [image])
  useEffect(
    () => () => {
      loadVersion.current += 1
    },
    []
  )

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context || !image) return
    const ratio = window.devicePixelRatio || 1
    const scale = Math.min(
      (canvas.parentElement?.clientWidth || image.width) / image.width,
      MAX_HEIGHT / image.height,
      2
    )
    canvas.style.width = `${image.width * scale}px`
    canvas.style.height = `${image.height * scale}px`
    canvas.width = Math.round(image.width * scale * ratio)
    canvas.height = Math.round(image.height * scale * ratio)
    context.scale(scale * ratio, scale * ratio)
    context.drawImage(image, 0, 0)
    if (!shown) return
    context.fillStyle = 'rgba(0, 0, 0, 0.45)'
    const right = shown.x + shown.width
    const bottom = shown.y + shown.height
    context.fillRect(0, 0, image.width, shown.y)
    context.fillRect(0, bottom, image.width, image.height - bottom)
    context.fillRect(0, shown.y, shown.x, shown.height)
    context.fillRect(right, shown.y, image.width - right, shown.height)
  }, [image, shown])

  useEffect(() => {
    redraw()
    const around = canvasRef.current?.parentElement
    if (!around) return
    const observer = new ResizeObserver(redraw)
    observer.observe(around)
    return () => observer.disconnect()
  }, [redraw])

  const open = async (file: File | undefined) => {
    if (!file) return
    const version = ++loadVersion.current
    setFailed(false)
    let opened: ImageBitmap | null = null
    try {
      opened = await createImageBitmap(file)
      if (version !== loadVersion.current) {
        opened.close()
        return
      }
      const { width, height } = opened
      const picture = readArea(opened, { x: 0, y: 0, width, height })
      setArea(null)
      setImage(opened)
      opened = null
      onPicture(picture)
    } catch {
      opened?.close()
      if (version !== loadVersion.current) return
      setArea(null)
      setImage(null)
      setFailed(true)
      onPicture(null)
    }
  }

  const pointAt = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const scale = box.width > 0 ? (image?.width ?? 0) / box.width : 0
    return {
      x: (event.clientX - box.left) * scale,
      y: (event.clientY - box.top) * scale,
    }
  }

  const finish = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pointer.isActive(event)) return
    const from = corner.current
    corner.current = null
    pointer.end(event)
    setDragged(null)
    if (!from || !image) return
    const clientWidth = event.currentTarget.clientWidth
    if (clientWidth <= 0) return
    const picked = areaBetween(from, pointAt(event), image)
    const least = (LEAST_DRAG * image.width) / clientWidth
    const all = { x: 0, y: 0, width: image.width, height: image.height }
    const tapped = picked.width < least || picked.height < least
    setArea(tapped ? null : picked)
    onPicture(readArea(image, tapped ? all : picked))
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="visually-hidden"
        aria-label={t('handwriting_choose_photo')}
        tabIndex={-1}
        onChange={event => {
          open(event.target.files?.[0])
          // the same file can be chosen again
          event.target.value = ''
        }}
      />
      {image && (
        <div>
          <canvas
            ref={canvasRef}
            className="handwriting-photo"
            role="img"
            aria-label={t('handwriting_photo')}
            style={{
              touchAction: 'none',
              cursor: 'crosshair',
              borderRadius: 4,
            }}
            onPointerDown={event => {
              if (!pointer.start(event)) return
              event.preventDefault()
              corner.current = pointAt(event)
            }}
            onPointerMove={event => {
              if (!corner.current || !pointer.isActive(event)) return
              setDragged(areaBetween(corner.current, pointAt(event), image))
            }}
            onPointerUp={finish}
            onPointerCancel={event => {
              if (!pointer.isActive(event)) return
              corner.current = null
              pointer.end(event)
              setDragged(null)
            }}
            onLostPointerCapture={event => {
              if (!pointer.isActive(event)) return
              corner.current = null
              pointer.end(event)
              setDragged(null)
            }}
          />
          <p className="mb-2">{t('handwriting_photo_hint')}</p>
        </div>
      )}
      {failed && (
        <p role="alert" className="mb-2">
          {t('handwriting_photo_failed')}
        </p>
      )}
      <OLButton variant="secondary" onClick={() => inputRef.current?.click()}>
        {t('handwriting_choose_photo')}
      </OLButton>
    </>
  )
}
