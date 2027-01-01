import {
  KeyboardEvent,
  PointerEvent,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowDown,
  ArrowRight,
  ArrowUUpLeft,
  ArrowUUpRight,
} from '@phosphor-icons/react'
import type { PreambleNeeds } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import Notification from '@/shared/components/notification'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import {
  Arrow,
  Chart,
  EMPTY_CHART,
  Kind,
  KINDS,
  MAX_SHAPES,
  Point,
  routeArrows,
  Shape,
  shapeSize,
  Side,
} from '../chart'
import { isInvalidLabel } from '../label'
import { Direction, freePlace, newId, nextPlace, tidyLayout } from '../layout'
import { starterChart, STARTERS, Starter } from '../starters'
import {
  Area,
  Figure,
  fitChart,
  flowchartCode,
  flowchartNeeds,
  Frame,
  isInvalidChart,
  isInvalidFigureLabel,
} from '../tikz-code'
import { ChartPicture, PX, ShapeBody } from './chart-drawing'
import FlowchartCanvas, { CanvasHandle, Selection } from './flowchart-canvas'
import {
  ArrowInspector,
  KIND_LABELS,
  ShapeInspector,
} from './flowchart-inspector'
import '../../stylesheets/flowchart-maker.scss'

const STARTER_LABELS: Record<Starter, string> = {
  simple: 'flowchart_starter_simple',
  loop: 'flowchart_starter_loop',
  phases: 'flowchart_starter_phases',
  login: 'flowchart_starter_login',
}

const DEFAULT_COLOURS = {
  start: 'grey',
  process: 'blue',
  decision: 'orange',
  data: 'green',
  state: 'blue',
  note: 'plain',
} as const

const MAX_UNDO = 100

type History = {
  past: Chart[]
  chart: Chart
  future: Chart[]
  /** Changes with the same key in a row, such as typed letters, are one step */
  key: string | null
}

function useHistory(initial: Chart) {
  const [history, setHistory] = useState<History>({
    past: [],
    chart: initial,
    future: [],
    key: null,
  })
  const change = useCallback(
    (update: (chart: Chart) => Chart, key: string | null = null) =>
      setHistory(history => {
        const chart = update(history.chart)
        if (chart === history.chart) return history
        const past =
          key && key === history.key
            ? history.past
            : [...history.past.slice(-MAX_UNDO), history.chart]
        return { past, chart, future: [], key }
      }),
    []
  )
  const undo = useCallback(
    () =>
      setHistory(({ past, chart, future, key }) =>
        past.length === 0
          ? { past, chart, future, key }
          : {
              past: past.slice(0, -1),
              chart: past[past.length - 1],
              future: [chart, ...future],
              key: null,
            }
      ),
    []
  )
  const redo = useCallback(
    () =>
      setHistory(({ past, chart, future, key }) =>
        future.length === 0
          ? { past, chart, future, key }
          : {
              past: [...past, chart],
              chart: future[0],
              future: future.slice(1),
              key: null,
            }
      ),
    []
  )
  return { ...history, change, undo, redo }
}

export type FlowchartModalProps = {
  /** The chart under the cursor that is changed, or null for a new one */
  initial: { chart: Chart; frame: Figure | 'center' | 'other' | 'bare' } | null
  /** The cursor is in a flowchart that can't be read any more */
  wasChanged: boolean
  hasPreamble: boolean
  /** The space on the pages of this document */
  area: Area
  /** A label for the figure that the document does not have yet */
  figureLabel: string
  /** What the cursor is in: in a figure, or in a box that can't hold one */
  place?: 'figure' | 'box' | 'text'
  onInsert: (code: string, needs: PreambleNeeds) => void
  onCancel: () => void
}

