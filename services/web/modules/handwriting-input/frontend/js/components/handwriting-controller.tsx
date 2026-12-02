import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useProjectContext } from '@/shared/context/project-context'
import useEventListener from '@/shared/hooks/use-event-listener'
import { FetchError, postJSON } from '@/infrastructure/fetch-json'
import getMeta from '@/utils/meta'
import {
  createRecognitionScheduler,
  Outcome,
  Recognition,
  Stroke,
} from '../recognition'

export const OPEN_HANDWRITING_EVENT = 'handwriting-input:open'

const LOW_CONFIDENCE = 0.5

type Status =
  | 'idle'
  | 'recognizing'
  | 'low_confidence'
  | 'no_match'
  | 'timeout'
  | 'unavailable'

function statusOf(outcome: Outcome): Status {
  if (outcome.status === 'error') {
    const status =
      outcome.error instanceof FetchError
        ? outcome.error.response?.status
        : undefined
    return status === 504 ? 'timeout' : 'unavailable'
  }
  const { latex, confidence } = outcome.result
  if (!latex.trim()) return 'no_match'
  if (confidence !== null && confidence < LOW_CONFIDENCE)
    return 'low_confidence'
  return 'idle'
}

function draw(canvas: HTMLCanvasElement, strokes: Stroke[]) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const ratio = window.devicePixelRatio || 1
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.lineWidth = 2.5
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = getComputedStyle(canvas).color
  for (const stroke of strokes) {
    ctx.beginPath()
    stroke.forEach(({ x, y }, i) =>
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
    )
    if (stroke.length === 1) ctx.lineTo(stroke[0].x + 0.1, stroke[0].y)
    ctx.stroke()
  }
}

function HandwritingCanvas({
  strokes,
  onStrokeEnd,
}: {
  strokes: Stroke[]
  onStrokeEnd: (stroke: Stroke) => void
}) {
  const { t } = useTranslation()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const current = useRef<Stroke | null>(null)

  const redraw = useCallback(
    (extra?: Stroke) => {
      const canvas = canvasRef.current
      if (canvas) draw(canvas, extra ? [...strokes, extra] : strokes)
    },
    [strokes]
  )

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const resize = () => {
      const ratio = window.devicePixelRatio || 1
      canvas.width = canvas.clientWidth * ratio
      canvas.height = canvas.clientHeight * ratio
      redraw()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [redraw])

  const pointAt = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  return (
    <canvas
      ref={canvasRef}
      className="handwriting-canvas"
      role="img"
      aria-label={t('handwriting_area')}
      style={{
        display: 'block',
        width: '100%',
        height: 240,
        touchAction: 'none',
        cursor: 'crosshair',
        color: 'var(--content-primary-themed)',
        background: 'var(--bg-secondary-themed)',
        border: '1px solid var(--border-divider-themed)',
        borderRadius: 4,
      }}
      onPointerDown={event => {
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        current.current = [pointAt(event)]
        redraw(current.current)
      }}
      onPointerMove={event => {
        if (!current.current) return
        current.current.push(pointAt(event))
        redraw(current.current)
      }}
      onPointerUp={() => {
        if (current.current) onStrokeEnd(current.current)
        current.current = null
      }}
      onPointerCancel={() => {
        current.current = null
        redraw()
      }}
    />
  )
}

// Rendered inside the editor. The toolbar button opens a panel where a
// formula is written with a pen, finger or mouse; after a pause the visible
// strokes are recognized into editable LaTeX.
function HandwritingController() {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { write } = usePermissionsContext()
  const [show, setShow] = useState(false)
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [latex, setLatex] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const enabled = Boolean(getMeta('ol-ExposedSettings').handwritingEnabled)

  const scheduler = useMemo(
    () =>
      createRecognitionScheduler(
        strokes => {
          setStatus('recognizing')
          return postJSON<Recognition>(
            `/project/${projectId}/handwriting/recognize`,
            { body: { strokes } }
          )
        },
        outcome => {
          setStatus(statusOf(outcome))
          if (outcome.status === 'result') setLatex(outcome.result.latex)
        }
      ),
    [projectId]
  )
  useEffect(() => () => scheduler.dispose(), [scheduler])

  const updateStrokes = (next: Stroke[]) => {
    setStrokes(next)
    if (next.length === 0) {
      setLatex('')
      setStatus('idle')
    }
    scheduler.inkChanged(next)
  }

  const onOpen = useCallback(() => {
    if (enabled && write) setShow(true)
  }, [enabled, write])
  useEventListener(OPEN_HANDWRITING_EVENT, onOpen)

  if (!show) return null

  const message =
    status === 'idle' ? t('handwriting_pause_hint') : t(`handwriting_${status}`)

  return (
    <OLModal show onHide={() => setShow(false)} size="lg" themed>
      <OLModalHeader>
        <OLModalTitle>{t('handwriting_to_latex')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <HandwritingCanvas
          strokes={strokes}
          onStrokeEnd={stroke => updateStrokes([...strokes, stroke])}
        />
        <div className="d-flex gap-2 my-2">
          <OLButton
            variant="secondary"
            disabled={strokes.length === 0}
            onClick={() => updateStrokes(strokes.slice(0, -1))}
          >
            {t('undo')}
          </OLButton>
          <OLButton
            variant="secondary"
            disabled={strokes.length === 0}
            onClick={() => updateStrokes([])}
          >
            {t('clear')}
          </OLButton>
        </div>
        <p role="status" aria-live="polite" className="mb-2">
          {message}
        </p>
        <OLFormLabel htmlFor="handwriting-latex">
          {t('handwriting_latex_label')}
        </OLFormLabel>
        <OLFormControl
          id="handwriting-latex"
          as="textarea"
          rows={2}
          spellCheck={false}
          className="font-monospace"
          value={latex}
          onChange={event => {
            setLatex(event.target.value)
            scheduler.userEdited()
            setStatus('idle')
          }}
        />
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={() => setShow(false)}>
          {t('close')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

export default HandwritingController
