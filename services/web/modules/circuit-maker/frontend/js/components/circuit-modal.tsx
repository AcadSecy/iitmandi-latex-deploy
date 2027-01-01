import { KeyboardEvent, useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowCounterClockwise,
  ArrowUUpLeft,
  ArrowUUpRight,
  CornersOut,
  Icon,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Trash,
} from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import Notification from '@/shared/components/notification'
import customLocalStorage from '@/infrastructure/local-storage'
import {
  Circuit,
  isNodeKind,
  Part,
  pinsOf,
  SymbolStyle,
} from '../circuit-model'
import {
  circuitCode,
  circuitProblem,
  Frame,
  isLabelName,
} from '../circuit-code'
import { putPart, rotatePart, withDirection } from '../circuit-edit'
import { boundingBox } from '../circuit-layout'
import { centred, EMPTY_CIRCUIT, Starter, STARTERS } from '../circuit-starters'
import { useHistory } from '../use-history'
import CircuitCanvas, { CanvasHandle, Tool } from './circuit-canvas'
import CircuitDrawing from './circuit-drawing'
import CircuitPalette from './circuit-palette'
import PartPanel from './part-panel'
import '../../stylesheets/circuit-maker.scss'

const STYLE_KEY = 'circuit-maker-style'
// in centimetres, between common margins
const PAGE_WIDTH = 13

// A drawing that was closed without being inserted, until the page is left
let unfinished: Circuit | null = null

const usualStyle = (): SymbolStyle =>
  customLocalStorage.getItem(STYLE_KEY) === 'european' ? 'european' : 'american'

export type OpenedCircuit = { circuit: Circuit; frame: Frame }

function hintFor(tool: Tool) {
  if (tool === 'select') return 'circuit_maker_hint_select'
  if (tool === 'wire') return 'circuit_maker_hint_wire'
  if (tool === 'op-amp') return 'circuit_maker_hint_op_amp'
  if (isNodeKind(tool)) {
    return tool === 'npn' || tool === 'pnp' || tool === 'nmos'
      ? 'circuit_maker_hint_transistor'
      : 'circuit_maker_hint_point'
  }
  switch (tool) {
    case 'battery':
    case 'voltage-source':
    case 'controlled-voltage':
    case 'polar-capacitor':
      return 'circuit_maker_hint_plus'
    case 'current-source':
    case 'controlled-current':
      return 'circuit_maker_hint_current'
    case 'diode':
    case 'led':
    case 'zener':
      return 'circuit_maker_hint_diode'
    default:
      return 'circuit_maker_hint_line'
  }
}