/** Draws a flowchart with shapes and arrows, and writes it as TikZ */
export default function FlowchartModal({
  initial,
  wasChanged,
  hasPreamble,
  area,
  figureLabel,
  place = 'text',
  onInsert,
  onCancel,
}: FlowchartModalProps) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const { chart, past, future, change, undo, redo } = useHistory(
    initial?.chart ?? EMPTY_CHART
  )
  const [selection, setSelection] = useState<Selection>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [inFigure, setInFigure] = useState(
    initial ? typeof initial.frame === 'object' : place === 'text'
  )
  const [figure, setFigure] = useState<Figure>(
    typeof initial?.frame === 'object'
      ? { ...initial.frame, label: initial.frame.label || figureLabel }
      : { caption: '', label: figureLabel }
  )
  const [figureChanged, setFigureChanged] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState('')
  const canvas = useRef<CanvasHandle>(null)

  const shape =
    selection?.type === 'shape'
      ? (chart.shapes.find(({ id }) => id === selection.id) ?? null)
      : null
  const arrow =
    selection?.type === 'arrow'
      ? (chart.arrows.find(({ id }) => id === selection.id) ?? null)
      : null
  const isEmpty = chart.shapes.length === 0
  const isFull = chart.shapes.length >= MAX_SHAPES
  const isDirty = past.length > 0 || figureChanged

  const describeShape = useCallback(
    ({ kind, label }: Shape) => {
      const text = label.replace(/\s+/g, ' ').trim()
      return text ? `${t(KIND_LABELS[kind])}: ${text}` : t(KIND_LABELS[kind])
    },
    [t]
  )

  // keyboard users go on where they were: on the shape or arrow
  const focusItem = (id: string | null) =>
    window.setTimeout(() => {
      const element = id && document.getElementById(`flowchart-${id}`)
      if (element) element.focus({ preventScroll: true })
      else canvas.current?.focus()
    })

  // The dialog takes the focus when the field on the canvas goes away, also
  // from what the person has just pressed
  const keepFocus = (element: Element) =>
    window.setTimeout(() => {
      // by now another label may be open
      if (!document.querySelector('.flowchart-editor')) {
        ;(element as HTMLElement).focus({ preventScroll: true })
      }
    })

  const isTouch = () =>
    Boolean(window.matchMedia?.('(pointer: coarse)').matches)

  const newShape = (kind: Kind): Shape => {
    const count = chart.shapes.filter(shape => shape.kind === kind).length
    const labels: Record<Kind, string> = {
      start: count === 0 ? t('flowchart_text_start') : t('flowchart_text_end'),
      process: t('flowchart_text_step'),
      decision: t('flowchart_text_question'),
      data: t('flowchart_text_data'),
      state: `$q_{${count}}$`,
      note: t('flowchart_text_note'),
    }
    // the same look as the shapes of this kind that are there
    const alike = [...chart.shapes].reverse().find(shape => shape.kind === kind)
    const allPlain =
      !isEmpty &&
      chart.shapes.every(
        ({ kind, colour }) => kind === 'note' || colour === 'plain'
      )
    return {
      id: newId(kind),
      kind,
      x: 0,
      y: 0,
      label: labels[kind],
      colour: alike?.colour ?? (allPlain ? 'plain' : DEFAULT_COLOURS[kind]),
      width: alike?.width ?? 'normal',
    }
  }

  const newArrow = (
    chart: Chart,
    from: string,
    to: string,
    fromSide: Side | null = null
  ): Arrow => {
    // the ways out of a decision are Yes and No
    const source = chart.shapes.find(({ id }) => id === from)
    const answers = chart.arrows
      .filter(arrow => arrow.from === from)
      .map(({ label }) => label)
    const label =
      source?.kind === 'decision'
        ? ([t('flowchart_yes'), t('flowchart_no')].find(
            answer => !answers.includes(answer)
          ) ?? '')
        : ''
    const arrow: Arrow = {
      id: newId('arrow'),
      from,
      to,
      label,
      straight: false,
      dashed: false,
      fromSide: null,
      toSide: null,
    }
    if (!fromSide) return arrow
    // the side is only kept when the arrow would not take it anyway
    const route = routeArrows({
      ...chart,
      arrows: [...chart.arrows, arrow],
    }).get(arrow.id)
    return route?.fromSide === fromSide ? arrow : { ...arrow, fromSide }
  }

  const add = (added: Shape, from: Shape | null, side: Side | null = null) => {
    if (isFull) return
    change(chart => {
      const shapes = [...chart.shapes, added]
      if (!from) return { ...chart, shapes }
      const next = { ...chart, shapes }
      return {
        shapes,
        arrows: [...chart.arrows, newArrow(next, from.id, added.id, side)],
      }
    })
    setSelection({ type: 'shape', id: added.id })
    setMessage(
      from
        ? t('flowchart_added_connected', {
            shape: describeShape(added),
            from: describeShape(from),
            interpolation: { escapeValue: false },
          })
        : t('flowchart_added', {
            shape: describeShape(added),
            interpolation: { escapeValue: false },
          })
    )
    // on a phone the keyboard would hide the chart after every step
    if (isTouch()) focusItem(added.id)
    else setEditing(added.id)
  }

  const addNext = (kind: Kind) => {
    const added = newShape(kind)
    const from = kind === 'note' ? null : shape
    add({ ...added, ...nextPlace(chart, added, shape) }, from)
  }

  const addAt = (kind: Kind, place: Point) => {
    const added = newShape(kind)
    const snapped = {
      ...added,
      x: Math.round(place.x * 2) / 2,
      y: Math.round(place.y * 2) / 2,
    }
    add({ ...snapped, ...freePlace(chart.shapes, snapped) }, null)
  }

  const addFrom = (id: string, side: Side, place: Point | null) => {
    const from = chart.shapes.find(shape => shape.id === id)
    if (!from) return
    const added = newShape('process')
    const at = place ?? nextPlace(chart, added, from, side)
    add(
      { ...added, ...freePlace(chart.shapes, { ...added, ...at }) },
      from,
      side
    )
  }

  const connect = (from: string, to: string, side: Side | null = null) => {
    if (chart.arrows.some(arrow => arrow.from === from && arrow.to === to)) {
      const existing = chart.arrows.find(
        arrow => arrow.from === from && arrow.to === to
      )!
      setSelection({ type: 'arrow', id: existing.id })
      return
    }
    const added = newArrow(chart, from, to, side)
    change(chart => ({ ...chart, arrows: [...chart.arrows, added] }))
    setSelection({ type: 'arrow', id: added.id })
    focusItem(added.id)
  }

  const changeShape = (id: string, update: Partial<Shape>, key?: string) =>
    change(
      chart => ({
        ...chart,
        shapes: chart.shapes.map(shape =>
          shape.id === id ? { ...shape, ...update } : shape
        ),
      }),
      key ? `${key} ${id}` : null
    )
  const changeArrow = (id: string, update: Partial<Arrow>, key?: string) =>
    change(
      chart => ({
        ...chart,
        arrows: chart.arrows.map(arrow =>
          arrow.id === id ? { ...arrow, ...update } : arrow
        ),
      }),
      key ? `${key} ${id}` : null
    )

  const setLabel = (id: string, label: string) => {
    const old =
      chart.shapes.find(shape => shape.id === id) ??
      chart.arrows.find(arrow => arrow.id === id)
    if (!old || old.label === label) return
    if (chart.arrows.some(arrow => arrow.id === id)) changeArrow(id, { label })
    else changeShape(id, { label })
  }

  const move = (id: string, place: Point, byKeyboard: boolean) => {
    const old = chart.shapes.find(shape => shape.id === id)
    if (!old || (old.x === place.x && old.y === place.y)) return
    changeShape(id, place, byKeyboard ? 'move' : undefined)
  }

  const remove = () => {
    if (!shape && !arrow) return
    const id = (shape ?? arrow)!.id
    change(({ shapes, arrows }) => ({
      shapes: shapes.filter(shape => shape.id !== id),
      arrows: arrows.filter(
        arrow => arrow.id !== id && arrow.from !== id && arrow.to !== id
      ),
    }))
    setSelection(null)
    setMessage(t('flowchart_deleted'))
    focusItem(null)
  }

  const duplicate = () => {
    if (!shape || isFull) return
    const size = shapeSize(shape)
    const copy = {
      ...shape,
      id: newId(shape.kind),
      x: shape.x + Math.ceil(size.halfWidth * 4 + 2) / 2,
    }
    const added = { ...copy, ...freePlace(chart.shapes, copy) }
    change(chart => ({ ...chart, shapes: [...chart.shapes, added] }))
    setSelection({ type: 'shape', id: added.id })
    focusItem(added.id)
  }

  const showAll = () => window.setTimeout(() => canvas.current?.fit())

  const tidy = (direction: Direction) => {
    change(chart => tidyLayout(chart, direction))
    showAll()
  }

  const start = (starter: Starter) => {
    change(() => starterChart(starter, t))
    setSelection(null)
    showAll()
    focusItem(null)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
    const key = event.key.toLowerCase()
    if (event.ctrlKey || event.metaKey) {
      const action =
        key === 'z'
          ? event.shiftKey
            ? redo
            : undo
          : key === 'y'
            ? redo
            : key === 'd'
              ? duplicate
              : null
      if (action) {
        event.preventDefault()
        action()
      }
    } else if (
      (event.key === 'Delete' || event.key === 'Backspace') &&
      (shape || arrow)
    ) {
      event.preventDefault()
      remove()
    }
  }

  const close = () => {
    if (!isDirty || isEmpty) {
      onCancel()
      return
    }
    setConfirming(true)
    window.setTimeout(() => document.getElementById('flowchart-go-on')?.focus())
  }

  const keepsFigure = initial?.frame === 'other' || place === 'figure'
  const frame: Frame = keepsFigure
    ? 'bare'
    : inFigure
      ? { figure }
      : initial?.frame === 'bare'
        ? 'bare'
        : 'center'
  const routes = useMemo(() => routeArrows(chart), [chart])
  const code = useMemo(
    () => flowchartCode(chart, frame, area),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chart, area, inFigure, figure]
  )
  const fit = useMemo(
    () => fitChart(chart, routes, area),
    [area, chart, routes]
  )
  const badCaption = inFigure && !keepsFigure && isInvalidLabel(figure.caption)
  const badLabel =
    inFigure && !keepsFigure && isInvalidFigureLabel(figure.label)
  const canInsert = code !== null && !badCaption && !badLabel

  const updateFigure = (update: Partial<Figure>) => {
    setFigure(figure => ({ ...figure, ...update }))
    setFigureChanged(true)
  }

  return (
    <OLModal
      show
      onHide={close}
      onEscapeKeyDown={(event: globalThis.KeyboardEvent) => {
        // Escape first leaves what is going on in the chart
        if (selection || confirming) {
          event.preventDefault()
          setSelection(null)
          setConfirming(false)
          canvas.current?.focus()
        }
      }}
      backdrop="static"
      size="lg"
      dialogClassName="flowchart-dialog"
      id="flowchart-modal"
      themed={themed}
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.querySelector<HTMLElement>('.flowchart-palette button') ??
        undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('flowchart')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
        <div className="flowchart-maker" onKeyDown={onKeyDown}>
          {wasChanged && (
            <Notification
              type="warning"
              className="flowchart-notice"
              content={t('flowchart_was_changed')}
            />
          )}
          {!hasPreamble && (
            <p className="flowchart-notice flowchart-quiet">
              {t('flowchart_no_preamble')}
            </p>
          )}
          <div className="flowchart-bar">
            <Palette
              disabled={isFull}
              onAdd={addNext}
              onDrop={(kind, x, y) => {
                const place = canvas.current?.placeAt(x, y)
                if (place) addAt(kind, isEmpty ? { x: 0, y: 0 } : place)
              }}
            />
            <div className="flowchart-tools">
              <ToolButton
                label={t('undo')}
                icon={<ArrowUUpLeft size={18} />}
                disabled={past.length === 0}
                onClick={undo}
              />
              <ToolButton
                label={t('redo')}
                icon={<ArrowUUpRight size={18} />}
                disabled={future.length === 0}
                onClick={redo}
              />
              <span className="flowchart-divider" />
              <span className="flowchart-tools-label">
                {t('flowchart_tidy')}
              </span>
              <ToolButton
                label={t('flowchart_tidy_down')}
                icon={<ArrowDown size={18} />}
                disabled={isEmpty}
                onClick={() => tidy('down')}
              />
              <ToolButton
                label={t('flowchart_tidy_right')}
                icon={<ArrowRight size={18} />}
                disabled={isEmpty}
                onClick={() => tidy('right')}
              />
            </div>
          </div>
          <div className="flowchart-main">
            <FlowchartCanvas
              ref={canvas}
              chart={chart}
              routes={routes}
              selection={selection}
              onSelect={setSelection}
              editing={editing}
              onEdit={(id, next) => {
                setEditing(id)
                if (id !== null) return
                if (next) keepFocus(next)
                else focusItem(editing)
              }}
              onLabel={setLabel}
              onMove={move}
              onConnect={connect}
              onAddFrom={addFrom}
              describeShape={describeShape}
            >
              <Starters onStart={start} />
            </FlowchartCanvas>
            <div className="flowchart-side">
              {shape ? (
                <ShapeInspector
                  key={shape.id}
                  chart={chart}
                  shape={shape}
                  describeShape={describeShape}
                  onChange={update =>
                    changeShape(
                      shape.id,
                      update,
                      'label' in update ? 'label' : undefined
                    )
                  }
                  onConnect={to => connect(shape.id, to)}
                  onDuplicate={duplicate}
                  onDelete={remove}
                />
              ) : arrow ? (
                <ArrowInspector
                  key={arrow.id}
                  arrow={arrow}
                  fromDecision={
                    chart.shapes.find(({ id }) => id === arrow.from)?.kind ===
                    'decision'
                  }
                  name={[arrow.from, arrow.to]
                    .map(end => chart.shapes.find(({ id }) => id === end))
                    .map(
                      end => end?.label.trim() || (end && describeShape(end))
                    )
                    .join(' → ')}
                  onChange={update =>
                    changeArrow(
                      arrow.id,
                      update,
                      'label' in update ? 'label' : undefined
                    )
                  }
                  onTurn={() =>
                    changeArrow(arrow.id, {
                      from: arrow.to,
                      to: arrow.from,
                      fromSide: arrow.toSide,
                      toSide: arrow.fromSide,
                    })
                  }
                  onDelete={remove}
                />
              ) : (
                <ul className="flowchart-hints">
                  <li>{t('flowchart_hint_add')}</li>
                  <li>{t('flowchart_hint_connect')}</li>
                  <li>{t('flowchart_hint_label')}</li>
                  <li>{t('flowchart_hint_keys')}</li>
                </ul>
              )}
              <section className="flowchart-panel flowchart-figure">
                {keepsFigure ? (
                  <p className="flowchart-quiet mb-0">
                    {t('flowchart_keeps_figure')}
                  </p>
                ) : (
                  <>
                    <OLFormCheckbox
                      id="flowchart-in-figure"
                      label={t('flowchart_in_figure')}
                      checked={inFigure}
                      onChange={event => {
                        setInFigure(event.target.checked)
                        setFigureChanged(true)
                      }}
                    />
                    {inFigure && (
                      <>
                        <OLFormGroup controlId="flowchart-caption">
                          <OLFormLabel>{t('flowchart_caption')}</OLFormLabel>
                          <OLFormControl
                            value={figure.caption}
                            placeholder={t('flowchart_caption_example')}
                            onChange={event =>
                              updateFigure({ caption: event.target.value })
                            }
                            isInvalid={badCaption}
                          />
                          {badCaption && (
                            <OLFormFeedback type="invalid" className="d-block">
                              {t('flowchart_label_invalid')}
                            </OLFormFeedback>
                          )}
                        </OLFormGroup>
                        <OLFormGroup controlId="flowchart-figure-label">
                          <OLFormLabel>
                            {t('flowchart_figure_label')}
                          </OLFormLabel>
                          <OLFormControl
                            className="font-monospace"
                            spellCheck={false}
                            autoComplete="off"
                            value={figure.label}
                            disabled={!figure.caption.trim()}
                            onChange={event =>
                              updateFigure({ label: event.target.value })
                            }
                            isInvalid={badLabel}
                          />
                          {badLabel && (
                            <OLFormFeedback type="invalid" className="d-block">
                              {t('flowchart_figure_label_invalid')}
                            </OLFormFeedback>
                          )}
                        </OLFormGroup>
                      </>
                    )}
                  </>
                )}
              </section>
            </div>
          </div>
          {isInvalidChart(chart) && (
            <p className="flowchart-problem" role="alert">
              {t('flowchart_label_invalid')}
            </p>
          )}
          {isFull && (
            <p className="flowchart-problem">
              {t('flowchart_full', { number: MAX_SHAPES })}
            </p>
          )}
          {fit.resize && fit.percent < 90 && (
            <p className="flowchart-quiet flowchart-notice mt-2">
              {t('flowchart_shrunk', { percent: fit.percent })}
            </p>
          )}
          {code && (
            <details className="flowchart-code">
              <summary>{t('latex_to_insert')}</summary>
              {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
              <pre data-testid="flowchart-code" tabIndex={0}>
                <code>{code}</code>
              </pre>
            </details>
          )}
          <div role="status" className="visually-hidden">
            {message}
          </div>
        </div>
      </OLModalBody>
      <OLModalFooter>
        {confirming ? (
          <>
            <span role="alert" className="flowchart-confirm">
              {t('flowchart_discard_question')}
            </span>
            <OLButton
              variant="secondary"
              id="flowchart-go-on"
              onClick={() => setConfirming(false)}
            >
              {t('flowchart_go_on')}
            </OLButton>
            <OLButton variant="danger" onClick={onCancel}>
              {t('flowchart_discard')}
            </OLButton>
          </>
        ) : (
          <>
            <OLButton variant="secondary" onClick={close}>
              {t('cancel')}
            </OLButton>
            <OLButton
              variant="primary"
              disabled={!canInsert}
              onClick={() => canInsert && onInsert(code, flowchartNeeds(chart))}
            >
              {initial ? t('flowchart_update') : t('insert')}
            </OLButton>
          </>
        )}
      </OLModalFooter>
    </OLModal>
  )
}

