import {
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { CornersOut, Minus, Plus } from '@phosphor-icons/react'
import { MapStage, type StageData } from '../map-stage'

const CLICK_DISTANCE = 5

/** The map itself: a canvas that can be moved, zoomed and walked through */
export default function MapView({
  data,
  bright,
  core,
  selected,
  still,
  description,
  onSelect,
  onOpen,
}: {
  data: StageData
  bright: Set<number> | null
  core: Set<number>
  selected: number
  still: boolean
  description: string
  onSelect: (index: number) => void
  /** Enter on the selected item */
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<MapStage | null>(null)
  const dataRef = useRef(data)
  dataRef.current = data
  // The item that a click chose is where the person looks already
  const shownRef = useRef(-1)

  useLayoutEffect(() => {
    const canvas = canvasRef.current!
    const stage = new MapStage(canvas, dataRef.current, still)
    stageRef.current = stage
    const measure = () => stage.resize(canvas.clientWidth, canvas.clientHeight)
    measure()
    stage.request()
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            measure()
            stage.request()
          })
    observer?.observe(canvas)
    // React's own wheel listener could not keep the page from zooming
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const box = canvas.getBoundingClientRect()
      const lines = event.deltaMode === 1 ? 16 : 1
      const speed = event.ctrlKey ? 0.012 : 0.0018
      stage.zoomAt(
        Math.exp(-Math.max(-160, Math.min(160, event.deltaY * lines)) * speed),
        event.clientX - box.left,
        event.clientY - box.top
      )
    }
    canvas.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer?.disconnect()
      canvas.removeEventListener('wheel', wheel)
      stage.stop()
      stageRef.current = null
    }
  }, [still])

  useEffect(() => {
    stageRef.current?.setData(data)
  }, [data])

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    stage.setFocus(bright, core, selected)
    if (selected >= 0 && shownRef.current !== selected) stage.show(selected)
    shownRef.current = selected
  }, [bright, core, selected, data])

  // ----------------------------------------------------------- the pointers

  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef({ item: -1, moved: false, x: 0, y: 0 })
  const at = (event: PointerEvent) => {
    const box = canvasRef.current!.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }

  const down = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return
    const point = at(event)
    event.currentTarget.setPointerCapture?.(event.pointerId)
    pointers.current.set(event.pointerId, point)
    const touch = event.pointerType === 'touch'
    if (pointers.current.size === 1) {
      gesture.current = {
        item: stageRef.current!.itemAt(point.x, point.y, touch ? 18 : 6),
        moved: false,
        ...point,
      }
    } else gesture.current.moved = true
  }

  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const stage = stageRef.current
    if (!stage) return
    const point = at(event)
    const before = pointers.current.get(event.pointerId)
    if (!before) {
      if (event.pointerType === 'touch') return
      const item = stage.itemAt(point.x, point.y)
      stage.setHovered(item)
      event.currentTarget.style.cursor = item >= 0 ? 'pointer' : ''
      return
    }
    const now = gesture.current
    if (pointers.current.size === 2) {
      const other = Array.from(pointers.current).find(
        ([id]) => id !== event.pointerId
      )![1]
      const far = Math.hypot(point.x - other.x, point.y - other.y)
      const wasFar = Math.hypot(before.x - other.x, before.y - other.y)
      const x = (point.x + other.x) / 2
      const y = (point.y + other.y) / 2
      stage.pan(x - (before.x + other.x) / 2, y - (before.y + other.y) / 2)
      if (wasFar > 10) stage.zoomAt(far / wasFar, x, y)
    } else {
      if (!now.moved) {
        if (Math.hypot(point.x - now.x, point.y - now.y) < CLICK_DISTANCE) {
          return
        }
        now.moved = true
        stage.setHovered(-1)
        event.currentTarget.style.cursor = 'grabbing'
      }
      // A finger moves the map: on a small screen there is an item everywhere
      if (now.item > 0 && event.pointerType !== 'touch') {
        stage.drag(now.item, point.x, point.y)
      } else stage.pan(point.x - before.x, point.y - before.y)
    }
    pointers.current.set(event.pointerId, point)
  }

  const up = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!pointers.current.delete(event.pointerId)) return
    const { item, moved } = gesture.current
    event.currentTarget.style.cursor = ''
    if (pointers.current.size > 0) return
    stageRef.current?.drop()
    if (moved || event.type === 'pointercancel') return
    shownRef.current = item
    onSelect(item)
  }

  const key = (event: KeyboardEvent) => {
    const stage = stageRef.current
    if (!stage || event.ctrlKey || event.metaKey || event.altKey) return
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    if (event.key in directions) {
      const next = stage.next(selected, ...directions[event.key])
      if (next >= 0) onSelect(next)
    } else if (event.key === '+' || event.key === '=') stage.zoomBy(1.4)
    else if (event.key === '-') stage.zoomBy(1 / 1.4)
    else if (event.key === '0') stage.showAll()
    else if (event.key === 'Enter' && selected >= 0) onOpen()
    else return
    event.preventDefault()
  }

  return (
    <div className="project-map-view">
      <canvas
        ref={canvasRef}
        className="project-map-canvas"
        id="project-map-canvas"
        role="application"
        aria-label={t('project_map')}
        aria-describedby="project-map-canvas-help"
        tabIndex={0}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={() => stageRef.current?.setHovered(-1)}
        onKeyDown={key}
      />
      <p id="project-map-canvas-help" className="visually-hidden">
        {description} {t('project_map_canvas_help')}
      </p>
      <div className="project-map-zoom">
        <button
          type="button"
          aria-label={t('zoom_in')}
          title={t('zoom_in')}
          onClick={() => stageRef.current?.zoomBy(1.4)}
        >
          <Plus aria-hidden />
        </button>
        <button
          type="button"
          aria-label={t('zoom_out')}
          title={t('zoom_out')}
          onClick={() => stageRef.current?.zoomBy(1 / 1.4)}
        >
          <Minus aria-hidden />
        </button>
        <button
          type="button"
          aria-label={t('project_map_show_all')}
          title={t('project_map_show_all')}
          onClick={() => stageRef.current?.showAll()}
        >
          <CornersOut aria-hidden />
        </button>
      </div>
    </div>
  )
}
