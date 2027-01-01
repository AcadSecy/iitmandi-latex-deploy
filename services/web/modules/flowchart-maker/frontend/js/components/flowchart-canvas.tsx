import {
  forwardRef,
  KeyboardEvent,
  PointerEvent,
  ReactNode,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import {
  CornersOut,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
} from '@phosphor-icons/react'
import {
  arrowLabelBox,
  Chart,
  chartBox,
  Point,
  port,
  Route,
  routeArrows,
  Shape,
  shapeAt,
  shapeBox,
  shapeSize,
  Side,
  SIDES,
  snap,
  TEXT_WIDTHS,
} from '../chart'
import { isInvalidLabel } from '../label'
import { ArrowBody, Labels, outline, PX, ShapeBody } from './chart-drawing'

export type Selection = { type: 'shape' | 'arrow'; id: string } | null

export type CanvasHandle = {
  /** The place in the chart under a point of the window, if it is on it */
  placeAt: (clientX: number, clientY: number) => Point | null
  /** Shows the whole chart */
  fit: () => void
  focus: () => void
}

type View = { x: number; y: number; scale: number }

type Gesture =
  | { type: 'pan'; x: number; y: number; view: View }
  | { type: 'move'; shape: Shape; x: number; y: number; opensLabel: boolean }
  | { type: 'press'; id: string; opensLabel: boolean }
  | { type: 'link'; from: Shape; side: Side; x: number; y: number }
  | { type: 'pinch'; distance: number; middle: Point; view: View }

const MIN_SCALE = 0.25
const MAX_SCALE = 2.5
const HANDLE_DISTANCE = 20
const NUDGE: Record<string, Point> = {
  ArrowUp: { x: 0, y: -0.5 },
  ArrowDown: { x: 0, y: 0.5 },
  ArrowLeft: { x: -0.5, y: 0 },
  ArrowRight: { x: 0.5, y: 0 },
}

const clampScale = (scale: number) =>
  Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))

/** The same view with another scale, keeping `at` where it is */
function zoomed(view: View, scale: number, at: Point): View {
  const next = clampScale(scale)
  return {
    scale: next,
    x: at.x - ((at.x - view.x) * next) / view.scale,
    y: at.y - ((at.y - view.y) * next) / view.scale,
  }
}

type Props = {
  chart: Chart
  routes: Map<string, Route>
  selection: Selection
  onSelect: (selection: Selection) => void
  /** The shape or arrow whose label is being typed on the canvas */
  editing: string | null
  /** With null when it is done, and what the person went to, if anything */
  onEdit: (id: string | null, next?: Element | null) => void
  onLabel: (id: string, label: string) => void
  onMove: (id: string, place: Point, byKeyboard: boolean) => void
  onConnect: (from: string, to: string, side: Side) => void
  /** A new step from one side of a shape, at a place or at the next free one */
  onAddFrom: (from: string, side: Side, place: Point | null) => void
  describeShape: (shape: Shape) => string
  /** Shown while the chart is empty */
  children?: ReactNode
}

