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
import OLToggleButton from '@/shared/components/ol/ol-toggle-button'
import OLToggleButtonGroup from '@/shared/components/ol/ol-toggle-button-group'
import { focusAfterDialog } from '@/features/source-editor/utils/focus-after-dialog'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useProjectContext } from '@/shared/context/project-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import useEventListener from '@/shared/hooks/use-event-listener'
import { FetchError, postJSON } from '@/infrastructure/fetch-json'
import getMeta from '@/utils/meta'
import { isolateHistory } from '@codemirror/commands'
import { ensureSyntaxTree, language, syntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import {
  createRecognitionScheduler,
  Ink,
  Outcome,
  Picture,
  Recognition,
  Stroke,
} from '../recognition'
import PhotoArea from './photo-area'
import ReadingCheck from './reading-check'
import TypesetMath from './typeset-math'
import { useOnePointer } from './use-one-pointer'
import { wrapMath } from '../../../../equation-editor/frontend/js/equation-target'

export const OPEN_HANDWRITING_EVENT = 'handwriting-input:open'

const LOW_CONFIDENCE = 0.5
const PAD_HEIGHT = 240
const PAD_MAX_HEIGHT = 640
// Room kept below the lowest ink, so that a next line fits
const PAD_ROOM = 90

type Status =
  | 'idle'
  | 'recognizing'
  | 'low_confidence'
  | 'no_match'
  | 'timeout'
  | 'unavailable'

function requestOf(ink: Ink) {
  const [first] = ink
  return first && 'pixels' in first ? { picture: first } : { strokes: ink }
}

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
  if (confidence !== null && confidence < LOW_CONFIDENCE) {
    return 'low_confidence'
  }
  return 'idle'
}

/** The pad grows with the writing, so several lines of working fit. */
export function padHeight(strokes: Stroke[]) {
  const lowest = strokes.flat().reduce((low, { y }) => Math.max(low, y), 0)
  return Math.min(PAD_MAX_HEIGHT, Math.max(PAD_HEIGHT, lowest + PAD_ROOM))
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

function appendPoint(stroke: Stroke, point: { x: number; y: number }) {
  const last = stroke[stroke.length - 1]
  if (!last || last.x !== point.x || last.y !== point.y) stroke.push(point)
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
  const pointer = useOnePointer()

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

  const pointAt = (
    canvas: HTMLCanvasElement,
    sample: { clientX: number; clientY: number }
  ) => {
    const rect = canvas.getBoundingClientRect()
    return { x: sample.clientX - rect.left, y: sample.clientY - rect.top }
  }

  const finishStroke = (
    event: React.PointerEvent<HTMLCanvasElement>,
    includePoint: boolean
  ) => {
    if (!pointer.isActive(event)) return
    const stroke = current.current
    if (stroke) {
      if (includePoint) appendPoint(stroke, pointAt(event.currentTarget, event))
      onStrokeEnd(stroke)
    }
    current.current = null
    pointer.end(event)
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
        height: padHeight(strokes),
        touchAction: 'none',
        cursor: 'crosshair',
        color: 'var(--content-primary-themed)',
        background: 'var(--bg-secondary-themed)',
        border: '1px solid var(--border-divider-themed)',
        borderRadius: 4,
      }}
      onPointerDown={event => {
        if (!pointer.start(event)) return
        event.preventDefault()
        current.current = [pointAt(event.currentTarget, event)]
        redraw(current.current)
      }}
      onPointerMove={event => {
        const stroke = current.current
        if (!stroke || !pointer.isActive(event)) return
        const coalesced = event.nativeEvent.getCoalescedEvents?.() || []
        const samples = coalesced.length ? coalesced : [event]
        for (const sample of samples) {
          appendPoint(stroke, pointAt(event.currentTarget, sample))
        }
        redraw(stroke)
      }}
      onPointerUp={event => finishStroke(event, true)}
      onPointerCancel={event => {
        if (!pointer.isActive(event)) return
        current.current = null
        pointer.end(event)
        redraw()
      }}
      onLostPointerCapture={event => finishStroke(event, false)}
    />
  )
}

