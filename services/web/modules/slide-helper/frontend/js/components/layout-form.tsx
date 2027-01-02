import { ClipboardEvent, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Minus, Plus } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import {
  EXAMPLES,
  FieldName,
  Fields,
  FIELDS_OF,
  LANGUAGES,
  LayoutId,
  Problem,
} from '../layouts'

export type PictureChoice = { path: string; code: string }

const MOST_ROWS = 10
const MOST_COLUMNS = 6

/** The cells of a table that was copied from a spreadsheet, or null */
function pastedRows(text: string) {
  const rows = text.replace(/\r/g, '').replace(/\n$/, '').split('\n')
  if (!text.includes('\t') && rows.length < 2) return null
  return rows.map(row => row.split('\t'))
}

function TableFields({
  rows,
  onChange,
}: {
  rows: string[][]
  onChange: (rows: string[][]) => void
}) {
  const { t } = useTranslation()
  const columns = rows[0].length
  const setCell = (r: number, c: number, text: string) =>
    onChange(
      rows.map((row, at) =>
        at === r ? row.map((cell, i) => (i === c ? text : cell)) : row
      )
    )
  const paste = (event: ClipboardEvent, r: number, c: number) => {
    const cells = pastedRows(event.clipboardData.getData('text/plain'))
    if (!cells) return
    event.preventDefault()
    const height = Math.min(MOST_ROWS, Math.max(rows.length, r + cells.length))
    const width = Math.min(
      MOST_COLUMNS,
      Math.max(columns, c + Math.max(...cells.map(row => row.length)))
    )
    onChange(
      Array.from({ length: height }, (_, y) =>
        Array.from(
          { length: width },
          (_, x) => cells[y - r]?.[x - c]?.trim() ?? rows[y]?.[x] ?? ''
        )
      )
    )
  }
  return (
    <div>
      <div className="slide-helper-grid">
        <table aria-label={t('slide_helper_table')}>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c}>
                    <input
                      type="text"
                      value={cell}
                      placeholder={EXAMPLES.rows[r]?.[c] ?? ''}
                      aria-label={t('slide_helper_cell', {
                        row: r + 1,
                        column: c + 1,
                      })}
                      data-heading={r === 0 || c === 0 || undefined}
                      onChange={event => setCell(r, c, event.target.value)}
                      onPaste={event => paste(event, r, c)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="slide-helper-grid-buttons">
        <OLButton
          variant="ghost"
          size="sm"
          leadingIcon={<Plus aria-hidden />}
          disabled={rows.length >= MOST_ROWS}
          onClick={() => onChange([...rows, rows[0].map(() => '')])}
        >
          {t('slide_helper_row')}
        </OLButton>
        <OLButton
          variant="ghost"
          size="sm"
          leadingIcon={<Plus aria-hidden />}
          disabled={columns >= MOST_COLUMNS}
          onClick={() => onChange(rows.map(row => [...row, '']))}
        >
          {t('slide_helper_column')}
        </OLButton>
        <OLButton
          variant="ghost"
          size="sm"
          leadingIcon={<Minus aria-hidden />}
          disabled={rows.length <= 2}
          onClick={() => onChange(rows.slice(0, -1))}
        >
          {t('slide_helper_less_rows')}
        </OLButton>
        <OLButton
          variant="ghost"
          size="sm"
          leadingIcon={<Minus aria-hidden />}
          disabled={columns <= 2}
          onClick={() => onChange(rows.map(row => row.slice(0, -1)))}
        >
          {t('slide_helper_less_columns')}
        </OLButton>
      </div>
      <p className="slide-helper-hint">{t('slide_helper_table_help')}</p>
    </div>
  )
}

