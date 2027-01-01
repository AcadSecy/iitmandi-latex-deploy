import {
  KeyboardEvent,
  PointerEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import {
  GanttChart,
  headerRows,
  linkShape,
  MONTHS,
  Row,
  sourceOf,
  styleOf,
} from '../gantt-code'
import { DragPart, dragRow } from '../gantt-edit'
import { placeName, rowName } from '../names'

const ROW = 36
const TITLE = 24
const BAR = 18
// room beside the first and the last column for handles and milestones
const SIDE = 16
const DIAMOND = 8

/** The colour that xcolor makes of color!percent!other */
function mix(color: string, percent: number, other: 'white' | 'black') {
  const channel = (at: number) => {
    const value = parseInt(color.slice(at, at + 2), 16)
    const rest = other === 'white' ? 255 : 0
    return Math.round((value * percent + rest * (100 - percent)) / 100)
  }
  return `rgb(${channel(0)}, ${channel(2)}, ${channel(4)})`
}

// The preview can be narrower than the page: months become single letters
const titleText = (text: string, width: number) =>
  MONTHS.includes(text) && width < 27
    ? text[0]
    : text.replace('--', '\u2013').replace("'", '\u2019')

export const barId = (id: number) => `gantt-bar-${id}`

type Drag = {
  pointer: number
  id: number
  part: DragPart
  x: number
  base: GanttChart
  key: string
}

let dragCount = 0

/**
 * The chart as it will be printed. Bars are moved by dragging them, or their
 * ends; from the keyboard the arrow keys do the same to the selected bar.
 */
export default function GanttPreview({
  chart,
  selected,
  onSelect,
  onChange,
  onRemove,
}: {
  chart: GanttChart
  selected: number | null
  onSelect: (id: number) => void
  onChange: (
    change: (chart: GanttChart) => GanttChart,
    key: string | null
  ) => void
  onRemove: (id: number) => void
}) {
  const { t } = useTranslation()
  const arrowId = useId()
  const paper = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  const drag = useRef<Drag | null>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  // said by a screen reader after a move
  const [said, setSaid] = useState<number | null>(null)

  useEffect(() => {
    const element = paper.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) =>
      setWidth(entry.contentRect.width)
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const { rows, columns } = chart
  const { color, accent } = styleOf(chart)
  const names = Math.min(220, Math.max(96, Math.round(width * 0.27)))
  const unit = Math.max(
    chart.scale === 'weeks' ? 14 : 17,
    Math.min(120, (width - names - 2 * SIDE) / columns)
  )
  const right = SIDE + columns * unit
  const top = 2 * TITLE
  const height = top + rows.length * ROW
  const x = (column: number) => SIDE + column * unit
  const middle = (index: number) => top + index * ROW + ROW / 2
  const { top: upper, bottom: lower } = headerRows(chart)

  const onPointerDown = (event: PointerEvent, row: Row, part: DragPart) => {
    if (event.button !== 0 || drag.current) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    drag.current = {
      pointer: event.pointerId,
      id: row.id,
      part,
      x: event.clientX,
      base: chart,
      key: `drag-${++dragCount}`,
    }
    setDragging(row.id)
    onSelect(row.id)
    document.getElementById(barId(row.id))?.focus({ preventScroll: true })
  }
  const onPointerMove = (event: PointerEvent) => {
    const current = drag.current
    if (!current || current.pointer !== event.pointerId) return
    const by = Math.round((event.clientX - current.x) / unit)
    onChange(chart => {
      const next = dragRow(current.base, current.id, current.part, by)
      const same = next.rows.every((row, i) => {
        const now = chart.rows[i]
        return now && row.start === now.start && row.end === now.end
      })
      return same ? chart : next
    }, current.key)
  }
  const onPointerEnd = (event: PointerEvent) => {
    if (drag.current?.pointer !== event.pointerId) return
    setSaid(drag.current.id)
    drag.current = null
    setDragging(null)
  }
  const dragProps = (row: Row, part: DragPart) => ({
    onPointerDown: (event: PointerEvent) => onPointerDown(event, row, part),
    onPointerMove,
    onPointerUp: onPointerEnd,
    onPointerCancel: onPointerEnd,
  })

  const onKeyDown = (event: KeyboardEvent, row: Row, index: number) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    const line = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (event.ctrlKey || event.metaKey) return
    if (step) {
      event.preventDefault()
      const part = event.shiftKey ? 'end' : event.altKey ? 'start' : 'move'
      onChange(
        chart => dragRow(chart, row.id, part, step),
        `keys-${row.id}-${part}`
      )
      setSaid(row.id)
    } else if (line) {
      event.preventDefault()
      const next = rows[index + line]
      if (!next) return
      onSelect(next.id)
      document.getElementById(barId(next.id))?.focus()
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      onRemove(row.id)
    }
  }

  // where links leave and reach a bar or a milestone
  const half = (row: Row) => (row.kind === 'milestone' ? DIAMOND : BAR / 2)
  const link = (row: Row, index: number) => {
    const source = sourceOf(chart, row)
    if (!source) return null
    const from = rows.indexOf(source)
    const down = index > from ? 1 : -1
    const x1 = x(source.end)
    const y1 = middle(from)
    const y2 = middle(index)
    const shape = linkShape(source, row)
    const x2 =
      row.kind === 'milestone' ? x(row.end) - DIAMOND : x(row.start - 1)
    let path
    if (shape === 'straight') {
      path = `M${x1} ${y1 + down * half(source)} V${y2 - down * half(row)}`
    } else if (shape === 'corner') {
      path = `M${x1} ${y1 + down * half(source)} V${y2} H${x2}`
    } else {
      const bulge = Math.min(0.4 * unit, 10)
      const out = x1 + (source.kind === 'milestone' ? DIAMOND : 0)
      path = `M${out} ${y1} H${out + bulge} V${(y1 + y2) / 2} H${x2 - bulge} V${y2} H${x2}`
    }
    return (
      <path
        key={`link-${row.id}`}
        d={path}
        className="gantt-link"
        markerEnd={`url(#${CSS_ID(arrowId)})`}
      />
    )
  }

  const shape = (row: Row, index: number) => {
    const y = middle(index)
    const left = x(row.start - 1)
    const length = x(row.end) - left
    if (row.kind === 'milestone') {
      const cx = x(row.end)
      return (
        <path
          d={`M${cx} ${y - DIAMOND} l${DIAMOND} ${DIAMOND} l${-DIAMOND} ${DIAMOND} l${-DIAMOND} ${-DIAMOND} z`}
          fill={`#${accent}`}
        />
      )
    }
    if (row.kind === 'group') {
      const peak = Math.min(unit / 2, 8)
      return (
        <path
          d={`M${left} ${y - 4} h${length} v7 l${-peak / 2} 5 l${-peak / 2} -5 h${2 * peak - length} l${-peak / 2} 5 l${-peak / 2} -5 z`}
          fill={mix(color, 60, 'black')}
        />
      )
    }
    const bar = {
      className: 'gantt-bar-shape',
      x: left,
      y: y - BAR / 2,
      height: BAR,
      rx: 3,
    }
    if (!chart.showProgress) {
      return <rect {...bar} width={length} fill={`#${color}`} />
    }
    return (
      <>
        <rect {...bar} width={length} fill={mix(color, 35, 'white')} />
        <rect
          {...bar}
          width={(length * row.progress) / 100}
          fill={`#${color}`}
        />
      </>
    )
  }

  const saidRow = rows.find(({ id }) => id === said)
  const draggedIndex = rows.findIndex(({ id }) => id === dragging)
  const dragged = rows[draggedIndex]
  const active = rows.some(({ id }) => id === selected) ? selected : rows[0]?.id

  return (
    <div className="gantt-paper" ref={paper} data-testid="gantt-preview">
      <div className="gantt-scroll">
        <div className="gantt-names" style={{ width: names, paddingTop: top }}>
          {rows.map(row => (
            <div
              key={row.id}
              className={classNames('gantt-name', `gantt-name-${row.kind}`, {
                'gantt-name-selected': row.id === selected,
              })}
              style={{ height: ROW }}
              onClick={() => onSelect(row.id)}
              aria-hidden
            >
              <span>{row.name}</span>
            </div>
          ))}
        </div>
        <svg
          width={right + SIDE}
          height={height + 1}
          className="gantt-svg"
          role="group"
          aria-label={t('gantt_preview')}
        >
          <defs>
            <marker
              id={CSS_ID(arrowId)}
              viewBox="0 0 8 6"
              refX="7.5"
              refY="3"
              markerWidth="8"
              markerHeight="6"
              markerUnits="userSpaceOnUse"
              orient="auto"
            >
              <path d="M0 0 L8 3 L0 6 z" className="gantt-arrow" />
            </marker>
          </defs>
          {[upper, lower].map((cells, line) => {
            let column = 0
            return cells.map(({ text, span }) => {
              const from = column
              column += span
              return (
                <g key={`${line}-${from}`}>
                  <rect
                    x={x(from)}
                    y={line * TITLE}
                    width={span * unit}
                    height={TITLE}
                    fill={mix(color, 15, 'white')}
                    className="gantt-title"
                  />
                  <text
                    x={x(from + span / 2)}
                    y={line * TITLE + TITLE / 2}
                    className="gantt-title-text"
                  >
                    {titleText(text, span * unit)}
                  </text>
                </g>
              )
            })
          })}
          {rows.map(({ id }, index) => (
            <rect
              key={id}
              x={SIDE}
              y={top + index * ROW}
              width={columns * unit}
              height={ROW}
              className={classNames('gantt-row', {
                'gantt-row-selected': id === selected,
              })}
              onClick={() => onSelect(id)}
            />
          ))}
          <path
            className="gantt-grid"
            d={[
              ...Array.from(
                { length: columns - 1 },
                (_, i) => `M${x(i + 1)} ${top} V${height}`
              ),
              ...rows
                .slice(1)
                .map((_, i) => `M${SIDE} ${top + (i + 1) * ROW} H${right}`),
            ].join(' ')}
          />
          <path
            className="gantt-frame"
            d={`M${SIDE} ${top} V${height} H${right} V${top}`}
          />
          {rows.map((row, index) => {
            const y = top + index * ROW
            const left =
              row.kind === 'milestone' ? x(row.end) - 16 : x(row.start - 1)
            const end = row.kind === 'milestone' ? x(row.end) + 16 : x(row.end)
            const inside = Math.min(16, (end - left) / 3)
            const isSelected = row.id === selected
            return (
              <g
                key={row.id}
                id={barId(row.id)}
                className={classNames('gantt-item', {
                  'gantt-item-selected': isSelected,
                })}
                role="button"
                tabIndex={row.id === active ? 0 : -1}
                aria-label={`${rowName(t, row)}, ${placeName(t, chart, row)}`}
                aria-describedby="gantt-preview-help"
                aria-pressed={isSelected}
                onFocus={() => onSelect(row.id)}
                onKeyDown={event => onKeyDown(event, row, index)}
              >
                {isSelected && (
                  <rect
                    x={left - 3}
                    y={y + ROW / 2 - BAR / 2 - 3}
                    width={end - left + 6}
                    height={BAR + 6}
                    rx={5}
                    className="gantt-outline"
                  />
                )}
                {shape(row, index)}
                <rect
                  x={left}
                  y={y}
                  width={end - left}
                  height={ROW}
                  className="gantt-hit gantt-hit-move"
                  data-testid={`gantt-move-${row.id}`}
                  {...dragProps(row, 'move')}
                />
                {row.kind !== 'milestone' &&
                  (['start', 'end'] as const).map(part => {
                    const edge = part === 'start' ? left : end
                    return (
                      <g key={part}>
                        <rect
                          x={edge - (part === 'start' ? 2 : -2) - 2}
                          y={y + ROW / 2 - 6}
                          width={4}
                          height={12}
                          rx={2}
                          className="gantt-handle"
                        />
                        <rect
                          x={part === 'start' ? edge - SIDE : edge - inside}
                          y={y}
                          width={SIDE + inside}
                          height={ROW}
                          className="gantt-hit gantt-hit-end"
                          data-testid={`gantt-${part}-${row.id}`}
                          {...dragProps(row, part)}
                        />
                      </g>
                    )
                  })}
              </g>
            )
          })}
          {/* the arrows are above the bars but let the pointer through */}
          <g className="gantt-links">{rows.map(link)}</g>
        </svg>
        {dragged && (
          <div
            className="gantt-bubble"
            style={{
              left:
                names +
                x(
                  dragged.kind === 'milestone'
                    ? dragged.end
                    : (dragged.start - 1 + dragged.end) / 2
                ),
              top: top + draggedIndex * ROW,
            }}
            aria-hidden
          >
            {placeName(t, chart, dragged)}
          </div>
        )}
      </div>
      <div className="visually-hidden" role="status">
        {saidRow && !dragged && placeName(t, chart, saidRow)}
      </div>
    </div>
  )
}

// useId has colons, which url(#...) does not take in every browser
const CSS_ID = (id: string) => `gantt-arrow-${id.replace(/\W/g, '')}`
