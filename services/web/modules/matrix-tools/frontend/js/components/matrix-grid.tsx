import { ClipboardEvent, KeyboardEvent, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import OLIconButton from '@/shared/components/ol/ol-icon-button'
import type { Brackets } from '../matrix-latex'
import { readLatexMatrices, readTable, Table } from '../matrix-input'
import { MAX_SIZE } from '../calculate'

/** The cells of all possible rows and columns; only the first ones show */
export type Sheet = { rows: number; columns: number; cells: string[][] }

const EMPTY = Array.from({ length: MAX_SIZE }, () =>
  new Array<string>(MAX_SIZE).fill('')
)

export const sheetOf = (cells: string[][]): Sheet => ({
  rows: cells.length,
  columns: cells[0].length,
  cells: EMPTY.map((row, r) => row.map((_, c) => cells[r]?.[c] ?? '')),
})

export const emptySheet = (rows: number, columns: number): Sheet => ({
  rows,
  columns,
  cells: EMPTY,
})

export const shownCells = ({ rows, columns, cells }: Sheet) =>
  cells.slice(0, rows).map(row => row.slice(0, columns))

const clampSize = (size: number) => Math.min(Math.max(size, 1), MAX_SIZE)

function SizeStepper({
  label,
  value,
  onChange,
  fewer,
  more,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  fewer: string
  more: string
}) {
  return (
    <div className="matrix-tools-stepper" role="group" aria-label={label}>
      <OLIconButton
        icon="remove"
        variant="ghost"
        accessibilityLabel={fewer}
        disabled={value <= 1}
        onClick={() => onChange(value - 1)}
      />
      <span>
        {label} <strong>{value}</strong>
      </span>
      <OLIconButton
        icon="add"
        variant="ghost"
        accessibilityLabel={more}
        disabled={value >= MAX_SIZE}
        onClick={() => onChange(value + 1)}
      />
    </div>
  )
}

export default function MatrixGrid({
  name,
  sheet,
  onChange,
  side,
  onSideChange,
  brackets,
  bar,
  placeholder,
  invalid,
  firstCellId,
  fixedRows = false,
  fixedColumns = false,
  onPasted,
}: {
  /** A or B */
  name: string
  sheet: Sheet
  onChange: (sheet: Sheet) => void
  /** The right side of Ax = b, shown as one more column */
  side?: string[]
  onSideChange?: (side: string[]) => void
  brackets: Brackets
  bar?: number
  /** Shown in empty cells */
  placeholder: string
  /** The cell that is in the way; column -1 is the right side */
  invalid?: { row: number; column: number }
  firstCellId?: string
  /** The size follows from another matrix */
  fixedRows?: boolean
  fixedColumns?: boolean
  /** After a table was pasted */
  onPasted?: (
    table: Table,
    latex: { brackets: Brackets; bar?: number } | null
  ) => void
}) {
  const { t } = useTranslation()
  const gridRef = useRef<HTMLDivElement>(null)
  const id = useId()
  const { rows, columns, cells } = sheet
  const all = columns + (side ? 1 : 0)
  // the column that the upright line stands before
  const barAt = side ? columns : bar

  const setCell = (row: number, column: number, value: string) => {
    if (side && column === columns) {
      onSideChange?.(side.map((old, r) => (r === row ? value : old)))
      return
    }
    onChange({
      ...sheet,
      cells: cells.map((values, r) =>
        r === row
          ? values.map((old, c) => (c === column ? value : old))
          : values
      ),
    })
  }

  const focusCell = (row: number, column: number) => {
    const input = gridRef.current?.querySelector<HTMLInputElement>(
      `[data-cell="${row},${column}"]`
    )
    input?.focus()
    input?.select()
  }

  const onKeyDown = (
    event: KeyboardEvent<HTMLInputElement>,
    row: number,
    column: number
  ) => {
    const { key, currentTarget, shiftKey, ctrlKey, altKey, metaKey } = event
    if (ctrlKey || altKey || metaKey) return
    const { selectionStart, selectionEnd, value } = currentTarget
    const isWhole = selectionStart === 0 && selectionEnd === value.length
    const atStart = selectionEnd === 0 || isWhole
    const atEnd = selectionStart === value.length || isWhole
    let next: [number, number] | null = null
    if (key === 'Enter') {
      event.preventDefault()
      const step = shiftKey ? -1 : 1
      if (row + step >= 0 && row + step < rows) next = [row + step, column]
      else if (!shiftKey && column + 1 < all) next = [0, column + 1]
      else if (shiftKey && column > 0) next = [rows - 1, column - 1]
    } else if (shiftKey) return
    else if (key === 'ArrowUp') next = [row - 1, column]
    else if (key === 'ArrowDown') next = [row + 1, column]
    else if (key === 'ArrowLeft' && atStart) next = [row, column - 1]
    else if (key === 'ArrowRight' && atEnd) next = [row, column + 1]
    if (!next) return
    const [r, c] = next
    if (r < 0 || r >= rows || c < 0 || c >= all) return
    event.preventDefault()
    focusCell(r, c)
  }

  const onPaste = (
    event: ClipboardEvent<HTMLInputElement>,
    row: number,
    column: number
  ) => {
    const text = event.clipboardData.getData('text/plain')
    const table = readTable(text)
    if (!table) return
    event.preventDefault()
    if (side && column === columns) {
      const values = table.cells.flat()
      onSideChange?.(
        side.map((old, r) => (r >= row ? (values[r - row] ?? old) : old))
      )
      return
    }
    const [latex] = readLatexMatrices(text)
    // a whole matrix at the first cell takes the place of this one
    if (row === 0 && column === 0) {
      const next = sheetOf(table.cells)
      onChange({
        rows: fixedRows ? rows : next.rows,
        columns: fixedColumns ? columns : next.columns,
        cells: next.cells,
      })
      onPasted?.(table, latex ?? null)
      return
    }
    const height = table.cells.length
    const width = table.cells[0].length
    const cut =
      table.cut || row + height > MAX_SIZE || column + width > MAX_SIZE
    onChange({
      rows: fixedRows ? rows : clampSize(Math.max(rows, row + height)),
      columns: fixedColumns
        ? columns
        : clampSize(Math.max(columns, column + width)),
      cells: cells.map((values, r) =>
        values.map((old, c) => table.cells[r - row]?.[c - column] ?? old)
      ),
    })
    onPasted?.({ ...table, cut }, null)
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`}>
      <div className="matrix-tools-grid-head">
        <span id={`${id}-label`} className="matrix-tools-grid-name">
          {t('matrix_tools_matrix_name', { name })}
        </span>
        {!fixedRows && (
          <SizeStepper
            label={t('matrix_tools_rows')}
            value={rows}
            onChange={rows => onChange({ ...sheet, rows })}
            fewer={t('matrix_tools_fewer_rows', { name })}
            more={t('matrix_tools_more_rows', { name })}
          />
        )}
        {!fixedColumns && (
          <SizeStepper
            label={t('matrix_tools_columns')}
            value={columns}
            onChange={columns => onChange({ ...sheet, columns })}
            fewer={t('matrix_tools_fewer_columns', { name })}
            more={t('matrix_tools_more_columns', { name })}
          />
        )}
      </div>
      <div className="matrix-tools-scroll">
        <div
          ref={gridRef}
          className={classNames(
            'matrix-tools-grid',
            `matrix-tools-brackets-${brackets.replace('_', '-')}`
          )}
          style={{
            gridTemplateColumns: `repeat(${all}, minmax(var(--matrix-tools-cell), 88px))`,
          }}
        >
          {barAt && (
            <div
              className="matrix-tools-bar"
              aria-hidden="true"
              style={{ gridColumn: barAt + 1, gridRow: `1 / span ${rows}` }}
            />
          )}
          {Array.from({ length: rows }, (_, row) =>
            Array.from({ length: all }, (_, column) => {
              const isSide = column === columns
              const isInvalid =
                invalid?.row === row &&
                invalid.column === (isSide ? -1 : column)
              return (
                <input
                  key={`${row},${column}`}
                  id={row === 0 && column === 0 ? firstCellId : undefined}
                  data-cell={`${row},${column}`}
                  className={classNames({
                    'matrix-tools-after-bar': column === barAt,
                    'matrix-tools-invalid': isInvalid,
                  })}
                  // said here, or the bar would push the cells aside
                  style={{ gridRow: row + 1, gridColumn: column + 1 }}
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  placeholder={placeholder}
                  aria-label={
                    isSide
                      ? t('matrix_tools_side_cell', { row: row + 1 })
                      : t('matrix_tools_cell', {
                          name,
                          row: row + 1,
                          column: column + 1,
                        })
                  }
                  aria-invalid={isInvalid}
                  value={isSide ? side![row] : cells[row][column]}
                  onChange={event => setCell(row, column, event.target.value)}
                  onKeyDown={event => onKeyDown(event, row, column)}
                  onPaste={event => onPaste(event, row, column)}
                />
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
