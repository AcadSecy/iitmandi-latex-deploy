import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import Notification from '@/shared/components/notification'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import { hasPackage } from '../../../../page-setup/frontend/js/preamble'
import { adviseFor, canWrap, Choices, measure, Way, WayId } from '../fit-ways'
import { compareLines } from '../latex-tokens'
import { cellText } from '../measure-table'
import { readPageSize } from '../page-size'
import { Problem, Table } from '../read-table'
import { Found, plainText, TableInFile, TableTarget } from '../table-target'
import CodeLines from './code-lines'
import WayPicture from './way-picture'
import '../../stylesheets/table-fit.scss'

const centimetres = (points: number) =>
  (Math.round((points / 28.4528) * 10) / 10).toString()

export type TableFitModalProps = {
  found: Found
  tables: TableInFile[]
  /** The text of the main file, or null when it is not known */
  main: string | null
  /** Whether the table is in the main file, which gets the packages */
  hasPreamble: boolean
  /** Whether the table was changed by somebody else, so nothing was written */
  failed: boolean
  onSelect: (at: number) => void
  /** Reads the table at the cursor once more */
  onAgain: () => void
  onApply: (target: TableTarget, way: Way) => void
  onCancel: () => void
}

/** Shows what can be done about a table that is too wide or too long */
export default function TableFitModal(props: TableFitModalProps) {
  const { t } = useTranslation()
  const { found, tables, onSelect, onCancel } = props
  const others = tables.filter(
    ({ line }) => found.kind !== 'problem' || line !== found.line
  )
  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      scrollable
      id="table-fit-modal"
      dialogClassName="table-fit-dialog"
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#table-fit-modal input:checked, .table-fit-list button'
        ) ?? undefined
      }
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_table_fit')}</OLModalTitle>
      </OLModalHeader>
      {found.kind === 'table' ? (
        <Ways
          key={`${found.target.from} ${found.target.table.text}`}
          {...props}
          target={found.target}
        />
      ) : (
        <>
          <OLModalBody className="table-fit-body">
            {found.kind === 'problem' ? (
              <ProblemText problem={found.problem} line={found.line} />
            ) : (
              <p>
                {tables.length > 0
                  ? t('table_fit_none')
                  : t('table_fit_no_tables')}
              </p>
            )}
            {others.length > 0 && (
              <>
                {found.kind === 'problem' && (
                  <h3 className="table-fit-heading">{t('table_fit_others')}</h3>
                )}
                <ul className="table-fit-list">
                  {others.map(({ at, line, caption }) => (
                    <li key={at}>
                      <button type="button" onClick={() => onSelect(at)}>
                        <span>{caption || t('table_fit_untitled')}</span>
                        <span className="table-fit-line">
                          {t('table_fit_line', { line })}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </OLModalBody>
          <OLModalFooter>
            <OLButton variant="secondary" onClick={onCancel}>
              {t('close')}
            </OLButton>
          </OLModalFooter>
        </>
      )}
    </OLModal>
  )
}

function ProblemText({ problem, line }: { problem: Problem; line: number }) {
  const { t } = useTranslation()
  let text: string
  switch (problem.kind) {
    case 'nested':
      text = t('table_fit_nested')
      break
    case 'several':
      text = t('table_fit_several')
      break
    case 'broken':
      text = t('table_fit_broken')
      break
    case 'input':
      text = t('table_fit_input')
      break
    case 'empty':
      text = t('table_fit_empty')
      break
    case 'column':
      text = t('table_fit_column')
      break
    case 'cells':
      text = t('table_fit_cells', {
        row: problem.row,
        has: problem.has,
        columns: problem.columns,
      })
      break
    case 'fitted':
      text = {
        wraps: t('table_fit_fitted_wraps'),
        pages: t('table_fit_fitted_pages'),
        turned: t('table_fit_fitted_turned'),
        shrunk: t('table_fit_fitted_shrunk'),
        other: t('table_fit_fitted_other'),
      }[problem.how]
      break
  }
  const code =
    problem.kind === 'column'
      ? problem.letter
      : problem.kind === 'fitted'
        ? problem.name
        : null
  return (
    <div role="status">
      <Notification
        type={problem.kind === 'fitted' ? 'success' : 'info'}
        content={
          <>
            {text} {code && <code className="table-fit-name">{code}</code>}{' '}
            <span className="table-fit-line">
              {t('table_fit_line', { line })}
            </span>
          </>
        }
      />
    </div>
  )
}

/** What the head of the table calls a column */
function columnName(table: Table, index: number, headRows: number) {
  for (const row of table.rows.slice(0, Math.max(1, headRows))) {
    const cell = row.cells.find(
      ({ column, span }) => column === index && span === 1
    )
    const name =
      cell && plainText(cellText(table.text.slice(cell.from, cell.to)).text)
    if (name) return name.length > 28 ? `${name.slice(0, 27)}…` : name
  }
  return null
}

function Ways({
  target,
  tables,
  main,
  hasPreamble,
  failed,
  onSelect,
  onAgain,
  onApply,
  onCancel,
}: TableFitModalProps & { target: TableTarget }) {
  const { t } = useTranslation()
  const { table } = target
  const [choices, setChoices] = useState<Choices>({
    wrapped: null,
    headRows: null,
  })
  const page = useMemo(() => readPageSize(main), [main])
  const measured = useMemo(() => measure(table, page), [table, page])
  const advice = useMemo(
    () => adviseFor(measured, choices),
    [measured, choices]
  )
  const { wrapped, headRows, tooWide, tooLong } = advice
  // the best way comes first, and does not jump when something is chosen
  const best = useMemo(
    () => adviseFor(measured, { wrapped: null, headRows: null }).best,
    [measured]
  )
  const ways = [...advice.ways].sort(
    (a, b) => Number(b.id === best) - Number(a.id === best)
  )
  const [selected, setSelected] = useState<WayId | null>(null)
  const id = selected ?? best ?? 'smaller'
  const way = ways.find(way => way.id === id) ?? ways[0]
  const lines = useMemo(
    () => compareLines(table.text, way.edits),
    [table, way.edits]
  )
  const packages = (way.needs.packages ?? []).filter(
    ({ name, alternatives = [] }) =>
      main === null || !hasPackage(main, [name, ...alternatives])
  )
  const usable = way.reason === null

  const names: Record<WayId, string> = {
    smaller: t('table_fit_smaller'),
    wrap: t('table_fit_wrap'),
    span: t('table_fit_span'),
    turn: t('table_fit_turn'),
    pages: t('table_fit_pages'),
    shrink: t('table_fit_shrink'),
  }
  const suits: Record<WayId, string> = {
    smaller: t('table_fit_smaller_suits'),
    wrap: t('table_fit_wrap_suits'),
    span: t('table_fit_span_suits'),
    turn: t('table_fit_turn_suits'),
    pages: t('table_fit_pages_suits'),
    shrink: t('table_fit_shrink_suits'),
  }
  const reasonOf = ({ id, reason }: Way) => {
    switch (reason) {
      case 'smallest':
        return t('table_fit_smallest')
      case 'no_text':
        return t('table_fit_no_text')
      case 'verb':
        return t('table_fit_verb')
      case 'beamer':
        return id === 'turn'
          ? t('table_fit_beamer_turn')
          : t('table_fit_beamer_pages')
      case 'two_columns':
        return t('table_fit_two_columns')
      case 'inside':
        return t('table_fit_inside')
      case 'narrow':
        return t('table_fit_narrow')
      case 'not_float':
        return t('table_fit_not_float')
      case 'one_row':
        return t('table_fit_one_row')
      default:
        return null
    }
  }
  const sizeText = (size: number) => (Math.round(size * 2) / 2).toString()
  const verdict = (way: Way) => {
    const reason = reasonOf(way)
    if (reason) return reason
    const { layout, line, page: height } = way
    if (way.id === 'pages' && way.fits) {
      const many = Math.max(1, Math.ceil(layout.height / (height * 0.92)))
      return many === 1
        ? t('table_fit_one_page')
        : t('table_fit_many_pages', { pages: many })
    }
    const over = layout.width - line
    // these two are made as wide as the line
    const exact = way.id === 'wrap' || way.id === 'shrink'
    if (!way.fits && over > (exact ? 3 : -line * 0.015)) {
      return over > 3
        ? t('table_fit_still_wide', { over: centimetres(over) })
        : t('table_fit_just_wide')
    }
    if (!way.fits && way.id !== 'pages' && layout.height > height * 0.93) {
      return t('table_fit_still_long')
    }
    if (!way.fits) return t('table_fit_narrow_columns')
    return way.size < 7
      ? t('table_fit_fits_tiny', { size: sizeText(way.size) })
      : t('table_fit_fits_size', { size: sizeText(way.size) })
  }

  const toggle = (index: number) =>
    setChoices(choices => ({
      ...choices,
      wrapped: wrapped.includes(index)
        ? wrapped.filter(column => column !== index)
        : [...wrapped, index].sort((a, b) => a - b),
    }))
  const showColumns =
    way.id === 'wrap' || (way.id === 'pages' && usable && tooWide)

  return (
    <>
      <OLModalBody className="table-fit-body">
        {failed && (
          <div role="alert" className="mb-3">
            <Notification
              type="warning"
              content={t('table_fit_changed')}
              action={
                <OLButton variant="secondary" size="sm" onClick={onAgain}>
                  {t('table_fit_again')}
                </OLButton>
              }
            />
          </div>
        )}
        <div className="table-fit-now">
          <WayPicture
            layout={measured.layout}
            page={page}
            line={measured.line}
            size={measured.size}
            headRows={headRows}
          />
          <div>
            <h3 className="table-fit-heading">
              {target.caption || t('table_fit_untitled')}
            </h3>
            {tooWide && (
              <p>
                {t('table_fit_too_wide', {
                  width: centimetres(measured.layout.width),
                  line: centimetres(measured.line),
                })}
              </p>
            )}
            {tooLong && (
              <p>
                {t('table_fit_too_long', {
                  height: centimetres(measured.layout.height),
                  page: centimetres(page.textHeight),
                })}
              </p>
            )}
            {!tooWide && !tooLong && (
              <p>
                {t('table_fit_fits', {
                  width: centimetres(measured.layout.width),
                  line: centimetres(measured.line),
                })}
              </p>
            )}
            <p className="table-fit-quiet">
              {t('table_fit_counts', {
                columns: table.columns.length,
                rows: table.rows.length,
                line: target.line,
              })}
              {main === null && ` ${t('table_fit_assumed')}`}
            </p>
          </div>
        </div>
        <div className="table-fit-columns">
          <fieldset className="table-fit-ways">
            <legend className="visually-hidden">{t('table_fit_ways')}</legend>
            {ways.map(way => (
              <label
                key={way.id}
                className="table-fit-way"
                data-selected={way.id === id}
                data-usable={way.reason === null}
              >
                <input
                  type="radio"
                  name="table-fit-way"
                  value={way.id}
                  checked={way.id === id}
                  onChange={() => setSelected(way.id)}
                />
                <WayPicture
                  layout={way.layout}
                  page={page}
                  line={way.line}
                  size={way.size}
                  headRows={headRows}
                  turned={way.id === 'turn'}
                  split={way.id === 'pages'}
                />
                <span className="table-fit-words">
                  <span className="table-fit-title">
                    {names[way.id]}
                    {way.id === best && (
                      <span className="table-fit-best">
                        {t('table_fit_best')}
                      </span>
                    )}
                  </span>
                  <span className="table-fit-suits">{suits[way.id]}</span>
                  <span
                    className="table-fit-verdict"
                    data-good={way.reason === null && way.fits && way.size >= 7}
                  >
                    {verdict(way)}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <section
            className="table-fit-result"
            aria-label={names[way.id]}
            aria-live="off"
          >
            <h3 className="table-fit-heading">{names[way.id]}</h3>
            {showColumns && (
              <fieldset className="table-fit-options">
                <legend>{t('table_fit_choose_columns')}</legend>
                {table.columns.map((_, index) => (
                  <OLFormCheckbox
                    key={index}
                    id={`table-fit-column-${index}`}
                    label={
                      columnName(table, index, headRows) ??
                      t('table_fit_column_number', { number: index + 1 })
                    }
                    checked={wrapped.includes(index)}
                    disabled={!canWrap(table, index)}
                    onChange={() => toggle(index)}
                  />
                ))}
              </fieldset>
            )}
            {way.id === 'pages' && usable && (
              <label className="table-fit-head-rows">
                {t('table_fit_head_rows')}
                <OLFormSelect
                  value={headRows}
                  onChange={event => {
                    const headRows = Number(event.target.value)
                    setChoices(choices => ({ ...choices, headRows }))
                  }}
                >
                  {[0, 1, 2, 3, 4]
                    .filter(rows => rows < table.rows.length)
                    .map(rows => (
                      <option key={rows} value={rows}>
                        {rows}
                      </option>
                    ))}
                </OLFormSelect>
              </label>
            )}
            {usable ? (
              <>
                {way.tallCell && (
                  <p className="table-fit-quiet">{t('table_fit_tall_cell')}</p>
                )}
                <CodeLines
                  title={t('table_fit_before')}
                  lines={lines.before}
                  kind="before"
                />
                <CodeLines
                  title={t('table_fit_after')}
                  lines={lines.after}
                  kind="after"
                />
                {packages.length > 0 && (
                  <p className="table-fit-quiet">
                    {hasPreamble
                      ? t('table_fit_adds_packages')
                      : t('table_fit_main_needs')}{' '}
                    {packages.map(({ name }) => (
                      <code key={name} className="table-fit-name">
                        {`\\usepackage{${name}}`}
                      </code>
                    ))}
                  </p>
                )}
              </>
            ) : (
              <p role="status">{reasonOf(way)}</p>
            )}
          </section>
        </div>
      </OLModalBody>
      <OLModalFooter>
        {tables.length > 1 && (
          <OLFormSelect
            className="table-fit-choose"
            aria-label={t('table_fit_others')}
            value={tables.find(({ line }) => line === target.line)?.at ?? ''}
            onChange={event => onSelect(Number(event.target.value))}
          >
            {tables.map(({ at, line, caption }) => (
              <option key={at} value={at}>
                {`${t('table_fit_line', { line })}: ${caption || t('table_fit_untitled')}`}
              </option>
            ))}
          </OLFormSelect>
        )}
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          disabled={!usable || failed}
          onClick={() => onApply(target, way)}
        >
          {t('table_fit_apply')}
        </OLButton>
      </OLModalFooter>
    </>
  )
}
