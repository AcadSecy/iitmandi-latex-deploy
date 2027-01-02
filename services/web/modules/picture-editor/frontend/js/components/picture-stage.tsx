import {
  KeyboardEvent,
  PointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  Crop,
  dragEdge,
  Edge,
  EDGES,
  fromFrame,
  isWhole,
  moveCrop,
  Point,
  regionSize,
  WHOLE,
} from '../geometry'
import { Mark, markAt, MarkKind, textSize } from '../marks'
import {
  drawRegion,
  Edit,
  freeCanvas,
  placeIn,
  previewSize,
  unitOf,
  withLight,
} from '../render'
import { drawMarks } from '../marks'

export type Mode = 'crop' | 'light' | 'draw' | 'size'

type Gesture =
  | { type: 'edge'; edge: Edge; crop: Crop }
  | { type: 'move'; from: Point; crop: Crop }
  | { type: 'new'; from: Point }
  | { type: 'mark'; mark: Mark; from: Point }
  | { type: 'end'; mark: Mark; end: 'a' | 'b' }
  | { type: 'draw'; from: Point }

const CURSORS: Record<Edge, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
}

const edgePoint = ({ x, y, width, height }: Crop, edge: Edge): Point => ({
  x: x + (edge.includes('w') ? 0 : edge.includes('e') ? width : width / 2),
  y: y + (edge.includes('n') ? 0 : edge.includes('s') ? height : height / 2),
})