// Output that opens its own math; matrices, cases, etc. still need wrapping
const ownsMath =
  /^(\$|\\\(|\\\[|\\begin\{(equation|align|alignat|flalign|gather|multline|eqnarray|displaymath|math)\*?\})/

// Whether bare math at pos would be LaTeX text mode. Verbatim, comments and
// command definitions are left alone.
function needsMathDelimiters(state: EditorState, pos: number) {
  if (state.facet(language)?.name !== 'latex') return false
  // The whole document: math cut off where parsing stops looks like text
  const tree =
    ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state)
  // A comment with no newline after it ends at the cursor
  if (
    tree.resolveInner(pos, -1).name === 'Comment' &&
    state.sliceDoc(pos - 1, pos) !== '\n'
  ) {
    return false
  }
  for (
    let node: SyntaxNode | null = tree.resolveInner(pos, 0);
    node;
    node = node.parent
  ) {
    if (
      node.type.is('$MathContainer') ||
      [
        'EquationEnvironment',
        'EquationArrayEnvironment',
        'VerbatimEnvironment',
        'VerbContent',
        'LstInlineContent',
        'Comment',
        'DefinitionArgument',
      ].includes(node.name)
    ) {
      return false
    }
    // \text{} and friends switch back to text mode inside math
    if (
      node.name === 'TextArgument' &&
      node.parent?.name === 'MathTextCommand'
    ) {
      return true
    }
    const command = node.getChild('CtrlSeq')
    if (
      command &&
      state.sliceDoc(command.from, command.to) === '\\ensuremath'
    ) {
      return false
    }
  }
  return true
}

// One transaction, isolated in history, so a single Undo removes it
export function insertLatex(view: EditorView, latex: string) {
  const trimmed = latex.trim()
  const wrap =
    !ownsMath.test(trimmed) &&
    needsMathDelimiters(view.state, view.state.selection.main.from)
  view.dispatch({
    ...view.state.replaceSelection(wrap ? wrapMath(trimmed, 'inline') : latex),
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
    userEvent: 'input',
  })
}

// Rendered inside the editor. The toolbar button opens a panel where a
// formula is written with a pen, finger or mouse, or a photo of one is opened;
// after a pause what is on show is recognized into editable LaTeX.
function HandwritingController() {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { write } = usePermissionsContext()
  const [show, setShow] = useState(false)
  const [mode, setMode] = useState<'write' | 'photo'>('write')
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const strokesRef = useRef<Stroke[]>([])
  const [reading, setReading] = useState<Recognition | null>(null)
  const [latex, setLatex] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [checked, setChecked] = useState({ latex: '', ok: true })
  const [copied, setCopied] = useState(false)
  const view = useCodeMirrorViewContext()
  const { openDocName, currentDocumentId } = useEditorOpenDocContext()
  const { pathInFolder } = useFileTreePathContext()
  const enabled = Boolean(getMeta('ol-ExposedSettings').handwritingEnabled)

  const scheduler = useMemo(
    () =>
      createRecognitionScheduler(
        ink => {
          setStatus('recognizing')
          return postJSON<Recognition>(
            `/project/${projectId}/handwriting/recognize`,
            { body: requestOf(ink) }
          )
        },
        outcome => {
          setStatus(statusOf(outcome))
          if (outcome.status === 'result') {
            setLatex(outcome.result.latex)
            setReading(outcome.result)
            setCopied(false)
          }
        }
      ),
    [projectId]
  )
  useEffect(() => () => scheduler.dispose(), [scheduler])

  const inkChanged = (ink: Ink) => {
    setReading(null)
    setCopied(false)
    if (ink.length === 0) {
      setLatex('')
      setStatus('idle')
    }
    scheduler.inkChanged(ink)
  }

  const updateStrokes = (next: Stroke[]) => {
    strokesRef.current = next
    setStrokes(next)
    inkChanged(next)
  }

  const onPicture = (picture: Picture | null) =>
    inkChanged(picture ? [picture] : [])

  const changeMode = (next: typeof mode) => {
    if (next === mode) return
    setMode(next)
    updateStrokes([])
  }

  // Typed or picked by hand: a late answer must not replace it
  const editLatex = (next: string) => {
    setLatex(next)
    scheduler.userEdited()
    setStatus('idle')
    setCopied(false)
  }

  const onChecked = useCallback(
    (latex: string, ok: boolean) => setChecked({ latex, ok }),
    []
  )

  const onOpen = useCallback(() => {
    if (enabled && write) setShow(true)
  }, [enabled, write])
  useEventListener(OPEN_HANDWRITING_EVENT, onOpen)

  // Back to the editor, like every editor toolbar command
  const close = () => {
    setShow(false)
    focusAfterDialog(view)
  }

  const insert = () => {
    insertLatex(view, latex)
    updateStrokes([])
    setShow(false)
    focusAfterDialog(view)
  }

  const copy = () =>
    navigator.clipboard
      .writeText(latex)
      .then(() => setCopied(true))
      .catch(() => setCopied(false))

  if (!show) return null

  const invalid = checked.latex === latex && !checked.ok

  const message = copied
    ? t('copied')
    : invalid && (status === 'idle' || status === 'low_confidence')
      ? t('handwriting_invalid')
      : status === 'idle'
        ? t(
            latex
              ? 'handwriting_compare_hint'
              : mode === 'photo'
                ? 'handwriting_photo_pick'
                : 'handwriting_pause_hint'
          )
        : t(`handwriting_${status}`)

  return (
    <OLModal
      show
      onHide={close}
      size="lg"
      themed
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('handwriting_to_latex')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <OLToggleButtonGroup
          type="radio"
          name="handwriting-mode"
          value={mode}
          onChange={changeMode}
          aria-label={t('handwriting_to_latex')}
          className="mb-2"
        >
          <OLToggleButton
            id="handwriting-mode-write"
            variant="secondary"
            value="write"
          >
            {t('handwriting_mode_write')}
          </OLToggleButton>
          <OLToggleButton
            id="handwriting-mode-photo"
            variant="secondary"
            value="photo"
          >
            {t('handwriting_mode_photo')}
          </OLToggleButton>
        </OLToggleButtonGroup>
        {mode === 'photo' ? (
          <div className="mb-2">
            <PhotoArea onPicture={onPicture} />
          </div>
        ) : (
          <>
            <HandwritingCanvas
              strokes={strokes}
              onStrokeEnd={stroke =>
                updateStrokes([...strokesRef.current, stroke])
              }
            />
            <div className="d-flex gap-2 my-2">
              <OLButton
                variant="secondary"
                disabled={strokes.length === 0}
                onClick={() => updateStrokes(strokesRef.current.slice(0, -1))}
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
          </>
        )}
        <p role="status" aria-live="polite" className="mb-2">
          {message}
        </p>
        {reading && (
          <ReadingCheck reading={reading} latex={latex} onChoose={editLatex} />
        )}
        <OLFormLabel
          htmlFor="handwriting-latex"
          style={{ color: 'var(--content-secondary-themed)' }}
        >
          {t('handwriting_latex_label')}
        </OLFormLabel>
        <OLFormControl
          id="handwriting-latex"
          as="textarea"
          rows={2}
          spellCheck={false}
          className="font-monospace"
          value={latex}
          onChange={event => editLatex(event.target.value)}
        />
        <TypesetMath
          latex={latex}
          onChecked={onChecked}
          className="handwriting-preview my-2"
          role="group"
          aria-label={t('preview')}
          style={{ minHeight: 32, overflowX: 'auto' }}
        />
        <p className="mb-0">
          <a
            href="/learn#handwriting"
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('how_this_works')}
          </a>
        </p>
      </OLModalBody>
      <OLModalFooter>
        {/* the draft stays when another file is opened, so say where it goes */}
        {openDocName && (
          <span className="me-auto">
            {t('handwriting_inserts_into', {
              // the full path tells apart two main.tex in different folders
              file:
                (currentDocumentId && pathInFolder(currentDocumentId)) ||
                openDocName,
              line: view.state.doc.lineAt(view.state.selection.main.head)
                .number,
            })}
          </span>
        )}
        <OLButton variant="secondary" onClick={close}>
          {t('close')}
        </OLButton>
        {/* the clipboard API only exists on https and localhost */}
        {navigator.clipboard && (
          <OLButton variant="secondary" disabled={!latex.trim()} onClick={copy}>
            {t('copy')}
          </OLButton>
        )}
        <OLButton
          variant="primary"
          disabled={!latex.trim() || checked.latex !== latex || invalid}
          onClick={insert}
        >
          {t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

export default HandwritingController
