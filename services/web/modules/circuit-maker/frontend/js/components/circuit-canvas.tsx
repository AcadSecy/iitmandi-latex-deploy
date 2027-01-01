import {
  KeyboardEvent,
  PointerEvent,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  forwardRef,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  Circuit,
  distance,
  isDevice,
  isLine,
  isNodeKind,
  LineKind,
  LINE_SPECS,
  NodeKind,
  Part,
  PartKind,
  Point,
  samePoint,
} from '../circuit-model'
import {
  AREA,
  isConnected,
  moveEnd,
  movePart,
  newLine,
  newNode,
  partAt,
  snap,
  step,
} from '../circuit-edit'
import { boundingBox } from '../circuit-layout'
import { PART_NAMES } from '../part-names'
import CircuitDrawing, { PartDrawing } from './circuit-drawing'

export type Tool = 'select' | PartKind

type View = { x: number; y: number; width: number }

type Gesture =
  | { type: 'draw'; start: Point; first: boolean }
  | { type: 'place' }
  | { type: 'move'; part: Part; from: Point }
  | { type: 'end'; part: Part; end: 'a' | 'b' }
  | { type: 'pan'; x: number; y: number; view: View }
  | { type: 'pinch'; gap: number; at: Point; view: View }

export type CanvasHandle = {
  focus: () => void
  zoom: (by: number) => void
  fit: () => void
}

const NARROWEST = 4
const WIDEST = AREA.width + 2
const MARGIN = 1

// The middle of a symbol, where nothing connects: a press there is for the
// part and doesn't start a new one
function bodyAt(point: Point, parts: Part[]) {
  const part = partAt(point, parts, 0.1)
  if (!part) return null
  if (isLine(part)) {
    const { half, top } = LINE_SPECS[part.kind]
    const middle = {
      x: (part.a.x + part.b.x) / 2,
      y: (part.a.y + part.b.y) / 2,
    }
    const free = distance(part.a, part.b) / 2 - 0.3
    const reach = Math.min(Math.max(half, top), free)
    return half > 0 && distance(point, middle) <= reach ? part : null
  }
  if (!isDevice(part.kind)) return null
  return distance(point, part.at) <= 0.7 ? part : null
}

const CircuitCanvas = forwardRef<
  CanvasHandle,
  {
    circuit: Circuit
    tool: Tool
    selected: Part | null
    onTool: (tool: Tool) => void
    onSelect: (part: Part | null) => void
    /** A new part, or a changed one with the same id */
    onPut: (part: Part) => void
    onDelete: () => void
    onRotate: () => void
    /** The person wants to name the selected part */
    onEdit: () => void
    hint: string
  }
