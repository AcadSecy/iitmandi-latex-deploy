import {
  forwardRef,
  KeyboardEvent,
  PointerEvent,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  distance,
  Ink,
  isDrawn,
  Item,
  Kind,
  Link,
  Point,
  Spot,
  spotPoint,
} from '../model'
import {
  AREA,
  canTurn,
  dragHandle,
  dragItem,
  grip,
  handlesOf,
  itemAt,
  moveItem,
  newForce,
  newItem,
  newLine,
  nextItem,
  pulleyAt,
  snapSpot,
  STEP,
} from '../edit'
import { itemBox, pictureBox } from '../layout'
import { KIND_NAMES } from '../names'
import PictureDrawing from './picture-drawing'

export type Tool = 'select' | Kind

type View = { x: number; y: number; width: number }

type Gesture =
  | { type: 'draw'; first: boolean; down: Point }
  | { type: 'place' }
  | { type: 'move'; item: Item; from: Point; grip: Point }
  | { type: 'handle'; item: Item; name: string }
  | { type: 'pan'; x: number; y: number; view: View }
  | { type: 'pinch'; gap: number; at: Point; view: View }
  | { type: 'press' }

export type CanvasHandle = {
  focus: () => void
  zoom: (by: number) => void
  fit: () => void
}

const NARROWEST = 3
const WIDEST = AREA.width + 2
const MARGIN = 1

const labelOf = (item: Item) => ('label' in item ? item.label : '')

const ForceCanvas = forwardRef<
  CanvasHandle,
  {
    items: Item[]
    tool: Tool
    ink: Ink
    selected: Item | null
    onTool: (tool: Tool) => void
    onSelect: (item: Item | null) => void
    /** The picture after a change, and the item that was added or changed */
    onChange: (items: Item[], id: number) => void
    onDelete: () => void
    onTurn: () => void
    /** The person wants to name the selected item */
    onEdit: () => void
    hint: string
  }