function ToolButton({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string
  icon: React.ReactElement
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="flowchart-tool"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
    </button>
  )
}

function Starters({ onStart }: { onStart: (starter: Starter) => void }) {
  const { t } = useTranslation()
  return (
    <div className="flowchart-starters">
      <p className="flowchart-starters-title">{t('flowchart_empty')}</p>
      <div className="flowchart-starters-list">
        {STARTERS.map(starter => (
          <button
            key={starter}
            type="button"
            className="flowchart-starter"
            onClick={() => onStart(starter)}
          >
            <ChartPicture
              chart={starterChart(starter, t)}
              width={146}
              height={190}
            />
            <span>{t(STARTER_LABELS[starter])}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Press a shape to add it, or drag it to its place */
function Palette({
  disabled,
  onAdd,
  onDrop,
}: {
  disabled: boolean
  onAdd: (kind: Kind) => void
  onDrop: (kind: Kind, clientX: number, clientY: number) => void
}) {
  const { t } = useTranslation()
  const start = useRef<{ kind: Kind; x: number; y: number } | null>(null)
  const wasDragged = useRef(false)
  const [ghost, setGhost] = useState<{
    kind: Kind
    x: number
    y: number
  } | null>(null)

  const onPointerDown = (event: PointerEvent, kind: Kind) => {
    if (event.button !== 0) return
    wasDragged.current = false
    start.current = { kind, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }
  const onPointerMove = (event: PointerEvent) => {
    const from = start.current
    if (!from) return
    const { clientX: x, clientY: y } = event
    if (!wasDragged.current && Math.hypot(x - from.x, y - from.y) < 8) return
    wasDragged.current = true
    setGhost({ kind: from.kind, x, y })
  }
  const onPointerUp = (event: PointerEvent) => {
    const from = start.current
    start.current = null
    setGhost(null)
    if (from && wasDragged.current && event.type === 'pointerup') {
      onDrop(from.kind, event.clientX, event.clientY)
    }
  }

  return (
    <div
      className="flowchart-palette"
      role="group"
      aria-label={t('flowchart_add_shape')}
    >
      {KINDS.map(kind => (
        <button
          key={kind}
          type="button"
          disabled={disabled}
          onPointerDown={event => onPointerDown(event, kind)}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClick={() => {
            if (!wasDragged.current) onAdd(kind)
            wasDragged.current = false
          }}
        >
          <KindIcon kind={kind} />
          <span>{t(KIND_LABELS[kind])}</span>
        </button>
      ))}
      {ghost && (
        <div
          className="flowchart-ghost"
          style={{ left: ghost.x, top: ghost.y }}
          aria-hidden
        >
          <KindIcon kind={ghost.kind} scale={0.8} />
        </div>
      )}
    </div>
  )
}

function KindIcon({ kind, scale = 0.28 }: { kind: Kind; scale?: number }) {
  if (kind === 'note') return <span className="flowchart-note-icon">Aa</span>
  const shape: Shape = {
    id: '',
    kind,
    colour: DEFAULT_COLOURS[kind],
    width: 'normal',
    label: '',
    x: 0,
    y: 0,
  }
  const size = shapeSize(shape)
  const width = 2 * (size.halfWidth + size.lean) * PX * scale + 3
  const height = 2 * size.halfHeight * PX * scale + 3
  return (
    <svg width={width} height={height} aria-hidden>
      <g transform={`translate(${width / 2},${height / 2}) scale(${scale})`}>
        <ShapeBody shape={shape} />
      </g>
    </svg>
  )
}
