import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Trash } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import { columnLetter, Sheet } from '../chart-data'
import { Colour, cssColour, LINE_COLOURS } from '../colours'
import { Curve, CurveProblem, MAX_CURVES } from '../draft'
import type { Line, Mark } from '../plan'

const LINES: [Line, string][] = [
  ['solid', 'chart_line_solid'],
  ['dashed', 'chart_line_dashed'],
  ['dotted', 'chart_line_dotted'],
  ['dash dot', 'chart_line_dash_dot'],
  ['none', 'chart_line_none'],
]
const MARKS: [Mark, string][] = [
  ['none', 'chart_mark_none'],
  ['*', 'chart_mark_dot'],
  ['o', 'chart_mark_circle'],
  ['square*', 'chart_mark_full_square'],
  ['square', 'chart_mark_square'],
  ['triangle*', 'chart_mark_triangle'],
  ['diamond*', 'chart_mark_diamond'],
  ['x', 'chart_mark_cross'],
]
const COLOUR_NAMES: Partial<Record<Colour, string>> = {
  chartblue: 'chart_colour_blue',
  chartred: 'chart_colour_red',
  chartgreen: 'chart_colour_green',
  chartorange: 'chart_colour_orange',
  chartpurple: 'chart_colour_purple',
  black: 'chart_colour_black',
}

