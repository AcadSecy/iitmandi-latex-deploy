import {
  ClipboardEvent,
  KeyboardEvent,
  memo,
  useCallback,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import OLButton from '@/shared/components/ol/ol-button'
import { MAX_COLUMNS } from '../../../../line-fit/frontend/js/table-reading'
import {
  columnLetter,
  MAX_ROWS,
  Sheet,
  withCell,
  withColumn,
  withRow,
} from '../chart-data'

/** More rows are shown on request: a page with thousands of boxes is slow */
const ROWS_AT_ONCE = 40

const Row = memo(function Row({
  row,
  cells,
  badColumns,
  onChange,
}: {
  row: number
  cells: string[]
  /** Places of the cells that should hold a number, as 0,2 */
  badColumns: string
  onChange: (row: number, column: number, text: string) => void
}) {
  const { t } = useTranslation()
  const bad = badColumns.split(',')
  return (
    <tr>
      <th scope="row">{row + 1}</th>
      {cells.map((cell, column) => {
        const isBad = bad.includes(String(column))
        return (
          <td key={column}>
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              data-cell={`${row},${column}`}
              className={classNames({ 'chart-bad': isBad })}
              aria-invalid={isBad}
              aria-label={t('chart_cell', {
                column: columnLetter(column),
                row: row + 1,
              })}
              value={cell}
              onChange={event => onChange(row, column, event.target.value)}
            />
          </td>
        )
      })}
    </tr>
  )
})

/** The data in rows and columns, as in a small spreadsheet */
export default function DataGrid({
  sheet,
  uses,
  bad,
  onChange,
  onPaste,
}: {
  sheet: Sheet
  /** What the chart takes from each column; empty for nothing */
  uses: string[]
  bad: Map<number, string>
  onChange: (change: (sheet: Sheet) => Sheet) => void
  /** A table was pasted at this cell; -1 is the row of the headings */
  onPaste: (text: string, row: number, column: number) => void
}) {
  const { t } = useTranslation()
  const tableRef = useRef<HTMLTableElement>(null)
  const [most, setMost] = useState(ROWS_AT_ONCE)
  const { heads, rows } = sheet
  const shown = rows.slice(0, most)

  const setCell = useCallback(
    (row: number, column: number, text: string) =>
      onChange(sheet => withCell(sheet, row, column, text)),
    [onChange]
  )
  const cellOf = (target: EventTarget) =>
    (target as HTMLElement).dataset?.cell?.split(',').map(Number)

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const cell = cellOf(event.target)
    if (!cell || event.altKey || event.ctrlKey || event.metaKey) return
    const [row, column] = cell
    const { selectionStart, selectionEnd, value } =
      event.target as HTMLInputElement
    const isWhole = selectionStart === 0 && selectionEnd === value.length
    let next: [number, number] | null = null
    if (event.key === 'Enter') {
      // not the button of the dialog
      event.preventDefault()
      next = [row + (event.shiftKey ? -1 : 1), column]
    } else if (event.shiftKey) return
    else if (event.key === 'ArrowUp') next = [row - 1, column]
    else if (event.key === 'ArrowDown') next = [row + 1, column]
    else if (event.key === 'ArrowLeft' && (isWhole || selectionEnd === 0)) {
      next = [row, column - 1]
    } else if (
      event.key === 'ArrowRight' &&
      (isWhole || selectionStart === value.length)
    ) {
      next = [row, column + 1]
    }
    const target =
      next &&
      tableRef.current?.querySelector<HTMLInputElement>(
        `[data-cell="${next[0]},${next[1]}"]`
      )
    if (!target) return
    event.preventDefault()
    target.focus()
    target.select()
  }

  const onTablePaste = (event: ClipboardEvent<HTMLTableElement>) => {
    const cell = cellOf(event.target)
    const text = event.clipboardData.getData('text/plain')
    // one name or value goes into the cell as usual
    if (!cell || !/[\t\n\r;]/.test(text.trim())) return
    event.preventDefault()
    onPaste(text, cell[0], cell[1])
  }

  return (
    <div>
      <div className="chart-scroll">
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <table
          ref={tableRef}
          className="chart-grid-table"
          onKeyDown={onKeyDown}
          onPaste={onTablePaste}
        >
          <thead>
            <tr>
              <td />
              {heads.map((_, column) => (
                <th
                  key={column}
                  scope="col"
                  className={classNames({ 'chart-unused': !uses[column] })}
                >
                  <b>{columnLetter(column)}</b> {uses[column]}
                </th>
              ))}
            </tr>
            <tr>
              <td />
              {heads.map((head, column) => (
                <td key={column}>
                  <input
                    type="text"
                    className="chart-head"
                    autoComplete="off"
                    spellCheck={false}
                    data-cell={`-1,${column}`}
                    aria-label={t('chart_heading', {
                      column: columnLetter(column),
                    })}
                    placeholder={t('chart_heading_empty')}
                    value={head}
                    onChange={event => setCell(-1, column, event.target.value)}
                  />
                </td>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((cells, row) => (
              <Row
                key={row}
                row={row}
                cells={cells}
                badColumns={bad.get(row) ?? ''}
                onChange={setCell}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div className="chart-grid-foot">
        {shown.length < rows.length ? (
          <OLButton
            variant="link"
            size="sm"
            onClick={() => setMost(most => most + 200)}
          >
            {t('chart_more_rows', { shown: shown.length, all: rows.length })}
          </OLButton>
        ) : (
          rows.length < MAX_ROWS && (
            <OLButton
              variant="link"
              size="sm"
              onClick={() => onChange(withRow)}
            >
              {t('chart_add_row')}
            </OLButton>
          )
        )}
        {heads.length < MAX_COLUMNS && (
          <OLButton
            variant="link"
            size="sm"
            onClick={() => onChange(withColumn)}
          >
            {t('chart_add_column')}
          </OLButton>
        )}
      </div>
    </div>
  )
}
