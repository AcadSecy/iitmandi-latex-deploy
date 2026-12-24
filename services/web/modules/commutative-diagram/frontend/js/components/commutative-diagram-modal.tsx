import { KeyboardEvent, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLCol from '@/shared/components/ol/ol-col'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import OLRow from '@/shared/components/ol/ol-row'
import {
  Arrow,
  ARROW_STYLES,
  ArrowStyle,
  Cell,
  isInvalidMath,
  LabelPosition,
  MAX_COLUMNS,
  MAX_ROWS,
  tikzcdCode,
} from '../tikzcd-code'

const cellKey = ({ row, column }: Cell) => `${row},${column}`

function parseKey(key: string): Cell {
  const [row, column] = key.split(',').map(Number)
  return { row, column }
}

// The same cell, or the nearest one left in a smaller grid
function clampKey(key: string, rows: number, columns: number) {
  const { row, column } = parseKey(key)
  return cellKey({
    row: Math.min(row, rows - 1),
    column: Math.min(column, columns - 1),
  })
}

const emptyGrid = (rows: number, columns: number) =>
  Array.from({ length: rows }, () => new Array<string>(columns).fill(''))

const cellId = (row: number, column: number) =>
  `commutative-diagram-cell-${row}-${column}`

const STYLE_LABELS: Record<ArrowStyle, string> = {
  plain: 'commutative_diagram_style_plain',
  hook: 'commutative_diagram_style_hook',
  'two-heads': 'commutative_diagram_style_two_heads',
  dashed: 'commutative_diagram_style_dashed',
  'maps-to': 'commutative_diagram_style_maps_to',
  equal: 'commutative_diagram_style_equal',
}

/**
 * A grid of objects and a list of arrows between them, written as a tikzcd
 * environment. Everything can be done from the keyboard: Tab moves through
 * the grid, and the up and down arrow keys move between its rows.
 */
export default function CommutativeDiagramModal({
  hasPreamble,
  inMath,
  onInsert,
  onCancel,
}: {
  /** Whether the open file has a preamble that tikz-cd can be added to */
  hasPreamble: boolean
  /** Whether the diagram goes inside math, without its own \[ \] */
  inMath: boolean
  onInsert: (code: string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [cells, setCells] = useState(() => emptyGrid(2, 2))
  const [arrows, setArrows] = useState<Arrow[]>([])
  const [from, setFrom] = useState('0,0')
  const [to, setTo] = useState('0,1')
  const [label, setLabel] = useState('')
  const [position, setPosition] = useState<LabelPosition>('above')
  const [style, setStyle] = useState<ArrowStyle>('plain')

  const rows = cells.length
  const columns = cells[0].length

  const setCell = (row: number, column: number, value: string) =>
    setCells(cells =>
      cells.map((rowCells, r) =>
        r === row
          ? rowCells.map((cell, c) => (c === column ? value : cell))
          : rowCells
      )
    )

  // arrows to or from cells that are removed go too
  const resize = (nextRows: number, nextColumns: number) => {
    setCells(cells =>
      Array.from({ length: nextRows }, (_, r) =>
        Array.from({ length: nextColumns }, (_, c) => cells[r]?.[c] ?? '')
      )
    )
    const inside = ({ row, column }: Cell) =>
      row < nextRows && column < nextColumns
    setArrows(arrows =>
      arrows.filter(arrow => inside(arrow.from) && inside(arrow.to))
    )
    setFrom(from => clampKey(from, nextRows, nextColumns))
    setTo(to => clampKey(to, nextRows, nextColumns))
  }

  const moveBetweenRows = (
    event: KeyboardEvent<HTMLInputElement>,
    row: number,
    column: number
  ) => {
    const next =
      event.key === 'ArrowUp'
        ? row - 1
        : event.key === 'ArrowDown'
          ? row + 1
          : -1
    if (next < 0 || next >= rows) return
    event.preventDefault()
    document.getElementById(cellId(next, column))?.focus()
  }

  const place = ({ row, column }: Cell) =>
    t('commutative_diagram_cell', { row: row + 1, column: column + 1 })
  const content = ({ row, column }: Cell) => cells[row]?.[column]?.trim() ?? ''
  const optionName = (cell: Cell) =>
    content(cell) ? `${place(cell)}: ${content(cell)}` : place(cell)
  const shortName = (cell: Cell) => content(cell) || place(cell)

  const fromCell = parseKey(from)
  const toCell = parseKey(to)
  const sameCell = from === to
  const labelInvalid = isInvalidMath(label)
  const vertical = fromCell.column === toCell.column

  const addArrow = () => {
    if (sameCell || labelInvalid) return
    setArrows(arrows => [
      ...arrows,
      { from: fromCell, to: toCell, label, position, style },
    ])
    setLabel('')
  }

  const onLabelKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      addArrow()
    }
  }

  const code = useMemo(
    () => tikzcdCode({ cells, arrows }, inMath),
    [cells, arrows, inMath]
  )
  const invalidCells = cells.some(row => row.some(isInvalidMath))

  const cellOptions = cells.flatMap((rowCells, row) =>
    rowCells.map((_, column) => (
      <option key={cellKey({ row, column })} value={cellKey({ row, column })}>
        {optionName({ row, column })}
      </option>
    ))
  )

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      id="commutative-diagram-modal"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.getElementById('commutative-diagram-cell-0-0') ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('commutative_diagram')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {!hasPreamble && (
          <p className="text-muted">{t('commutative_diagram_no_preamble')}</p>
        )}
        <p className="text-muted">{t('commutative_diagram_help')}</p>

        <div
          role="group"
          aria-labelledby="commutative-diagram-objects-label"
          className="mb-3"
        >
          <div id="commutative-diagram-objects-label" className="form-label">
            {t('commutative_diagram_objects')}
          </div>
          <div
            className="mb-2"
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
              gap: '0.5rem',
            }}
          >
            {cells.map((rowCells, row) =>
              rowCells.map((cell, column) => (
                <OLFormControl
                  key={cellKey({ row, column })}
                  id={cellId(row, column)}
                  className="font-monospace text-center"
                  spellCheck={false}
                  autoComplete="off"
                  aria-label={place({ row, column })}
                  value={cell}
                  onChange={event => setCell(row, column, event.target.value)}
                  onKeyDown={(event: KeyboardEvent<HTMLInputElement>) =>
                    moveBetweenRows(event, row, column)
                  }
                  isInvalid={isInvalidMath(cell)}
                />
              ))
            )}
          </div>
          {invalidCells && (
            <OLFormFeedback type="invalid" className="d-block mb-2">
              {t('commutative_diagram_invalid')}
            </OLFormFeedback>
          )}
          <div className="d-flex flex-wrap gap-2">
            <OLButton
              variant="secondary"
              size="sm"
              disabled={rows >= MAX_ROWS}
              onClick={() => resize(rows + 1, columns)}
            >
              {t('commutative_diagram_add_row')}
            </OLButton>
            <OLButton
              variant="secondary"
              size="sm"
              disabled={rows <= 1}
              onClick={() => resize(rows - 1, columns)}
            >
              {t('commutative_diagram_remove_row')}
            </OLButton>
            <OLButton
              variant="secondary"
              size="sm"
              disabled={columns >= MAX_COLUMNS}
              onClick={() => resize(rows, columns + 1)}
            >
              {t('commutative_diagram_add_column')}
            </OLButton>
            <OLButton
              variant="secondary"
              size="sm"
              disabled={columns <= 1}
              onClick={() => resize(rows, columns - 1)}
            >
              {t('commutative_diagram_remove_column')}
            </OLButton>
          </div>
        </div>

        <div
          role="group"
          aria-labelledby="commutative-diagram-arrows-label"
          className="mb-3"
        >
          <div id="commutative-diagram-arrows-label" className="form-label">
            {t('commutative_diagram_arrows')}
          </div>
          <OLRow>
            <OLCol sm={6}>
              <OLFormGroup controlId="commutative-diagram-from">
                <OLFormLabel>{t('commutative_diagram_arrow_from')}</OLFormLabel>
                <OLFormSelect
                  value={from}
                  onChange={event => setFrom(event.target.value)}
                >
                  {cellOptions}
                </OLFormSelect>
              </OLFormGroup>
            </OLCol>
            <OLCol sm={6}>
              <OLFormGroup controlId="commutative-diagram-to">
                <OLFormLabel>{t('commutative_diagram_arrow_to')}</OLFormLabel>
                <OLFormSelect
                  value={to}
                  onChange={event => setTo(event.target.value)}
                  isInvalid={sameCell}
                >
                  {cellOptions}
                </OLFormSelect>
                {sameCell && (
                  <OLFormFeedback type="invalid" className="d-block">
                    {t('commutative_diagram_same_cell')}
                  </OLFormFeedback>
                )}
              </OLFormGroup>
            </OLCol>
          </OLRow>
          <OLRow>
            <OLCol sm={4}>
              <OLFormGroup controlId="commutative-diagram-label">
                <OLFormLabel>{t('commutative_diagram_label')}</OLFormLabel>
                <OLFormControl
                  className="font-monospace"
                  spellCheck={false}
                  autoComplete="off"
                  value={label}
                  onChange={event => setLabel(event.target.value)}
                  onKeyDown={onLabelKeyDown}
                  isInvalid={labelInvalid}
                />
                {labelInvalid && (
                  <OLFormFeedback type="invalid" className="d-block">
                    {t('commutative_diagram_invalid')}
                  </OLFormFeedback>
                )}
              </OLFormGroup>
            </OLCol>
            <OLCol sm={4}>
              <OLFormGroup controlId="commutative-diagram-position">
                <OLFormLabel>
                  {t('commutative_diagram_label_position')}
                </OLFormLabel>
                <OLFormSelect
                  value={position}
                  onChange={event =>
                    setPosition(event.target.value as LabelPosition)
                  }
                >
                  <option value="above">
                    {vertical ? t('left') : t('commutative_diagram_above')}
                  </option>
                  <option value="below">
                    {vertical ? t('right') : t('commutative_diagram_below')}
                  </option>
                </OLFormSelect>
              </OLFormGroup>
            </OLCol>
            <OLCol sm={4}>
              <OLFormGroup controlId="commutative-diagram-style">
                <OLFormLabel>{t('commutative_diagram_style')}</OLFormLabel>
                <OLFormSelect
                  value={style}
                  onChange={event => setStyle(event.target.value as ArrowStyle)}
                >
                  {ARROW_STYLES.map(style => (
                    <option key={style} value={style}>
                      {t(STYLE_LABELS[style])}
                    </option>
                  ))}
                </OLFormSelect>
              </OLFormGroup>
            </OLCol>
          </OLRow>
          <OLButton
            variant="secondary"
            onClick={addArrow}
            disabled={sameCell || labelInvalid}
          >
            {t('commutative_diagram_add_arrow')}
          </OLButton>

          {arrows.length === 0 ? (
            <p className="text-muted mt-2 mb-0">
              {t('commutative_diagram_no_arrows')}
            </p>
          ) : (
            <ul className="list-unstyled mt-2 mb-0">
              {arrows.map((arrow, index) => (
                <li
                  key={index}
                  className="d-flex align-items-center gap-2 mb-1"
                >
                  <span className="font-monospace">
                    {shortName(arrow.from)} → {shortName(arrow.to)}
                    {arrow.label.trim() && `: ${arrow.label.trim()}`}
                  </span>
                  <OLButton
                    variant="ghost"
                    size="sm"
                    aria-label={t('commutative_diagram_remove_arrow', {
                      from: shortName(arrow.from),
                      to: shortName(arrow.to),
                    })}
                    onClick={() =>
                      setArrows(arrows => arrows.filter((_, i) => i !== index))
                    }
                  >
                    {t('remove')}
                  </OLButton>
                </li>
              ))}
            </ul>
          )}
        </div>

        {code && (
          <div>
            <div id="commutative-diagram-code-label" className="form-label">
              {t('latex_to_insert')}
            </div>
            <pre
              className="border rounded p-2 mb-0 small overflow-auto"
              style={{ maxHeight: '12rem' }}
              aria-labelledby="commutative-diagram-code-label"
              data-testid="commutative-diagram-code"
            >
              <code>{code}</code>
            </pre>
          </div>
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          disabled={!code}
          onClick={() => code && onInsert(code)}
        >
          {t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