>(function CircuitCanvas(
  {
    circuit,
    tool,
    selected,
    onTool,
    onSelect,
    onPut,
    onDelete,
    onRotate,
    onEdit,
    hint,
  },
  handle
) {
  const { t } = useTranslation()
  const { parts, style } = circuit
  const svg = useRef<SVGSVGElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const [ratio, setRatio] = useState(0.66)
  const [view, setView] = useState<View>(() => startView(parts, 0.66, 12))
  const [cursor, setCursor] = useState<Point | null>(null)
  const [start, setStart] = useState<Point | null>(null)
  const [draft, setDraft] = useState<Part | null>(null)
  const [keyboard, setKeyboard] = useState(false)
  const [message, setMessage] = useState('')
  const partsRef = useRef(parts)
  partsRef.current = parts

  // the shape of the drawing area decides how much of the grid it shows
  useEffect(() => {
    const element = svg.current
    if (!element || typeof ResizeObserver === 'undefined') return
    let first = true
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { width, height } = contentRect
      if (!width || !height) return
      setRatio(height / width)
      if (first) {
        first = false
        const usual = Math.min(14, Math.max(7, width / 52))
        setView(startView(partsRef.current, height / width, usual))
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const zoomAt = useCallback(
    (by: number, at?: Point) =>
      setView(view => {
        const width = Math.min(WIDEST, Math.max(NARROWEST, view.width / by))
        const height = view.width * ratio
        const point = at ?? {
          x: view.x + view.width / 2,
          y: view.y - height / 2,
        }
        const scale = width / view.width
        return inside(
          {
            x: point.x - (point.x - view.x) * scale,
            y: point.y - (point.y - view.y) * scale,
            width,
          },
          ratio
        )
      }),
    [ratio]
  )
  const fit = useCallback(
    () => setView(startView(partsRef.current, ratio, 12)),
    [ratio]
  )

  useImperativeHandle(
    handle,
    () => ({ focus: () => svg.current?.focus(), zoom: zoomAt, fit }),
    [fit, zoomAt]
  )

  const pointOf = useCallback(
    (event: { clientX: number; clientY: number }): Point => {
      const box = svg.current!.getBoundingClientRect()
      const scale = view.width / (box.width || 1)
      return {
        x: view.x + (event.clientX - box.left) * scale,
        y: view.y - (event.clientY - box.top) * scale,
      }
    },
    [view]
  )

  // React listens to the wheel passively, which can't stop the page's zoom
  useEffect(() => {
    const element = svg.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      zoomAt(Math.exp(-event.deltaY / 300), pointOf(event))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [pointOf, zoomAt])

  // a part that was half drawn belongs to the tool that was in use
  useEffect(() => setStart(null), [tool])

  const nameOf = (part: Part) =>
    [t(PART_NAMES[part.kind]), part.label].filter(Boolean).join(' ')

  const finish = (from: Point, to: Point, chain: boolean) => {
    if (samePoint(from, to) || isNodeKind(tool as PartKind)) {
      setStart(null)
      return
    }
    const part = newLine(tool as LineKind, from, to, parts, style)
    // a wire goes on from corner to corner until it reaches something
    const goesOn = chain && tool === 'wire' && !isConnected(part.b, parts)
    onPut(part)
    setStart(goesOn ? part.b : null)
    setMessage(t('circuit_maker_added', { part: nameOf(part) }))
  }

  const place = (at: Point) => {
    const part = newNode(tool as NodeKind, at, parts)
    onPut(part)
    setMessage(t('circuit_maker_added', { part: nameOf(part) }))
  }

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button > 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setKeyboard(false)
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    })
    if (pointers.current.size === 2) {
      const [p, q] = [...pointers.current.values()]
      gesture.current = {
        type: 'pinch',
        gap: Math.hypot(p.x - q.x, p.y - q.y) || 1,
        at: pointOf({ clientX: (p.x + q.x) / 2, clientY: (p.y + q.y) / 2 }),
        view,
      }
      setStart(null)
      setDraft(null)
      setCursor(null)
      return
    }
    const point = pointOf(event)
    const near = snap(point, parts)
    const touch = event.pointerType === 'touch'

    if (tool === 'select' && selected && isLine(selected)) {
      const reach = touch ? 0.45 : 0.25
      const end = (['b', 'a'] as const).find(
        end => distance(selected[end], point) < reach
      )
      if (end) {
        gesture.current = { type: 'end', part: selected, end }
        return
      }
    }
    const pressed =
      tool === 'select'
        ? partAt(point, parts, touch ? 0.4 : 0.25)
        : start
          ? null
          : bodyAt(point, parts)
    if (pressed) {
      onSelect(pressed)
      gesture.current = { type: 'move', part: pressed, from: point }
      return
    }
    if (tool === 'select') {
      onSelect(null)
      gesture.current = {
        type: 'pan',
        x: event.clientX,
        y: event.clientY,
        view,
      }
      return
    }
    setCursor(near)
    if (isNodeKind(tool)) {
      gesture.current = { type: 'place' }
    } else {
      gesture.current = { type: 'draw', start: start ?? near, first: !start }
      if (!start) setStart(near)
    }
  }

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (pointers.current.has(event.pointerId)) {
      pointers.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      })
    }
    const now = gesture.current
    if (now?.type === 'pinch') {
      const [p, q] = [...pointers.current.values()]
      if (!p || !q) return
      const box = svg.current!.getBoundingClientRect()
      const gap = Math.hypot(p.x - q.x, p.y - q.y) || 1
      const width = Math.min(
        WIDEST,
        Math.max(NARROWEST, (now.view.width * now.gap) / gap)
      )
      const scale = width / (box.width || 1)
      setView(
        inside(
          {
            x: now.at.x - ((p.x + q.x) / 2 - box.left) * scale,
            y: now.at.y + ((p.y + q.y) / 2 - box.top) * scale,
            width,
          },
          ratio
        )
      )
      return
    }
    if (now?.type === 'pan') {
      const box = svg.current!.getBoundingClientRect()
      const scale = now.view.width / (box.width || 1)
      setView(
        inside(
          {
            ...now.view,
            x: now.view.x - (event.clientX - now.x) * scale,
            y: now.view.y + (event.clientY - now.y) * scale,
          },
          ratio
        )
      )
      return
    }
    const point = pointOf(event)
    if (now?.type === 'move') {
      const anchor = isLine(now.part) ? now.part.a : now.part.at
      const others = parts.filter(({ id }) => id !== now.part.id)
      const target = {
        x: anchor.x + point.x - now.from.x,
        y: anchor.y + point.y - now.from.y,
      }
      // a device keeps its place between the rows
      const near = isDevice(now.part.kind)
        ? {
            x: anchor.x + Math.round(target.x - anchor.x),
            y: anchor.y + Math.round(target.y - anchor.y),
          }
        : snap(target, others)
      setDraft(movePart(now.part, near.x - anchor.x, near.y - anchor.y))
      return
    }
    if (now?.type === 'end' && isLine(now.part)) {
      const others = parts.filter(({ id }) => id !== now.part.id)
      const moved = moveEnd(now.part, now.end, snap(point, others))
      if (moved) setDraft(moved)
      return
    }
    if (tool !== 'select') setCursor(snap(point, parts))
  }

  const stop = (event: PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(event.pointerId)
    const now = gesture.current
    if (now?.type === 'pinch' && pointers.current.size > 0) return null
    gesture.current = null
    return now
  }

  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    const now = stop(event)
    if (!now) return
    const end = snap(pointOf(event), parts)
    if (now.type === 'draw') {
      // a click only starts: the next one says where the part ends
      if (!(now.first && samePoint(now.start, end))) {
        finish(now.start, end, !now.first)
      }
    } else if (now.type === 'place') {
      place(end)
    } else if (now.type === 'move' || now.type === 'end') {
      if (draft) onPut(draft)
      setDraft(null)
    }
    if (event.pointerType === 'touch') setCursor(null)
  }

  const onPointerCancel = (event: PointerEvent<SVGSVGElement>) => {
    if (stop(event)?.type === 'draw') setStart(null)
    setDraft(null)
  }

  const announce = (at: Point) => {
    const part = partAt(at, parts, 0.05)
    const column = Math.round(at.x * 10) / 10 + 1
    const row = Math.round((AREA.height - at.y) * 10) / 10 + 1
    setMessage(
      part
        ? t('circuit_maker_cursor_on', { column, row, part: nameOf(part) })
        : t('circuit_maker_cursor', { column, row })
    )
  }

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const { key, shiftKey } = event
    const handled = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey) return
    const way = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, 1],
      ArrowDown: [0, -1],
    }[key]
    if (way) {
      handled()
      const [dx, dy] = way
      if (shiftKey && selected) {
        const moved = movePart(selected, dx, dy)
        onPut(moved)
        const at = isLine(moved) ? moved.a : moved.at
        setView(view => showing(at, view, ratio))
        return
      }
      const middle = {
        x: view.x + view.width / 2,
        y: view.y - (view.width * ratio) / 2,
      }
      const next = cursor ? step(cursor, dx, dy, parts) : snap(middle, parts)
      setKeyboard(true)
      setCursor(next)
      setView(view => showing(next, view, ratio))
      announce(next)
    } else if (key === 'Enter' || key === ' ') {
      handled()
      setKeyboard(true)
      if (!cursor) {
        const next = snap(
          { x: view.x + view.width / 2, y: view.y - (view.width * ratio) / 2 },
          parts
        )
        setCursor(next)
        announce(next)
      } else if (tool === 'select') {
        const part = partAt(cursor, parts, 0.3)
        if (part && part.id === selected?.id) onEdit()
        else {
          onSelect(part)
          if (part) {
            setMessage(t('circuit_maker_selected', { part: nameOf(part) }))
          }
        }
      } else if (isNodeKind(tool)) {
        place(cursor)
      } else if (start) {
        finish(start, cursor, true)
      } else {
        setStart(cursor)
        setMessage(t('circuit_maker_started'))
      }
    } else if (key === 'Escape') {
      if (start || draft) {
        handled()
        gesture.current = null
        setStart(null)
        setDraft(null)
      } else if (tool !== 'select') {
        handled()
        onTool('select')
      } else if (selected) {
        handled()
        onSelect(null)
      }
    } else if ((key === 'Delete' || key === 'Backspace') && selected) {
      handled()
      setMessage(t('circuit_maker_deleted', { part: nameOf(selected) }))
      onDelete()
    } else if (key.toLowerCase() === 'r' && selected) {
      handled()
      onRotate()
    } else if (key === '+' || key === '=') {
      handled()
      zoomAt(1.25)
    } else if (key === '-') {
      handled()
      zoomAt(0.8)
    } else if (key === '0') {
      handled()
      fit()
    }
  }

  const height = view.width * ratio
  const shown = draft
    ? {
        ...circuit,
        parts: parts.map(part => (part.id === draft.id ? draft : part)),
      }
    : circuit
  const outlined = draft ?? selected
  const drawing =
    tool !== 'select' && cursor && gesture.current?.type !== 'move'
  const ghost: Part | null = !drawing
    ? null
    : isNodeKind(tool)
      ? { ...newNode(tool, cursor, parts), label: '' }
      : start && !samePoint(start, cursor)
        ? newLine(tool, start, cursor, parts, style)
        : null

  return (
    <div className="circuit-maker-canvas">
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <svg
        ref={svg}
        id="circuit-maker-canvas"
        // the arrow keys belong to the grid here
        role="application"
        aria-label={t('circuit_maker_canvas')}
        aria-describedby="circuit-maker-keys"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        viewBox={`${view.x} ${-view.y} ${view.width} ${height}`}
        data-tool={tool === 'select' ? 'select' : 'draw'}
        data-testid="circuit-maker-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => {
          if (!gesture.current && !start && !keyboard) setCursor(null)
        }}
        onDoubleClick={() => selected && tool === 'select' && onEdit()}
        onKeyDown={onKeyDown}
        onBlur={() => setKeyboard(false)}
      >
        <Grid />
        {outlined && (
          <g className="circuit-maker-outline" data-testid="circuit-outline">
            <PartDrawing part={{ ...outlined, label: '' }} style={style} />
          </g>
        )}
        <CircuitDrawing circuit={shown} />
        {ghost && (
          <g className="circuit-maker-ghost" data-testid="circuit-ghost">
            <PartDrawing part={ghost} style={style} />
          </g>
        )}
        {outlined && isLine(outlined) && tool === 'select' && (
          <g className="circuit-maker-handles">
            {[outlined.a, outlined.b].map(({ x, y }, i) => (
              <circle key={i} cx={x} cy={-y} r={view.width / 90} />
            ))}
          </g>
        )}
        {start && (
          <circle
            className="circuit-maker-start"
            cx={start.x}
            cy={-start.y}
            r={view.width / 90}
          />
        )}
        {cursor && (tool !== 'select' || keyboard) && (
          <g
            className="circuit-maker-cursor"
            transform={`translate(${cursor.x} ${-cursor.y})`}
            data-testid="circuit-cursor"
          >
            <circle r={view.width / 60} />
            {keyboard && (
              <path d="M-0.4 0H-0.2M0.2 0H0.4M0 -0.4V-0.2M0 0.2V0.4" />
            )}
          </g>
        )}
      </svg>
      <p className="circuit-maker-hint" id="circuit-maker-hint">
        {hint}
      </p>
      <p id="circuit-maker-keys" className="visually-hidden">
        {t('circuit_maker_keys')}
      </p>
      <div className="visually-hidden" role="status">
        {message}
      </div>
    </div>
  )
})

