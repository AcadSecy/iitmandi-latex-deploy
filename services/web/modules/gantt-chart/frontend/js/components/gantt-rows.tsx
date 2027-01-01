import {
  KeyboardEvent,
  PointerEvent,
  ClipboardEvent,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { DotsSixVertical, X } from '@phosphor-icons/react'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import { GanttChart, Row } from '../gantt-code'
import { changeRow, reorderRow, setPlace } from '../gantt-edit'
import { columnName, rowName } from '../names'

export const nameId = (id: number) => `gantt-name-${id}`
const handleId = (id: number) => `gantt-handle-${id}`

/** The list of rows: order, name, start and end */
export default function GanttRows({
  chart,
  selected,
  onSelect,
  onChange,
  onRemove,
  onEnter,
  onPaste,
}: {
  chart: GanttChart
  selected: number | null
  onSelect: (id: number) => void
  onChange: (
    change: (chart: GanttChart) => GanttChart,
    key: string | null
  ) => void
  onRemove: (id: number) => void
  /** Enter in a name: go on with the next row */
  onEnter: (row: Row) => void
  /** Several rows pasted into a name */
  onPaste: (text: string) => void
}) {
  const { t } = useTranslation()
  const list = useRef<HTMLUListElement>(null)
  const [moving, setMoving] = useState<number | null>(null)

  const columns = Array.from({ length: chart.columns }, (_, i) => (
    <option key={i + 1} value={i + 1}>
      {columnName(t, chart, i + 1)}
    </option>
  ))

  const onHandleMove = (event: PointerEvent) => {
    if (moving === null || !list.current) return
    const items = [...list.current.children]
    // the row under the pointer, or the first or last one beyond the list
    const under = items.findIndex(
      item => event.clientY < item.getBoundingClientRect().bottom
    )
    const to = under === -1 ? items.length - 1 : under
    onChange(chart => reorderRow(chart, moving, to), `order-${moving}`)
  }
  const onHandleKey = (event: KeyboardEvent, row: Row, index: number) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (!by) return
    event.preventDefault()
    onChange(chart => reorderRow(chart, row.id, index + by), null)
    // the button moves in the page, which takes the focus away
    window.setTimeout(() => document.getElementById(handleId(row.id))?.focus())
  }

  return (
    <ul className="gantt-rows" ref={list} aria-label={t('gantt_rows')}>
      {chart.rows.map((row, index) => {
        const name = rowName(t, row)
        return (
          <li
            key={row.id}
            className={classNames('gantt-list-row', `gantt-list-${row.kind}`, {
              'gantt-list-selected': row.id === selected,
              'gantt-list-moving': row.id === moving,
            })}
            onFocus={() => onSelect(row.id)}
          >
            <button
              type="button"
              id={handleId(row.id)}
              className="gantt-icon-button gantt-grip"
              aria-label={t('gantt_reorder', { name })}
              title={t('gantt_reorder_help')}
              onPointerDown={event => {
                event.currentTarget.setPointerCapture?.(event.pointerId)
                setMoving(row.id)
              }}
              onPointerMove={onHandleMove}
              onPointerUp={() => setMoving(null)}
              onPointerCancel={() => setMoving(null)}
              onKeyDown={event => onHandleKey(event, row, index)}
            >
              <DotsSixVertical size={18} aria-hidden />
            </button>
            <OLFormControl
              id={nameId(row.id)}
              className="gantt-name-input"
              aria-label={t('gantt_name_of_row', { number: index + 1 })}
              placeholder={t(`gantt_new_${row.kind}`)}
              maxLength={90}
              autoComplete="off"
              value={row.name}
              onChange={event => {
                const name = event.target.value
                onChange(
                  chart => changeRow(chart, row.id, { name }),
                  `name-${row.id}`
                )
              }}
              onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  onEnter(row)
                }
              }}
              onPaste={(event: ClipboardEvent<HTMLInputElement>) => {
                const text = event.clipboardData.getData('text/plain')
                if (!/\t|\n./.test(text)) return
                event.preventDefault()
                onPaste(text)
              }}
            />
            {(row.kind === 'milestone'
              ? (['end'] as const)
              : (['start', 'end'] as const)
            ).map(part => (
              <OLFormSelect
                key={part}
                className={`gantt-place gantt-place-${part}`}
                aria-label={t(
                  row.kind === 'milestone'
                    ? 'gantt_time_of'
                    : part === 'start'
                      ? 'gantt_start_of'
                      : 'gantt_end_of',
                  { name }
                )}
                value={row[part]}
                onChange={event => {
                  const column = Number(event.target.value)
                  onChange(chart => setPlace(chart, row.id, part, column), null)
                }}
              >
                {columns}
              </OLFormSelect>
            ))}
            <button
              type="button"
              className="gantt-icon-button gantt-remove"
              aria-label={t('gantt_remove_row', { name })}
              title={t('remove')}
              onClick={() => onRemove(row.id)}
            >
              <X size={16} aria-hidden />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