/** The drawing area: select, move, connect, type, pan and zoom */
const FlowchartCanvas = forwardRef<CanvasHandle, Props>(
  function FlowchartCanvas(
    {
      chart,
      routes,
      selection,
      onSelect,
      editing,
      onEdit,
      onLabel,
      onMove,
      onConnect,
      onAddFrom,
      describeShape,
      children,
    },
    ref
  ) {
    const { t } = useTranslation()
    const rootRef = useRef<HTMLDivElement>(null)
    const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 })
    const [hovered, setHovered] = useState<string | null>(null)
    const [moving, setMoving] = useState<{ id: string; place: Point } | null>(
      null
    )
    const [linking, setLinking] = useState<{
      from: Shape
      side: Side
      at: Point
      target: Shape | null
    } | null>(null)
    const gesture = useRef<Gesture | null>(null)
    const pointers = useRef(new Map<number, Point>())
    // the canvas captures the pointer, so that the browser finds no double
    // click on a shape
    const lastPress = useRef<{ id: string; time: number } | null>(null)

    const chartRef = useRef(chart)
    chartRef.current = chart
    const fit = useCallback(() => {
      const root = rootRef.current
      const box = chartBox(chartRef.current)
      if (!root || !box) return
      const { width, height } = root.getBoundingClientRect()
      const scale = clampScale(
        Math.min(
          (width - 72) / ((box.right - box.left) * PX),
          (height - 72) / ((box.bottom - box.top) * PX),
          1.25
        )
      )
      setView({
        scale,
        x: width / 2 - ((box.left + box.right) / 2) * PX * scale,
        y: height / 2 - ((box.top + box.bottom) / 2) * PX * scale,
      })
    }, [])

    const toChart = (clientX: number, clientY: number): Point => {
      const { left, top } = rootRef.current!.getBoundingClientRect()
      return {
        x: (clientX - left - view.x) / view.scale / PX,
        y: (clientY - top - view.y) / view.scale / PX,
      }
    }

    useImperativeHandle(ref, () => ({
      placeAt: (clientX, clientY) => {
        const box = rootRef.current?.getBoundingClientRect()
        return box &&
          clientX >= box.left &&
          clientX <= box.right &&
          clientY >= box.top &&
          clientY <= box.bottom
          ? toChart(clientX, clientY)
          : null
      },
      fit,
      focus: () => rootRef.current?.focus(),
    }))

    // the first look at the chart, once the dialog has its size
    const hasShapes = chart.shapes.length > 0
    useLayoutEffect(() => {
      if (!hasShapes) return
      fit()
    }, [fit, hasShapes])
    useEffect(() => {
      const root = rootRef.current
      if (!root || typeof ResizeObserver === 'undefined') return
      let width = root.clientWidth
      const observer = new ResizeObserver(() => {
        if (root.clientWidth !== width) {
          width = root.clientWidth
          fit()
        }
      })
      observer.observe(root)
      return () => observer.disconnect()
    }, [fit])

    // a shape that was added or moved out of sight comes back into view
    const selected =
      selection?.type === 'shape'
        ? chart.shapes.find(({ id }) => id === selection.id)
        : undefined
    const placeKey = selected && `${selected.id} ${selected.x} ${selected.y}`
    useEffect(() => {
      const root = rootRef.current
      const shape = chartRef.current.shapes.find(
        ({ id }) => placeKey === undefined || placeKey.startsWith(`${id} `)
      )
      if (!root || !placeKey || !shape) return
      const { width, height } = root.getBoundingClientRect()
      if (!width || !height) return
      const box = shapeBox(shape)
      setView(view => {
        const margin = 34
        // below are the buttons for the zoom
        const bottom = 62
        const correct = (
          low: number,
          high: number,
          at: number,
          end: number
        ) => {
          const before = low * PX * view.scale + at - margin
          const after = high * PX * view.scale + at - end
          if (before < 0) return at - before
          return after > 0 ? at - Math.min(before, after) : at
        }
        const x = correct(box.left, box.right, view.x, width - margin)
        const y = correct(box.top, box.bottom, view.y, height - bottom)
        return x === view.x && y === view.y ? view : { ...view, x, y }
      })
    }, [placeKey])

    // the browser must not scroll or zoom the page instead
    useEffect(() => {
      const root = rootRef.current
      if (!root || !hasShapes) return
      const onWheel = (event: WheelEvent) => {
        event.preventDefault()
        const { left, top } = root.getBoundingClientRect()
        const at = { x: event.clientX - left, y: event.clientY - top }
        const unit = event.deltaMode === 1 ? 16 : 1
        setView(view =>
          event.ctrlKey || event.metaKey
            ? zoomed(
                view,
                view.scale * Math.exp((-event.deltaY * unit) / 300),
                at
              )
            : {
                ...view,
                x:
                  view.x -
                  (event.shiftKey ? event.deltaY : event.deltaX) * unit,
                y: view.y - (event.shiftKey ? 0 : event.deltaY) * unit,
              }
        )
      }
      root.addEventListener('wheel', onWheel, { passive: false })
      return () => root.removeEventListener('wheel', onWheel)
    }, [hasShapes])

    const zoomBy = (factor: number) => {
      const { width, height } = rootRef.current!.getBoundingClientRect()
      setView(view =>
        zoomed(view, view.scale * factor, { x: width / 2, y: height / 2 })
      )
    }

    const stopGesture = () => {
      gesture.current = null
      setMoving(null)
      setLinking(null)
    }

    const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
      const target = event.target as Element
      if (event.button !== 0 || target.closest('[data-flowchart-control]')) {
        return
      }
      if (!hasShapes) return
      const { clientX: x, clientY: y } = event
      pointers.current.set(event.pointerId, { x, y })
      if (pointers.current.size === 2) {
        const [a, b] = [...pointers.current.values()]
        stopGesture()
        gesture.current = {
          type: 'pinch',
          distance: Math.hypot(a.x - b.x, a.y - b.y),
          middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          view,
        }
        return
      }
      rootRef.current?.setPointerCapture?.(event.pointerId)
      const find = (name: string) =>
        target.closest(`[data-${name}]`)?.getAttribute(`data-${name}`)
      const side = find('handle')
      const shape = chart.shapes.find(({ id }) => id === find('shape'))
      const arrowId = find('arrow')
      const id = side ? undefined : (shape?.id ?? arrowId)
      // a finger opens the field of what is selected at once
      const opensLabel =
        id !== undefined &&
        ((lastPress.current?.id === id &&
          event.timeStamp - lastPress.current.time < 500) ||
          (event.pointerType === 'touch' && selection?.id === id))
      lastPress.current = id ? { id, time: event.timeStamp } : null
      if (side && shape) {
        gesture.current = {
          type: 'link',
          from: shape,
          side: side as Side,
          x,
          y,
        }
      } else if (shape) {
        gesture.current = {
          type: 'move',
          shape,
          x,
          y,
          opensLabel,
        }
        onSelect({ type: 'shape', id: shape.id })
      } else if (arrowId) {
        gesture.current = { type: 'press', id: arrowId, opensLabel }
        onSelect({ type: 'arrow', id: arrowId })
      } else {
        gesture.current = { type: 'pan', x, y, view }
      }
    }

    const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
      const { clientX: x, clientY: y } = event
      if (pointers.current.has(event.pointerId)) {
        pointers.current.set(event.pointerId, { x, y })
      }
      const now = gesture.current
      if (!now || now.type === 'press') return
      if (now.type === 'pinch') {
        const [a, b] = [...pointers.current.values()]
        if (!a || !b) return
        const { left, top } = rootRef.current!.getBoundingClientRect()
        const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
        const next = zoomed(
          now.view,
          (now.view.scale * Math.hypot(a.x - b.x, a.y - b.y)) / now.distance,
          { x: now.middle.x - left, y: now.middle.y - top }
        )
        setView({
          ...next,
          x: next.x + middle.x - now.middle.x,
          y: next.y + middle.y - now.middle.y,
        })
        return
      }
      const dx = x - now.x
      const dy = y - now.y
      const hasMoved = Math.hypot(dx, dy) > 4
      if (now.type === 'pan') {
        if (hasMoved) {
          setView({ ...now.view, x: now.view.x + dx, y: now.view.y + dy })
        }
      } else if (now.type === 'move') {
        if (!hasMoved && !moving) return
        setMoving({
          id: now.shape.id,
          place: {
            x: snap(now.shape.x + dx / view.scale / PX),
            y: snap(now.shape.y + dy / view.scale / PX),
          },
        })
      } else if (hasMoved || linking) {
        const at = toChart(x, y)
        const target = shapeAt(chart, at) ?? null
        setLinking({
          from: now.from,
          side: now.side,
          at,
          target: target?.id === now.from.id ? null : target,
        })
      }
    }

    const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
      pointers.current.delete(event.pointerId)
      const now = gesture.current
      if (
        now?.type === 'pan' &&
        Math.hypot(event.clientX - now.x, event.clientY - now.y) <= 4
      ) {
        onSelect(null)
      } else if (now?.type === 'move') {
        if (moving) {
          onMove(moving.id, moving.place, false)
        } else if (now.opensLabel) {
          onEdit(now.shape.id)
        }
      } else if (now?.type === 'press') {
        if (now.opensLabel) onEdit(now.id)
      } else if (now?.type === 'link') {
        if (!linking) {
          onAddFrom(now.from.id, now.side, null)
        } else if (linking.target) {
          onConnect(now.from.id, linking.target.id, now.side)
        } else {
          const start = port(now.from, now.side)
          const { at } = linking
          if (
            shapeAt(chart, at) === undefined &&
            Math.hypot(at.x - start.x, at.y - start.y) > 1.2
          ) {
            onAddFrom(now.from.id, now.side, { x: snap(at.x), y: snap(at.y) })
          }
        }
      }
      stopGesture()
    }

    const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
      pointers.current.delete(event.pointerId)
      stopGesture()
    }

    const onItemKeyDown = (event: KeyboardEvent, id: string) => {
      const shape = chart.shapes.find(shape => shape.id === id)
      const step = NUDGE[event.key]
      if (event.key === 'Enter' || event.key === 'F2') {
        event.preventDefault()
        onEdit(id)
      } else if (step && shape && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        onMove(id, { x: shape.x + step.x, y: shape.y + step.y }, true)
      }
    }

    const shown = useMemo<Chart>(
      () =>
        moving
          ? {
              ...chart,
              shapes: chart.shapes.map(shape =>
                shape.id === moving.id ? { ...shape, ...moving.place } : shape
              ),
            }
          : chart,
      [chart, moving]
    )
    const shownRoutes = useShownRoutes(chart, shown, routes)

    const transform = `translate(${view.x},${view.y}) scale(${view.scale})`
    const active = moving
      ? null
      : (chart.shapes.find(({ id }) => id === hovered) ?? selected ?? null)
    const handleShapes =
      moving || linking || editing
        ? []
        : [...new Set([selected, active])].filter(
            shape => shape !== undefined && shape !== null
          )
    const dot = 0.5 * PX * view.scale
    const dots = dot < 9 ? dot * 2 : dot
    const movedShape = moving && shown.shapes.find(({ id }) => id === moving.id)

    return (
      <div
        ref={rootRef}
        className={classNames('flowchart-canvas', {
          'flowchart-canvas-empty': !hasShapes,
        })}
        role="group"
        aria-label={t('flowchart_canvas')}
        tabIndex={-1}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        style={{
          backgroundSize: `${dots}px ${dots}px`,
          backgroundPosition: `${view.x - dots / 2}px ${view.y - dots / 2}px`,
        }}
      >
        {hasShapes ? (
          <>
            <svg className="flowchart-drawing" role="presentation">
              <g transform={transform}>
                {movedShape && (
                  <Guides shapes={shown.shapes} moved={movedShape} />
                )}
                {shown.arrows.map(arrow => {
                  const route = shownRoutes.get(arrow.id)
                  if (!route) return null
                  const from = shown.shapes.find(({ id }) => id === arrow.from)!
                  const to = shown.shapes.find(({ id }) => id === arrow.to)!
                  const isSelected = selection?.id === arrow.id
                  return (
                    <g
                      key={arrow.id}
                      id={`flowchart-${arrow.id}`}
                      data-arrow={arrow.id}
                      className={classNames('flowchart-arrow', {
                        'is-selected': isSelected,
                        'is-invalid': isInvalidLabel(arrow.label),
                      })}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      aria-label={
                        t('flowchart_arrow_name', {
                          from: describeShape(from),
                          to: describeShape(to),
                          interpolation: { escapeValue: false },
                        }) + (arrow.label ? `: ${arrow.label}` : '')
                      }
                      onFocus={() => {
                        if (!gesture.current)
                          onSelect({ type: 'arrow', id: arrow.id })
                      }}
                      onKeyDown={event => onItemKeyDown(event, arrow.id)}
                    >
                      <path
                        d={route.points
                          .map(
                            ({ x, y }, index) =>
                              `${index ? 'L' : 'M'}${x * PX},${y * PX}`
                          )
                          .join('')}
                        className="flowchart-hit"
                        strokeWidth={Math.max(14, 24 / view.scale)}
                      />
                      <ArrowLabelHit label={arrow.label} route={route} />
                      <ArrowBody points={route.points} dashed={arrow.dashed} />
                    </g>
                  )
                })}
                {shown.shapes.map(shape => (
                  <g
                    key={shape.id}
                    id={`flowchart-${shape.id}`}
                    data-shape={shape.id}
                    transform={`translate(${shape.x * PX},${shape.y * PX})`}
                    className={classNames('flowchart-shape', {
                      'is-selected': selection?.id === shape.id,
                      'is-target': linking?.target?.id === shape.id,
                      'is-invalid': isInvalidLabel(shape.label),
                    })}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selection?.id === shape.id}
                    aria-label={describeShape(shape)}
                    onFocus={() => {
                      if (!gesture.current)
                        onSelect({ type: 'shape', id: shape.id })
                    }}
                    onKeyDown={event => onItemKeyDown(event, shape.id)}
                    onPointerEnter={event => {
                      if (event.pointerType === 'mouse') setHovered(shape.id)
                    }}
                    onPointerLeave={() => setHovered(null)}
                  >
                    <path
                      d={outline(shape.kind, shapeSize(shape))}
                      className="flowchart-halo"
                      strokeWidth={7 / Math.sqrt(view.scale)}
                    />
                    <ShapeBody shape={shape} />
                    {handleShapes.some(({ id }) => id === shape.id) && (
                      <Handles
                        shape={shape}
                        scale={view.scale}
                        title={t('flowchart_handle')}
                      />
                    )}
                  </g>
                ))}
                {linking && <LinkLine {...linking} />}
              </g>
            </svg>
            <div
              className="flowchart-labels"
              aria-hidden
              style={{
                transform: `translate(${view.x}px,${view.y}px) scale(${view.scale})`,
              }}
            >
              <Labels chart={shown} routes={shownRoutes} hidden={editing} />
            </div>
            {editing && (
              <LabelEditor
                key={editing}
                id={editing}
                chart={chart}
                routes={routes}
                view={view}
                onDone={(label, next) => {
                  if (label !== null) onLabel(editing, label)
                  onEdit(null, next)
                }}
              />
            )}
            <div className="flowchart-zoom" data-flowchart-control>
              <button
                type="button"
                aria-label={t('zoom_out')}
                title={t('zoom_out')}
                onClick={() => zoomBy(1 / 1.25)}
              >
                <MagnifyingGlassMinus size={18} />
              </button>
              <span className="flowchart-zoom-value" aria-hidden>
                {Math.round(view.scale * 100)}%
              </span>
              <button
                type="button"
                aria-label={t('zoom_in')}
                title={t('zoom_in')}
                onClick={() => zoomBy(1.25)}
              >
                <MagnifyingGlassPlus size={18} />
              </button>
              <button
                type="button"
                aria-label={t('flowchart_fit')}
                title={t('flowchart_fit')}
                onClick={fit}
              >
                <CornersOut size={18} />
              </button>
            </div>
          </>
        ) : (
          children
        )}
      </div>
    )
  }
)