/** A drawing board for circuits, written as circuitikz */
export default function CircuitModal({
  opened,
  unreadable,
  hasPreamble,
  onInsert,
  onCancel,
}: {
  /** The circuit at the cursor, to change it */
  opened: OpenedCircuit | null
  /** Whether the cursor is in a circuit that this tool can't read */
  unreadable: boolean
  hasPreamble: boolean
  onInsert: (code: string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const { now, change, undo, redo, canUndo, canRedo } = useHistory<Circuit>(
    () =>
      opened
        ? { ...opened.circuit, parts: centred(opened.circuit.parts) }
        : { ...EMPTY_CIRCUIT, style: usualStyle() }
  )
  const { parts, style, dots } = now
  const [tool, setTool] = useState<Tool>(opened ? 'select' : 'resistor')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const selected = parts.find(({ id }) => id === selectedId) ?? null
  const [kept, setKept] = useState(opened ? null : unfinished)
  const frame = opened?.frame
  const [isFigure, setIsFigure] = useState(frame?.type === 'figure')
  const [caption, setCaption] = useState(
    frame?.type === 'figure' ? frame.caption : ''
  )
  const [label, setLabel] = useState(
    frame?.type === 'figure' ? frame.label : ''
  )
  const canvas = useRef<CanvasHandle>(null)
  const labelInput = useRef<HTMLInputElement>(null)

  const put = useCallback(
    (part: Part, tag: string | null = null) => {
      change(
        circuit => ({ ...circuit, parts: putPart(circuit.parts, part) }),
        tag
      )
      setSelectedId(part.id)
    },
    [change]
  )
  // typed text never moves wires
  const edit = (part: Part, tag?: string) =>
    change(
      circuit => ({
        ...circuit,
        parts: circuit.parts.map(other =>
          other.id === part.id ? part : other
        ),
      }),
      tag ? `${part.id} ${tag}` : null
    )
  const remove = () => {
    if (!selected) return
    change(circuit => ({
      ...circuit,
      parts: circuit.parts.filter(({ id }) => id !== selected.id),
    }))
    canvas.current?.focus()
  }
  const rotate = () => selected && put(rotatePart(selected))

  const load = (next: Part[]) => {
    change(circuit => ({ ...circuit, parts: next }))
    setSelectedId(null)
    setTool('select')
    // the new parts have to be there first
    window.setTimeout(() => canvas.current?.fit())
  }
  const setStyle = (style: SymbolStyle) => {
    change(circuit => ({
      ...circuit,
      style,
      parts: circuit.parts.map(part => withDirection(part, style)),
    }))
    if (!opened) customLocalStorage.setItem(STYLE_KEY, style)
  }

  const problem = circuitProblem(now)
  const cleanLabel = label.trim().replace(/^fig:/, '')
  const labelInvalid = isFigure && !isLabelName(cleanLabel)
  const code = useMemo(() => {
    if (problem) return ''
    const around: Frame =
      frame?.type === 'kept'
        ? frame
        : isFigure
          ? {
              type: 'figure',
              caption,
              label: cleanLabel,
              placement: frame?.type === 'figure' ? frame.placement : 'htbp',
            }
          : { type: 'center' }
    return circuitCode(now, around)
  }, [caption, cleanLabel, frame, isFigure, now, problem])

  const width = useMemo(() => {
    const xs = parts.flatMap(pinsOf).map(({ x }) => x)
    return xs.length > 0 ? Math.max(...xs) - Math.min(...xs) : 0
  }, [parts])

  const cancel = () => {
    if (!opened && canUndo && parts.length > 0) unfinished = now
    onCancel()
  }
  const insert = () => {
    if (problem || labelInvalid) return
    if (!opened) unfinished = null
    onInsert(code)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // from a field Escape goes back to the drawing first
    if (event.key === 'Escape') {
      if ((event.target as Element).id === 'circuit-maker-canvas') return
      event.stopPropagation()
      canvas.current?.focus()
      return
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return
    const key = event.key.toLowerCase()
    // text fields have an undo of their own
    if (
      event.target instanceof HTMLInputElement &&
      event.target.type !== 'checkbox' &&
      event.target.type !== 'radio' &&
      key !== 'enter'
    ) {
      return
    }
    if (key === 'enter') insert()
    else if (key === 'z' && !event.shiftKey) undo()
    else if (key === 'y' || (key === 'z' && event.shiftKey)) redo()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  const button = (
    label: string,
    Picture: Icon,
    onClick: () => void,
    disabled = false
  ) => (
    <button
      type="button"
      className="circuit-maker-icon"
      aria-label={t(label)}
      title={t(label)}
      disabled={disabled}
      onClick={onClick}
    >
      <Picture size={20} aria-hidden="true" />
    </button>
  )

  return (
    <OLModal
      show
      themed
      onHide={cancel}
      // a click beside the dialog would throw the drawing away
      backdrop="static"
      dialogClassName="circuit-maker-dialog"
      id="circuit-maker-modal"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.getElementById('circuit-maker-canvas') ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>
          {opened ? t('circuit_maker_edit_title') : t('circuit_maker_title')}
        </OLModalTitle>
      </OLModalHeader>
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div className="circuit-maker" onKeyDown={onKeyDown}>
        <OLModalBody>
          {unreadable && (
            <Notification
              type="info"
              className="mb-3"
              content={t('circuit_maker_unreadable')}
            />
          )}
          {!hasPreamble && (
            <p className="text-muted">{t('circuit_maker_no_preamble')}</p>
          )}
          <div className="circuit-maker-board">
            <CircuitPalette
              tool={tool}
              style={style}
              onTool={tool => {
                setTool(tool)
                if (tool !== 'select') setSelectedId(null)
              }}
            />
            <div className="circuit-maker-middle">
              <div className="circuit-maker-toolbar" role="group">
                {button('undo', ArrowUUpLeft, undo, !canUndo)}
                {button('redo', ArrowUUpRight, redo, !canRedo)}
                <span className="circuit-maker-gap" />
                {button(
                  'circuit_maker_rotate',
                  ArrowCounterClockwise,
                  rotate,
                  !selected
                )}
                {button('delete', Trash, remove, !selected)}
                <span className="circuit-maker-gap" />
                {button('zoom_out', MagnifyingGlassMinus, () =>
                  canvas.current?.zoom(0.8)
                )}
                {button('zoom_in', MagnifyingGlassPlus, () =>
                  canvas.current?.zoom(1.25)
                )}
                {button('circuit_maker_fit', CornersOut, () =>
                  canvas.current?.fit()
                )}
                <span className="circuit-maker-spring" />
                <div
                  className="circuit-maker-styles"
                  role="group"
                  aria-label={t('circuit_maker_style')}
                >
                  {(['american', 'european'] as const).map(name => (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={style === name}
                      onClick={() => setStyle(name)}
                    >
                      {t(`circuit_maker_style_${name}`)}
                    </button>
                  ))}
                </div>
              </div>
              <CircuitCanvas
                ref={canvas}
                circuit={now}
                tool={tool}
                selected={selected}
                onTool={setTool}
                onSelect={part => setSelectedId(part?.id ?? null)}
                onPut={put}
                onDelete={remove}
                onRotate={rotate}
                onEdit={() => labelInput.current?.focus()}
                hint={t(hintFor(tool))}
              />
            </div>
            <div className="circuit-maker-side">
              {selected ? (
                <PartPanel
                  key={selected.id}
                  ref={labelInput}
                  part={selected}
                  parts={parts}
                  onChange={edit}
                  onRotate={rotate}
                  onDelete={remove}
                  onDone={() => canvas.current?.focus()}
                />
              ) : (
                <Starters
                  kept={parts.length === 0 ? kept : null}
                  style={style}
                  onStart={load}
                  onKept={circuit => {
                    change(() => circuit)
                    setKept(null)
                    window.setTimeout(() => canvas.current?.fit())
                  }}
                />
              )}
            </div>
          </div>

          <div className="circuit-maker-options">
            <OLFormCheckbox
              id="circuit-maker-dots"
              label={t('circuit_maker_dots')}
              checked={dots}
              onChange={event => {
                const dots = event.target.checked
                change(circuit => ({ ...circuit, dots }))
              }}
            />
            {frame?.type !== 'kept' && (
              <OLFormCheckbox
                id="circuit-maker-figure"
                label={t('circuit_maker_figure')}
                checked={isFigure}
                onChange={event => setIsFigure(event.target.checked)}
              />
            )}
          </div>
          {isFigure && (
            <div className="circuit-maker-figure">
              <OLFormGroup controlId="circuit-maker-caption">
                <OLFormLabel>{t('circuit_maker_caption')}</OLFormLabel>
                <OLFormControl
                  value={caption}
                  onChange={event => setCaption(event.target.value)}
                />
              </OLFormGroup>
              <OLFormGroup controlId="circuit-maker-figure-label">
                <OLFormLabel>{t('circuit_maker_figure_label')}</OLFormLabel>
                <OLFormControl
                  className="font-monospace"
                  placeholder="rc-circuit"
                  spellCheck={false}
                  autoComplete="off"
                  value={label}
                  disabled={!caption.trim()}
                  onChange={event => setLabel(event.target.value)}
                  isInvalid={labelInvalid}
                />
                {labelInvalid && (
                  <OLFormFeedback type="invalid" className="d-block">
                    {t('circuit_maker_figure_label_invalid')}
                  </OLFormFeedback>
                )}
              </OLFormGroup>
            </div>
          )}
          {width > PAGE_WIDTH && (
            <p className="circuit-maker-wide">
              {t('circuit_maker_wide', {
                width: Math.ceil(width),
                page: PAGE_WIDTH,
              })}
            </p>
          )}
          {code && (
            <details className="circuit-maker-code">
              <summary>{t('latex_to_insert')}</summary>
              <pre data-testid="circuit-maker-code">
                <code>{code}</code>
              </pre>
            </details>
          )}
        </OLModalBody>
      </div>
      <OLModalFooter>
        {problem === 'text' && (
          <span className="circuit-maker-problem" role="alert">
            {t('circuit_maker_problem_text')}
          </span>
        )}
        <OLButton variant="secondary" onClick={cancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          disabled={problem !== null || labelInvalid}
          onClick={insert}
        >
          {opened ? t('circuit_maker_update') : t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

function Starters({
  kept,
  style,
  onStart,
  onKept,
}: {
  kept: Circuit | null
  style: SymbolStyle
  onStart: (parts: Part[]) => void
  onKept: (circuit: Circuit) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="circuit-maker-starters">
      {kept && (
        <OLButton
          variant="secondary"
          size="sm"
          className="circuit-maker-kept"
          onClick={() => onKept(kept)}
        >
          {t('circuit_maker_kept')}
        </OLButton>
      )}
      <h3 id="circuit-maker-starters-title">{t('circuit_maker_starters')}</h3>
      <ul aria-labelledby="circuit-maker-starters-title">
        {STARTERS.map(starter => (
          <li key={starter.name}>
            <button
              type="button"
              onClick={() =>
                onStart(
                  centred(starter.parts.map(part => withDirection(part, style)))
                )
              }
            >
              <Thumbnail starter={starter} style={style} />
              <span>{t(starter.name)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Thumbnail({
  starter,
  style,
}: {
  starter: Starter
  style: SymbolStyle
}) {
  const circuit = useMemo<Circuit>(
    () => ({
      // names would be too small to read
      parts: starter.parts.map((part, i) => ({
        ...part,
        id: i,
        label: '',
        value: '',
        voltage: null,
        current: null,
      })),
      style,
      dots: true,
    }),
    [starter, style]
  )
  const { left, right, top, bottom } = boundingBox(circuit.parts)!
  return (
    <svg
      viewBox={`${left} ${-top} ${right - left} ${top - bottom}`}
      aria-hidden="true"
      focusable="false"
    >
      <CircuitDrawing circuit={circuit} />
    </svg>
  )
}

/** Forgets the drawing that was closed, for tests */
export const forgetUnfinished = () => {
  unfinished = null
}