/** The picture, with the frame for cropping or the marks on it */
export default function PictureStage({
  source,
  edit,
  mode,
  ratio,
  tool,
  selected,
  onCrop,
  onSelect,
  onAdd,
  onMark,
  onDelete,
}: {
  source: HTMLCanvasElement
  edit: Edit
  mode: Mode
  /** The shape that the crop keeps, in parts of the frame, or null */
  ratio: number | null
  tool: MarkKind
  selected: Mark | null
  /** `tag` joins the steps of one drag to one step for undo */
  onCrop: (crop: Crop, tag: string) => void
  onSelect: (mark: Mark | null) => void
  onAdd: (a: Point, b: Point) => void
  onMark: (mark: Mark, tag: string) => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const area = useRef<HTMLDivElement>(null)
  const shown = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<SVGSVGElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const drags = useRef(0)
  const previous = useRef<HTMLCanvasElement[]>([])
  const [room, setRoom] = useState({ width: 640, height: 440 })
  const [drawn, setDrawn] = useState<{ a: Point; b: Point } | null>(null)
  const { quarter, tilt, crop, brightness, contrast, grey, page, marks } = edit

  useEffect(() => {
    const element = area.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { width, height } = contentRect
      if (width && height) setRoom({ width, height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const isCropping = mode === 'crop'
  const region = isCropping ? WHOLE : crop
  const turn = useMemo(() => ({ quarter, tilt }), [quarter, tilt])
  const full = regionSize(source, turn, region)
  const scale = Math.min(room.width / full.width, room.height / full.height)
  const width = Math.max(1, Math.round(full.width * scale))
  const height = Math.max(1, Math.round(full.height * scale))
  const box = { width, height }

  // one after the other, so that only what changed is done again
  const plain = useMemo(
    () =>
      drawRegion(
        source,
        turn,
        region,
        previewSize(source, turn, region),
        edit.format === 'jpg' ? '#ffffff' : null
      ),
    [edit.format, region, source, turn]
  )
  const coloured = useMemo(
    () => withLight(plain, { brightness, contrast, grey, page }, region),
    [brightness, contrast, grey, page, plain, region]
  )
  useLayoutEffect(() => {
    const canvas = shown.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    // their memory is needed for the next ones
    for (const old of previous.current) {
      if (old !== plain && old !== coloured) freeCanvas(old)
    }
    previous.current = [plain, coloured]
    canvas.width = coloured.width
    canvas.height = coloured.height
    context.drawImage(coloured, 0, 0)
    const all: Mark[] = drawn
      ? [
          ...marks,
          {
            id: 0,
            kind: tool,
            ...drawn,
            text: '',
            colour: selectedColour(selected),
            size: 'medium',
          },
        ]
      : marks
    drawMarks(
      context,
      all,
      placeIn(source, turn, region, canvas),
      unitOf(source, edit, region, canvas)
    )
  }, [
    coloured,
    drawn,
    edit,
    marks,
    plain,
    region,
    selected,
    source,
    tool,
    turn,
  ])

  const place = placeIn(source, turn, region, box)
  const unit = unitOf(source, edit, region, box)
  /** In parts of what is shown */
  const pointOf = (event: { clientX: number; clientY: number }): Point => {
    const { left, top, width, height } =
      overlay.current!.getBoundingClientRect()
    return {
      x: (event.clientX - left) / (width || 1),
      y: (event.clientY - top) / (height || 1),
    }
  }
  const inPicture = (point: Point) =>
    fromFrame(
      {
        x: region.x + point.x * region.width,
        y: region.y + point.y * region.height,
      },
      source,
      turn
    )
  const inside = (point: Point) => ({
    x: Math.min(1, Math.max(0, point.x)),
    y: Math.min(1, Math.max(0, point.y)),
  })

  const edgeAt = (point: Point, reach: number) => {
    // the corners before the sides between them
    for (const edge of [...EDGES].reverse()) {
      const at = edgePoint(crop, edge)
      if (
        Math.hypot((point.x - at.x) * width, (point.y - at.y) * height) < reach
      ) {
        return edge
      }
    }
    return null
  }

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button > 0 || gesture.current) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const point = pointOf(event)
    const reach = event.pointerType === 'touch' ? 26 : 14
    drags.current++
    if (isCropping) {
      const edge = edgeAt(point, reach)
      const isInside =
        point.x > crop.x &&
        point.y > crop.y &&
        point.x < crop.x + crop.width &&
        point.y < crop.y + crop.height
      gesture.current = edge
        ? { type: 'edge', edge, crop }
        : isInside && !isWhole(crop)
          ? { type: 'move', from: point, crop }
          : { type: 'new', from: inside(point) }
      return
    }
    if (mode !== 'draw') return
    const at = { x: point.x * width, y: point.y * height }
    if (selected && selected.kind !== 'text') {
      for (const end of ['b', 'a'] as const) {
        const handle = place(selected[end])
        if (Math.hypot(at.x - handle.x, at.y - handle.y) < reach) {
          gesture.current = { type: 'end', mark: selected, end }
          return
        }
      }
    }
    const mark = markAt(at, marks, place, unit, reach / 2)
    if (mark) {
      onSelect(mark)
      gesture.current = { type: 'mark', mark, from: point }
    } else {
      gesture.current = { type: 'draw', from: inside(point) }
    }
  }

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const now = gesture.current
    if (!now) return
    const point = pointOf(event)
    const tag = `drag ${drags.current}`
    if (now.type === 'edge') {
      onCrop(dragEdge(now.crop, now.edge, point, ratio), tag)
    } else if (now.type === 'move') {
      onCrop(
        moveCrop(now.crop, point.x - now.from.x, point.y - now.from.y),
        tag
      )
    } else if (now.type === 'new') {
      const far = Math.hypot(
        (point.x - now.from.x) * width,
        (point.y - now.from.y) * height
      )
      if (far < 12) return
      const edge = ((point.y < now.from.y ? 'n' : 's') +
        (point.x < now.from.x ? 'w' : 'e')) as Edge
      onCrop(
        dragEdge({ ...now.from, width: 0, height: 0 }, edge, point, ratio),
        tag
      )
    } else if (now.type === 'draw') {
      if (tool === 'text') return
      setDrawn({ a: inPicture(now.from), b: inPicture(inside(point)) })
    } else if (now.type === 'end') {
      onMark({ ...now.mark, [now.end]: inPicture(inside(point)) }, tag)
    } else {
      const from = inPicture(now.from)
      const to = inPicture(point)
      onMark(movedMark(now.mark, to.x - from.x, to.y - from.y), tag)
    }
  }

  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    const now = gesture.current
    gesture.current = null
    setDrawn(null)
    if (now?.type !== 'draw') return
    const point = inside(pointOf(event))
    const far = Math.hypot(
      (point.x - now.from.x) * width,
      (point.y - now.from.y) * height
    )
    if (tool !== 'text' && far >= 10) {
      onAdd(inPicture(now.from), inPicture(point))
    } else if (selected && tool !== 'text') {
      // a press beside a mark lets it go
      onSelect(null)
    } else {
      addAt(point)
    }
  }

  /** A mark of a usual size around a point, in parts of what is shown */
  const addAt = (point: Point) => {
    const half = { x: (unit * 9) / width, y: (unit * 7) / height }
    const from =
      tool === 'arrow'
        ? { x: point.x - half.x * 1.4, y: point.y + half.y * 1.4 }
        : { x: point.x - half.x, y: point.y - half.y }
    const to =
      tool === 'arrow' ? point : { x: point.x + half.x, y: point.y + half.y }
    onAdd(
      inPicture(tool === 'text' ? point : inside(from)),
      inPicture(inside(to))
    )
  }

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const { key, shiftKey } = event
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const way = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[key]
    const handled = () => {
      event.preventDefault()
      event.stopPropagation()
    }
    if (isCropping && way) {
      handled()
      const [dx, dy] = [way[0] / 100, way[1] / 100]
      if (shiftKey) {
        const corner = edgePoint(crop, 'se')
        onCrop(
          dragEdge(crop, 'se', { x: corner.x + dx, y: corner.y + dy }, ratio),
          'keys'
        )
      } else onCrop(moveCrop(crop, dx, dy), 'keys')
    } else if (mode === 'draw' && way && selected) {
      handled()
      const from = inPicture({ x: 0, y: 0 })
      const to = inPicture({ x: way[0] / 100, y: way[1] / 100 })
      const [dx, dy] = [to.x - from.x, to.y - from.y]
      onMark(
        shiftKey
          ? { ...selected, b: { x: selected.b.x + dx, y: selected.b.y + dy } }
          : movedMark(selected, dx, dy),
        'keys'
      )
    } else if (mode === 'draw' && (key === 'Enter' || key === ' ')) {
      handled()
      addAt({ x: 0.5, y: 0.5 })
    } else if (
      mode === 'draw' &&
      selected &&
      (key === 'Delete' || key === 'Backspace')
    ) {
      handled()
      onDelete()
    } else if (key === 'Escape' && mode === 'draw' && selected) {
      handled()
      onSelect(null)
    }
  }

  const cut = {
    left: crop.x * width,
    top: crop.y * height,
    width: crop.width * width,
    height: crop.height * height,
  }
  const isActive = isCropping || mode === 'draw'
  return (
    <div className="picture-editor-area" ref={area}>
      <div className="picture-editor-stage" style={{ width, height }}>
        <canvas ref={shown} data-testid="picture-canvas" />
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <svg
          ref={overlay}
          viewBox={`0 0 ${width} ${height}`}
          role={isActive ? 'application' : 'img'}
          aria-label={t(
            isCropping
              ? 'picture_editor_crop_area'
              : mode === 'draw'
                ? 'picture_editor_draw_area'
                : 'picture_editor_picture'
          )}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={isActive ? 0 : undefined}
          data-mode={mode}
          data-testid="picture-overlay"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            gesture.current = null
            setDrawn(null)
          }}
          onKeyDown={onKeyDown}
        >
          {isCropping && (
            <>
              <path
                className="picture-editor-cut"
                fillRule="evenodd"
                d={`M0 0H${width}V${height}H0ZM${cut.left} ${cut.top}v${cut.height}h${cut.width}v${-cut.height}Z`}
              />
              <rect
                className="picture-editor-frame"
                x={cut.left}
                y={cut.top}
                width={cut.width}
                height={cut.height}
              />
              <path
                className="picture-editor-thirds"
                d={[1, 2]
                  .map(
                    i =>
                      `M${cut.left + (cut.width * i) / 3} ${cut.top}v${cut.height}` +
                      `M${cut.left} ${cut.top + (cut.height * i) / 3}h${cut.width}`
                  )
                  .join('')}
              />
              {EDGES.map(edge => {
                const at = edgePoint(crop, edge)
                return (
                  <circle
                    key={edge}
                    className="picture-editor-handle"
                    cx={at.x * width}
                    cy={at.y * height}
                    r={edge.length === 2 ? 7 : 5}
                    style={{ cursor: CURSORS[edge] }}
                  />
                )
              })}
            </>
          )}
          {mode === 'draw' && selected && (
            <Selection mark={selected} place={place} unit={unit} />
          )}
        </svg>
      </div>
    </div>
  )
}