export default FlowchartCanvas

function useShownRoutes(
  chart: Chart,
  shown: Chart,
  routes: Map<string, Route>
) {
  return useMemo(
    () => (shown === chart ? routes : routeArrows(shown)),
    [chart, routes, shown]
  )
}

function ArrowLabelHit({ label, route }: { label: string; route: Route }) {
  const box = arrowLabelBox(label, route)
  if (!box) return null
  return (
    <rect
      x={box.left * PX}
      y={box.top * PX}
      width={(box.right - box.left) * PX}
      height={(box.bottom - box.top) * PX}
      fill="transparent"
    />
  )
}

const DIRECTIONS: Record<Side, Point> = {
  north: { x: 0, y: -1 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
  east: { x: 1, y: 0 },
}

/** The round grips on the four sides: press for a next step, drag to connect */
function Handles({
  shape,
  scale,
  title,
}: {
  shape: Shape
  scale: number
  title: string
}) {
  const { halfWidth, halfHeight } = shapeSize(shape)
  return (
    <g aria-hidden>
      {SIDES.map(side => {
        const { x, y } = DIRECTIONS[side]
        const distance = HANDLE_DISTANCE / scale
        const cx = x * (halfWidth * PX + distance)
        const cy = y * (halfHeight * PX + distance)
        const plus = 3.5 / scale
        return (
          <g key={side} data-handle={side} className="flowchart-handle">
            <title>{title}</title>
            {/* reaches back to the shape, so that it does not vanish on the way */}
            <circle cx={cx} cy={cy} r={21 / scale} fill="transparent" />
            <circle
              cx={cx}
              cy={cy}
              r={8 / scale}
              strokeWidth={1.5 / scale}
              className="flowchart-handle-dot"
            />
            <path
              d={`M${cx - plus},${cy}H${cx + plus}M${cx},${cy - plus}V${cy + plus}`}
              strokeWidth={1.5 / scale}
              className="flowchart-handle-plus"
            />
          </g>
        )
      })}
    </g>
  )
}

function LinkLine({
  from,
  side,
  at,
  target,
}: {
  from: Shape
  side: Side
  at: Point
  target: Shape | null
}) {
  const start = port(from, side)
  // to the nearest side of the shape it would connect to
  const end = target
    ? SIDES.map(side => port(target, side)).reduce((best, point) =>
        Math.hypot(point.x - start.x, point.y - start.y) <
        Math.hypot(best.x - start.x, best.y - start.y)
          ? point
          : best
      )
    : at
  return (
    <g className="flowchart-link">
      <ArrowBody points={[start, end]} dashed={!target} />
    </g>
  )
}

/** Thin lines to the shapes that the moved one stands exactly under or beside */
function Guides({ shapes, moved }: { shapes: Shape[]; moved: Shape }) {
  const lines: string[] = []
  for (const other of shapes) {
    if (other.id === moved.id) continue
    if (other.x === moved.x || other.y === moved.y) {
      lines.push(
        `M${moved.x * PX},${moved.y * PX}L${other.x * PX},${other.y * PX}`
      )
    }
  }
  return <path d={lines.join('')} className="flowchart-guide" />
}

/** A text field on the shape or the arrow itself */
function LabelEditor({
  id,
  chart,
  routes,
  view,
  onDone,
}: {
  id: string
  chart: Chart
  routes: Map<string, Route>
  view: View
  /** With null when nothing should change */
  onDone: (label: string | null, next?: Element | null) => void
}) {
  const { t } = useTranslation()
  const shape = chart.shapes.find(shape => shape.id === id)
  const arrow = chart.arrows.find(arrow => arrow.id === id)
  const route = routes.get(id)
  const [text, setText] = useState(shape?.label ?? arrow?.label ?? '')
  const ref = useRef<HTMLTextAreaElement>(null)
  const isDone = useRef(false)
  const done = (label: string | null, next?: Element | null) => {
    if (isDone.current) return
    isDone.current = true
    onDone(label, next)
  }

  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    ref.current?.select()
  }, [])
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${element.scrollHeight + 2}px`
  }, [text, view.scale])

  const at = shape ?? route?.labelAt
  if (!at) return null
  const textWidth = shape ? TEXT_WIDTHS[shape.kind][shape.width] : 2.6
  const fontSize = Math.min(20, Math.max(12, 13 * view.scale))
  return (
    <textarea
      ref={ref}
      data-flowchart-control
      className="flowchart-editor"
      aria-label={t('flowchart_label')}
      value={text}
      rows={1}
      spellCheck
      style={{
        left: at.x * PX * view.scale + view.x,
        top: at.y * PX * view.scale + view.y,
        width: Math.max(110, textWidth * PX * view.scale + 14),
        fontSize,
      }}
      onChange={event => setText(event.target.value)}
      onBlur={event => done(text, event.relatedTarget)}
      onKeyDown={event => {
        event.stopPropagation()
        if (
          event.key === 'Enter' &&
          !event.shiftKey &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault()
          done(text)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          done(null)
        }
      }}
    />
  )
}