export default CircuitCanvas

function Grid() {
  return (
    <g className="circuit-maker-grid" aria-hidden="true">
      <defs>
        <pattern
          id="circuit-maker-dots"
          width="1"
          height="1"
          x="-0.5"
          y="-0.5"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="0.5" cy="0.5" r="0.035" />
        </pattern>
      </defs>
      <rect
        className="circuit-maker-area"
        x={-0.5}
        y={-AREA.height - 0.5}
        width={AREA.width + 1}
        height={AREA.height + 1}
        rx={0.2}
      />
      <rect
        x={-0.5}
        y={-AREA.height - 0.5}
        width={AREA.width + 1}
        height={AREA.height + 1}
        fill="url(#circuit-maker-dots)"
      />
    </g>
  )
}

// The view's left and top edges are x and y
function inside(view: View, ratio: number): View {
  const height = view.width * ratio
  const keep = (value: number, low: number, high: number) =>
    low > high ? (low + high) / 2 : Math.min(high, Math.max(low, value))
  return {
    width: view.width,
    x: keep(view.x, -MARGIN, AREA.width + MARGIN - view.width),
    y: keep(view.y, height - MARGIN, AREA.height + MARGIN),
  }
}

function startView(parts: Part[], ratio: number, usual: number): View {
  const box = boundingBox(parts)
  const middle = box
    ? { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
    : { x: AREA.width / 2, y: AREA.height / 2 }
  const needed = box
    ? Math.max(box.right - box.left, (box.top - box.bottom) / ratio)
    : usual
  const width = Math.min(WIDEST, Math.max(needed, Math.min(usual, 9)))
  return inside(
    {
      width,
      x: middle.x - width / 2,
      y: middle.y + (width * ratio) / 2,
    },
    ratio
  )
}

// The view moved just enough to show a point
function showing(point: Point, view: View, ratio: number): View {
  const height = view.width * ratio
  const x = Math.min(
    point.x - 0.8,
    Math.max(point.x + 0.8 - view.width, view.x)
  )
  const y = Math.max(point.y + 0.8, Math.min(point.y - 0.8 + height, view.y))
  return inside({ ...view, x, y }, ratio)
}