>(function ForceCanvas(
  {
    items,
    tool,
    ink,
    selected,
    onTool,
    onSelect,
    onChange,
    onDelete,
    onTurn,
    onEdit,
    hint,
  },
  handle
) {
  const { t } = useTranslation()
  const svg = useRef<SVGSVGElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const [ratio, setRatio] = useState(0.66)
  const [view, setView] = useState<View>(() => startView(items, 0.66, 12))
  const [cursor, setCursor] = useState<Point | null>(null)
  const [start, setStart] = useState<Spot | null>(null)
  const [over, setOver] = useState<number | null>(null)
  /** The picture while something is dragged */
  const [draft, setDraft] = useState<Item[] | null>(null)
  const [keyboard, setKeyboard] = useState(false)
  const [message, setMessage] = useState('')
  const itemsRef = useRef(items)
  itemsRef.current = items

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
        const usual = Math.min(13, Math.max(7, width / 52))
        setView(startView(itemsRef.current, height / width, usual))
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
    () => setView(startView(itemsRef.current, ratio, 12)),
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

  const dropStart = () => {
    setStart(null)
    setOver(null)
  }
  // a line that was half drawn belongs to the tool that was in use
  useEffect(dropStart, [tool])

  const nameOf = (item: Item) =>
    [t(KIND_NAMES[item.kind]), labelOf(item)].filter(Boolean).join(' ')

  /** The line or arrow from the start to a point, or null when too short */
  const drawn = (from: Spot, to: Point, reach: number): Item | null => {
    if (tool === 'force') return newForce(from, to, items, { ink })
    return newLine(
      tool as Link['kind'],
      from,
      snapSpot(to, items, tool as Kind, reach),
      items,
      over
    )
  }

  const add = (item: Item) => {
    onChange([...items, item], item.id)
    setMessage(t('force_diagram_added', { item: nameOf(item) }))
  }

  /** The reach of a pointer in centimetres; fingers need more */
  const reachOf = (touch: boolean) =>
    Math.min(touch ? 0.6 : 0.35, (view.width / 100) * (touch ? 5 : 2.4))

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
      dropStart()
      setDraft(null)
      setCursor(null)
      return
    }
    const point = pointOf(event)
    const touch = event.pointerType === 'touch'
    const reach = reachOf(touch)

    if (selected && !start) {
      const near = handlesOf(items, selected)
        .filter(
          // a new arrow may start where the last one does
          ({ name }) =>
            tool === 'select' || (selected.kind === tool && name === 'end')
        )
        .filter(({ at }) => distance(at, point) < reach)
      if (near.length > 0) {
        gesture.current = {
          type: 'handle',
          item: selected,
          name: near[0].name,
        }
        return
      }
    }
    if (tool === 'select') {
      const pressed = itemAt(point, items, reach)
      onSelect(pressed)
      if (!pressed) {
        gesture.current = {
          type: 'pan',
          x: event.clientX,
          y: event.clientY,
          view,
        }
        return
      }
      const held = grip(pressed)
      gesture.current = held
        ? { type: 'move', item: pressed, from: point, grip: held }
        : { type: 'press' }
      return
    }
    setCursor(point)
    if (!isDrawn(tool)) {
      // a press on one of the same kind moves that one
      const same = itemAt(point, items, 0.05)
      if (same?.kind === tool && grip(same)) {
        onSelect(same)
        setCursor(null)
        gesture.current = {
          type: 'move',
          item: same,
          from: point,
          grip: grip(same)!,
        }
      } else {
        gesture.current = { type: 'place' }
      }
      return
    }
    gesture.current = { type: 'draw', first: !start, down: point }
    if (!start) setStart(snapSpot(point, items, tool, reach))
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
      // a shaky press is not a move
      if (!draft && distance(point, now.from) < view.width / 200) return
      setDraft(
        dragItem(items, now.item.id, {
          x: now.grip.x + point.x - now.from.x,
          y: now.grip.y + point.y - now.from.y,
        })
      )
      return
    }
    if (now?.type === 'handle') {
      setDraft(
        dragHandle(
          items,
          now.item,
          now.name,
          point,
          reachOf(event.pointerType === 'touch')
        )
      )
      return
    }
    if (tool === 'select' || now?.type === 'press') return
    setCursor(point)
    if (tool === 'rope' && start) {
      const pulley = pulleyAt(point, items)
      if (pulley) setOver(pulley.id)
    }
  }

  const stop = (event: PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(event.pointerId)
    const now = gesture.current
    if (now?.type === 'pinch' && pointers.current.size > 0) return null
    gesture.current = null
    return now
  }

  const finish = (to: Point, reach: number, again: boolean) => {
    if (!start) return
    const pulley = tool === 'rope' ? pulleyAt(to, items) : null
    if (pulley) {
      // the rope goes on behind the pulley
      setOver(pulley.id)
      setMessage(t('force_diagram_over_pulley'))
      return
    }
    const item = drawn(start, to, reach)
    if (item) {
      add(item)
      dropStart()
    } else if (again) {
      dropStart()
    }
  }

  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    const now = stop(event)
    if (!now) return
    const point = pointOf(event)
    const touch = event.pointerType === 'touch'
    if (now.type === 'draw') {
      // a click only starts: the next one says where the line ends
      if (!now.first || distance(now.down, point) > 0.2) {
        finish(point, reachOf(touch), !now.first)
      }
    } else if (now.type === 'place') {
      add(newItem(tool as Kind, point, items))
    } else if (now.type === 'move' || now.type === 'handle') {
      if (draft && draft !== items) onChange(draft, now.item.id)
      setDraft(null)
    }
    if (touch) setCursor(null)
  }

  const onPointerCancel = (event: PointerEvent<SVGSVGElement>) => {
    if (stop(event)?.type === 'draw') dropStart()
    setDraft(null)
  }

  const announce = (at: Point) => {
    const item = itemAt(at, items, 0.05)
    const column = Math.round(at.x * 10) / 10
    const row = Math.round(at.y * 10) / 10
    setMessage(
      item
        ? t('force_diagram_cursor_on', {
            x: column,
            y: row,
            item: nameOf(item),
          })
        : t('force_diagram_cursor', { x: column, y: row })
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
    const middle = {
      x: Math.round(view.x + view.width / 2),
      y: Math.round(view.y - (view.width * ratio) / 2),
    }
    if (way) {
      handled()
      const [dx, dy] = way
      if (shiftKey && selected) {
        onChange(
          moveItem(items, selected.id, (dx * STEP) / 2, (dy * STEP) / 2),
          selected.id
        )
        return
      }
      const keep = (value: number, most: number) =>
        Math.min(most, Math.max(0, Math.round(value / STEP) * STEP))
      const next = cursor
        ? {
            x: keep(cursor.x + dx * STEP, AREA.width),
            y: keep(cursor.y + dy * STEP, AREA.height),
          }
        : middle
      setKeyboard(true)
      setCursor(next)
      setView(view => showing(next, view, ratio))
      announce(next)
    } else if (key === 'Enter' || key === ' ') {
      handled()
      setKeyboard(true)
      if (!cursor && tool === 'select' && selected) {
        onEdit()
      } else if (!cursor) {
        setCursor(middle)
        announce(middle)
      } else if (tool === 'select') {
        const item = itemAt(cursor, items, 0.3)
        if (item && item.id === selected?.id) onEdit()
        else {
          onSelect(item)
          if (item) {
            setMessage(t('force_diagram_selected', { item: nameOf(item) }))
          }
        }
      } else if (!isDrawn(tool)) {
        add(newItem(tool, cursor, items))
      } else if (start) {
        finish(cursor, 0.3, true)
      } else {
        setStart(snapSpot(cursor, items, tool, 0.3))
        setMessage(t('force_diagram_started'))
      }
    } else if (key === 'n' || key === 'N') {
      handled()
      const next = nextItem(items, selected?.id ?? null, shiftKey ? -1 : 1)
      if (!next) return
      if (tool !== 'select') onTool('select')
      setCursor(null)
      onSelect(next)
      setMessage(t('force_diagram_selected', { item: nameOf(next) }))
      const box = itemBox(items, next)
      const at = {
        x: (box.left + box.right) / 2,
        y: (box.top + box.bottom) / 2,
      }
      setView(view => showing(at, view, ratio))
    } else if (key === 'Escape') {
      if (start || draft) {
        handled()
        gesture.current = null
        dropStart()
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
      setMessage(t('force_diagram_deleted', { item: nameOf(selected) }))
      onDelete()
    } else if (key.toLowerCase() === 'r' && selected && canTurn(selected)) {
      handled()
      onTurn()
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
  const shown = draft ?? items
  const outlined =
    (selected && shown.find(({ id }) => id === selected.id)) || null
  const isMoving =
    gesture.current?.type === 'move' || gesture.current?.type === 'handle'
  const ghost: Item | null =
    tool === 'select' || !cursor || isMoving
      ? null
      : !isDrawn(tool)
        ? newItem(tool, cursor, items)
        : start
          ? drawn(start, cursor, 0.3)
          : null
  const spot =
    tool !== 'select' && cursor && isDrawn(tool) && !isMoving
      ? start && tool === 'force'
        ? null
        : spotPoint(items, snapSpot(cursor, items, tool, 0.3))
      : null
  const measured =
    ghost?.kind === 'force'
      ? ghost
      : draft && outlined?.kind === 'force'
        ? outlined
        : null

  return (
    <div className="force-diagram-canvas">
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <svg
        ref={svg}
        id="force-diagram-canvas"
        // the arrow keys belong to the grid here
        role="application"
        aria-label={t('force_diagram_canvas')}
        aria-describedby="force-diagram-keys"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        viewBox={`${view.x} ${-view.y} ${view.width} ${height}`}
        data-tool={tool === 'select' ? 'select' : 'draw'}
        data-testid="force-diagram-canvas"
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
          <g className="force-diagram-outline" data-testid="force-outline">
            <PictureDrawing items={shown} only={outlined} withText={false} />
          </g>
        )}
        <PictureDrawing items={shown} />
        {ghost && (
          <g className="force-diagram-ghost" data-testid="force-ghost">
            <PictureDrawing items={items} only={ghost} withText={false} />
          </g>
        )}
        {outlined && (tool === 'select' || outlined.kind === tool) && (
          <g className="force-diagram-handles">
            {handlesOf(shown, outlined)
              .filter(({ name }) => tool === 'select' || name === 'end')
              .map(({ name, at }) => (
                <circle key={name} cx={at.x} cy={-at.y} r={view.width / 90} />
              ))}
          </g>
        )}
        {start && (
          <circle
            className="force-diagram-start"
            cx={spotPoint(items, start).x}
            cy={-spotPoint(items, start).y}
            r={view.width / 100}
          />
        )}
        {(spot || (keyboard && cursor)) && (
          <g
            className="force-diagram-cursor"
            transform={`translate(${(keyboard ? cursor! : spot!).x} ${-(keyboard ? cursor! : spot!).y})`}
            data-testid="force-cursor"
          >
            <circle r={view.width / 90} />
            {keyboard && (
              <path d="M-0.4 0H-0.2M0.2 0H0.4M0 -0.4V-0.2M0 0.2V0.4" />
            )}
          </g>
        )}
      </svg>
      <p className="force-diagram-hint" id="force-diagram-hint">
        {measured
          ? t('force_diagram_measure', {
              length: measured.length,
              angle: measured.angle,
            })
          : hint}
      </p>
      <p id="force-diagram-keys" className="visually-hidden">
        {t('force_diagram_keys')}
      </p>
      <div className="visually-hidden" role="status">
        {message}
      </div>
    </div>
  )
})

export default ForceCanvas

function Grid() {
  return (
    <g className="force-diagram-grid" aria-hidden="true">
      <defs>
        <pattern
          id="force-diagram-dots"
          width="1"
          height="1"
          x="-0.5"
          y="-0.5"
          patternUnits="userSpaceOnUse"
        >
          <circle cx="0.5" cy="0.5" r="0.03" />
        </pattern>
      </defs>
      <rect
        className="force-diagram-area"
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
        fill="url(#force-diagram-dots)"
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

function startView(items: Item[], ratio: number, usual: number): View {
  const box = pictureBox(items)
  const middle = box
    ? { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
    : { x: AREA.width / 2, y: AREA.height / 2 }
  const needed = box
    ? Math.max(box.right - box.left + 1, (box.top - box.bottom + 1) / ratio)
    : usual
  const width = Math.min(WIDEST, Math.max(needed, Math.min(usual, 8)))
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
