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
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import Notification from '@/shared/components/notification'
import CodeLines from '../../../../table-fit/frontend/js/components/code-lines'
import { compareLines } from '../../../../table-fit/frontend/js/latex-tokens'
import { cellText } from '../../../../table-fit/frontend/js/measure-table'
import type { Problem } from '../../../../table-fit/frontend/js/read-table'
import {
  plainText,
  TableInFile,
} from '../../../../table-fit/frontend/js/table-target'
import { Colour, COLOURS, screenColour } from '../colours'
import type { FoundTable, LooksTarget } from '../find-table'
import {
  AIR,
  Align,
  alignOf,
  applyLook,
  canAlign,
  Choices,
  choicesFor,
  LookId,
  LOOK_IDS,
  lookOf,
  numberColumns,
  Reading,
  readLooks,
  Reason,
  reasonFor,
  Result,
  shownCell,
} from '../looks'
import { missingLines } from '../packages'
import LookPicture from './look-picture'
import '../../../../table-fit/frontend/stylesheets/table-fit.scss'
import '../../stylesheets/table-looks.scss'

export type TableLooksModalProps = {
  found: FoundTable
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
  onApply: (target: LooksTarget, result: Result) => void
  onCancel: () => void
}

/** Shows the student's own table in several looks */
export default function TableLooksModal(props: TableLooksModalProps) {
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
      id="table-looks-modal"
      dialogClassName="table-looks-dialog"
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#table-looks-modal input:checked, #table-looks-modal .table-fit-list button'
        ) ?? undefined
      }
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_table_looks')}</OLModalTitle>
      </OLModalHeader>
      {found.kind === 'table' ? (
        <Looks
          key={`${found.target.from} ${found.target.table.text}`}
          {...props}
          target={found.target}
        />
      ) : (
        <>
          <OLModalBody className="table-looks-body" tabIndex={-1}>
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
                  <h3 className="table-looks-heading">
                    {t('table_fit_others')}
                  </h3>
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
  let code: string | null = null
  switch (problem.kind) {
    case 'nested':
      text = t('table_fit_nested')
      break
    case 'several':
      text = t('table_looks_several')
      break
    case 'broken':
      text = t('table_fit_broken')
      break
    case 'input':
      text = t('table_looks_input')
      break
    case 'empty':
      text = t('table_fit_empty')
      break
    case 'column':
      text = t('table_fit_column')
      code = problem.letter
      break
    case 'cells':
      text = t('table_fit_cells', {
        row: problem.row,
        has: problem.has,
        columns: problem.columns,
      })
      break
    case 'fitted':
      text = t('table_looks_other_kind')
      code = problem.name
      break
  }
  return (
    <div role="status">
      <Notification
        type="info"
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
function columnName({ table }: Reading, index: number, headRows: number) {
  for (const row of table.rows.slice(0, headRows).reverse()) {
    const cell = row.cells.find(
      ({ column, span }) => column === index && span === 1
    )
    const name = cell && plainText(cellText(shownCell(table, row, cell)).text)
    if (name) return name.length > 24 ? `${name.slice(0, 23)}…` : name
  }
  return null
}

const SHELF_ROWS = 3
const PICTURE_ROWS = 7

function Looks({
  target,
  tables,
  main,
  hasPreamble,
  failed,
  onSelect,
  onAgain,
  onApply,
  onCancel,
}: TableLooksModalProps & { target: LooksTarget }) {
  const { t } = useTranslation()
  const reading = useMemo(() => readLooks(target), [target])
  const { table } = reading
  const [look, setLook] = useState<LookId>('clean')
  const [colour, setColour] = useState<Colour>('blue')
  const [headRows, setHeadRows] = useState(reading.headRows)
  const [own, setOwn] = useState<Partial<Choices>>({})
  const choices: Choices = {
    ...choicesFor(reading, look, { colour, headRows }),
    ...own,
  }
  const change = (next: Partial<Choices>) =>
    setOwn(all => ({ ...all, ...next }))

  const reason = reasonFor(reading, look, headRows)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const result = useMemo(
    () => (reason ? null : applyLook(reading, choices)),
    [reading, reason, JSON.stringify(choices)]
  )
  const lines = useMemo(
    () => result && compareLines(table.text, result.edits),
    [result, table]
  )
  const missing = result
    ? missingLines(main, result.packages, result.colours)
    : []
  const isSame = result !== null && result.text === table.text
  const numbers = useMemo(
    () => numberColumns(reading, headRows),
    [headRows, reading]
  )
  const hasNumbers = numbers.some(format => format !== null)
  const { head, stripes } = lookOf(look)

  const names: Record<LookId, string> = {
    clean: t('table_looks_clean'),
    head: t('table_looks_head'),
    grid: t('table_looks_grid'),
    stripes: t('table_looks_stripes'),
    colour: t('table_looks_colour'),
    modern: t('table_looks_modern'),
    bold: t('table_looks_bold'),
    numbers: t('table_looks_numbers'),
  }
  const texts: Record<LookId, string> = {
    clean: t('table_looks_clean_text'),
    head: t('table_looks_head_text'),
    grid: t('table_looks_grid_text'),
    stripes: t('table_looks_stripes_text'),
    colour: t('table_looks_colour_text'),
    modern: t('table_looks_modern_text'),
    bold: t('table_looks_bold_text'),
    numbers: t('table_looks_numbers_text'),
  }
  const reasons: Record<Reason, string> = {
    multirow: t('table_looks_reason_multirow'),
    lines: t('table_looks_reason_lines'),
    no_numbers: t('table_looks_reason_no_numbers'),
    verb: t('table_fit_verb'),
  }
  const colourNames: Record<Colour, string> = {
    blue: t('table_looks_blue'),
    teal: t('table_looks_teal'),
    green: t('table_looks_green'),
    orange: t('table_looks_orange'),
    red: t('table_looks_red'),
    violet: t('table_looks_violet'),
    gray: t('table_looks_gray'),
  }
  const airNames = [
    t('table_looks_air_normal'),
    t('table_looks_air_little'),
    t('table_looks_air_more'),
    t('table_looks_air_much'),
  ]
  const alignNames: Record<Align, string> = {
    l: t('table_looks_left'),
    c: t('table_looks_centre'),
    r: t('table_looks_right'),
    S: t('table_looks_decimal'),
  }
  const airs = [...new Set<number>([...AIR, choices.air])].sort((a, b) => a - b)

  return (
    <>
      <OLModalBody className="table-looks-body" tabIndex={-1}>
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
        <div className="table-looks-columns">
          <fieldset className="table-looks-shelf">
            <legend className="visually-hidden">
              {t('toolbox_table_looks')}
            </legend>
            {LOOK_IDS.map(id => {
              const why = reasonFor(reading, id, headRows)
              return (
                <label
                  key={id}
                  data-selected={look === id}
                  data-usable={why === null}
                >
                  <input
                    type="radio"
                    name="table-looks-look"
                    value={id}
                    checked={look === id}
                    onChange={() => {
                      setLook(id)
                      // the new look brings its own
                      setOwn(({ columns, caption }) => ({
                        ...(columns && { columns }),
                        ...(caption && { caption }),
                      }))
                    }}
                  />
                  <span className="table-looks-paper" aria-hidden="true">
                    <LookPicture
                      reading={reading}
                      choices={choicesFor(reading, id, { colour, headRows })}
                      rows={SHELF_ROWS}
                      small
                    />
                  </span>
                  <span className="table-looks-name">{names[id]}</span>
                  <span className="table-looks-quiet">
                    {why ? reasons[why] : texts[id]}
                  </span>
                </label>
              )
            })}
          </fieldset>
          <section className="table-looks-result" aria-label={names[look]}>
            <h3 className="table-looks-heading">{names[look]}</h3>
            {reason ? (
              <div role="status">
                <Notification type="info" content={reasons[reason]} />
              </div>
            ) : (
              <>
                <div
                  className="table-looks-paper"
                  data-large
                  data-testid="table-looks-picture"
                >
                  <LookPicture
                    reading={reading}
                    choices={choices}
                    rows={PICTURE_ROWS}
                  />
                </div>
                {table.rows.length > headRows + PICTURE_ROWS && (
                  <p className="table-looks-quiet">
                    {t('table_looks_first_rows', {
                      rows: PICTURE_ROWS,
                      all: table.rows.length - headRows,
                    })}
                  </p>
                )}
                {(head || stripes) && (
                  <fieldset className="table-looks-colours">
                    <legend>{t('table_looks_colour_choice')}</legend>
                    {COLOURS.map(name => (
                      <label
                        key={name}
                        title={colourNames[name]}
                        data-selected={colour === name}
                      >
                        <input
                          type="radio"
                          name="table-looks-colour"
                          aria-label={colourNames[name]}
                          checked={colour === name}
                          onChange={() => setColour(name)}
                        />
                        <span
                          style={{
                            background: screenColour(name, 'dark'),
                          }}
                        />
                      </label>
                    ))}
                  </fieldset>
                )}
                <div className="table-looks-options">
                  <OLFormCheckbox
                    id="table-looks-bold"
                    label={t('table_looks_bold_choice')}
                    checked={choices.bold}
                    onChange={event => change({ bold: event.target.checked })}
                  />
                  {hasNumbers && (
                    <OLFormCheckbox
                      id="table-looks-numbers"
                      label={t('table_looks_numbers_choice')}
                      checked={choices.numbers}
                      onChange={event =>
                        change({ numbers: event.target.checked })
                      }
                    />
                  )}
                  <label>
                    {t('table_looks_air')}
                    <OLFormSelect
                      value={choices.air}
                      onChange={event =>
                        change({ air: Number(event.target.value) })
                      }
                    >
                      {airs.map(air => (
                        <option key={air} value={air}>
                          {airNames[(AIR as readonly number[]).indexOf(air)] ??
                            air}
                        </option>
                      ))}
                    </OLFormSelect>
                  </label>
                  <label>
                    {t('table_looks_head_rows')}
                    <OLFormSelect
                      value={headRows}
                      onChange={event =>
                        setHeadRows(Number(event.target.value))
                      }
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
                  {reading.canMoveCaption && (
                    <label>
                      {t('table_looks_caption')}
                      <OLFormSelect
                        value={choices.caption ?? 'above'}
                        onChange={event =>
                          change({
                            caption:
                              event.target.value === 'above'
                                ? 'above'
                                : 'below',
                          })
                        }
                      >
                        <option value="above">{t('table_looks_above')}</option>
                        <option value="below">{t('table_looks_below')}</option>
                      </OLFormSelect>
                    </label>
                  )}
                </div>
                <details className="table-looks-aligns">
                  <summary>{t('table_looks_align')}</summary>
                  <div>
                    {table.columns.map((_, index) => {
                      const align = alignOf(reading, choices, index)
                      const isUsable = canAlign(reading, index)
                      return (
                        <label key={index}>
                          <span>
                            {columnName(reading, index, headRows) ??
                              t('table_fit_column_number', {
                                number: index + 1,
                              })}
                          </span>
                          <OLFormSelect
                            value={isUsable ? align : ''}
                            disabled={!isUsable}
                            onChange={event =>
                              change({
                                columns: {
                                  ...choices.columns,
                                  [index]: event.target.value as Align,
                                },
                              })
                            }
                          >
                            {!isUsable && (
                              <option value="">
                                {t('table_looks_own_width')}
                              </option>
                            )}
                            {(['l', 'c', 'r', 'S'] as const)
                              .filter(
                                id =>
                                  id !== 'S' ||
                                  numbers[index] !== null ||
                                  align === 'S'
                              )
                              .map(id => (
                                <option key={id} value={id}>
                                  {alignNames[id]}
                                </option>
                              ))}
                          </OLFormSelect>
                        </label>
                      )
                    })}
                  </div>
                </details>
                {!result && (
                  <div role="status">
                    <Notification
                      type="info"
                      content={t('table_looks_cannot')}
                    />
                  </div>
                )}
                {isSame && (
                  <p role="status" className="table-looks-quiet">
                    {t('table_looks_same')}
                  </p>
                )}
                {lines && !isSame && (
                  <>
                    {missing.length > 0 && (
                      <p className="table-looks-quiet">
                        {hasPreamble
                          ? t('table_fit_adds_packages')
                          : t('table_fit_main_needs')}{' '}
                        {missing.map(line => (
                          <code key={line} className="table-fit-name">
                            {line}
                          </code>
                        ))}
                      </p>
                    )}
                    <details className="table-looks-code">
                      <summary>{t('table_looks_code')}</summary>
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
                    </details>
                  </>
                )}
              </>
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
          disabled={!result || isSame || failed}
          onClick={() => result && onApply(target, result)}
        >
          {t('table_fit_apply')}
        </OLButton>
      </OLModalFooter>
    </>
  )
}