/** One curve: what it shows, its name in the legend and its look */
function CurveCard({
  curve,
  place,
  sheet,
  name,
  problem,
  canRemove,
  onChange,
  onRemove,
}: {
  curve: Curve
  place: number
  sheet: Sheet
  name: string
  problem: string | null
  canRemove: boolean
  onChange: (next: Partial<Curve>) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const isFunction = curve.kind === 'function'
  const columns = sheet.heads.map((head, i) => (
    <option key={i} value={i}>
      {columnLetter(i)}
      {head.trim() && ` ${head.trim()}`}
    </option>
  ))
  return (
    <li className="chart-curve">
      <div className="chart-curve-head">
        <span
          className="chart-curve-colour"
          style={{ backgroundColor: cssColour(curve.colour) }}
        />
        <b id={`${id}-title`}>
          {t(isFunction ? 'chart_curve_function' : 'chart_curve_data', {
            number: place,
          })}
        </b>
        {canRemove && (
          <button
            type="button"
            className="chart-remove"
            aria-label={t('chart_curve_remove', { number: place })}
            title={t('chart_curve_remove', { number: place })}
            onClick={onRemove}
          >
            <Trash size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      <div
        className="chart-curve-fields"
        role="group"
        aria-labelledby={`${id}-title`}
      >
        {isFunction ? (
          <>
            <label className="chart-wide">
              <span>{t('chart_function')}</span>
              <OLFormControl
                id={`chart-function-${curve.id}`}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={t('chart_function_example')}
                aria-invalid={problem !== null}
                aria-describedby={problem ? `${id}-problem` : undefined}
                value={curve.text}
                onChange={event => onChange({ text: event.target.value })}
              />
            </label>
            <label>
              <span>{t('chart_from')}</span>
              <OLFormControl
                autoComplete="off"
                value={curve.from}
                onChange={event => onChange({ from: event.target.value })}
              />
            </label>
            <label>
              <span>{t('chart_to')}</span>
              <OLFormControl
                autoComplete="off"
                value={curve.to}
                onChange={event => onChange({ to: event.target.value })}
              />
            </label>
          </>
        ) : (
          <>
            <label className="chart-half">
              <span>{t('chart_column_x')}</span>
              <OLFormSelect
                value={Math.min(curve.x, sheet.heads.length - 1)}
                onChange={event => onChange({ x: Number(event.target.value) })}
              >
                {columns}
              </OLFormSelect>
            </label>
            <label className="chart-half">
              <span>{t('chart_column_y')}</span>
              <OLFormSelect
                value={Math.min(curve.y, sheet.heads.length - 1)}
                onChange={event => onChange({ y: Number(event.target.value) })}
              >
                {columns}
              </OLFormSelect>
            </label>
          </>
        )}
        <label className="chart-wide">
          <span>{t('chart_curve_name')}</span>
          <OLFormControl
            autoComplete="off"
            value={curve.name ?? name}
            onChange={event => onChange({ name: event.target.value })}
          />
        </label>
        <label>
          <span>{t('chart_colour')}</span>
          <OLFormSelect
            value={curve.colour}
            onChange={event =>
              onChange({ colour: event.target.value as Colour })
            }
          >
            {LINE_COLOURS.map(colour => (
              <option key={colour} value={colour}>
                {t(COLOUR_NAMES[colour]!)}
              </option>
            ))}
          </OLFormSelect>
        </label>
        <label>
          <span>{t('chart_line')}</span>
          <OLFormSelect
            value={curve.line}
            onChange={event => {
              const line = event.target.value as Line
              // something has to be left to see
              onChange(
                line === 'none' && curve.mark === 'none'
                  ? { line, mark: '*' }
                  : { line }
              )
            }}
          >
            {LINES.map(([value, name]) => (
              <option key={value} value={value}>
                {t(name)}
              </option>
            ))}
          </OLFormSelect>
        </label>
        <label>
          <span>{t('chart_marks')}</span>
          <OLFormSelect
            value={curve.mark}
            onChange={event => {
              const mark = event.target.value as Mark
              onChange(
                mark === 'none' && curve.line === 'none'
                  ? { mark, line: 'solid' }
                  : { mark }
              )
            }}
          >
            {MARKS.map(([value, name]) => (
              <option key={value} value={value}>
                {t(name)}
              </option>
            ))}
          </OLFormSelect>
        </label>
      </div>
      {problem && (
        <p id={`${id}-problem`} className="chart-problem">
          {problem}
        </p>
      )}
    </li>
  )
}

export default function CurveList({
  curves,
  sheet,
  names,
  problems,
  onChange,
  onAdd,
}: {
  curves: Curve[]
  sheet: Sheet
  names: Map<number, string>
  problems: Map<number, CurveProblem>
  onChange: (curves: Curve[]) => void
  onAdd: (kind: Curve['kind']) => void
}) {
  const { t } = useTranslation()
  const problemText = (curve: Curve) => {
    const problem = problems.get(curve.id)
    if (!problem) return null
    switch (problem.kind) {
      case 'empty':
        return null
      case 'character':
        return t('chart_problem_character', { text: problem.text })
      case 'brackets':
        return t('chart_problem_brackets')
      case 'name':
        return t('chart_problem_name', { text: problem.text })
      case 'incomplete':
        return t('chart_problem_incomplete', { text: problem.text })
      case 'ends':
        return t('chart_problem_ends')
      case 'no_points':
        return t('chart_problem_no_points')
    }
  }
  return (
    <div>
      <ol className="chart-curves">
        {curves.map((curve, i) => (
          <CurveCard
            key={curve.id}
            curve={curve}
            place={i + 1}
            sheet={sheet}
            name={names.get(curve.id) ?? ''}
            problem={problemText(curve)}
            canRemove={curves.length > 1}
            onChange={next =>
              onChange(
                curves.map(old =>
                  old.id === curve.id ? { ...old, ...next } : old
                )
              )
            }
            onRemove={() =>
              onChange(curves.filter(({ id }) => id !== curve.id))
            }
          />
        ))}
      </ol>
      {curves.length < MAX_CURVES && (
        <div className="chart-buttons">
          <OLButton
            variant="secondary"
            size="sm"
            leadingIcon={<Plus aria-hidden="true" />}
            onClick={() => onAdd('function')}
          >
            {t('chart_add_function')}
          </OLButton>
          <OLButton
            variant="secondary"
            size="sm"
            leadingIcon={<Plus aria-hidden="true" />}
            onClick={() => onAdd('data')}
          >
            {t('chart_add_data')}
          </OLButton>
        </div>
      )}
    </div>
  )
}
