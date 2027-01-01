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
import { MAX_COLUMNS, MAX_ROWS, Role } from '../table-reading'
import { Sheet, withCell } from '../sheet'

/** More rows are shown on request: a page with thousands of boxes is slow */
const FIRST_ROWS = 40

const ROLES: [Role, string][] = [
  ['x', 'line_fit_role_x'],
  ['y', 'line_fit_role_y'],
  ['ey', 'line_fit_role_ey'],
  ['ex', 'line_fit_role_ex'],
  ['none', 'line_fit_role_none'],
]

const Row = memo(function Row({
  row,
  cells,
  isFar,
  badColumns,
  onChange,
}: {
  row: number
  cells: string[]
  isFar: boolean
  /** Places of the cells that hold no number, as 0,2 */
  badColumns: string
  onChange: (row: number, column: number, text: string) => void
}) {
  const { t } = useTranslation()
  const bad = badColumns.split(',')
  return (
    <tr className={classNames({ 'line-fit-far': isFar })}>
      <th scope="row">{row + 1}</th>
      {cells.map((cell, column) => (
        <td key={column}>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            data-cell={`${row},${column}`}
            className={classNames({
              'line-fit-bad': bad.includes(String(column)),
            })}
            aria-invalid={bad.includes(String(column))}
            aria-label={t('line_fit_cell', {
              row: row + 1,
              column: column + 1,
            })}
            value={cell}
            onChange={event => onChange(row, column, event.target.value)}
          />
        </td>
      ))}
    </tr>
  )
})

/** The readings in rows and columns, with what each column is at its top */
export default function ReadingsGrid({
  sheet,
  far,
  bad,
  onChange,
  onPaste,
}: {
  sheet: Sheet
  /** Rows that lie far from the line */
  far: Set<number>
  /** Columns without a number by row, as 0,2 */
  bad: Map<number, string>
  onChange: (change: (sheet: Sheet) => Sheet) => void
  /** A table was pasted at this cell; -1 is the row of the headings */
  onPaste: (text: string, row: number, column: number) => void
}) {
  const { t } = useTranslation()
  const tableRef = useRef<HTMLTableElement>(null)
  const [showsAll, setShowsAll] = useState(false)
  const { heads, rows, roles } = sheet
  const shown = showsAll ? rows : rows.slice(0, FIRST_ROWS)

  const setCell = useCallback(
    (row: number, column: number, text: string) =>
      onChange(sheet => withCell(sheet, row, column, text)),
    [onChange]
  )

  const setRole = (column: number, role: Role) =>
    onChange(sheet => ({
      ...sheet,
      // each role but "not used" belongs to one column
      roles: sheet.roles.map((old, i) =>
        i === column ? role : old === role ? 'none' : old
      ),
    }))

  const cellOf = (target: EventTarget) =>
    (target as HTMLElement).dataset?.cell?.split(',').map(Number)

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const cell = cellOf(event.target)
    if (!cell || event.altKey || event.ctrlKey || event.metaKey) return
    const [row, column] = cell
    const input = event.target as HTMLInputElement
    const { selectionStart, selectionEnd, value } = input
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
    // one value goes into the cell as usual
    if (!cell || !/[\t\n\r;]|\S\s+\S/.test(text.trim())) return
    event.preventDefault()
    onPaste(text, cell[0], cell[1])
  }

  return (
    <>
      <div className="line-fit-scroll">
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
        <table
          ref={tableRef}
          className="line-fit-grid"
          onKeyDown={onKeyDown}
          onPaste={onTablePaste}
        >
          <thead>
            <tr>
              <td />
              {roles.map((role, column) => (
                <th key={column} scope="col">
                  <select
                    className={classNames({
                      'line-fit-unused': role === 'none',
                    })}
                    aria-label={t('line_fit_column_role', {
                      column: column + 1,
                    })}
                    value={role}
                    onChange={event =>
                      setRole(column, event.target.value as Role)
                    }
                  >
                    {ROLES.map(([value, label]) => (
                      <option key={value} value={value}>
                        {t(label)}
                      </option>
                    ))}
                  </select>
                </th>
              ))}
            </tr>
            <tr>
              <td />
              {heads.map((head, column) => (
                <td key={column}>
                  <input
                    type="text"
                    className="line-fit-head"
                    autoComplete="off"
                    spellCheck={false}
                    data-cell={`-1,${column}`}
                    aria-label={t('line_fit_heading', { column: column + 1 })}
                    placeholder={
                      roles[column] === 'x'
                        ? t('line_fit_heading_x')
                        : roles[column] === 'y'
                          ? t('line_fit_heading_y')
                          : ''
                    }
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
                isFar={far.has(row)}
                badColumns={bad.get(row) ?? ''}
                onChange={setCell}
              />
            ))}
          </tbody>
        </table>
      </div>
      <div className="line-fit-grid-foot">
        {shown.length < rows.length ? (
          <OLButton variant="link" size="sm" onClick={() => setShowsAll(true)}>
            {t('line_fit_all_rows', { count: rows.length })}
          </OLButton>
        ) : (
          rows.length < MAX_ROWS && (
            <OLButton
              variant="link"
              size="sm"
              onClick={() =>
                onChange(sheet => ({
                  ...sheet,
                  rows: [...sheet.rows, sheet.heads.map(() => '')],
                }))
              }
            >
              {t('line_fit_add_row')}
            </OLButton>
          )
        )}
        {heads.length < MAX_COLUMNS && (
          <OLButton
            variant="link"
            size="sm"
            onClick={() =>
              onChange(({ heads, rows, roles }) => ({
                heads: [...heads, ''],
                rows: rows.map(cells => [...cells, '']),
                roles: [
                  ...roles,
                  (['y', 'ey', 'ex'] as const).find(
                    role => !roles.includes(role)
                  ) ?? 'none',
                ],
              }))
            }
          >
            {t('line_fit_add_column')}
          </OLButton>
        )}
      </div>
    </>
  )
}