const selectedColour = (mark: Mark | null) => mark?.colour ?? 'red'

const movedMark = (mark: Mark, dx: number, dy: number): Mark => ({
  ...mark,
  a: { x: mark.a.x + dx, y: mark.a.y + dy },
  b: { x: mark.b.x + dx, y: mark.b.y + dy },
})

/** The outline and the handles of the selected mark */
function Selection({
  mark,
  place,
  unit,
}: {
  mark: Mark
  place: (point: Point) => Point
  unit: number
}) {
  const a = place(mark.a)
  const b = place(mark.b)
  if (mark.kind === 'text') {
    const { width, height } = textSize(mark, unit)
    return (
      <rect
        className="picture-editor-selected"
        x={a.x - width / 2 - 4}
        y={a.y - height / 2 - 2}
        width={width + 8}
        height={height + 4}
        rx={4}
      />
    )
  }
  return (
    <>
      {mark.kind !== 'arrow' && (
        <rect
          className="picture-editor-selected"
          x={Math.min(a.x, b.x)}
          y={Math.min(a.y, b.y)}
          width={Math.abs(a.x - b.x)}
          height={Math.abs(a.y - b.y)}
        />
      )}
      {[a, b].map(({ x, y }, i) => (
        <circle key={i} className="picture-editor-handle" cx={x} cy={y} r={7} />
      ))}
    </>
  )
}