/** The fields that a layout has */
export default function LayoutForm({
  layout,
  fields,
  problems,
  pictures,
  isStrict,
  onChange,
}: {
  layout: LayoutId
  fields: Fields
  problems: Problem[]
  pictures: PictureChoice[]
  /** Shows a problem also in the field with the cursor */
  isStrict: boolean
  onChange: (change: Partial<Fields>) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [focused, setFocused] = useState<FieldName | null>(null)
  const labels: Record<FieldName, string> = {
    title: t('slide_helper_title'),
    closing: t('slide_helper_words'),
    section: t('slide_helper_section'),
    points: t('slide_helper_points'),
    leftHeading: t('slide_helper_left_heading'),
    left: t('slide_helper_left'),
    rightHeading: t('slide_helper_right_heading'),
    right: t('slide_helper_right'),
    picture: t('slide_helper_picture'),
    caption: t('slide_helper_caption'),
    statement: t('slide_helper_statement'),
    note: t('slide_helper_note'),
    rows: t('slide_helper_table'),
    quote: t('slide_helper_quote'),
    who: t('slide_helper_who'),
    equation: t('slide_helper_equation'),
    terms: t('slide_helper_terms'),
    language: t('slide_helper_language'),
    code: t('slide_helper_code'),
    name: t('slide_helper_name'),
    email: t('slide_helper_email'),
    link: t('slide_helper_link'),
  }
  const problemTexts: Record<Problem['problem'], string> = {
    dollar: t('slide_helper_problem_dollar'),
    braces: t('slide_helper_problem_braces'),
    environment: t('slide_helper_problem_environment'),
    structure: t('slide_helper_problem_structure'),
    blank: '',
    verbatim: t('slide_helper_problem_verbatim'),
    end: t('slide_helper_problem_end'),
    letters: t('slide_helper_problem_letters'),
    address: t('slide_helper_problem_address'),
  }
  const LONG: Partial<Record<FieldName, number>> = {
    points: 4,
    left: 3,
    right: 3,
    statement: 2,
    quote: 2,
    equation: 2,
    terms: 3,
    code: 7,
  }
  const examples: Partial<Fields> = {
    email: 'name@example.com',
    link: 'example.com',
  }

  return (
    <div className="slide-helper-fields" data-layout={layout}>
      {FIELDS_OF[layout].map(name => {
        const problem = problems.find(({ field }) => field === name)?.problem
        const shown = problem && (isStrict || focused !== name) ? problem : null
        const fieldId = `${id}-${name}`
        return (
          <div key={name} data-field={name}>
            {name !== 'rows' && <label htmlFor={fieldId}>{labels[name]}</label>}
            {name === 'rows' ? (
              <TableFields
                rows={fields.rows}
                onChange={rows => onChange({ rows })}
              />
            ) : name === 'picture' ? (
              <>
                <OLFormSelect
                  id={fieldId}
                  value={fields.picture}
                  onChange={event => onChange({ picture: event.target.value })}
                >
                  <option value="">{t('slide_helper_no_picture')}</option>
                  {pictures.map(({ path, code }) => (
                    <option key={path} value={code}>
                      {path}
                    </option>
                  ))}
                </OLFormSelect>
                {pictures.length === 0 && (
                  <p className="slide-helper-hint">
                    {t('slide_helper_no_pictures')}
                  </p>
                )}
              </>
            ) : name === 'language' ? (
              <OLFormSelect
                id={fieldId}
                value={fields.language}
                onChange={event => onChange({ language: event.target.value })}
              >
                {LANGUAGES.map(language => (
                  <option key={language} value={language}>
                    {language || t('slide_helper_other_language')}
                  </option>
                ))}
              </OLFormSelect>
            ) : (
              <OLFormControl
                {...(LONG[name]
                  ? { as: 'textarea' as const, rows: LONG[name] }
                  : {})}
                id={fieldId}
                autoComplete="off"
                spellCheck={name !== 'code' && name !== 'equation'}
                className={
                  name === 'code' || name === 'equation'
                    ? 'slide-helper-mono'
                    : undefined
                }
                value={fields[name]}
                placeholder={(examples[name] ?? EXAMPLES[name]) as string}
                isInvalid={Boolean(shown)}
                aria-describedby={`${fieldId}-problem`}
                onFocus={() => setFocused(name)}
                onBlur={() => setFocused(null)}
                onChange={event => onChange({ [name]: event.target.value })}
              />
            )}
            {name === 'points' && (
              <p className="slide-helper-hint">
                {t('slide_helper_points_help')}
              </p>
            )}
            <div
              id={`${fieldId}-problem`}
              role="status"
              className="slide-helper-problem"
            >
              {shown && problemTexts[shown]}
            </div>
          </div>
        )
      })}
    </div>
  )
}
