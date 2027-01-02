import {
  KeyboardEvent,
  PointerEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { columnName, Range, rangeName, Sheet, withWholeMerges } from '../sheet'

const ROW = 32
const HEAD = 32
const SIDE = 46
/** Rows that are drawn above and below those in sight */
const MORE_ROWS = 6

type Place = { row: number; column: number }

const between = (a: Place, b: Place): Range => ({
  top: Math.min(a.row, b.row),
  left: Math.min(a.column, b.column),
  bottom: Math.max(a.row, b.row),
  right: Math.max(a.column, b.column),
})

/** How wide each column is drawn, from the texts in its first rows */
function widthsOf({ rows, columnCount }: Sheet) {
  return Array.from({ length: columnCount }, (_, column) => {
    const longest = rows
      .slice(0, 200)
      .reduce(
        (most, cells) => Math.max(most, cells[column]?.text.length ?? 0),
        0
      )
    return Math.min(210, Math.max(64, longest * 7.4 + 18))
  })
}

/** The sheet, in which the cells to take are chosen by dragging */
export default function CellGrid({
  sheet,
  range,
  onChange,
}: {
  sheet: Sheet
  range: Range
  onChange: (range: Range) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState({ top: 0, height: 320 })
  // the corner that stays, and the one that moves
  const [fixed, setFixed] = useState<Place>({
    row: range.top,
    column: range.left,
  })
  const [active, setActive] = useState<Place>({
    row: range.top,
    column: range.left,
  })
  const drag = useRef<{
    from: Place
    kind: 'cells' | 'rows' | 'columns'
    x: number
    y: number
  } | null>(null)
  const frame = useRef(0)

  const widths = useMemo(() => widthsOf(sheet), [sheet])
  const lefts = useMemo(() => {
    const places = [SIDE]
    for (const width of widths) places.push(places[places.length - 1] + width)
    return places
  }, [widths])
  const { rowCount, columnCount, merges } = sheet

  useLayoutEffect(() => {
    const element = scrollRef.current
    if (element?.clientHeight) {
      setScroll({ top: element.scrollTop, height: element.clientHeight })
    }
  }, [sheet])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const choose = (from: Place, to: Place) => {
    const next = withWholeMerges(between(from, to), merges)
    setFixed(from)
    setActive(to)
    if (rangeName(next) !== rangeName(range)) onChange(next)
  }

  const placeAt = (x: number, y: number): Place | null => {
    const element = scrollRef.current
    if (!element) return null
    const box = element.getBoundingClientRect()
    const inX = Math.max(x - box.left, SIDE + 1) + element.scrollLeft
    const inY = Math.max(y - box.top, HEAD + 1) + element.scrollTop - HEAD
    let column = lefts.findIndex(left => left > inX) - 1
    if (column < 0) column = columnCount - 1
    return {
      row: Math.min(rowCount - 1, Math.max(0, Math.floor(inY / ROW))),
      column,
    }
  }

  const follow = () => {
    const { current } = drag
    const element = scrollRef.current
    if (!current || !element) return
    const to = placeAt(current.x, current.y)
    if (!to) return
    if (current.kind === 'rows') to.column = columnCount - 1
    if (current.kind === 'columns') to.row = rowCount - 1
    choose(current.from, to)
  }
  // near an edge the sheet goes on by itself
  const scrollAlong = () => {
    const { current } = drag
    const element = scrollRef.current
    if (!current || !element) return
    const box = element.getBoundingClientRect()
    const step = (at: number, low: number, high: number) =>
      at < low + 20 ? -9 : at > high - 20 ? 9 : 0
    const dx = step(current.x, box.left + SIDE, box.right)
    const dy = step(current.y, box.top + HEAD, box.bottom)
    if (dx || dy) {
      element.scrollBy(dx, dy)
      follow()
    }
    frame.current = requestAnimationFrame(scrollAlong)
  }

  const start = (
    event: PointerEvent<HTMLElement>,
    from: Place,
    kind: 'cells' | 'rows' | 'columns'
  ) => {
    if (event.button !== 0) return
    event.preventDefault()
    scrollRef.current?.focus({ preventScroll: true })
    scrollRef.current?.setPointerCapture?.(event.pointerId)
    drag.current = { from, kind, x: event.clientX, y: event.clientY }
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(scrollAlong)
  }
  const stop = () => {
    drag.current = null
    cancelAnimationFrame(frame.current)
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    const corner = target.closest<HTMLElement>('[data-corner]')
    if (corner) {
      const isEnd = corner.dataset.corner === 'end'
      start(
        event,
        isEnd
          ? { row: range.top, column: range.left }
          : { row: range.bottom, column: range.right },
        'cells'
      )
      return
    }
    // a finger moves the sheet; it taps a cell and then pulls a corner
    if (event.pointerType === 'touch') return
    const cell = target.closest<HTMLElement>('[data-place]')
    if (!cell) return
    const [row, column] = cell.dataset.place!.split(',').map(Number)
    if (row === -1) {
      const from = { row: 0, column: event.shiftKey ? fixed.column : column }
      choose(from, { row: rowCount - 1, column })
      start(event, from, 'columns')
    } else if (column === -1) {
      const from = { row: event.shiftKey ? fixed.row : row, column: 0 }
      choose(from, { row, column: columnCount - 1 })
      start(event, from, 'rows')
    } else {
      const from = event.shiftKey ? fixed : { row, column }
      choose(from, { row, column })
      start(event, from, 'cells')
    }
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    drag.current.x = event.clientX
    drag.current.y = event.clientY
    follow()
  }
  const onClick = (event: React.MouseEvent) => {
    if (
      (event.nativeEvent as globalThis.PointerEvent).pointerType !== 'touch'
    ) {
      return
    }
    const cell = (event.target as HTMLElement).closest<HTMLElement>(
      '[data-place]'
    )
    if (!cell) return
    const [row, column] = cell.dataset.place!.split(',').map(Number)
    choose(
      { row: Math.max(0, row), column: Math.max(0, column) },
      {
        row: row === -1 ? rowCount - 1 : row,
        column: column === -1 ? columnCount - 1 : column,
      }
    )
  }

  const showPlace = ({ row, column }: Place) => {
    const element = scrollRef.current
    if (!element) return
    const top = row * ROW
    if (top < element.scrollTop) element.scrollTop = top
    else if (top + ROW + HEAD > element.scrollTop + element.clientHeight) {
      element.scrollTop = top + ROW + HEAD - element.clientHeight
    }
    const left = lefts[column] - SIDE
    if (left < element.scrollLeft) element.scrollLeft = left
    else if (lefts[column + 1] > element.scrollLeft + element.clientWidth) {
      element.scrollLeft = lefts[column + 1] - element.clientWidth
    }
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      choose(
        { row: 0, column: 0 },
        { row: rowCount - 1, column: columnCount - 1 }
      )
      return
    }
    const far = event.ctrlKey || event.metaKey
    const page = Math.max(1, Math.floor(scroll.height / ROW) - 2)
    const moves: Record<string, [number, number]> = {
      ArrowUp: [far ? -rowCount : -1, 0],
      ArrowDown: [far ? rowCount : 1, 0],
      ArrowLeft: [0, far ? -columnCount : -1],
      ArrowRight: [0, far ? columnCount : 1],
      PageUp: [-page, 0],
      PageDown: [page, 0],
      Home: [far ? -rowCount : 0, -columnCount],
      End: [far ? rowCount : 0, columnCount],
    }
    const move = moves[event.key]
    if (!move || event.altKey) return
    event.preventDefault()
    const to = {
      row: Math.min(rowCount - 1, Math.max(0, active.row + move[0])),
      column: Math.min(columnCount - 1, Math.max(0, active.column + move[1])),
    }
    choose(event.shiftKey ? fixed : to, to)
    showPlace(to)
  }

  const firstInSight = Math.max(0, Math.floor(scroll.top / ROW) - MORE_ROWS)
  const last = Math.min(
    rowCount - 1,
    Math.ceil((scroll.top + scroll.height) / ROW) + MORE_ROWS
  )
  // a merged cell is drawn by its first row
  const first = merges.reduce(
    (first, { top, bottom }) =>
      top < first && bottom >= firstInSight ? top : first,
    firstInSight
  )
  const covered = new Set<string>()
  const merged = new Map<string, Range>()
  for (const merge of merges) {
    if (merge.bottom < first || merge.top > last) continue
    merged.set(`${merge.top},${merge.left}`, merge)
    for (
      let row = Math.max(merge.top, first);
      row <= Math.min(merge.bottom, last);
      row++
    ) {
      for (let column = merge.left; column <= merge.right; column++) {
        if (row !== merge.top || column !== merge.left) {
          covered.add(`${row},${column}`)
        }
      }
    }
  }
  const isIn = (row: number, column: number) =>
    row >= range.top &&
    row <= range.bottom &&
    column >= range.left &&
    column <= range.right
  const columns = Array.from({ length: columnCount }, (_, i) => i)
  const cellId = ({ row, column }: Place) => `${id}-${row}-${column}`

  return (
    <div
      ref={scrollRef}
      className="excel-table-grid"
      role="grid"
      tabIndex={0}
      aria-label={t('excel_table_grid', { sheet: sheet.name })}
      aria-multiselectable="true"
      aria-rowcount={rowCount}
      aria-colcount={columnCount}
      aria-activedescendant={cellId(active)}
      data-testid="excel-table-grid"
      onScroll={event => {
        const { scrollTop, clientHeight } = event.currentTarget
        setScroll({ top: scrollTop, height: clientHeight })
      }}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onClick={onClick}
    >
      <div
        className="excel-table-sheet"
        style={{
          width: lefts[lefts.length - 1],
          height: HEAD + rowCount * ROW,
        }}
      >
        <div className="excel-table-letters" role="row">
          <span className="excel-table-corner" style={{ width: SIDE }} />
          {columns.map(column => (
            <span
              key={column}
              role="columnheader"
              data-place={`-1,${column}`}
              className={classNames({
                'excel-table-lit':
                  column >= range.left && column <= range.right,
              })}
              style={{ width: widths[column] }}
            >
              {columnName(column)}
            </span>
          ))}
        </div>
        {Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => {
          const row = first + i
          return (
            <div
              key={row}
              role="row"
              aria-rowindex={row + 1}
              className="excel-table-row"
              style={{ top: HEAD + row * ROW }}
            >
              <span
                role="rowheader"
                data-place={`${row},-1`}
                className={classNames('excel-table-number', {
                  'excel-table-lit': row >= range.top && row <= range.bottom,
                })}
                style={{ width: SIDE }}
              >
                {row + 1}
              </span>
              {columns.map(column => {
                const key = `${row},${column}`
                if (covered.has(key)) return null
                const merge = merged.get(key)
                const cell = sheet.rows[row]?.[column]
                return (
                  <span
                    key={column}
                    id={cellId({ row, column })}
                    role="gridcell"
                    aria-selected={isIn(row, column)}
                    data-place={key}
                    title={
                      cell && cell.text.length > 24 ? cell.text : undefined
                    }
                    className={classNames('excel-table-cell', {
                      'excel-table-in': isIn(row, column),
                      'excel-table-bold': cell?.bold,
                      'excel-table-italic': cell?.italic,
                      'excel-table-merged': merge,
                    })}
                    style={{
                      left: lefts[column],
                      width: merge
                        ? lefts[merge.right + 1] - lefts[column]
                        : widths[column],
                      height: merge
                        ? (merge.bottom - merge.top + 1) * ROW
                        : ROW,
                      justifyContent: {
                        left: 'flex-start',
                        center: 'center',
                        right: 'flex-end',
                      }[
                        cell?.align ??
                          (cell?.kind === 'text' ? 'left' : 'right')
                      ],
                    }}
                  >
                    <span>{cell?.text}</span>
                  </span>
                )
              })}
            </div>
          )
        })}
        <div
          className="excel-table-frame"
          style={{
            top: HEAD + range.top * ROW,
            left: lefts[range.left],
            width: lefts[range.right + 1] - lefts[range.left],
            height: (range.bottom - range.top + 1) * ROW,
          }}
        >
          <span data-corner="start" />
          <span data-corner="end" />
        </div>
      </div>
    </div>
  )
}
